package ma.infraguard.audit;

import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import static ma.infraguard.audit.MissionApi.problem;

@RestController
@RequestMapping("/api/v1")
public class CorrectiveApi {
    private final JdbcTemplate jdbc;
    private final MissionApi missions;
    private final EvidenceStore evidence;
    public CorrectiveApi(JdbcTemplate jdbc, MissionApi missions, EvidenceStore evidence) { this.jdbc = jdbc; this.missions = missions; this.evidence=evidence; }

    enum Severity { LOW, MEDIUM, HIGH, CRITICAL }
    enum WorkStatus { ASSIGNED, IN_PROGRESS, READY_FOR_REVIEW, CLOSED }
    enum Verdict { VALIDATED, REJECTED }
    record Review(@NotNull Verdict status, Severity severity, @Size(max=1200) String note) {}
    record Anomaly(UUID id, UUID missionId, String itemCode, Severity severity, String description, String source,
                   String status, String reviewNote, UUID reviewedBy, OffsetDateTime reviewedAt) {}
    record NewAnomaly(@NotBlank @Size(max=64) String itemCode, @NotNull Severity severity,
                      @NotBlank @Size(max=3000) String description) {}
    record NewWork(@NotNull UUID technicianId, @NotNull OffsetDateTime plannedFor, @NotNull Severity priority, @NotBlank @Size(max=3000) String instruction) {}
    record Work(UUID id, UUID missionId, UUID siteId, UUID technicianId, String instruction, Severity priority,
                WorkStatus status, long revision, OffsetDateTime plannedFor, String siteName, String equipmentName,
                OffsetDateTime executedAt, String result, UUID plannedBy, UUID anomalyId, String technicianName) {}
    record Transition(@NotNull UUID operationId, @NotNull @PositiveOrZero Long revision,
                      @NotNull WorkStatus status, @Size(max=3000) String note) {}
    record Result(WorkStatus status,long revision) {}
    private static final String SELECT = """
        select w.id,a.mission_id,p.site_id,w.technician_id,w.instruction,w.priority,w.status,w.revision,
               w.planned_for,s.name as site_name,e.name as equipment_name,done.created_at as executed_at,done.note,
               w.created_by,w.anomaly_id,
               (select max(g.display_name) from catalog_site_access g where g.site_id=p.site_id
                  and g.principal_id=w.technician_id and g.site_role in ('TECHNICIAN','SUPERVISOR')) as technician_name
        from audit_work_order w join audit_anomaly a on a.id=w.anomaly_id
        join audit_mission_plan p on p.mission_id=a.mission_id
        join catalog_site s on s.id=p.site_id join catalog_equipment e on e.id=p.equipment_id
        left join audit_work_event done on done.work_id=w.id and done.status='READY_FOR_REVIEW'
        """;
    private static final RowMapper<Work> WORK = (r,row)->new Work(r.getObject("id",UUID.class),
         r.getObject("mission_id",UUID.class),r.getObject("site_id",UUID.class),r.getObject("technician_id",UUID.class),
         r.getString("instruction"),Severity.valueOf(r.getString("priority")),WorkStatus.valueOf(r.getString("status")),
         r.getLong("revision"), r.getObject("planned_for",OffsetDateTime.class), r.getString("site_name"),
         r.getString("equipment_name"), r.getObject("executed_at",OffsetDateTime.class), r.getString("note"),
         r.getObject("created_by",UUID.class), r.getObject("anomaly_id",UUID.class),r.getString("technician_name"));

    @GetMapping("/missions/{missionId}/anomalies")
    public List<Anomaly> anomalies(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID missionId) {
        missions.find(missionId,MissionApi.principal(jwt));
        return jdbc.query("""
            select id,item_code,severity,description,source,status,review_note,reviewed_by,reviewed_at
            from audit_anomaly where mission_id=? order by created_at,id
            """, (r,row)->new Anomaly(r.getObject(1,UUID.class),missionId,r.getString(2),
                r.getString(3)==null?null:Severity.valueOf(r.getString(3)),r.getString(4),r.getString(5),r.getString(6),
                r.getString(7),r.getObject(8,UUID.class),r.getObject(9,OffsetDateTime.class)),missionId);
    }

    @PostMapping("/missions/{missionId}/anomalies")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Anomaly createAnomaly(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID missionId,@Valid @RequestBody NewAnomaly data) {
        var principal=MissionApi.principal(jwt);
        var mission=missions.find(missionId,principal);
        supervisor(mission.siteId(),principal);
        if (mission.status()!=InspectionLifecycle.Status.APPROVED) throw problem(HttpStatus.CONFLICT,"approved_inspection_required");
        if (!exists("select exists(select 1 from audit_observation where mission_id=? and item_code=? and answer='FAIL')",
                missionId,data.itemCode())) throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"defect_observation_required");
        UUID id=UUID.randomUUID();
        jdbc.update("""
            insert into audit_anomaly(id,mission_id,item_code,severity,description,created_by) values(?,?,?,?,?,?)
            """,id,missionId,data.itemCode(),data.severity().name(),data.description().strip(),principal.id());
        return new Anomaly(id,missionId,data.itemCode(),data.severity(),data.description().strip(),
                "MANUAL","PENDING",null,null,null);
    }

    @PostMapping("/missions/{missionId}/anomalies/{anomalyId}/review")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void review(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID missionId, @PathVariable UUID anomalyId,
                       @Valid @RequestBody Review data) {
        var principal=MissionApi.principal(jwt);
        supervisor(missions.find(missionId,principal).siteId(),principal);
        String note=data.note()==null||data.note().isBlank()?null:data.note().strip();
        if (data.status()==Verdict.REJECTED && note==null)
            throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"rejection_reason_required");
        if (data.status()==Verdict.VALIDATED && data.severity()==null)
            throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"severity_required");
        String severity=data.status()==Verdict.VALIDATED?data.severity().name():null;
        int changed=jdbc.update("""
            update audit_anomaly set status=?, severity=coalesce(?,severity), reviewed_by=?, reviewed_at=now(), review_note=?
            where id=? and mission_id=? and status='PENDING'
            """,data.status().name(),severity,principal.id(),note,anomalyId,missionId);
        if(changed==0) {
            var existing=anomalies(jwt,missionId).stream().filter(a->a.id().equals(anomalyId)).findFirst()
                .orElseThrow(()->problem(HttpStatus.NOT_FOUND,"anomaly_not_found"));
            if (!principal.id().equals(existing.reviewedBy()) || !existing.status().equals(data.status().name())
                || !Objects.equals(existing.reviewNote(),note) || (severity!=null && data.severity()!=existing.severity()))
                throw problem(HttpStatus.CONFLICT,"anomaly_already_reviewed");
        }
    }

    @PostMapping("/missions/{missionId}/anomalies/{anomalyId}/work")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Work assign(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID missionId,@PathVariable UUID anomalyId,
                       @Valid @RequestBody NewWork data) {
        var principal=MissionApi.principal(jwt);
        var mission=missions.find(missionId,principal);
        supervisor(mission.siteId(),principal);
        String verdict=jdbc.queryForList("select status from audit_anomaly where mission_id=? and id=? for share",
            String.class,missionId,anomalyId).stream().findFirst().orElseThrow(()->problem(HttpStatus.NOT_FOUND,"anomaly_not_found"));
        if (!"VALIDATED".equals(verdict)) throw problem(HttpStatus.CONFLICT,"anomaly_validation_required");
        if (!missions.canAssign(mission.siteId(),data.technicianId(),true))
            throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"invalid_technician");
        UUID id=UUID.randomUUID();
        jdbc.update("""
            insert into audit_work_order(id,anomaly_id,technician_id,instruction,priority,created_by,planned_for) values(?,?,?,?,?,?,?)
            """,id,anomalyId,data.technicianId(),data.instruction().strip(),data.priority().name(),principal.id(),data.plannedFor());
        return find(jwt,id,false);
    }

    @GetMapping("/work")
    public List<Work> workList(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue="false") boolean mine,
            @RequestParam(defaultValue="50") int limit,@RequestParam(defaultValue="0") int offset) {
        var principal=MissionApi.principal(jwt);
        if(limit<1 || limit>100 || offset<0) throw problem(HttpStatus.BAD_REQUEST,"invalid_page");
        boolean tech=principal.technician();
        if(!principal.supervisor() && !tech) throw problem(HttpStatus.FORBIDDEN,"role_required");
        return jdbc.query(SELECT+"""
            where exists(select 1 from catalog_site_access a where a.site_id=p.site_id and a.principal_id=?
                and ((? and a.site_role='SUPERVISOR') or (? and a.site_role='TECHNICIAN' and w.technician_id=?)))
                and (not ? or w.technician_id=?)
            order by w.created_at desc,w.id limit ? offset ?
            """,WORK,principal.id(),principal.supervisor(),tech,principal.id(),mine,principal.id(),limit,offset);
    }

    @PostMapping("/work/{id}/transitions")
    @Transactional
    public Result transition(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id,@Valid @RequestBody Transition data) {
        var principal=MissionApi.principal(jwt);
        Work work=find(jwt,id,true);
        if(data.status()==WorkStatus.CLOSED) supervisor(work.siteId(),principal);
        else requireTechnician(work,principal);
        String note=data.note()==null?null:data.note().strip();
        Result replay=jdbc.query("""
            select revision,actor_id,status,note from audit_work_event where work_id=? and operation_id=?
            """,(r,row)->{
                long revision=r.getLong("revision");
                if (revision-1!=data.revision() || !principal.id().equals(r.getObject("actor_id",UUID.class))
                    || !data.status().name().equals(r.getString("status")) || !Objects.equals(note,r.getString("note")))
                    throw problem(HttpStatus.CONFLICT,"operation_id_conflict");
                return new Result(data.status(),revision);
            },id,data.operationId()).stream().findFirst().orElse(null);
        if(replay!=null) return replay;
        if(work.revision()!=data.revision()) throw problem(HttpStatus.CONFLICT,"stale_revision");
        boolean next=switch(work.status()){
            case ASSIGNED -> data.status()==WorkStatus.IN_PROGRESS;
            case IN_PROGRESS -> data.status()==WorkStatus.READY_FOR_REVIEW;
            case READY_FOR_REVIEW -> data.status()==WorkStatus.CLOSED;
            case CLOSED -> false;
        };
        if(!next) throw problem(HttpStatus.CONFLICT,"invalid_transition");
        if(data.status()==WorkStatus.READY_FOR_REVIEW && (note==null || note.isBlank()
                || !exists("select exists(select 1 from audit_work_evidence where work_id=?)",id)))
            throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"completion_note_and_photo_required");
        long revision=Math.incrementExact(work.revision());
        jdbc.update("update audit_work_order set status=?,revision=? where id=?",data.status().name(),revision,id);
        jdbc.update("""
            insert into audit_work_event(work_id,operation_id,revision,actor_id,status,note) values(?,?,?,?,?,?)
            """,id,data.operationId(),revision,principal.id(),data.status().name(),note);
        return new Result(data.status(),revision);
    }

    @PutMapping(value="/work/{id}/proof/{photoId}",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void upload(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id,@PathVariable UUID photoId,
                       @RequestPart("photo") MultipartFile photo) throws IOException {
        var principal=MissionApi.principal(jwt);
        Work work=find(jwt,id,true);
        requireTechnician(work,principal);
        if(photo.isEmpty()||photo.getSize()>8L*1024*1024) throw problem(HttpStatus.PAYLOAD_TOO_LARGE,"invalid_photo_size");
        byte[] bytes=photo.getBytes();
        String sha=InspectionApi.digest(bytes);
        String historic=jdbc.query("select sha256 from audit_work_evidence where work_id=? and id=?",
            (r,row)->r.getString(1),id,photoId).stream().findFirst().orElse(null);
        if(historic!=null) {
            if(!sha.equals(historic)) throw problem(HttpStatus.CONFLICT,"photo_id_conflict");
            return;
        }
        if(work.status()!=WorkStatus.IN_PROGRESS) throw problem(HttpStatus.CONFLICT,"work_not_editable");
        Long count=jdbc.queryForObject("select count(*) from audit_work_evidence where work_id=?",Long.class,id);
        if(count!=null&&count>=20) throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"photo_limit_reached");
        jdbc.update("insert into audit_work_evidence(work_id,id,media_type,content,sha256) values(?,?,?,?,?)",
            id,photoId,InspectionApi.imageType(bytes),bytes,sha);
    }

    @GetMapping("/work/{id}/proof")
    public List<UUID> proofList(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id) {
        find(jwt,id,false);
        return jdbc.query("select id from audit_work_evidence where work_id=? order by received_at,id",
            (r,row)->r.getObject(1,UUID.class),id);
    }

    @GetMapping("/work/{id}/proof/{photoId}")
    public ResponseEntity<byte[]> proof(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id,@PathVariable UUID photoId) {
        find(jwt,id,false);
        return jdbc.query("select content,media_type,object_key,sha256 from audit_work_evidence where work_id=? and id=?",
            (r,row)->ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("X-Content-Type-Options","nosniff")
                .contentType(MediaType.parseMediaType(r.getString(2))).body(evidence.read(r.getBytes(1),r.getString(3),r.getString(4))),
            id,photoId).stream().findFirst().orElseThrow(()->problem(HttpStatus.NOT_FOUND,"proof_not_found"));
    }

    private Work find(Jwt jwt,UUID id,boolean lock) {
        var principal=MissionApi.principal(jwt);
        return jdbc.query(SELECT+"""
            where w.id=? and exists(select 1 from catalog_site_access sa where sa.site_id=p.site_id and sa.principal_id=?
                and ((? and sa.site_role='SUPERVISOR') or (? and sa.site_role='TECHNICIAN' and w.technician_id=?)))
            """+(lock?" for update of w":""),WORK,id,principal.id(),principal.supervisor(),principal.technician(),principal.id())
            .stream().findFirst().orElseThrow(()->problem(HttpStatus.NOT_FOUND,"work_not_found"));
    }

    private void supervisor(UUID site,MissionApi.Principal principal) {
        if(!principal.supervisor()||!missions.hasAccess(site,principal.id(),"SUPERVISOR"))
            throw problem(HttpStatus.FORBIDDEN,"supervisor_required");
    }
    private void requireTechnician(Work work,MissionApi.Principal principal) {
        if(!work.technicianId().equals(principal.id())||!missions.canRepair(work.siteId(),principal))
            throw problem(HttpStatus.FORBIDDEN,"technician_required");
    }
    private boolean exists(String sql,Object... args) {
        return Boolean.TRUE.equals(jdbc.queryForObject(sql,Boolean.class,args));
    }
}
