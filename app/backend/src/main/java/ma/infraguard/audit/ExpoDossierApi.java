package ma.infraguard.audit;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.Validator;
import jakarta.validation.constraints.*;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import ma.infraguard.audit.InspectionApi.Point;

import static ma.infraguard.audit.MissionApi.problem;

@RestController
@RequestMapping("/api/v1/expo-dossiers")
public class ExpoDossierApi {
    private static final int MAX_FILE_BYTES = 8 * 1024 * 1024;
    private static final String SITE_GRANT = """
        a.principal_id = ? AND ((? AND a.site_role = 'TECHNICIAN') OR
            (? AND a.site_role = 'SUPERVISOR') OR (? AND a.site_role = 'INSPECTOR'))
        """;
    private static final String VISIBLE = """
        EXISTS (SELECT 1 FROM catalog_site_access a WHERE a.site_id = d.site_id AND
        """ + SITE_GRANT + " AND (a.site_role = 'SUPERVISOR' OR d.imported_by = a.principal_id))";
    private static final String SELECT = """
        SELECT d.id, d.site_id, s.name AS site_name, d.title, d.code, d.zone, d.planned_date, d.imported_at
        """;
    private static final RowMapper<Summary> SUMMARY = (r, i) -> new Summary(
        r.getObject("id", UUID.class), r.getObject("site_id", UUID.class), r.getString("site_name"),
        r.getString("title"), r.getString("code"), r.getString("zone"),
        r.getObject("planned_date", LocalDate.class), r.getObject("imported_at", OffsetDateTime.class));

    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final Validator validator;

    public ExpoDossierApi(JdbcTemplate db, ObjectMapper json, Validator validator) {
        this.db = db;
        this.json = json;
        this.validator = validator;
    }

    enum Answer { Conforme, Défaut, SansObjet }
    record Site(UUID id, String name) {}
    record Summary(UUID id, UUID siteId, String siteName, String title, String code, String zone,
                   LocalDate plannedDate, OffsetDateTime importedAt) {}
    record Position(@NotNull @DecimalMin("-90") @DecimalMax("90") BigDecimal latitude,
                    @NotNull @DecimalMin("-180") @DecimalMax("180") BigDecimal longitude,
                    @PositiveOrZero @DecimalMax("40000000") BigDecimal accuracy,
                    @NotNull @Positive @Max(253402300799999L) Long timestamp) {}
    record PhotoInput(@NotBlank @Size(max=MAX_FILE_BYTES) String base64,
                      @NotNull @Size(max=100) List<@Valid @NotNull Point> marks) {}
    record ControlInput(@NotBlank @Size(max=300) String title, @NotNull Answer answer,
                        @NotNull @Size(max=3000) String note, @Valid Position position,
                        @NotNull @Size(max=20) List<@Valid @NotNull PhotoInput> photos) {}
    record FileInput(@NotNull @Min(1) @Max(1) Integer version,
                     @NotBlank @Pattern(regexp="[A-Za-z0-9_-]{1,100}") String sourceId,
                     @NotBlank @Size(max=160) String title, @NotBlank @Size(max=100) String code,
                     @NotBlank @Size(max=160) String zone, LocalDate plannedDate,
                     @NotEmpty @Size(max=100) List<@Valid @NotNull ControlInput> controls) {}
    record Photo(UUID id, List<Point> marks) {}
    record Control(String title, Answer answer, String note, Position position, List<Photo> photos) {}
    record Detail(Summary dossier, List<Control> controls) {}
    record ImportResult(UUID id, boolean created) {}

    @GetMapping("/sites")
    public List<Site> sites(@AuthenticationPrincipal Jwt jwt) {
        var p = MissionApi.principal(jwt);
        return db.query("""
            SELECT DISTINCT s.id, s.name FROM catalog_site s JOIN catalog_site_access a ON a.site_id=s.id
            WHERE
            """ + SITE_GRANT + " ORDER BY s.name, s.id",
            (r, i) -> new Site(r.getObject(1, UUID.class), r.getString(2)),
            p.id(), p.technician(), p.supervisor(), p.inspector());
    }

    @GetMapping
    public List<Summary> list(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue="0") int offset) {
        if (offset < 0) throw problem(HttpStatus.BAD_REQUEST, "invalid_offset");
        var p = MissionApi.principal(jwt);
        return db.query(SELECT + """
            FROM expo_dossier d JOIN catalog_site s ON s.id=d.site_id WHERE
            """ + VISIBLE + " ORDER BY d.imported_at DESC, d.id LIMIT 50 OFFSET ?", SUMMARY,
            p.id(), p.technician(), p.supervisor(), p.inspector(), offset);
    }

    @PostMapping(consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public ImportResult upload(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID site,
                               @RequestPart("dossier") MultipartFile file) throws IOException {
        var p = MissionApi.principal(jwt);
        if (db.queryForList("SELECT a.site_role FROM catalog_site_access a WHERE a.site_id=? AND "
                + SITE_GRANT + " FOR SHARE", String.class, site, p.id(), p.technician(), p.supervisor(), p.inspector()).isEmpty()) {
            throw problem(HttpStatus.FORBIDDEN, "site_access_required");
        }
        if (file.isEmpty() || file.getSize() > MAX_FILE_BYTES)
            throw problem(HttpStatus.PAYLOAD_TOO_LARGE, "dossier_size");
        var bytes = file.getBytes();
        FileInput input;
        try {
            input = json.readValue(bytes, FileInput.class);
        } catch (JacksonException exception) {
            throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "invalid_expo_dossier");
        }
        if (input == null || !validator.validate(input).isEmpty() ||
                (input.plannedDate() != null && (input.plannedDate().getYear() < 1 || input.plannedDate().getYear() > 9999)))
            throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "invalid_expo_dossier");
        var digest = InspectionApi.digest(bytes);
        var id = UUID.randomUUID();
        int inserted = db.update("""
            INSERT INTO expo_dossier(id,site_id,imported_by,source_id,content_digest,title,code,zone,planned_date,controls)
            VALUES (?,?,?,?,?,?,?,?,?,'[]'::jsonb)
            ON CONFLICT (site_id,imported_by,source_id) DO NOTHING
            """, id, site, p.id(), input.sourceId(), digest, input.title(), input.code(), input.zone(), input.plannedDate());
        if (inserted == 0) {
            return db.queryForObject("""
                SELECT id,content_digest FROM expo_dossier WHERE site_id=? AND imported_by=? AND source_id=?
                """, (r, i) -> {
                    if (!digest.equals(r.getString("content_digest")))
                        throw problem(HttpStatus.CONFLICT, "expo_dossier_already_imported");
                    return new ImportResult(r.getObject("id", UUID.class), false);
                }, site, p.id(), input.sourceId());
        }
        List<Control> controls = new ArrayList<>();
        for (var control : input.controls()) {
            if (control.answer() == Answer.Défaut && (control.note().isBlank() || control.photos().isEmpty()))
                throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "defect_evidence_required");
            List<Photo> photos = new ArrayList<>();
            for (var photo : control.photos()) {
                byte[] content;
                try {
                    content = Base64.getDecoder().decode(photo.base64());
                } catch (IllegalArgumentException exception) {
                    throw problem(HttpStatus.UNPROCESSABLE_ENTITY, "invalid_photo_encoding");
                }
                var photoId = UUID.randomUUID();
                db.update("INSERT INTO expo_dossier_photo(id,dossier_id,content_type,content) VALUES (?,?,?,?)",
                    photoId, id, InspectionApi.imageType(content), content);
                photos.add(new Photo(photoId, photo.marks()));
            }
            controls.add(new Control(control.title(), control.answer(), control.note(), control.position(), photos));
        }
        db.update("UPDATE expo_dossier SET controls=CAST(? AS jsonb) WHERE id=?", json.writeValueAsString(controls), id);
        return new ImportResult(id, true);
    }

    @GetMapping("/{id}")
    public Detail detail(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        var p = MissionApi.principal(jwt);
        var found = db.query(SELECT + """
            , d.controls::text FROM expo_dossier d JOIN catalog_site s ON s.id=d.site_id
            WHERE d.id=? AND
            """ + VISIBLE, (r, i) -> new Detail(SUMMARY.mapRow(r, i),
            json.readValue(r.getString("controls"), new TypeReference<List<Control>>() {})),
            id, p.id(), p.technician(), p.supervisor(), p.inspector());
        return required(found);
    }

    @GetMapping("/{id}/photos/{photoId}")
    public ResponseEntity<byte[]> photo(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID photoId) {
        var p = MissionApi.principal(jwt);
        return required(db.query("""
            SELECT f.content_type,f.content FROM expo_dossier_photo f JOIN expo_dossier d ON d.id=f.dossier_id
            WHERE d.id=? AND f.id=? AND
            """ + VISIBLE, (r, i) -> ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(r.getString(1))).body(r.getBytes(2)),
            id, photoId, p.id(), p.technician(), p.supervisor(), p.inspector()));
    }

    private static <T> T required(List<T> found) {
        if (found.isEmpty()) throw problem(HttpStatus.NOT_FOUND, "expo_dossier_not_found");
        return found.getFirst();
    }
}
