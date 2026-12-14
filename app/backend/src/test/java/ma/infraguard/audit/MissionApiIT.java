package ma.infraguard.audit;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, classes = MissionApiIT.Tokens.class)
@EnabledIfEnvironmentVariable(named = "INFRAGUARD_RUN_DB_TESTS", matches = "true")
class MissionApiIT {
    private static final UUID ADMIN = UUID.randomUUID();
    private static final UUID OTHER_ADMIN = UUID.randomUUID();
    private static final UUID SUPERVISOR = UUID.randomUUID();
    private static final UUID INSPECTOR = UUID.randomUUID();
    private static final UUID OTHER = UUID.randomUUID();
    private static final UUID TECHNICIAN = UUID.randomUUID();
    private static final UUID UNSCOPED = UUID.randomUUID();
    @Autowired JdbcTemplate jdbc;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactionManager;
    @Autowired TestObjects objects;
    @LocalServerPort int port;
    final HttpClient client = HttpClient.newHttpClient();

    @Test
    void planReadAndStartRespectVerifiedAudienceSiteAndAssignment() throws Exception {
        UUID site = UUID.randomUUID();
        UUID zone = UUID.randomUUID();
        UUID equipment = UUID.randomUUID();
        UUID checklist = UUID.randomUUID();
        jdbc.update("insert into catalog_site values (?,?,?)", site, "Test solar site", "Test region");
        jdbc.update("insert into catalog_zone values (?,?,?)", zone, site, "Foundation zone");
        jdbc.update("""
            insert into catalog_equipment(id,site_id,zone_id,code,name,equipment_type)
            values (?,?,?,?,?,?)
            """, equipment, site, zone, "F-01", "Foundation", "Concrete");
        jdbc.update("insert into catalog_site_access values (?,?,?)", site, SUPERVISOR, "SUPERVISOR");
        jdbc.update("insert into catalog_site_access values (?,?,?)", site, INSPECTOR, "INSPECTOR");
        jdbc.update("insert into catalog_site_access values (?,?,?)", site, OTHER, "INSPECTOR");
        jdbc.update("insert into catalog_site_access values (?,?,?)", site, TECHNICIAN, "TECHNICIAN");
        jdbc.update("insert into catalog_checklist values (?,?)", checklist, "Foundation checklist");
        jdbc.update("insert into catalog_checklist_version(checklist_id,version) values (?,?)", checklist, 1);
        jdbc.update("insert into catalog_checklist_item values (?,?,?,?,?,?,?)",
            checklist, 1, "CRACK", "Check cracks", true, true, 1);

        String path = "/api/v1/missions";
        String plan = """
            {"siteId":"%s","equipmentId":"%s","inspectorId":"%s","checklistId":"%s",
              "checklistVersion":1,"dueAt":"2027-01-10T12:00:00Z"}
            """.formatted(site, equipment, INSPECTOR, checklist);
        assertEquals(401, get(path, null).statusCode());
        assertEquals(401, get(path, "wrong-audience").statusCode());
        assertEquals(403, post(path, "inspector", plan).statusCode());
        assertEquals(403, post(path, "unscoped", plan).statusCode());
        assertEquals(422, post(path, "supervisor", plan.replace(INSPECTOR.toString(), UNSCOPED.toString())).statusCode());

        var created = post(path, "supervisor", plan);
        assertEquals(201, created.statusCode(), created.body());
        UUID id = jdbc.queryForObject("select mission_id from audit_mission_plan where site_id=?", UUID.class, site);
        assertNotNull(id);
        assertTrue(get(path, "inspector").body().contains(id.toString()));
        assertFalse(get(path, "other").body().contains(id.toString()));
        assertEquals(404, get(path + "/" + id, "other").statusCode());
        assertTrue(get(path + "/" + id, "inspector").body().contains("Check cracks"));

        String transition = path + "/" + id + "/transitions";
        String start = """
            {"operationId":"%s","baseRevision":0,"action":"START"}
            """.formatted(UUID.randomUUID());
        assertEquals(403, post(transition, "supervisor", start).statusCode());
        var started = post(transition, "inspector", start);
        assertEquals(200, started.statusCode(), started.body());
        assertTrue(started.body().contains("IN_PROGRESS"));
        assertEquals(started.body(), post(transition, "inspector", start).body());
        assertEquals(409, post(transition, "inspector",
                start.replaceFirst("[0-9a-f-]{36}", UUID.randomUUID().toString())).statusCode());

        String inspection = path + "/" + id + "/inspection";
        String submit = action(2, "SUBMIT", null);
        assertEquals(409, post(inspection + "/transitions", "inspector", action(1,"SUBMIT", null)).statusCode());
        String observation = """
            {"operationId":"%s","baseRevision":1,"answer":"FAIL","note":"Visible crack",
             "position":{"latitude":32,"longitude":-6,"accuracy":4,"measuredAt":"2026-12-05T01:00:00Z"}}
            """.formatted(UUID.randomUUID());
        String control = inspection + "/observations/CRACK";
        assertEquals(404, put(control, "other", observation).statusCode());
        var saved = put(control,"inspector",observation);
        assertEquals(200,saved.statusCode(),saved.body());
        assertEquals(saved.body(),put(control,"inspector",observation).body());
        assertEquals(409,post(inspection + "/transitions","inspector",submit).statusCode());
        UUID photoId = UUID.randomUUID();
        String upload = control + "/photos/" + photoId;
        String metadata = """
            {"operationId":"%s","baseRevision":2,"marks":[{"x":0.25,"y":0.75}]}
            """.formatted(UUID.randomUUID());
        var uploaded = upload(upload,metadata);
        assertEquals(200,uploaded.statusCode(),uploaded.body());
        assertEquals(uploaded.body(),upload(upload,metadata).body());
        assertEquals(404,get(inspection + "/photos/" + photoId,"other").statusCode());
        assertEquals("image/png",get(inspection + "/photos/" + photoId,"supervisor").headers().firstValue("content-type").orElse(""));

        assertTrue(get("/api/v1/session","inspector").body().contains(INSPECTOR.toString()));
        var nativeUpload = put(control+"/photos/"+UUID.randomUUID(),"inspector","""
            {"baseRevision":3,"operationId":"%s","marks":[],
             "base64":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC2sAAAAASUVORK5CYII="}
            """.formatted(UUID.randomUUID()));
        assertEquals(200,nativeUpload.statusCode(),nativeUpload.body());


        // Lose the first upload session response, then resume from its stored part.
        var image=new java.awt.image.BufferedImage(320,320,java.awt.image.BufferedImage.TYPE_INT_RGB);
        var random=new java.util.Random(42);
        for(int y=0;y<320;y++)for(int x=0;x<320;x++)image.setRGB(x,y,random.nextInt());
        var bytes=new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(image,"png",bytes);
        String encoded=java.util.Base64.getEncoder().encodeToString(bytes.toByteArray());
        assertTrue(encoded.length()>262144 && encoded.length()<524288);
        String transfer=inspection+"/photo-transfers/"+UUID.randomUUID();
        String begin="""
            {"operationId":"%s","baseRevision":4,"code":"CRACK","partCount":2,
              "marks":[{"x":0.5,"y":0.5}],"expectedDigest":"%s"}
            """.formatted(UUID.randomUUID(),InspectionApi.digest(encoded.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        assertEquals(404,put(transfer,"other",begin).statusCode());
        assertEquals(200,put(transfer,"inspector",begin).statusCode());
        assertEquals(409,post(transfer+"/complete","inspector","{}").statusCode());
        assertEquals(204,put(transfer+"/parts/0","inspector","{\"base64\":\""+encoded.substring(0,262144)+"\"}").statusCode());
        var resumed=put(transfer,"inspector",begin);
        assertEquals(200,resumed.statusCode(),resumed.body());
        assertTrue(resumed.body().contains("\"received\":[0]"));
        assertEquals(204,put(transfer+"/parts/1","inspector","{\"base64\":\""+encoded.substring(262144)+"\"}").statusCode());
        var completed=post(transfer+"/complete","inspector","{}");
        assertEquals(200,completed.statusCode(),completed.body());
        assertEquals(completed.body(),post(transfer+"/complete","inspector","{}").body());
        assertTrue(put(transfer,"inspector",begin).body().contains("\"completedRevision\":5"));

        var submitted = post(inspection + "/transitions","inspector",action(5,"SUBMIT",null));
        assertEquals(200,submitted.statusCode(),submitted.body());
        assertTrue(submitted.body().contains("PENDING_REVIEW"));
        testAlertFeed(site,id);
        assertEquals(409,post(inspection + "/transitions","supervisor",action(6,"REQUEST_CORRECTION"," ")).statusCode());
        assertEquals(403,post(inspection + "/transitions","inspector",action(6,"APPROVE",null)).statusCode());
        var correction=post(inspection+"/transitions","supervisor",action(6,"REQUEST_CORRECTION","Measure the crack"));
        assertEquals(200,correction.statusCode(),correction.body());
        var correctionDraft=get(inspection,"inspector");
        assertTrue(correctionDraft.body().contains("Measure the crack"));
        assertTrue(correctionDraft.body().contains("Visible crack"));
        assertTrue(correctionDraft.body().contains(photoId.toString()));
        assertEquals(404,get(inspection,"other").statusCode());
        assertEquals(200,post(transition,"inspector",action(7,"START",null)).statusCode());
        assertEquals(200,post(inspection+"/transitions","inspector",action(8,"SUBMIT",null)).statusCode());
        var approved = post(inspection + "/transitions","supervisor",action(9,"APPROVE",null));
        assertEquals(200,approved.statusCode(),approved.body());
        assertTrue(approved.body().contains("APPROVED"));
        var snapshot = get(inspection + "/approved","supervisor");
        assertEquals(200,snapshot.statusCode(),snapshot.body());
        assertTrue(snapshot.body().contains("Visible crack"));
        assertTrue(snapshot.body().contains(photoId.toString()));
        assertEquals(409,put(control,"inspector",observation.replaceFirst("[0-9a-f-]{36}", UUID.randomUUID().toString())
                .replace("\"baseRevision\":1", "\"baseRevision\":7")).statusCode());


        var report = get(path + "/" + id + "/report","supervisor");
        assertEquals(200,report.statusCode(),report.body());
        assertTrue(report.body().startsWith("%PDF"));
        assertEquals(404,get(path + "/" + id + "/report","other").statusCode());
        String anomalies = path+"/"+id+"/anomalies";
        var anomaly = post(anomalies,"supervisor","""
            {"itemCode":"CRACK","severity":"HIGH","description":"Repair the crack"}
            """);
        assertEquals(201,anomaly.statusCode(),anomaly.body());
        UUID anomalyId=jdbc.queryForObject("select id from audit_anomaly where mission_id=? and source='MANUAL'",UUID.class,id);
        UUID reported=jdbc.queryForObject("select id from audit_anomaly where mission_id=? and source='CHECKLIST'",UUID.class,id);
        assertTrue(get("/api/v1/supervision/alerts","supervisor").body().contains("ANOMALY_REVIEW"));
        String repair="""
            {"technicianId":"%s","priority":"HIGH","instruction":"Repair and document","plannedFor":"2027-03-01T10:00:00Z"}
            """.formatted(TECHNICIAN);
        String decision=anomalies+"/"+anomalyId+"/review";
        String validate="{\"status\":\"VALIDATED\",\"severity\":\"HIGH\"}";
        String reject="{\"status\":\"REJECTED\",\"note\":\"Duplicate\"}";
        assertEquals(409,post(anomalies+"/"+anomalyId+"/work","supervisor",repair).statusCode());
        assertEquals(403,post(decision,"inspector",validate).statusCode());
        assertEquals(422,post(decision,"supervisor","{\"status\":\"REJECTED\"}").statusCode());
        assertEquals(204,post(anomalies+"/"+reported+"/review","supervisor",reject).statusCode());
        assertEquals(409,post(anomalies+"/"+reported+"/work","supervisor",repair).statusCode());
        assertEquals(204,post(decision,"supervisor",validate).statusCode());
        assertEquals(204,post(decision,"supervisor",validate).statusCode());
        assertEquals(409,post(decision,"supervisor",reject).statusCode());
        var assigned=post(anomalies+"/"+anomalyId+"/work","supervisor",repair);
        assertEquals(201,assigned.statusCode(),assigned.body());
        UUID workId=jdbc.queryForObject("select id from audit_work_order where anomaly_id=?",UUID.class,anomalyId);
        String work="/api/v1/work/"+workId;
        assertTrue(get("/api/v1/work","technician").body().contains(workId.toString()));
        assertTrue(get("/api/v1/work?mine=true","technician").body().contains(workId.toString()));
        assertFalse(get("/api/v1/work?mine=true","supervisor").body().contains(workId.toString()));
        assertTrue(get("/api/v1/work","supervisor").body().contains(workId.toString()));
        assertEquals(404,get(work+"/proof","other").statusCode());
        assertEquals(403,post(work+"/transitions","supervisor",workAction(0,"IN_PROGRESS",null)).statusCode());
        assertEquals(200,post(work+"/transitions","technician",workAction(0,"IN_PROGRESS",null)).statusCode());
        assertEquals(422,post(work+"/transitions","technician",workAction(1,"READY_FOR_REVIEW","Completed")).statusCode());
        UUID proof=UUID.randomUUID();
        assertEquals(204,uploadWork(work+"/proof/"+proof).statusCode());
        assertEquals(200,get(work+"/proof/"+proof,"supervisor").statusCode());
        assertEquals(200,post(work+"/transitions","technician",workAction(1,"READY_FOR_REVIEW","Completed")).statusCode());
        var closed=post(work+"/transitions","supervisor",workAction(2,"CLOSED",null));
        assertEquals(200,closed.statusCode(),closed.body());
        assertTrue(closed.body().contains("CLOSED"));
        // An outage or invalid object must not discard the committed PostgreSQL evidence.
        var archive=new EvidenceArchive(jdbc,transactionManager,objects);
        var kind=EvidenceStore.Kind.INSPECTION;
        var photoPath=inspection+"/photos/"+photoId;
        objects.writeFails=true;
        try { assertEquals(EvidenceArchive.Result.RETRY,archive.archiveOne(kind)); }
        finally { objects.writeFails=false; }
        assertEquals(200,get(photoPath,"supervisor").statusCode());
        assertEquals(Boolean.TRUE,jdbc.queryForObject("select content is not null from audit_photo where id=?",
            Boolean.class,photoId));
        jdbc.update("update audit_photo set storage_attempted_at=null where id=?",photoId);
        objects.corruptReads=true;
        try {assertEquals(EvidenceArchive.Result.RETRY,archive.archiveOne(kind));}
        finally {objects.corruptReads=false;}
        jdbc.update("update audit_photo set storage_attempted_at=null where id=?",photoId);
        assertEquals(EvidenceArchive.Result.STORED,archive.archiveOne(kind));
        assertEquals(EvidenceArchive.Result.STORED,archive.archiveOne(EvidenceStore.Kind.WORK));
        assertEquals(Boolean.TRUE,jdbc.queryForObject("select content is null and object_key is not null from audit_photo where id=?",
            Boolean.class,photoId));
        assertEquals(200,get(photoPath,"supervisor").statusCode());
        assertEquals(200,get(work+"/proof/"+proof,"supervisor").statusCode());
        assertEquals(404,get(photoPath,"other").statusCode());
        assertEquals(404,get(work+"/proof/"+proof,"other").statusCode());
        objects.corruptReads=true;
        try {assertEquals(503,get(photoPath,"supervisor").statusCode());}
        finally {objects.corruptReads=false;}
        // Initial sync, stable cursor, and revocation of an already-cached assignment.
        String sync="/api/v1/field-sync";
        String initialBody="{\"knownIds\":[\""+id+"\"]}";
        var supervisorPull=post(sync,"supervisor",initialBody);
        assertEquals(200,supervisorPull.statusCode());
        assertTrue(new tools.jackson.databind.json.JsonMapper().readTree(supervisorPull.body()).path("unavailable")
            .toString().contains(id.toString()),"The supervisor only downloads their own field assignments.");
        assertEquals(403,post(sync,"admin",initialBody).statusCode());
        assertEquals(403,post(sync,"mixed-admin",initialBody).statusCode());
        assertEquals(403,get("/api/v1/catalog/sites","mixed-admin").statusCode());
        assertEquals(403,get("/api/v1/planning","mixed-admin").statusCode());
        assertEquals(200,get("/api/v1/admin/catalog/sites","mixed-admin").statusCode());
        var fresh=post(sync,"inspector",initialBody);
        assertEquals(200,fresh.statusCode(),fresh.body());
        var json=new tools.jackson.databind.json.JsonMapper().readTree(fresh.body());
        assertTrue(json.path("reset").asBoolean());
        assertEquals(id.toString(),json.path("missions").get(0).path("id").asText());
        assertEquals("APPROVED",json.path("missions").get(0).path("status").asText());
        String scope=json.path("scope").asText(), cursor=json.path("cursor").asText();
        String again=initialBody.substring(0,initialBody.length()-1)+",\"scope\":\""+scope+"\",\"after\":\""+cursor+"\"}";
        var unchanged=new tools.jackson.databind.json.JsonMapper().readTree(post(sync,"inspector",again).body());
        assertFalse(unchanged.path("reset").asBoolean());
        assertEquals(0,unchanged.path("missions").size());
        jdbc.update("delete from catalog_site_access where site_id=? and principal_id=? and site_role='INSPECTOR'",site,INSPECTOR);
        var removed=new tools.jackson.databind.json.JsonMapper().readTree(post(sync,"inspector",again).body());
        assertTrue(removed.path("reset").asBoolean());
        assertEquals(id.toString(),removed.path("unavailable").get(0).asText());
        jdbc.update("insert into catalog_site_access values (?,?,?)",site,INSPECTOR,"INSPECTOR");


    }



    @Test
    void aRoundIsAtomicReplayableAndLimitedToAssignedTechnicians() throws Exception {
        UUID site=UUID.randomUUID(), zone=UUID.randomUUID(), first=UUID.randomUUID(), second=UUID.randomUUID();
        UUID checklist=UUID.randomUUID(), round=UUID.randomUUID();
        jdbc.update("insert into catalog_site values (?,?,?)",site,"Bridge","Rabat");
        jdbc.update("insert into catalog_zone values (?,?,?)",zone,site,"Upper");
        jdbc.update("""
            insert into catalog_equipment(id,site_id,zone_id,code,name,equipment_type)
            values (?,?,?,'B1','First','Support'),(?,?,?,'B2','Second','Support')
            """,first,site,zone,second,site,zone);
        jdbc.update("insert into catalog_site_access values (?,?,'SUPERVISOR'),(?,?,'TECHNICIAN')",
            site,SUPERVISOR,site,TECHNICIAN);
        jdbc.update("insert into catalog_checklist values (?,?)",checklist,"Supports");
        jdbc.update("insert into catalog_checklist_version(checklist_id,version) values (?,1)",checklist);
        jdbc.update("insert into catalog_checklist_item values (?,1,'BASE','Base',true,false,1)",checklist);
        String path="/api/v1/missions/rounds";
        String plan="""
            {"operationId":"%s","description":"Morning round","siteId":"%s","equipmentIds":["%s","%s"],
             "inspectorId":"%s","checklistId":"%s","checklistVersion":1,"dueAt":"2027-03-01T12:00:00Z"}
            """.formatted(round,site,second,first,TECHNICIAN,checklist);
        assertEquals(403,post(path,"technician",plan).statusCode());
        assertEquals(403,post(path,"admin",plan).statusCode());
        assertEquals(403,post(path,"unscoped",plan).statusCode());
        assertEquals(422,post(path,"supervisor",plan.replace(first.toString(),second.toString())).statusCode());
        assertEquals(422,post(path,"supervisor",plan.replace(first.toString(),UUID.randomUUID().toString())).statusCode());
        assertEquals(0,jdbc.queryForObject("select count(*) from audit_mission_plan where site_id=?",Integer.class,site));
        assertEquals(0,jdbc.queryForObject("select count(*) from audit_round where id=?",Integer.class,round));
        var firstResponse=post(path,"supervisor",plan);
        assertEquals(201,firstResponse.statusCode(),firstResponse.body());
        var mapper=new tools.jackson.databind.json.JsonMapper();
        var stops=mapper.readTree(firstResponse.body());
        assertEquals(2,stops.size());
        assertEquals(second.toString(),stops.get(0).path("equipmentId").asText());
        assertEquals(2,stops.get(1).path("stopNumber").asInt());
        assertEquals(round.toString(),stops.get(0).path("roundId").asText());
        assertEquals(stops,mapper.readTree(post(path,"supervisor",plan).body()));
        assertEquals(409,post(path,"supervisor",plan.replace("Morning","Evening")).statusCode());
        String sync="/api/v1/field-sync", initial="{\"knownIds\":[]}";
        var data=post(sync,"technician",initial);
        assertEquals(200,data.statusCode(),data.body());
        assertTrue(data.body().contains("Morning round"));
        assertFalse(post(sync,"inspector",initial).body().contains(round.toString()));
        String id=stops.get(0).path("id").asText();
        String mission="/api/v1/missions/"+id;
        assertEquals(200,get(mission,"technician").statusCode());
        assertEquals(404,get(mission,"inspector").statusCode());
        assertEquals(200,post(mission+"/transitions","technician",action(0,"START",null)).statusCode());
        assertEquals(200,put(mission+"/inspection/observations/BASE","technician","""
            {"operationId":"%s","baseRevision":1,"answer":"PASS","note":"OK"}
            """.formatted(UUID.randomUUID())).statusCode());
        assertEquals(200,post(mission+"/inspection/transitions","technician",action(2,"SUBMIT",null)).statusCode());
        jdbc.update("delete from catalog_site_access where site_id=? and principal_id=?",site,TECHNICIAN);
        assertEquals(404,get(mission,"technician").statusCode());
        assertTrue(post(sync,"technician","{\"knownIds\":[\""+id+"\"]}").body().contains(id));
        String own=plan.replace(round.toString(),UUID.randomUUID().toString())
            .replace(TECHNICIAN.toString(),SUPERVISOR.toString()).replace("Morning","Personal");
        var personal=post(path,"supervisor",own);
        assertEquals(201,personal.statusCode(),personal.body());
        assertTrue(post(sync,"supervisor",initial).body().contains("Personal round"));
        String self=mapper.readTree(personal.body()).get(0).path("id").asText();
        assertEquals(200,post("/api/v1/missions/"+self+"/transitions","supervisor",action(0,"START",null)).statusCode());
    }

    @Test
    void minioAdapterRoundTripsBytesThroughTheSignedS3Client() throws Exception {
        var server=com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1",0),0);
        var stored=new java.util.concurrent.atomic.AtomicReference<byte[]>();
        var signed=new java.util.concurrent.atomic.AtomicInteger();
        server.createContext("/infraguard-evidence/inspections/local-image",exchange->{
            try {
                String auth=exchange.getRequestHeaders().getFirst("Authorization");
                if(auth==null||!auth.startsWith("AWS4-HMAC-SHA256 ")){exchange.sendResponseHeaders(403,-1);return;}
                signed.incrementAndGet();
                if("PUT".equals(exchange.getRequestMethod())){
                    stored.set(exchange.getRequestBody().readAllBytes());
                    exchange.getResponseHeaders().add("ETag","\"e2fc714c4727ee9395f324cd2e7f331f\"");
                    exchange.sendResponseHeaders(200,-1);
                }else if("GET".equals(exchange.getRequestMethod())&&stored.get()!=null){
                    byte[] bytes=stored.get();
                    exchange.getResponseHeaders().add("Content-Type","image/png");
                    exchange.sendResponseHeaders(200,bytes.length);
                    exchange.getResponseBody().write(bytes);
                }else exchange.sendResponseHeaders(404,-1);
            }finally{exchange.close();}
        });
        server.start();
        try {
            byte[] bytes=new byte[]{11,22,33,44};
            var config=new MinioEvidenceConfiguration();
            assertThrows(IllegalArgumentException.class,()->config.minioObjects(URI.create("http://example.invalid"),
                "infraguard-evidence","us-east-1","test-access","test-secret"));
            var transport=config.minioObjects(URI.create("http://127.0.0.1:"+server.getAddress().getPort()),
                "infraguard-evidence","us-east-1","test-access","test-secret");
            transport.put("inspections/local-image","image/png",bytes);
            assertArrayEquals(bytes,EvidenceStore.verified(transport,"inspections/local-image",InspectionApi.digest(bytes)));
            assertEquals(2,signed.get());
        }finally {server.stop(0);}
    }

    private static final class FeedListener implements java.net.http.WebSocket.Listener {
        final java.util.concurrent.BlockingQueue<String> messages=new java.util.concurrent.LinkedBlockingQueue<>();
        final java.util.concurrent.CompletableFuture<Integer> closed=new java.util.concurrent.CompletableFuture<>();
        final StringBuilder fragments=new StringBuilder();

        @Override public void onOpen(java.net.http.WebSocket socket){socket.request(1);}
        @Override public java.util.concurrent.CompletionStage<?> onText(java.net.http.WebSocket socket,CharSequence text,boolean last){
            fragments.append(text);
            if(last){String message=fragments.toString();fragments.setLength(0);if(!"heartbeat".equals(message))messages.offer(message);}
            socket.request(1);return null;
        }
        @Override public java.util.concurrent.CompletionStage<?> onClose(java.net.http.WebSocket socket,int code,String reason){
            closed.complete(code);return null;
        }
        @Override public void onError(java.net.http.WebSocket socket,Throwable error){closed.completeExceptionally(error);}
    }

    private void testAlertFeed(UUID site,UUID mission) throws Exception {
        String path="/api/v1/supervision/alerts";
        assertEquals(401,get(path,null).statusCode());
        assertEquals(403,post(path+"/ticket","inspector","{}").statusCode());
        assertEquals("[]",get(path,"unscoped").body());
        assertTrue(get(path,"supervisor").body().contains(mission.toString()));
        var grant=post(path+"/ticket","supervisor","{}");
        assertEquals(200,grant.statusCode(),grant.body());
        String ticket=new tools.jackson.databind.json.JsonMapper().readTree(grant.body()).path("ticket").asText();
        URI endpoint=URI.create("ws://127.0.0.1:"+port+path+"/live");
        var listener=new FeedListener();
        var feed=client.newWebSocketBuilder().buildAsync(endpoint,listener).get(5,java.util.concurrent.TimeUnit.SECONDS);
        try {
            feed.sendText(ticket,true).get(5,java.util.concurrent.TimeUnit.SECONDS);
            var result=listener.messages.poll(8,java.util.concurrent.TimeUnit.SECONDS);
            assertNotNull(result);
            assertTrue(result.contains(mission.toString()));
            assertTrue(result.contains("INSPECTION_REVIEW"));

            var reuseListener=new FeedListener();
            var reuse=client.newWebSocketBuilder().buildAsync(endpoint,reuseListener).get(5,java.util.concurrent.TimeUnit.SECONDS);
            try {
                reuse.sendText(ticket,true).get(5,java.util.concurrent.TimeUnit.SECONDS);
                assertEquals(1008,reuseListener.closed.get(5,java.util.concurrent.TimeUnit.SECONDS));
                assertTrue(reuseListener.messages.isEmpty());
            }finally{reuse.abort();}
            jdbc.update("delete from catalog_site_access where site_id=? and principal_id=? and site_role='SUPERVISOR'",site,SUPERVISOR);
            try {assertEquals("[]",listener.messages.poll(12,java.util.concurrent.TimeUnit.SECONDS));}
            finally {jdbc.update("insert into catalog_site_access values (?,?,?)",site,SUPERVISOR,"SUPERVISOR");}
        }finally{feed.abort();}
    }


    private static String workAction(long revision,String status,String note) {
        return """
            {"operationId":"%s","revision":%d,"status":"%s","note":%s}
            """.formatted(UUID.randomUUID(),revision,status,note==null?"null":"\""+note+"\"");
    }

    private HttpResponse<String> uploadWork(String path) throws Exception {
        String boundary="ig-work-"+UUID.randomUUID();
        var bytes=new java.io.ByteArrayOutputStream();
        bytes.writeBytes(("--"+boundary+"\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"proof.png\"\r\n"
            +"Content-Type: image/png\r\n\r\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
        bytes.writeBytes(java.util.Base64.getDecoder().decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC2sAAAAASUVORK5CYII="));
        bytes.writeBytes(("\r\n--"+boundary+"--\r\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
        return client.send(request(path,"technician").header("Content-Type","multipart/form-data; boundary="+boundary)
            .PUT(HttpRequest.BodyPublishers.ofByteArray(bytes.toByteArray())).build(),HttpResponse.BodyHandlers.ofString());
    }

    private static String action(long revision, String type, String reason) {
        return """
            {"operationId":"%s","baseRevision":%d,"action":"%s","reason":%s}
            """.formatted(UUID.randomUUID(),revision,type,reason == null ? "null" : "\"" + reason + "\"");
    }

    private HttpResponse<String> put(String path, String token, String body) throws Exception {
        return client.send(request(path, token).header("Content-Type", "application/json")
                .PUT(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> upload(String path, String metadata) throws Exception {
        String boundary = "ig-test-" + UUID.randomUUID();
        var output = new java.io.ByteArrayOutputStream();
        output.writeBytes(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"metadata\"\r\n"
            + "Content-Type: application/json\r\n\r\n" + metadata + "\r\n--" + boundary
            + "\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"sample.png\"\r\n"
            + "Content-Type: image/png\r\n\r\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
        output.writeBytes(java.util.Base64.getDecoder().decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC2sAAAAASUVORK5CYII="));
        output.writeBytes(("\r\n--" + boundary + "--\r\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
        return client.send(request(path, "inspector").header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .PUT(HttpRequest.BodyPublishers.ofByteArray(output.toByteArray())).build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> get(String path, String token) throws Exception {
        return client.send(request(path, token).GET().build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> post(String path, String token, String body) throws Exception {
        return client.send(request(path, token).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void separateCatalogManagementFromSiteRightsAndKeepPublishedVersions() throws Exception {
        String path="/api/v1/catalog";
        String rights="/api/v1/admin/catalog";
        assertEquals(401,get(path+"/sites",null).statusCode());
        assertEquals(403,get(path+"/sites","admin").statusCode());
        assertEquals(403,get(path+"/sites","technician").statusCode());
        assertEquals(403,get(rights+"/sites","supervisor").statusCode());
        var site=post(path+"/sites","supervisor","{\"name\":\"Catalog test\",\"region\":\"Atlas\"}");
        assertEquals(201,site.statusCode(),site.body());
        UUID siteId=UUID.fromString(new tools.jackson.databind.json.JsonMapper().readTree(site.body()).path("id").asText());
        jdbc.update("insert into catalog_site_access values (?,?,'ADMIN')",siteId,ADMIN);
        String detail=path+"/sites/"+siteId;
        String adminSite=rights+"/sites/"+siteId;
        assertEquals(404,get(adminSite,"other-admin").statusCode());
        assertFalse(get(rights+"/sites","other-admin").body().contains(siteId.toString()));
        assertFalse(get(adminSite,"admin").body().contains("equipment"));
        assertFalse(get(detail,"supervisor").body().contains("access"));
        String zone="{\"name\":\"North\"}";
        assertEquals(403,post(detail+"/zones","admin",zone).statusCode());
        assertEquals(404,post(detail+"/zones","unscoped",zone).statusCode());
        assertEquals(201,post(detail+"/zones","supervisor",zone).statusCode());
        assertEquals(409,post(detail+"/zones","supervisor",zone).statusCode());
        UUID zoneId=jdbc.queryForObject("select id from catalog_zone where site_id=?",UUID.class,siteId);
        String equip="""
            {"zoneId":"%s","code":"FR-1","name":"Frame","type":"Structure","latitude":32.3,"longitude":-6.4}
            """.formatted(zoneId);
        assertEquals(422,post(detail+"/equipment","supervisor",equip.replace(zoneId.toString(),UUID.randomUUID().toString())).statusCode());
        assertEquals(201,post(detail+"/equipment","supervisor",equip).statusCode());
        String access=adminSite+"/access/"+INSPECTOR+"/INSPECTOR";
        assertEquals(403,put(access,"supervisor","{}").statusCode());
        assertEquals(400,put(adminSite+"/access/"+INSPECTOR+"/ADMIN","admin","{}").statusCode());
        assertEquals(204,put(access,"admin","{\"displayName\":\"Rania Terrain\"}").statusCode());
        assertEquals(204,put(access,"admin","{}").statusCode());
        assertTrue(get(adminSite,"admin").body().contains(INSPECTOR.toString()));
        assertTrue(get("/api/v1/planning","supervisor").body().contains("Rania Terrain"));
        assertEquals(204,client.send(request(access,"admin").DELETE().build(),HttpResponse.BodyHandlers.ofString()).statusCode());
        assertFalse(get(adminSite,"admin").body().contains(INSPECTOR.toString()));

        String item="{\"code\":\"FRAME\",\"label\":\"Check frame\",\"required\":true,\"photoRequired\":false}";
        assertEquals(403,get(path+"/checklists","admin").statusCode());
        var checklist=post(path+"/checklists","supervisor","{\"name\":\"Steel frame checklist\",\"items\":["+item+"]}");
        assertEquals(201,checklist.statusCode(),checklist.body());
        UUID id=jdbc.queryForObject("select id from catalog_checklist where name='Steel frame checklist'",UUID.class);
        var versions=path+"/checklists/"+id+"/versions";
        assertEquals(422,post(versions,"supervisor","{\"baseVersion\":1,\"items\":["+item+","+item+"]}").statusCode());
        assertEquals(201,post(versions,"supervisor","{\"baseVersion\":1,\"items\":["+item.replace("Check frame","Verify anchors")+"]}").statusCode());
        assertEquals(409,post(versions,"supervisor","{\"baseVersion\":1,\"items\":["+item+"]}").statusCode());
        assertTrue(get(versions+"/1","supervisor").body().contains("Check frame"));
        assertTrue(get(versions+"/2","supervisor").body().contains("Verify anchors"));
        assertEquals(404,get(versions+"/3","supervisor").statusCode());
    }


    @Test
    void expoDossierImportPreservesEvidenceAndUsesSitePermissions() throws Exception {
        UUID site = UUID.randomUUID();
        jdbc.update("insert into catalog_site values (?,?,?)", site, "Import site", "Atlas");
        jdbc.update("""
            insert into catalog_site_access(site_id,principal_id,site_role)
            values (?,?,'INSPECTOR'),(?,?,'INSPECTOR'),(?,?,'SUPERVISOR'),(?,?,'ADMIN')
            """, site, INSPECTOR, site, OTHER, site, SUPERVISOR, site, ADMIN);
        var png = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(4, 4, java.awt.image.BufferedImage.TYPE_INT_RGB),
                "png", png);
        String encoded = java.util.Base64.getEncoder().encodeToString(png.toByteArray());
        String dossier = """
            {"version":1,"sourceId":"local-025","title":"Massif atelier","code":"AT-42","zone":"Nord",
            "plannedDate":"2026-12-05","controls":[
              {"title":"Surface","answer":"Défaut","note":"Fissure sur la face avant",
               "position":{"latitude":31.04,"longitude":-6.88,"accuracy":7,"timestamp":1796478000000},
               "photos":[{"base64":"%s","marks":[{"x":0.4,"y":0.6}]}]},
              {"title":"Stabilité","answer":"SansObjet","note":"","photos":[]}
            ]}
            """.formatted(encoded);
        String root = "/api/v1/expo-dossiers";
        assertTrue(get(root + "/sites", "inspector").body().contains(site.toString()));
        assertEquals(401, importExpo(root, site, null, dossier).statusCode());
        assertEquals(403, importExpo(root, site, "unscoped", dossier).statusCode());
        assertEquals(422, importExpo(root, site, "inspector", dossier.replace(encoded, "@")).statusCode());
        assertFalse(get(root, "inspector").body().contains("Massif atelier"));

        var saved = importExpo(root, site, "inspector", dossier);
        assertEquals(200, saved.statusCode(), saved.body());
        var mapper = new tools.jackson.databind.json.JsonMapper();
        var result = mapper.readTree(saved.body());
        assertTrue(result.path("created").asBoolean());
        String path = root + "/" + result.path("id").asText();
        var replay = mapper.readTree(importExpo(root, site, "inspector", dossier).body());
        assertEquals(result.path("id"), replay.path("id"));
        assertFalse(replay.path("created").asBoolean());
        assertEquals(409, importExpo(root, site, "inspector", dossier.replace("Fissure", "Rayure")).statusCode());

        var visible = get(path, "supervisor");
        assertEquals(200, visible.statusCode(), visible.body());
        var control = mapper.readTree(visible.body()).path("controls").get(0);
        assertEquals(31.04, control.path("position").path("latitude").asDouble());
        var photo = control.path("photos").get(0);
        assertEquals(0.4, photo.path("marks").get(0).path("x").asDouble());
        assertFalse(visible.body().contains(encoded));
        var photoPath = path + "/photos/" + photo.path("id").asText();
        assertArrayEquals(png.toByteArray(), client.send(request(photoPath, "supervisor").GET().build(),
                HttpResponse.BodyHandlers.ofByteArray()).body());
        assertEquals(403, get(path, "admin").statusCode());
        assertEquals(403, get(photoPath,"admin").statusCode());
        assertEquals(404, get(photoPath, "other").statusCode());
        assertEquals(404, get(path, "unscoped").statusCode());
        assertFalse(get(root, "other").body().contains("Massif atelier"));
        jdbc.update("delete from catalog_site_access where site_id=? and principal_id=?", site, SUPERVISOR);
        assertEquals(404, get(path, "supervisor").statusCode());
    }

    private HttpResponse<String> importExpo(String path, UUID site, String token, String dossier) throws Exception {
        String boundary = UUID.randomUUID().toString();
        String body = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"dossier\"; filename=\"dossier.json\""
                + "\r\nContent-Type: application/json\r\n\r\n" + dossier + "\r\n--" + boundary + "--\r\n";
        return client.send(request(path + "?site=" + site, token)
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest.Builder request(String path, String token) {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
        if (token != null) request.header("Authorization", "Bearer " + token);
        return request;
    }

    static final class TestObjects implements EvidenceStore.Objects {
        final Map<String,byte[]> values=new java.util.concurrent.ConcurrentHashMap<>();
        volatile boolean writeFails,corruptReads;
        @Override public void put(String key,String mime,byte[] bytes) throws Exception {
            if(writeFails)throw new java.io.IOException("Isolated test outage");
            values.put(key,bytes.clone());
        }
        @Override public byte[] get(String key) throws Exception {
            byte[] value=values.get(key);
            if(value==null)throw new java.io.FileNotFoundException();
            return corruptReads?new byte[]{1,2,3}:value.clone();
        }
    }

    @TestConfiguration
    static class Tokens {
        @Bean TestObjects testObjects() {return new TestObjects();}
        @Bean JwtDecoder jwtDecoder() {
            return token -> switch (token) {
                case "admin" -> token(token, ADMIN, "admin", "infraguard-api");
                case "mixed-admin" -> token(token, SUPERVISOR, "supervisor,admin,technician", "infraguard-api");
                case "other-admin" -> token(token, OTHER_ADMIN, "admin", "infraguard-api");
                case "inspector" -> token(token, INSPECTOR, "inspector", "infraguard-api");
                case "technician" -> token(token, TECHNICIAN, "technician", "infraguard-api");
                case "other" -> token(token, OTHER, "inspector", "infraguard-api");
                case "supervisor" -> token(token, SUPERVISOR, "supervisor", "infraguard-api");
                case "unscoped" -> token(token, UNSCOPED, "supervisor", "infraguard-api");
                case "wrong-audience" -> token(token, SUPERVISOR, "supervisor", "another-api");
                default -> throw new JwtException("Invalid test token");
            };
        }
        private Jwt token(String token, UUID id, String role, String audience) {
            return Jwt.withTokenValue(token).header("alg","RS256").subject(id.toString()).audience(List.of(audience))
                    .claim("realm_access", Map.of("roles", List.of(role.split(",")))).issuedAt(Instant.now().minusSeconds(60))
                    .expiresAt(Instant.now().plusSeconds(3600)).build();
        }
    }
}
