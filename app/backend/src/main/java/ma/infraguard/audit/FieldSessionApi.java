package ma.infraguard.audit;

import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class FieldSessionApi {
    record Session(UUID subject, String name, List<String> roles) {}

    @GetMapping("/api/v1/session")
    public Session session(@AuthenticationPrincipal Jwt token) {
        var principal=MissionApi.principal(token);
        String name=token.getClaimAsString("name");
        if (name==null || name.isBlank()) name=token.getClaimAsString("preferred_username");
        var roles = new java.util.ArrayList<String>();
        if (principal.inspector()) roles.add("inspector");
        if (principal.technician()) roles.add("technician");
        if (principal.supervisor()) roles.add("supervisor");
        if (principal.admin()) roles.add("admin");
        return new Session(principal.id(), name==null||name.isBlank()?"InfraGuard":name.strip(), roles);
    }
}
