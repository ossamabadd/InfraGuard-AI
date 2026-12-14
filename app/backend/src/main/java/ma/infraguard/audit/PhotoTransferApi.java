package ma.infraguard.audit;

import java.io.ByteArrayOutputStream;
import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;
import ma.infraguard.audit.InspectionApi.Point;

import static ma.infraguard.audit.MissionApi.problem;

@RestController
@RequestMapping("/api/v1/missions/{missionId}/inspection/photo-transfers/{photoId}")
public class PhotoTransferApi {
    private static final int MAX_PART=196_608;
    private static final int MAX_PHOTO=2*1024*1024;
    private final JdbcTemplate db;
    private final InspectionApi inspection;
    private final ObjectMapper mapper;
    public PhotoTransferApi(JdbcTemplate db,InspectionApi inspection,ObjectMapper mapper) {
        this.db=db;this.inspection=inspection;this.mapper=mapper;
    }
    record Begin(@NotNull UUID operationId,@NotNull @PositiveOrZero Long baseRevision,
            @NotBlank @Size(max=64) String code,@Min(1) @Max(16) int partCount,
            @NotNull @Size(max=100) List<@NotNull @Valid Point> marks,
            @NotNull @Pattern(regexp="[0-9a-f]{64}") String expectedDigest) {}
    record Part(@NotBlank @Size(max=262144) String base64) {}
    record Progress(List<Integer> received,Long completedRevision) {}
    private record Transfer(UUID operationId,long baseRevision,String code,int partCount,String marks,String expectedDigest,Long completedRevision) {}

    @PutMapping
    @Transactional
    public Progress begin(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID missionId,@PathVariable UUID photoId,
                          @Valid @RequestBody Begin input) {
        var mission=inspection.lockForInspector(jwt,missionId);
        String marks=mapper.writeValueAsString(input.marks());
        Transfer existing=find(missionId,photoId);
        if(existing!=null){
            if(!existing.operationId.equals(input.operationId())||existing.baseRevision!=input.baseRevision()
                    ||!existing.code.equals(input.code())||existing.partCount!=input.partCount()||!existing.expectedDigest.equals(input.expectedDigest())
                    ||!mapper.readTree(existing.marks).equals(mapper.readTree(marks)))
                throw problem(HttpStatus.CONFLICT,"photo_transfer_conflict");
            if(existing.completedRevision==null)inspection.writable(mission,existing.baseRevision);
            return progress(missionId,photoId,existing.completedRevision);
        }
        inspection.writable(mission,input.baseRevision());
        inspection.requireItem(mission,input.code());
        db.update("delete from audit_upload where mission_id=? and completed_revision is null and base_revision<>?",missionId,mission.revision());
        Long active=db.queryForObject("select count(*) from audit_upload where mission_id=? and completed_revision is null",Long.class,missionId);
        if(active!=null&&active>=10)throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"active_photo_transfer_limit");
        int inserted=db.update("""
            insert into audit_upload (mission_id,photo_id,item_code,operation_id,base_revision,part_count,marks,expected_digest)
            values (?,?,?,?,?,?,cast(? as jsonb),?) on conflict do nothing
            """,missionId,photoId,input.code(),input.operationId(),input.baseRevision(),input.partCount(),marks,input.expectedDigest());
        if(inserted!=1)throw problem(HttpStatus.CONFLICT,"photo_transfer_conflict");
        return new Progress(List.of(),null);
    }

    @PutMapping("/parts/{partNo}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void part(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID missionId,@PathVariable UUID photoId,
                     @PathVariable int partNo,@Valid @RequestBody Part input) {
        var mission=inspection.lockForInspector(jwt,missionId);
        Transfer transfer=require(missionId,photoId);
        if(partNo<0||partNo>=transfer.partCount)throw problem(HttpStatus.BAD_REQUEST,"invalid_part_number");
        if(transfer.completedRevision!=null)return;
        inspection.writable(mission,transfer.baseRevision);
        byte[] bytes;
        try{bytes=Base64.getDecoder().decode(input.base64());}
        catch(IllegalArgumentException e){throw problem(HttpStatus.BAD_REQUEST,"invalid_photo_encoding");}
        if(bytes.length==0||bytes.length>MAX_PART||(partNo<transfer.partCount-1&&bytes.length!=MAX_PART))throw problem(HttpStatus.PAYLOAD_TOO_LARGE,"invalid_part_size");
        byte[] prior=db.query("""
            select content from audit_upload_part where mission_id=? and photo_id=? and part_no=?
            """,(r,row)->r.getBytes(1),missionId,photoId,partNo).stream().findFirst().orElse(null);
        if(prior!=null){
            if(!Arrays.equals(prior,bytes))throw problem(HttpStatus.CONFLICT,"photo_part_conflict");
            return;
        }
        db.update("insert into audit_upload_part values (?,?,?,?)",missionId,photoId,partNo,bytes);
    }

    @PostMapping("/complete")
    @Transactional
    public InspectionApi.Version complete(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID missionId,
                                          @PathVariable UUID photoId) {
        var mission=inspection.lockForInspector(jwt,missionId);
        Transfer transfer=require(missionId,photoId);
        if(transfer.completedRevision!=null)return new InspectionApi.Version(transfer.completedRevision);
        inspection.writable(mission,transfer.baseRevision);
        List<byte[]> parts=db.query("""
            select content from audit_upload_part where mission_id=? and photo_id=? order by part_no
            """,(r,row)->r.getBytes(1),missionId,photoId);
        if(parts.size()!=transfer.partCount)throw problem(HttpStatus.CONFLICT,"photo_parts_missing");
        var bytes=new ByteArrayOutputStream();
        for(byte[] part:parts){
            if(bytes.size()+part.length>MAX_PHOTO)throw problem(HttpStatus.PAYLOAD_TOO_LARGE,"invalid_photo_size");
            bytes.writeBytes(part);
        }
        byte[] joined=bytes.toByteArray();
        String digest=InspectionApi.digest(Base64.getEncoder().encode(joined));
        if(!digest.equals(transfer.expectedDigest))throw problem(HttpStatus.CONFLICT,"photo_digest_mismatch");
        var type=mapper.getTypeFactory().constructCollectionType(List.class,InspectionApi.Point.class);
        List<InspectionApi.Point> marks=mapper.readValue(transfer.marks,type);
        var version=inspection.savePhoto(mission,transfer.code,photoId,
            new InspectionApi.PhotoInput(transfer.operationId,transfer.baseRevision,marks),joined);
        db.update("update audit_upload set completed_revision=? where mission_id=? and photo_id=?",
            version.revision(),missionId,photoId);
        db.update("delete from audit_upload_part where mission_id=? and photo_id=?",missionId,photoId);
        return version;
    }

    private Progress progress(UUID mission,UUID photo,Long completed){
        return new Progress(completed==null?db.query("""
            select part_no from audit_upload_part where mission_id=? and photo_id=? order by part_no
            """,(r,row)->r.getInt(1),mission,photo):List.of(),completed);
    }
    private Transfer require(UUID mission,UUID photo){
        Transfer transfer=find(mission,photo);
        if(transfer==null)throw problem(HttpStatus.NOT_FOUND,"photo_transfer_not_found");
        return transfer;
    }
    private Transfer find(UUID mission,UUID photo){
        return db.query("""
            select operation_id,base_revision,item_code,part_count,marks::text,expected_digest,completed_revision
            from audit_upload where mission_id=? and photo_id=?
            """,(r,row)->new Transfer(r.getObject(1,UUID.class),r.getLong(2),r.getString(3),r.getInt(4),
            r.getString(5),r.getString(6),r.getObject(7,Long.class)),mission,photo).stream().findFirst().orElse(null);
    }
}
