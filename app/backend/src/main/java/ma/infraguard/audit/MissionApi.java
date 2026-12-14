package ma.infraguard.audit;

import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import static ma.infraguard.audit.InspectionLifecycle.*;

@RestController
@RequestMapping("/api/v1/missions")
public class MissionApi {
    private final JdbcTemplate jdbc;
    private final JdbcInspectionWorkflow workflow;

    public MissionApi(JdbcTemplate jdbc, JdbcInspectionWorkflow workflow) {
        this.jdbc = jdbc;
        this.workflow = workflow;
    }

    public record Mission(UUID id, UUID siteId, String siteName, UUID equipmentId, String equipmentName,
                          UUID inspectorId, UUID checklistId, int checklistVersion,
                          OffsetDateTime dueAt, Status status, long revision, UUID roundId, String roundName,
                          Integer stopNumber, String equipmentCode, String inspectorName) {}
    public record ChecklistItem(String code, String label, boolean required, boolean photoRequired) {}
    public record PastInspection(UUID missionId,long revision,OffsetDateTime approvedAt) {}
    public record MissionBundle(Mission mission, List<ChecklistItem> items,List<PastInspection> history) {}
    public record PlanRequest(@NotNull UUID siteId, @NotNull UUID equipmentId, @NotNull UUID inspectorId,
                              @NotNull UUID checklistId, @Positive int checklistVersion, @NotNull OffsetDateTime dueAt) {}
    public record RoundRequest(@NotNull UUID operationId, @NotBlank @Size(max=180) String description,
                               @NotNull UUID siteId, @NotEmpty @Size(max=100) List<@NotNull UUID> equipmentIds,
                               @NotNull UUID inspectorId, @NotNull UUID checklistId, @Positive int checklistVersion,
                               @NotNull OffsetDateTime dueAt) {}
    public record TransitionRequest(@NotNull UUID operationId, @NotNull Long baseRevision, @NotNull Action action) {}

    private static final String SELECT = """
        select m.id, p.site_id, s.name as site_name, p.equipment_id, e.name as equipment_name,
               m.inspector_id, p.checklist_id, p.checklist_version, p.due_at, m.status, m.revision,
               p.round_id, t.description as round_name, p.stop_number, e.code as equipment_code,
               (select max(g.display_name) from catalog_site_access g where g.site_id=p.site_id
                  and g.principal_id=m.inspector_id and g.site_role<>'ADMIN') as inspector_name
        from audit_mission m join audit_mission_plan p on p.mission_id=m.id
        join catalog_site s on s.id=p.site_id join catalog_equipment e on e.id=p.equipment_id
        left join audit_round t on t.id=p.round_id
        """;
    private static final RowMapper<Mission> MISSION = (r, row) -> new Mission(r.getObject("id", UUID.class),
            r.getObject("site_id", UUID.class), r.getString("site_name"), r.getObject("equipment_id", UUID.class),
            r.getString("equipment_name"), r.getObject("inspector_id", UUID.class),
            r.getObject("checklist_id", UUID.class), r.getInt("checklist_version"),
            r.getObject("due_at", OffsetDateTime.class), Status.valueOf(r.getString("status")), r.getLong("revision"),
            r.getObject("round_id", UUID.class), r.getString("round_name"), r.getObject("stop_number", Integer.class),
            r.getString("equipment_code"),r.getString("inspector_name"));

    @GetMapping
    public List<Mission> list(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "50") int limit, @RequestParam(defaultValue = "0") int offset) {
        Principal principal = principal(jwt);
        if (limit < 1 || limit > 100 || offset < 0) throw problem(HttpStatus.BAD_REQUEST, "invalid_page");
        if (!principal.inspector && !principal.supervisor) throw problem(HttpStatus.FORBIDDEN, "role_required");
        return jdbc.query(SELECT + """
            where exists (
                select 1 from catalog_site_access a where a.site_id=p.site_id and a.principal_id=?
                and ((? and a.site_role='SUPERVISOR') or (m.inspector_id=? and
                     ((? and a.site_role='INSPECTOR') or (? and a.site_role='TECHNICIAN'))))
            )
            order by p.due_at desc,p.round_id,p.stop_number,m.id limit ? offset ?
            """, MISSION, principal.id, principal.supervisor, principal.id, principal.inspector, principal.technician, limit, offset);
    }

    @GetMapping("/{missionId}")
    @Transactional(readOnly = true)
    public MissionBundle bundle(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID missionId) {
        Principal principal = principal(jwt);
        Mission mission = find(missionId, principal);
        var items = jdbc.query("""
            select code, label, required, photo_required from catalog_checklist_item
            where checklist_id=? and version=? order by display_order
            """, (r, row) -> new ChecklistItem(r.getString("code"), r.getString("label"),
                r.getBoolean("required"), r.getBoolean("photo_required")), mission.checklistId(), mission.checklistVersion());
        var history = jdbc.query("""
            select a.mission_id,a.revision,a.approved_at from audit_approved_snapshot a
            join audit_mission_plan p on p.mission_id=a.mission_id
            where p.equipment_id=? and p.site_id=? and p.mission_id<>?
            order by a.approved_at desc,a.mission_id limit 3
            """, (r,row)->new PastInspection(r.getObject(1,UUID.class),r.getLong(2),
                    r.getObject(3,OffsetDateTime.class)),mission.equipmentId(),mission.siteId(),mission.id());
        return new MissionBundle(mission, items, history);

    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Mission plan(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody PlanRequest request) {
        Principal principal = principal(jwt);
        requirePlanner(principal, request.siteId());
        UUID roundId = UUID.randomUUID();
        int inserted = jdbc.update("""
            insert into audit_round(id,site_id,description,created_by)
            select ?,site_id,name,? from catalog_equipment where id=? and site_id=?
            """, roundId, principal.id(), request.equipmentId(), request.siteId());
        if (inserted != 1) throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "invalid_equipment");
        return addStop(principal, request, roundId, 1);
    }

    @PostMapping("/rounds")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public List<Mission> planRound(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody RoundRequest request) {
        Principal principal = principal(jwt);
        requirePlanner(principal, request.siteId());
        if (new HashSet<>(request.equipmentIds()).size() != request.equipmentIds().size())
            throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "duplicate_equipment");
        int inserted = jdbc.update("""
            insert into audit_round(id,site_id,description,created_by) values (?,?,?,?) on conflict(id) do nothing
            """, request.operationId(), request.siteId(), request.description().strip(), principal.id());
        if (inserted == 0) {
            // A lost response must never duplicate a tour or expose another planner's records.
            var replay = jdbc.query(SELECT + """
                where t.id=? and t.created_by=? and t.site_id=? and t.description=?
                  and m.inspector_id=? and p.checklist_id=? and p.checklist_version=? and p.due_at=?
                order by p.stop_number
                """, MISSION, request.operationId(), principal.id(), request.siteId(), request.description().strip(),
                    request.inspectorId(), request.checklistId(), request.checklistVersion(), request.dueAt());
            if (!replay.stream().map(Mission::equipmentId).toList().equals(request.equipmentIds()))
                throw problem(HttpStatus.CONFLICT, "round_operation_id_conflict");
            return replay;
        }
        var stops = new java.util.ArrayList<Mission>();
        for (UUID equipment : request.equipmentIds()) {
            var stop = new PlanRequest(request.siteId(), equipment, request.inspectorId(),
                request.checklistId(), request.checklistVersion(), request.dueAt());
            stops.add(addStop(principal, stop, request.operationId(), stops.size()+1));
        }
        return stops;
    }

    private void requirePlanner(Principal principal, UUID site) {
        if (!principal.supervisor || !hasAccess(site, principal.id, "SUPERVISOR")) {
            throw problem(HttpStatus.FORBIDDEN, "site_access_required");
        }
    }

    private Mission addStop(Principal principal, PlanRequest request, UUID roundId, int stopNumber) {
        if (!canAssign(request.siteId(), request.inspectorId(), false)
                || !Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from catalog_equipment where id=? and site_id=?)
                   and exists(select 1 from catalog_checklist_item where checklist_id=? and version=?)
                """, Boolean.class, request.equipmentId(), request.siteId(), request.checklistId(), request.checklistVersion()))) {
            throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "invalid_mission_references");
        }
        UUID id = UUID.randomUUID();
        jdbc.update("insert into audit_mission (id, inspector_id) values (?,?)", id, request.inspectorId());
        jdbc.update("""
            insert into audit_mission_plan (mission_id, site_id, equipment_id, checklist_id, checklist_version, due_at, created_by, round_id, stop_number)
            values (?,?,?,?,?,?,?,?,?)
            """, id, request.siteId(), request.equipmentId(), request.checklistId(), request.checklistVersion(), request.dueAt(), principal.id, roundId, stopNumber);
        return find(id, principal);
    }

    @PostMapping("/{missionId}/transitions")
    @Transactional
    public Decision transition(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID missionId,
                               @Valid @RequestBody TransitionRequest request) {
        Principal principal = principal(jwt);
        Mission mission = find(missionId, principal);
        Role role = switch (request.action()) {
            case START -> {
                if (!principal.inspector || !Objects.equals(mission.inspectorId(), principal.id)
                    || !canInspect(mission.siteId(), principal)) {
                    throw problem(HttpStatus.FORBIDDEN, "assignee_required");
                }
                yield Role.INSPECTOR;
            }
            case CANCEL -> {
                if (!principal.supervisor || !hasAccess(mission.siteId(), principal.id, "SUPERVISOR")) {
                    throw problem(HttpStatus.FORBIDDEN, "supervisor_required");
                }
                yield Role.SUPERVISOR;
            }
            default -> throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "use_inspection_endpoint");
        };
        if (request.baseRevision() < 0) throw problem(HttpStatus.BAD_REQUEST, "invalid_revision");
        try {
            return workflow.execute(missionId,
                    new JdbcInspectionWorkflow.Command(request.operationId(), request.baseRevision(), request.action(), null),
                    new Actor(principal.id, role), null);
        } catch (Rejected exception) {
            throw problem(exception.kind() == Rejection.FORBIDDEN ? HttpStatus.FORBIDDEN : HttpStatus.CONFLICT,
                    exception.kind().name());
        } catch (JdbcInspectionWorkflow.OperationIdConflict exception) {
            throw problem(HttpStatus.CONFLICT, "operation_id_conflict");
        }
    }

    Mission find(UUID id, Principal principal) {
        var matches = jdbc.query(SELECT + """
            where m.id=? and exists (
                select 1 from catalog_site_access a where a.site_id=p.site_id and a.principal_id=?
                and ((? and a.site_role='SUPERVISOR') or (m.inspector_id=? and
                     ((? and a.site_role='INSPECTOR') or (? and a.site_role='TECHNICIAN'))))
            )
            """, MISSION, id, principal.id, principal.supervisor, principal.id, principal.inspector, principal.technician);
        if (matches.isEmpty()) throw problem(HttpStatus.NOT_FOUND, "mission_not_found");
        return matches.getFirst();
    }

    boolean canAssign(UUID site, UUID user, boolean repair) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
            select exists(select 1 from catalog_site_access where site_id=? and principal_id=?
                and (site_role in ('SUPERVISOR','TECHNICIAN') or (? and site_role='INSPECTOR')))
            """, Boolean.class, site, user, !repair));
    }

    boolean canInspect(UUID site, Principal principal) {
        return (principal.inspector && hasAccess(site, principal.id, "INSPECTOR")) || canRepair(site, principal);
    }

    boolean canRepair(UUID site, Principal principal) {
        return (principal.technician && hasAccess(site, principal.id, "TECHNICIAN"))
            || (principal.supervisor && hasAccess(site, principal.id, "SUPERVISOR"));
    }

    boolean hasAccess(UUID site, UUID user, String role) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
            select exists(select 1 from catalog_site_access where site_id=? and principal_id=? and site_role=?)
            """, Boolean.class, site, user, role));
    }

    static Principal principal(Jwt jwt) {
        if (jwt == null || jwt.getSubject() == null) throw problem(HttpStatus.UNAUTHORIZED, "token_required");
        try {
            var realm = jwt.getClaims().get("realm_access");
            var roles = realm instanceof java.util.Map<?, ?> values && values.get("roles") instanceof List<?> found
                    ? found : List.of();
            UUID id=UUID.fromString(jwt.getSubject());
            if (roles.contains("admin")) return new Principal(id,false,false,true,false);
            boolean supervisor = roles.contains("supervisor");
            boolean technician = supervisor || roles.contains("technician");
            // Legacy inspectors retain inspection access only.
            return new Principal(id, technician || roles.contains("inspector"), supervisor, false, technician);
        } catch (IllegalArgumentException exception) {
            throw problem(HttpStatus.UNAUTHORIZED, "invalid_subject");
        }
    }

    record Principal(UUID id, boolean inspector, boolean supervisor, boolean admin, boolean technician) {}
    static ResponseStatusException problem(HttpStatus status, String error) {
        return new ResponseStatusException(status, error);
    }
}
