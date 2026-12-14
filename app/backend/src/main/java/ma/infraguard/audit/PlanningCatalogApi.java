package ma.infraguard.audit;

import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/planning")
public class PlanningCatalogApi {
    private final JdbcTemplate jdbc;

    public PlanningCatalogApi(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    record Site(UUID id, String name, String region) {}
    record Equipment(UUID id, UUID siteId, String code, String name, Double latitude, Double longitude) {}
    record Inspector(UUID id, UUID siteId, String displayName) {}
    record Checklist(UUID id, String name, int version) {}
    record Catalog(List<Site> sites, List<Equipment> equipment, List<Inspector> inspectors, List<Inspector> technicians, List<Checklist> checklists) {}

    @GetMapping
    @Transactional(readOnly = true)
    public Catalog list(@AuthenticationPrincipal Jwt token) {
        var principal = MissionApi.principal(token);
        if (!principal.supervisor()) throw MissionApi.problem(HttpStatus.FORBIDDEN, "supervisor_required");
        var user = principal.id();
        return new Catalog(
            jdbc.query("""
                select s.id,s.name,s.region from catalog_site s join catalog_site_access a on a.site_id=s.id
                where a.principal_id=? and a.site_role='SUPERVISOR' order by s.name,s.id
                """, (r,row)->new Site(r.getObject(1,UUID.class),r.getString(2),r.getString(3)), user),
            jdbc.query("""
                select e.id,e.site_id,e.code,e.name,e.latitude,e.longitude from catalog_equipment e
                join catalog_site_access a on a.site_id=e.site_id where a.principal_id=? and a.site_role='SUPERVISOR'
                order by e.name,e.id
                """, (r,row)->new Equipment(r.getObject(1,UUID.class),r.getObject(2,UUID.class),
                    r.getString(3),r.getString(4),r.getObject(5,Double.class),r.getObject(6,Double.class)), user),
            jdbc.query("""
                select i.principal_id,i.site_id,max(i.display_name) from catalog_site_access i join catalog_site_access a on a.site_id=i.site_id
                where a.principal_id=? and a.site_role='SUPERVISOR' and i.site_role in ('INSPECTOR','TECHNICIAN','SUPERVISOR')
                group by i.principal_id,i.site_id order by max(i.display_name),i.principal_id
                """, (r,row)->new Inspector(r.getObject(1,UUID.class),r.getObject(2,UUID.class),r.getString(3)), user),
            jdbc.query("""
                select i.principal_id,i.site_id,max(i.display_name) from catalog_site_access i join catalog_site_access a on a.site_id=i.site_id
                where a.principal_id=? and a.site_role='SUPERVISOR' and i.site_role in ('TECHNICIAN','SUPERVISOR')
                group by i.principal_id,i.site_id order by max(i.display_name),i.principal_id
                """, (r,row)->new Inspector(r.getObject(1,UUID.class),r.getObject(2,UUID.class),r.getString(3)), user),
            jdbc.query("""
                select c.id,c.name,v.version from catalog_checklist c join catalog_checklist_version v on v.checklist_id=c.id
                where exists(select 1 from catalog_checklist_item i where i.checklist_id=c.id and i.version=v.version)
                order by c.name,c.id,v.version desc
                """, (r,row)->new Checklist(r.getObject(1,UUID.class),r.getString(2),r.getInt(3)))
        );
    }
}
