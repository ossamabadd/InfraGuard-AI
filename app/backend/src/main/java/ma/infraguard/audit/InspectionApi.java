package ma.infraguard.audit;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

import static ma.infraguard.audit.InspectionLifecycle.*;
import static ma.infraguard.audit.MissionApi.problem;

@RestController
@RequestMapping("/api/v1/missions/{missionId}/inspection")
public class InspectionApi {
    private static final long MAX_IMAGE_BYTES = 8L * 1024 * 1024;
    private final JdbcTemplate jdbc;
    private final MissionApi missions;
    private final EvidenceStore evidence;
    private final JdbcInspectionWorkflow workflow;
    private final ObjectMapper mapper;

    public InspectionApi(JdbcTemplate jdbc, MissionApi missions, JdbcInspectionWorkflow workflow, ObjectMapper mapper, EvidenceStore evidence) {
        this.jdbc = jdbc;
        this.missions = missions;
        this.workflow = workflow;
        this.mapper = mapper;
        this.evidence = evidence;
    }

    enum Answer { PASS, FAIL, NOT_APPLICABLE }
    record Point(@NotNull @DecimalMin("0") @DecimalMax("1") BigDecimal x,
                 @NotNull @DecimalMin("0") @DecimalMax("1") BigDecimal y) {}
    record Position(@NotNull @DecimalMin("-90") @DecimalMax("90") BigDecimal latitude,
                    @NotNull @DecimalMin("-180") @DecimalMax("180") BigDecimal longitude,
                    @DecimalMin("0") BigDecimal accuracy, @NotNull OffsetDateTime measuredAt) {}
    record ObservationInput(@NotNull UUID operationId, @NotNull @PositiveOrZero Long baseRevision,
                            @NotNull Answer answer, @NotNull @Size(max=3000) String note, @Valid Position position) {}
    record PhotoInput(@NotNull UUID operationId, @NotNull @PositiveOrZero Long baseRevision,
                      @NotNull @Size(max=100) List<@NotNull @Valid Point> marks) {}
    record TransitionInput(@NotNull UUID operationId, @NotNull @PositiveOrZero Long baseRevision,
                           @NotNull Action action, @Size(max=2000) String reason) {}
    record Version(long revision) {}

    @GetMapping(produces=MediaType.APPLICATION_JSON_VALUE)
    @Transactional(readOnly=true)
    public String read(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID missionId) {
        MissionApi.Mission mission = missions.find(missionId, MissionApi.principal(jwt));
        return snapshot(mission.id());
    }

    @PutMapping("/observations/{code}")
    @Transactional
    public Version observe(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID missionId, @PathVariable String code,
                           @Valid @RequestBody ObservationInput data) {
        MissionApi.Mission mission = lockForInspector(jwt, missionId);
        String fingerprint = digest("observation\n" + code + "\n" + mapper.writeValueAsString(data));
        Version known = receipt(missionId, data.operationId(), fingerprint);
        if (known != null) return known;
        writable(mission, data.baseRevision());
        requireItem(mission, code);
        Position p = data.position();
        jdbc.update("""
            insert into audit_observation (mission_id,item_code,answer,note,latitude,longitude,accuracy_m,measured_at)
            values (?,?,?,?,?,?,?,?)
            on conflict (mission_id,item_code) do update
               set answer=excluded.answer,note=excluded.note,latitude=excluded.latitude,
                   longitude=excluded.longitude,accuracy_m=excluded.accuracy_m,measured_at=excluded.measured_at
            """, missionId, code, data.answer().name(), data.note(), p == null ? null : p.latitude(),
                p == null ? null : p.longitude(), p == null ? null : p.accuracy(), p == null ? null : p.measuredAt());
        return recordWrite(mission, data.operationId(), fingerprint);
    }

    @PutMapping(value="/observations/{code}/photos/{photoId}",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public Version upload(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID missionId, @PathVariable String code,
                          @PathVariable UUID photoId, @Valid @RequestPart("metadata") PhotoInput data,
                          @RequestPart("photo") MultipartFile photo) throws IOException {
        MissionApi.Mission mission = lockForInspector(jwt, missionId);
        if (photo.isEmpty() || photo.getSize() > MAX_IMAGE_BYTES) throw problem(HttpStatus.PAYLOAD_TOO_LARGE, "invalid_photo_size");
        return savePhoto(mission,code,photoId,data,photo.getBytes());
    }

    record EncodedPhotoInput(@NotNull UUID operationId, @NotNull @PositiveOrZero Long baseRevision,
            @NotNull @Size(max=100) List<@NotNull @Valid Point> marks,
            @NotNull @Size(min=4,max=2796204) String base64) {}

    @PutMapping(value="/observations/{code}/photos/{photoId}",consumes=MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    public Version uploadEncoded(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID missionId,@PathVariable String code,
            @PathVariable UUID photoId,@Valid @RequestBody EncodedPhotoInput data) {
        byte[] content;
        try { content=java.util.Base64.getDecoder().decode(data.base64()); }
        catch(IllegalArgumentException exception) { throw problem(HttpStatus.BAD_REQUEST,"invalid_photo_encoding"); }
        if(content.length==0 || content.length>2*1024*1024) throw problem(HttpStatus.PAYLOAD_TOO_LARGE,"invalid_photo_size");
        return savePhoto(lockForInspector(jwt,missionId),code,photoId,
                new PhotoInput(data.operationId(),data.baseRevision(),data.marks()),content);
    }

    Version savePhoto(MissionApi.Mission mission,String code,UUID photoId,PhotoInput data,byte[] content) {
        UUID missionId=mission.id();

        String mediaType = imageType(content);
        String sha = digest(content);
        String fingerprint = digest("photo\n" + code + "\n" + photoId + "\n" + sha + "\n" + mapper.writeValueAsString(data));
        Version known = receipt(missionId, data.operationId(), fingerprint);
        if (known != null) return known;
        writable(mission, data.baseRevision());
        requireItem(mission, code);
        Long count = jdbc.queryForObject("select count(*) from audit_photo where mission_id=?", Long.class, missionId);
        if (count != null && count >= 40) throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "photo_limit_reached");
        int inserted = jdbc.update("""
            insert into audit_photo (mission_id,id,item_code,media_type,sha256,content,marks)
            values (?,?,?,?,?,?,cast(? as jsonb)) on conflict (mission_id,id) do nothing
            """, missionId, photoId, code, mediaType, sha, content, mapper.writeValueAsString(data.marks()));
        if (inserted != 1) throw problem(HttpStatus.CONFLICT, "photo_id_conflict");
        return recordWrite(mission, data.operationId(), fingerprint);
    }

    @GetMapping("/photos/{photoId}")
    @Transactional(readOnly=true)
    public ResponseEntity<byte[]> photo(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID missionId,
                                        @PathVariable UUID photoId) {
        missions.find(missionId, MissionApi.principal(jwt));
        return jdbc.query("""
            select content,media_type,object_key,sha256 from audit_photo where mission_id=? and id=?
            """, (r, row) -> ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(r.getString("media_type"))).body(evidence.read(r.getBytes("content"),r.getString("object_key"),r.getString("sha256"))),
            missionId, photoId).stream().findFirst().orElseThrow(() -> problem(HttpStatus.NOT_FOUND, "photo_not_found"));
    }

    @PostMapping("/transitions")
    @Transactional
    public Decision transition(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID missionId,
                               @Valid @RequestBody TransitionInput data) {
        MissionApi.Principal principal = MissionApi.principal(jwt);
        MissionApi.Mission mission;
        Role role;
        switch (data.action()) {
            case SUBMIT -> { mission = lockForInspector(jwt, missionId); role = Role.INSPECTOR; }
            case APPROVE, REQUEST_CORRECTION -> {
                mission = missions.find(missionId, principal);
                if (!principal.supervisor() || !missions.hasAccess(mission.siteId(), principal.id(), "SUPERVISOR")) {
                    throw problem(HttpStatus.FORBIDDEN, "supervisor_required");
                }
                role = Role.SUPERVISOR;
            }
            default -> throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "use_mission_endpoint");
        }
        try {
            Decision result = workflow.execute(missionId, new JdbcInspectionWorkflow.Command(
                data.operationId(), data.baseRevision(), data.action(), data.reason()),
                new Actor(principal.id(), role), () -> completeness(missionId));
            if (data.action() == Action.APPROVE) {
                int created = jdbc.update("""
                    insert into audit_approved_snapshot (mission_id, revision, approved_at, approved_by, snapshot)
                    values(?,?,?,?,cast(? as jsonb)) on conflict (mission_id) do nothing
                    """, missionId, result.state().revision(), OffsetDateTime.ofInstant(result.at(), java.time.ZoneOffset.UTC),
                    result.actorId(), snapshot(missionId));
                // Only the first approval creates a pending manual finding for each declared defect.
                if (created == 1) jdbc.update("""
                    insert into audit_anomaly(id,mission_id,item_code,description,created_by,source)
                    select gen_random_uuid(),o.mission_id,o.item_code,coalesce(nullif(btrim(o.note),''),i.label),
                           m.inspector_id,'CHECKLIST'
                    from audit_observation o join audit_mission m on m.id=o.mission_id
                    join audit_mission_plan p on p.mission_id=m.id
                    join catalog_checklist_item i on i.checklist_id=p.checklist_id
                        and i.version=p.checklist_version and i.code=o.item_code
                    where o.mission_id=? and o.answer='FAIL'
                    """, missionId);
            }
            return result;
        } catch (Rejected exception) {
            throw problem(exception.kind() == Rejection.FORBIDDEN ? HttpStatus.FORBIDDEN : HttpStatus.CONFLICT,
                    exception.kind().name());
        } catch (JdbcInspectionWorkflow.OperationIdConflict exception) {
            throw problem(HttpStatus.CONFLICT, "operation_id_conflict");
        }
    }

    @GetMapping(value="/approved",produces=MediaType.APPLICATION_JSON_VALUE)
    @Transactional(readOnly=true)
    public String approved(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID missionId) {
        missions.find(missionId, MissionApi.principal(jwt));
        return jdbc.query("select cast(snapshot as text) from audit_approved_snapshot where mission_id=?",
                (r,row) -> r.getString(1), missionId).stream().findFirst()
                .orElseThrow(() -> problem(HttpStatus.NOT_FOUND, "approved_snapshot_not_found"));
    }

    MissionApi.Mission lockForInspector(Jwt jwt, UUID missionId) {
        MissionApi.Principal principal = MissionApi.principal(jwt);
        MissionApi.Mission before = missions.find(missionId, principal);
        requireInspector(principal, before);
        jdbc.queryForObject("select id from audit_mission where id=? for update", UUID.class, missionId);
        MissionApi.Mission current = missions.find(missionId, principal);
        requireInspector(principal, current);
        return current;
    }

    private void requireInspector(MissionApi.Principal principal, MissionApi.Mission mission) {
        if (!principal.inspector() || !principal.id().equals(mission.inspectorId())
                || !missions.canInspect(mission.siteId(), principal)) {
            throw problem(HttpStatus.FORBIDDEN, "assignee_required");
        }
    }

    void requireItem(MissionApi.Mission mission, String code) {
        if (!Boolean.TRUE.equals(jdbc.queryForObject("""
            select exists(select 1 from catalog_checklist_item where checklist_id=? and version=? and code=?)
            """, Boolean.class, mission.checklistId(), mission.checklistVersion(), code))) {
            throw problem(HttpStatus.NOT_FOUND, "checklist_item_not_found");
        }
    }

    void writable(MissionApi.Mission mission, long revision) {
        if (mission.revision() != revision) throw problem(HttpStatus.CONFLICT, "stale_revision");
        if (mission.status() != Status.IN_PROGRESS) throw problem(HttpStatus.CONFLICT, "inspection_not_editable");
    }

    private Version receipt(UUID mission, UUID op, String fingerprint) {
        return jdbc.query("""
            select fingerprint,revision from audit_evidence_receipt where mission_id=? and operation_id=?
            """, (r,row) -> {
                if (!fingerprint.equals(r.getString("fingerprint"))) {
                    throw problem(HttpStatus.CONFLICT, "operation_id_conflict");
                }
                return new Version(r.getLong("revision"));
            }, mission, op).stream().findFirst().orElse(null);
    }

    private Version recordWrite(MissionApi.Mission mission, UUID op, String fingerprint) {
        long revision = Math.incrementExact(mission.revision());
        jdbc.update("update audit_mission set revision=? where id=?", revision, mission.id());
        jdbc.update("insert into audit_evidence_receipt values(?,?,?,?)", mission.id(), op, fingerprint, revision);
        return new Version(revision);
    }

    private Evidence completeness(UUID mission) {
        return jdbc.queryForObject("""
            select not exists (
                select 1 from catalog_checklist_item c where c.checklist_id=p.checklist_id
                and c.version=p.checklist_version and c.required and not exists(
                    select 1 from audit_observation o where o.mission_id=p.mission_id and o.item_code=c.code)
            ) as controls, not exists (
                select 1 from catalog_checklist_item c where c.checklist_id=p.checklist_id
                and c.version=p.checklist_version and c.photo_required and not exists(
                    select 1 from audit_photo a where a.mission_id=p.mission_id and a.item_code=c.code)
            ) as media from audit_mission_plan p where p.mission_id=?
            """, (r,row) -> new Evidence(r.getBoolean("controls"), r.getBoolean("media")), mission);
    }

    private String snapshot(UUID mission) {
        return jdbc.queryForObject("""
            select jsonb_build_object(
                'missionId',m.id,'status',m.status,'revision',m.revision,
                'checklistId',p.checklist_id,'checklistVersion',p.checklist_version,
                'correctionReason',case when m.status='CORRECTION_REQUIRED' then
                    (select d.reason from audit_decision d where d.mission_id=m.id and d.action='REQUEST_CORRECTION'
                     order by d.revision desc limit 1) else null end,
                'observations',coalesce((select jsonb_agg(to_jsonb(o)-'mission_id' order by o.item_code)
                    from audit_observation o where o.mission_id=m.id),'[]'::jsonb),
                'photos',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'item_code',a.item_code,
                    'media_type',a.media_type,'sha256',a.sha256,'marks',a.marks,'received_at',a.received_at) order by a.id)
                    from audit_photo a where a.mission_id=m.id),'[]'::jsonb)
            )::text from audit_mission m join audit_mission_plan p on p.mission_id=m.id where m.id=?
            """, String.class, mission);
    }

    static String imageType(byte[] bytes) {
        if (bytes.length >= 4 && bytes[0] == (byte)0xff && bytes[1] == (byte)0xd8
            && bytes[bytes.length-2] == (byte)0xff && bytes[bytes.length-1] == (byte)0xd9) return "image/jpeg";
        if (bytes.length >= 33 && bytes[0] == (byte)0x89 && bytes[1] == 'P' && bytes[2] == 'N' && bytes[3] == 'G'
            && bytes[4] == 13 && bytes[5] == 10 && bytes[6] == 26 && bytes[7] == 10) return "image/png";
        throw problem(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "unsupported_photo");
    }

    private static String digest(String value) { return digest(value.getBytes(StandardCharsets.UTF_8)); }
    static String digest(byte[] value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value)); }
        catch (NoSuchAlgorithmException exception) { throw new IllegalStateException(exception); }
    }
}
