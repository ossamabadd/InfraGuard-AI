package ma.infraguard.audit;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import static ma.infraguard.audit.MissionApi.problem;

@RestController
@RequestMapping("/api/v1/missions/{missionId}/report")
public class InspectionReportApi {
    private final JdbcTemplate jdbc;
    private final MissionApi missions;
    private final ObjectMapper mapper;

    public InspectionReportApi(JdbcTemplate jdbc, MissionApi missions, ObjectMapper mapper) {
        this.jdbc=jdbc; this.missions=missions; this.mapper=mapper;
    }

    private record Report(long revision, OffsetDateTime at, String json) {}

    @GetMapping(produces="application/pdf")
    public ResponseEntity<byte[]> download(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID missionId) throws IOException {
        missions.find(missionId,MissionApi.principal(jwt));
        Report report=jdbc.query("""
            select revision,approved_at,snapshot::text from audit_approved_snapshot where mission_id=?
            """,(r,row)->new Report(r.getLong(1),r.getObject(2,OffsetDateTime.class),r.getString(3)),missionId)
            .stream().findFirst().orElseThrow(()->problem(HttpStatus.NOT_FOUND,"approved_snapshot_not_found"));
        var snapshot=mapper.readTree(report.json());
        List<String> content=new ArrayList<>();
        content.add("Mission : "+missionId);
        content.add("Version approuvée : "+report.revision()+"  |  "+report.at().toInstant());
        content.add("Checklist : "+snapshot.path("checklistId").asText()+" / v"+snapshot.path("checklistVersion").asText());
        content.add("");
        content.add("CONTRÔLES ET CONSTATS");
        for(var observation:snapshot.path("observations")) {
            String answer=switch(observation.path("answer").asText()) {
                case "PASS" -> "Conforme";
                case "FAIL" -> "Défaut";
                case "NOT_APPLICABLE" -> "Sans objet";
                default -> "Non renseigné";
            };
            content.add(observation.path("item_code").asText()+" : "+answer);
            if(!observation.path("note").asText().isBlank()) content.add("  "+observation.path("note").asText());
        }
        content.add("");
        content.add("RÉFÉRENCES DES PHOTOS PRIVÉES");
        for(var photo:snapshot.path("photos")) content.add(photo.path("item_code").asText()+" : "+photo.path("id").asText());
        byte[] result=render(content);
        String filename="infraguard-"+missionId+"-v"+report.revision()+".pdf";
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).cacheControl(CacheControl.noStore())
            .header("Content-Disposition",ContentDisposition.attachment().filename(filename).build().toString())
            .header("X-Content-Type-Options","nosniff").body(result);
    }

    private static byte[] render(List<String> entries) throws IOException {
        var regular=new PDType1Font(Standard14Fonts.FontName.HELVETICA);
        var bold=new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
        var lines=new ArrayList<String>();
        var charset=java.nio.charset.Charset.forName("windows-1252");
        for(String entry:entries){
            String text=new String(entry.replaceAll("[\\p{Cc}\\p{Cf}]+"," ").getBytes(charset),charset);
            if(text.isEmpty()){lines.add("");continue;}
            while(regular.getStringWidth(text)*.010f>493){
                int split=1;
                while(split<text.length()&&regular.getStringWidth(text.substring(0,split+1))*.010f<=493)split++;
                int space=text.lastIndexOf(' ',split);
                if(space>0)split=space;
                lines.add(text.substring(0,split)); text=text.substring(split).stripLeading();
            }
            lines.add(text);
        }
        try(var doc=new PDDocument();var output=new ByteArrayOutputStream()){
            doc.getDocumentInformation().setTitle("InfraGuard - Rapport d'inspection");
            for(int start=0;start<lines.size();start+=46){
                var page=new PDPage(PDRectangle.A4);
                doc.addPage(page);
                try(var stream=new PDPageContentStream(doc,page)){
                    stream.beginText();stream.newLineAtOffset(48,785);stream.setFont(bold,18);
                    stream.showText("InfraGuard | Rapport d'inspection");
                    stream.newLineAtOffset(0,-30);stream.setFont(regular,10);stream.setLeading(15);
                    for(String line:lines.subList(start,Math.min(lines.size(),start+46))){stream.showText(line);stream.newLine();}
                    stream.endText();
                }
            }
            doc.save(output);
            return output.toByteArray();
        }
    }
}
