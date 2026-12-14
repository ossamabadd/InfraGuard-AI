package ma.infraguard.audit;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;
import javax.imageio.ImageIO;

import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties = {
    "infraguard.storage.minio.enabled=true",
    "infraguard.storage.minio.delay-ms=120000"
})
@EnabledIfEnvironmentVariable(named="INFRAGUARD_RUN_DB_TESTS",matches="true")
@EnabledIfEnvironmentVariable(named="INFRAGUARD_TEST_MINIO_URL",matches="http://127[.]0[.]0[.]1:[0-9]+")
class MinioArchiveIT {
    private static final String BUCKET="infraguard-fixture-"+UUID.randomUUID();
    @Autowired JdbcTemplate jdbc;
    @Autowired EvidenceArchive archive;
    @Autowired EvidenceStore store;

    @DynamicPropertySource
    static void settings(DynamicPropertyRegistry r) {
        r.add("infraguard.storage.minio.endpoint",()->System.getenv("INFRAGUARD_TEST_MINIO_URL"));
        r.add("infraguard.storage.minio.bucket",()->BUCKET);
        r.add("infraguard.storage.minio.access-key",()->System.getenv("INFRAGUARD_TEST_MINIO_ACCESS"));
        r.add("infraguard.storage.minio.secret-key",()->System.getenv("INFRAGUARD_TEST_MINIO_SECRET"));
    }

    @Test
    void archivesBothKindsPrivatelyAndRetriesWithoutLosingStaging() throws Exception {
        String url=System.getenv("INFRAGUARD_TEST_MINIO_URL");
        UUID owner=UUID.randomUUID(), photo=UUID.randomUUID(), proof=UUID.randomUUID();
        UUID site=UUID.randomUUID(), zone=UUID.randomUUID(), equipment=UUID.randomUUID();
        UUID checklist=UUID.randomUUID(), inspector=UUID.randomUUID(), anomaly=UUID.randomUUID(), work=UUID.randomUUID();
        var output=new ByteArrayOutputStream();
        assertTrue(ImageIO.write(new BufferedImage(5,4,BufferedImage.TYPE_INT_RGB),"png",output));
        byte[] bytes=output.toByteArray();
        String sha=InspectionApi.digest(bytes);
        jdbc.update("insert into catalog_site values (?,?,?)",site,"Fixture test site","Test region");
        jdbc.update("insert into catalog_zone values (?,?,?)",zone,site,"Fixture zone");
        jdbc.update("""
            insert into catalog_equipment(id,site_id,zone_id,code,name,equipment_type)
            values (?,?,?,?,?,?)
            """,equipment,site,zone,"DEMO","Fixture","Test");
        jdbc.update("insert into catalog_checklist values (?,?)",checklist,"Fixture checks");
        jdbc.update("insert into catalog_checklist_version(checklist_id,version) values (?,1)",checklist);
        jdbc.update("insert into audit_mission(id,inspector_id,status) values (?,?,'APPROVED')",owner,inspector);
        jdbc.update("""
            insert into audit_mission_plan(mission_id,site_id,equipment_id,checklist_id,checklist_version,due_at,created_by)
            values (?,?,?,?,1,now(),?)
            """,owner,site,equipment,checklist,inspector);
        jdbc.update("insert into audit_observation(mission_id,item_code,answer,note) values (?,'TEST','FAIL','Fixture')",owner);
        jdbc.update("insert into audit_approved_snapshot values (?,0,now(),?,'{}'::jsonb)",owner,inspector);
        jdbc.update("""
            insert into audit_anomaly(id,mission_id,item_code,severity,description,created_by)
            values (?,?,'TEST','LOW','Fixture',?)
            """,anomaly,owner,inspector);
        jdbc.update("""
            insert into audit_work_order(id,anomaly_id,technician_id,instruction,priority,created_by)
            values (?,?,?,'Fixture','LOW',?)
            """,work,anomaly,inspector,inspector);
        jdbc.update("""
            insert into audit_photo(mission_id,id,item_code,media_type,sha256,content,marks)
            values (?,?,'TEST','image/png',?,?,'[]'::jsonb)
            """,owner,photo,sha,bytes);
        jdbc.update("""
            insert into audit_work_evidence(work_id,id,media_type,sha256,content)
            values (?,?,'image/png',?,?)
            """,work,proof,sha,bytes);

        var inspection=EvidenceStore.Kind.INSPECTION;
        var intervention=EvidenceStore.Kind.WORK;
        // A unique test bucket does not yet exist. The application adapter never creates the bucket.
        assertEquals(EvidenceArchive.Result.RETRY,archive.archiveOne(inspection));
        assertArrayEquals(bytes,jdbc.queryForObject("select content from audit_photo where id=?",byte[].class,photo));

        var admin=MinioClient.builder().endpoint(url).region("us-east-1")
            .credentials(System.getenv("INFRAGUARD_TEST_MINIO_ACCESS"),System.getenv("INFRAGUARD_TEST_MINIO_SECRET")).build();
        admin.setTimeout(3000,6000,6000);
        admin.makeBucket(MakeBucketArgs.builder().bucket(BUCKET).build());
        jdbc.update("update audit_photo set storage_attempted_at=null where id=?",photo);
        assertEquals(EvidenceArchive.Result.STORED,archive.archiveOne(inspection));
        assertEquals(EvidenceArchive.Result.STORED,archive.archiveOne(intervention));
        assertPrivate(url,inspection,owner,photo,bytes,sha);
        assertPrivate(url,intervention,work,proof,bytes,sha);
        assertEquals(EvidenceArchive.Result.EMPTY,archive.archiveOne(inspection));
    }

    private void assertPrivate(String url,EvidenceStore.Kind kind,UUID owner,UUID asset,byte[] bytes,String sha)
            throws Exception {
        assertNull(jdbc.queryForObject("select content from "+kind.table+" where id=?",byte[].class,asset));
        String key=jdbc.queryForObject("select object_key from "+kind.table+" where id=?",String.class,asset);
        assertEquals(kind.key(owner,asset,sha),key);
        assertArrayEquals(bytes,store.read(null,key,sha));
        var response=HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create(url+"/"+BUCKET+"/"+key))
            .timeout(Duration.ofSeconds(8)).GET().build(),HttpResponse.BodyHandlers.discarding());
        assertEquals(403,response.statusCode());
    }
}
