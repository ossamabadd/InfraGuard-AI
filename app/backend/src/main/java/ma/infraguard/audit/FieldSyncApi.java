package ma.infraguard.audit;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import static ma.infraguard.audit.MissionApi.problem;

@RestController
@RequestMapping("/api/v1/field-sync")
public class FieldSyncApi {
    private static final int PAGE = 50;
    private final NamedParameterJdbcTemplate db;
    public FieldSyncApi(NamedParameterJdbcTemplate db) { this.db=db; }

    record Pull(@Size(max=20) String after, @Size(max=64) String scope,
                @NotNull @Size(max=256) List<@NotNull UUID> knownIds) {}
    record Change(UUID id, String siteName, String equipmentName, String status, long revision,
                  int checklistVersion, OffsetDateTime dueAt, UUID roundId, String roundName,
                  Integer stopNumber, String equipmentCode) {}
    record Batch(List<Change> missions, List<UUID> unavailable, String cursor,
                 String scope, boolean reset, boolean hasMore) {}
    private record Row(long seq, Change change) {}

    @PostMapping
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public ResponseEntity<Batch> pull(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Pull request) {
        var principal=MissionApi.principal(jwt);
        if(!principal.inspector()) throw problem(HttpStatus.FORBIDDEN,"inspector_required");
        long requested=cursor(request.after());
        var params=new HashMap<String,Object>();
        params.put("inspector",principal.id());
        params.put("technician",principal.technician());
        params.put("supervisor",principal.supervisor());
        List<UUID> sites=db.query("""
            select distinct site_id from catalog_site_access
            where principal_id=:inspector and (site_role='INSPECTOR' or
                (:technician and site_role='TECHNICIAN') or (:supervisor and site_role='SUPERVISOR')) order by site_id
            """,params,(r,row)->r.getObject(1,UUID.class));
        String scope=digest("rounds:"+principal.id()+":"+sites);
        boolean reset=!scope.equals(request.scope());
        if(sites.isEmpty())return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(
            new Batch(List.of(),request.knownIds().stream().distinct().toList(),"0",scope,reset,false));
        params.put("sites",sites);
        long after=reset?0:requested;
        params.put("after",after);
        params.put("cap",PAGE+1);
        List<Row> rows=db.query("""
            select p.sync_seq,m.id,s.name,e.name,m.status,m.revision,p.checklist_version,p.due_at,
                   p.round_id,t.description,p.stop_number,e.code
            from audit_mission_plan p join audit_mission m on m.id=p.mission_id
            join catalog_site s on s.id=p.site_id join catalog_equipment e on e.id=p.equipment_id
            left join audit_round t on t.id=p.round_id
            where m.inspector_id=:inspector and p.site_id in (:sites) and p.sync_seq>:after order by p.sync_seq limit :cap
            """,params,(r,row)->new Row(r.getLong(1),new Change(r.getObject(2,UUID.class),r.getString(3),
                  r.getString(4),r.getString(5),r.getLong(6),r.getInt(7),r.getObject(8,OffsetDateTime.class),
                  r.getObject(9,UUID.class),r.getString(10),r.getObject(11,Integer.class),r.getString(12))));
        List<UUID> unavailable=List.of();
        if(!request.knownIds().isEmpty()) {
            params.put("known",request.knownIds());
            var available=new HashSet<>(db.query("""
                select m.id from audit_mission m join audit_mission_plan p on p.mission_id=m.id
                where m.inspector_id=:inspector and p.site_id in (:sites) and m.id in (:known)
                """,params,(r,row)->r.getObject(1,UUID.class)));
            unavailable=request.knownIds().stream().distinct().filter(id->!available.contains(id)).toList();
        }
        List<Row> page=rows.size()>PAGE?rows.subList(0,PAGE):rows;
        long next=page.isEmpty()?after:page.getLast().seq();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Batch(page.stream().map(Row::change).toList(),
                unavailable,Long.toString(next),scope,reset,rows.size()>PAGE));
    }

    private static long cursor(String raw) {
        if(raw==null||raw.isEmpty())return 0;
        if(!raw.matches("[0-9]{1,19}")) throw problem(HttpStatus.BAD_REQUEST,"invalid_cursor");
        try {return Long.parseLong(raw);}
        catch(NumberFormatException e){throw problem(HttpStatus.BAD_REQUEST,"invalid_cursor");}
    }
    private static String digest(String input) {
        try {return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8)));}
        catch(NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }
}
