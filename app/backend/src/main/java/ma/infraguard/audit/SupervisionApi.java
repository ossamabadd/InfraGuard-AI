package ma.infraguard.audit;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/supervision")
public class SupervisionApi {
    private final Feed feed;
    private final LiveAlertSocket socket;
    public SupervisionApi(Feed feed,LiveAlertSocket socket){this.feed=feed;this.socket=socket;}
    record Alert(String key,UUID missionId,UUID siteId,String siteName,String equipmentName,
                 String kind,OffsetDateTime occurredAt) {}
    record Ticket(String ticket) {}

    private UUID supervisor(Jwt jwt){
        var principal=MissionApi.principal(jwt);
        if(!principal.supervisor())throw MissionApi.problem(HttpStatus.FORBIDDEN,"supervisor_required");
        return principal.id();
    }

    @GetMapping("/alerts")
    public ResponseEntity<List<Alert>> alerts(@AuthenticationPrincipal Jwt jwt){
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(feed.read(supervisor(jwt)));
    }

    @PostMapping("/alerts/ticket")
    public ResponseEntity<Ticket> ticket(@AuthenticationPrincipal Jwt jwt){
        UUID subject=supervisor(jwt);
        Instant expiry=jwt.getExpiresAt();
        if(expiry==null||!expiry.isAfter(Instant.now()))
            throw MissionApi.problem(HttpStatus.UNAUTHORIZED,"token_required");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Ticket(socket.issue(subject,expiry)));
    }

    @Component
    public static class Feed {
        private final JdbcTemplate db;
        public Feed(JdbcTemplate db){this.db=db;}
        List<Alert> read(UUID supervisor){
            return db.query("""
                with scoped as (
                    select p.mission_id,p.site_id,s.name site_name,e.name equipment_name,p.due_at,m.status
                    from audit_mission_plan p join audit_mission m on m.id=p.mission_id
                    join catalog_site s on s.id=p.site_id join catalog_equipment e on e.id=p.equipment_id
                    join catalog_site_access a on a.site_id=p.site_id and a.site_role='SUPERVISOR' and a.principal_id=?
                ), alerts as (
                    select 'review:'||p.mission_id as alert_key, p.*, 'INSPECTION_REVIEW' kind, d.decided_at happened
                    from scoped p join lateral (
                        select decided_at from audit_decision d where d.mission_id=p.mission_id and d.action='SUBMIT'
                        order by d.revision desc limit 1
                    ) d on true where p.status='PENDING_REVIEW'
                    union all
                    select 'late:'||p.mission_id,p.*,'MISSION_OVERDUE',p.due_at
                    from scoped p where p.status in ('ASSIGNED','IN_PROGRESS','CORRECTION_REQUIRED') and p.due_at<now()
                    union all
                    select 'work:'||w.id,p.*,'WORK_REVIEW',v.created_at
                    from scoped p join audit_anomaly n on n.mission_id=p.mission_id
                    join audit_work_order w on w.anomaly_id=n.id
                    join lateral (
                        select created_at from audit_work_event v where v.work_id=w.id and v.status='READY_FOR_REVIEW'
                        order by v.revision desc limit 1
                    ) v on true where w.status='READY_FOR_REVIEW'
                    union all
                    select 'anomaly:'||n.id,p.*,'ANOMALY_REVIEW',n.created_at
                    from scoped p join audit_anomaly n on n.mission_id=p.mission_id
                    where n.status='PENDING'
                    union all
                    select 'critical:'||n.id,p.*,'HIGH_ANOMALY',n.created_at
                    from scoped p join audit_anomaly n on n.mission_id=p.mission_id
                    where n.status='VALIDATED' and n.severity in ('CRITICAL','HIGH')
                      and (not exists(select 1 from audit_work_order w where w.anomaly_id=n.id)
                           or exists(select 1 from audit_work_order w where w.anomaly_id=n.id and w.status<>'CLOSED'))
                )
                select alert_key,mission_id,site_id,site_name,equipment_name,kind,happened
                from alerts order by happened desc,alert_key limit 100
                """,(r,i)->new Alert(r.getString(1),r.getObject(2,UUID.class),r.getObject(3,UUID.class),
                    r.getString(4),r.getString(5),r.getString(6),r.getObject(7,OffsetDateTime.class)),supervisor);
        }
    }
}
