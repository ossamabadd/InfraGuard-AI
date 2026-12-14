package ma.infraguard.audit;

import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import static ma.infraguard.audit.MissionApi.problem;

@RestController
@RequestMapping("/api/v1")
public class CatalogAdminApi {
    private final JdbcTemplate db;
    public CatalogAdminApi(JdbcTemplate db) { this.db=db; }

    record Site(UUID id,String name,String region) {}
    record SiteInput(@NotBlank @Size(max=140) String name,@NotBlank @Size(max=140) String region) {}
    record Zone(UUID id,String name) {}
    record ZoneInput(@NotBlank @Size(max=140) String name) {}
    record Equipment(UUID id,UUID zoneId,UUID parentId,String code,String name,String type,Double latitude,Double longitude) {}
    record EquipmentInput(@NotNull UUID zoneId,UUID parentId,@NotBlank @Size(max=64) String code,
        @NotBlank @Size(max=160) String name,@NotBlank @Size(max=80) String type,Double latitude,Double longitude) {}
    enum SiteRole { SUPERVISOR, INSPECTOR, TECHNICIAN }
    record Access(UUID subject,String role,String displayName) {}
    record AccessInput(@Size(max=120) String displayName) {}
    record SiteDetail(List<Zone> zones,List<Equipment> equipment) {}
    record Permissions(List<Access> access) {}
    record Checklist(UUID id,String name,int version) {}
    record Item(@NotBlank @Size(max=64) String code,@NotBlank @Size(max=300) String label,
        @NotNull Boolean required,@NotNull Boolean photoRequired) {}
    record ChecklistInput(@NotBlank @Size(max=160) String name,@NotEmpty @Size(max=200) List<@Valid @NotNull Item> items) {}
    record RevisionInput(@Positive int baseVersion,@NotEmpty @Size(max=200) List<@Valid @NotNull Item> items) {}

    @GetMapping("/catalog/sites")
    public List<Site> sites(@AuthenticationPrincipal Jwt jwt) {
        return sitesFor(subject(jwt),"SUPERVISOR");
    }

    @GetMapping("/admin/catalog/sites")
    public List<Site> administeredSites(@AuthenticationPrincipal Jwt jwt) {
        return sitesFor(subject(jwt),"ADMIN");
    }

    private List<Site> sitesFor(UUID principal,String role) {
        return db.query("""
            select s.id,s.name,s.region from catalog_site s join catalog_site_access a on a.site_id=s.id
            where a.principal_id=? and a.site_role=? order by s.name,s.id
            """,(r,i)->new Site(r.getObject(1,UUID.class),r.getString(2),r.getString(3)),principal,role);
    }

    @PostMapping("/catalog/sites") @ResponseStatus(HttpStatus.CREATED) @Transactional
    public Site createSite(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody SiteInput input) {
        var site=new Site(UUID.randomUUID(),input.name().strip(),input.region().strip());
        db.update("insert into catalog_site(id,name,region) values (?,?,?)",site.id(),site.name(),site.region());
        db.update("insert into catalog_site_access(site_id,principal_id,site_role) values (?,?,'SUPERVISOR')",site.id(),subject(jwt));
        return site;
    }

    @GetMapping("/catalog/sites/{site}") @Transactional(readOnly=true)
    public SiteDetail detail(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID site) {
        requireSite(jwt,site,"SUPERVISOR");
        return new SiteDetail(
            db.query("select id,name from catalog_zone where site_id=? order by name,id",
                (r,i)->new Zone(r.getObject(1,UUID.class),r.getString(2)),site),
            db.query("""
                select id,zone_id,parent_id,code,name,equipment_type,latitude,longitude
                from catalog_equipment where site_id=? order by code,id
                """,(r,i)->new Equipment(r.getObject(1,UUID.class),r.getObject(2,UUID.class),
                    r.getObject(3,UUID.class),r.getString(4),r.getString(5),r.getString(6),
                    r.getObject(7,Double.class),r.getObject(8,Double.class)),site));
    }

    @GetMapping("/admin/catalog/sites/{site}") @Transactional(readOnly=true)
    public Permissions permissions(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID site) {
        requireSite(jwt,site,"ADMIN");
        return new Permissions(db.query("""
                select principal_id,site_role,display_name from catalog_site_access
                where site_id=? and site_role<>'ADMIN' order by site_role,display_name,principal_id
                """,(r,i)->new Access(r.getObject(1,UUID.class),r.getString(2),r.getString(3)),site));
    }

    @PostMapping("/catalog/sites/{site}/zones") @ResponseStatus(HttpStatus.CREATED) @Transactional
    public Zone createZone(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID site,@Valid @RequestBody ZoneInput input) {
        requireSite(jwt,site,"SUPERVISOR");
        var zone=new Zone(UUID.randomUUID(),input.name().strip());
        if(db.update("insert into catalog_zone(id,site_id,name) values (?,?,?) on conflict(site_id,name) do nothing",
            zone.id(),site,zone.name())==0) throw problem(HttpStatus.CONFLICT,"zone_name_in_use");
        return zone;
    }

    @PostMapping("/catalog/sites/{site}/equipment") @ResponseStatus(HttpStatus.CREATED) @Transactional
    public Equipment createEquipment(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID site,
                                          @Valid @RequestBody EquipmentInput input) {
        requireSite(jwt,site,"SUPERVISOR");
        if ((input.latitude()==null)!=(input.longitude()==null)
            || (input.latitude()!=null && (!Double.isFinite(input.latitude()) || Math.abs(input.latitude())>90
                 || !Double.isFinite(input.longitude()) || Math.abs(input.longitude())>180)))
            throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"invalid_coordinates");
        if (!exists("select exists(select 1 from catalog_zone where id=? and site_id=?)",input.zoneId(),site)
            || (input.parentId()!=null && !exists(
                "select exists(select 1 from catalog_equipment where id=? and site_id=? and zone_id=?)",
                input.parentId(),site,input.zoneId()))) throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"invalid_equipment_references");
        var item=new Equipment(UUID.randomUUID(),input.zoneId(),input.parentId(),input.code().strip(),
            input.name().strip(),input.type().strip(),input.latitude(),input.longitude());
        if(db.update("""
            insert into catalog_equipment(id,site_id,zone_id,parent_id,code,name,equipment_type,latitude,longitude)
            values (?,?,?,?,?,?,?,?,?) on conflict(site_id,code) do nothing
            """,item.id(),site,item.zoneId(),item.parentId(),item.code(),item.name(),item.type(),item.latitude(),item.longitude())==0)
            throw problem(HttpStatus.CONFLICT,"equipment_code_in_use");
        return item;
    }

    @PutMapping("/admin/catalog/sites/{site}/access/{principal}/{role}") @ResponseStatus(HttpStatus.NO_CONTENT) @Transactional
    public void grant(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID site,@PathVariable UUID principal,@PathVariable SiteRole role,
                      @Valid @RequestBody(required=false) AccessInput input) {
        requireSite(jwt,site,"ADMIN");
        String name=input==null||input.displayName()==null||input.displayName().isBlank()?null:input.displayName().strip();
        db.update("""
            insert into catalog_site_access(site_id,principal_id,site_role,display_name) values (?,?,?,?)
            on conflict(site_id,principal_id,site_role) do update
                set display_name=coalesce(excluded.display_name,catalog_site_access.display_name)
            """,site,principal,role.name(),name);
    }
    @DeleteMapping("/admin/catalog/sites/{site}/access/{principal}/{role}") @ResponseStatus(HttpStatus.NO_CONTENT) @Transactional
    public void revoke(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID site,@PathVariable UUID principal,@PathVariable SiteRole role) {
        requireSite(jwt,site,"ADMIN");
        db.update("delete from catalog_site_access where site_id=? and principal_id=? and site_role=?",site,principal,role.name());
    }

    @GetMapping("/catalog/checklists")
    public List<Checklist> checklists() {
        return db.query("""
            select c.id,c.name,max(v.version) from catalog_checklist c join catalog_checklist_version v on v.checklist_id=c.id
            group by c.id,c.name order by c.name,c.id
            """,(r,i)->new Checklist(r.getObject(1,UUID.class),r.getString(2),r.getInt(3)));
    }

    @GetMapping("/catalog/checklists/{id}/versions/{version}")
    public List<Item> checklistVersion(@PathVariable UUID id,@PathVariable int version) {
        var items=db.query("""
            select code,label,required,photo_required from catalog_checklist_item
            where checklist_id=? and version=? order by display_order
            """,(r,i)->new Item(r.getString(1),r.getString(2),r.getBoolean(3),r.getBoolean(4)),id,version);
        if(items.isEmpty()) throw problem(HttpStatus.NOT_FOUND,"checklist_version_not_found");
        return items;
    }

    @PostMapping("/catalog/checklists") @ResponseStatus(HttpStatus.CREATED) @Transactional
    public Checklist createChecklist(@Valid @RequestBody ChecklistInput input) {
        UUID id=UUID.randomUUID();
        String name=input.name().strip();
        db.update("insert into catalog_checklist(id,name) values (?,?)",id,name);
        publish(id,1,input.items());
        return new Checklist(id,name,1);
    }

    @PostMapping("/catalog/checklists/{id}/versions") @ResponseStatus(HttpStatus.CREATED) @Transactional
    public Checklist publishRevision(@PathVariable UUID id,@Valid @RequestBody RevisionInput input) {
        var names=db.queryForList("select name from catalog_checklist where id=? for update",String.class,id);
        if(names.isEmpty()) throw problem(HttpStatus.NOT_FOUND,"checklist_not_found");
        int next=db.queryForObject(
            "select coalesce(max(version),0)+1 from catalog_checklist_version where checklist_id=?",Integer.class,id);
        if(next-1!=input.baseVersion()) throw problem(HttpStatus.CONFLICT,"checklist_revision_conflict");
        publish(id,next,input.items());
        return new Checklist(id,names.getFirst(),next);
    }
    private void publish(UUID id,int version,List<Item> items) {
        var codes=new HashSet<String>();
        for(var item:items) if(!codes.add(item.code().strip())) throw problem(HttpStatus.UNPROCESSABLE_ENTITY,"duplicate_checklist_code");
        db.update("insert into catalog_checklist_version(checklist_id,version) values (?,?)",id,version);
        for(int n=0;n<items.size();n++) {
            var item=items.get(n);
            db.update("""
                insert into catalog_checklist_item(checklist_id,version,code,label,required,photo_required,display_order)
                values (?,?,?,?,?,?,?)
                """,id,version,item.code().strip(),item.label().strip(),item.required(),item.photoRequired(),n);
        }
    }

    private UUID subject(Jwt jwt) { return MissionApi.principal(jwt).id(); }
    private void requireSite(Jwt jwt,UUID site,String role) {
        if(!exists("select exists(select 1 from catalog_site_access where site_id=? and principal_id=? and site_role=?)",
            site,subject(jwt),role)) throw problem(HttpStatus.NOT_FOUND,"site_not_found");
    }
    private boolean exists(String sql,Object... args) { return Boolean.TRUE.equals(db.queryForObject(sql,Boolean.class,args)); }
}
