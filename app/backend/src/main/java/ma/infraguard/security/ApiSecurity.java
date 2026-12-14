package ma.infraguard.security;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
public class ApiSecurity {
    private static final Set<String> ROLES = Set.of("inspector", "supervisor", "admin", "technician");

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, ObjectProvider<JwtDecoder> decoders,
            @Value("${infraguard.security.audience:infraguard-api}") String audience) throws Exception {
        http.csrf(csrf -> csrf.disable())
            .formLogin(form -> form.disable())
            .httpBasic(basic -> basic.disable())
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/actuator/health","/api/v1/supervision/alerts/live").permitAll()
                .requestMatchers("/api/v1/admin/**").hasRole("admin")
                .requestMatchers("/api/v1/catalog/**").hasRole("supervisor")
                .requestMatchers("/api/v1/expo-dossiers", "/api/v1/expo-dossiers/**")
                    .hasAnyRole("inspector","technician","supervisor")
                .anyRequest().authenticated());
        JwtDecoder decoder = decoders.getIfAvailable();
        if (decoder != null) {
            JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
            converter.setJwtGrantedAuthoritiesConverter(jwt -> authorities(jwt, audience));
            http.oauth2ResourceServer(oauth -> oauth.jwt(jwt -> jwt.decoder(decoder).jwtAuthenticationConverter(converter)));
        }
        return http.build();
    }

    static Collection<GrantedAuthority> authorities(Jwt jwt, String audience) {
        if (audience.isBlank() || jwt.getAudience() == null || !jwt.getAudience().contains(audience)) {
            throw new OAuth2AuthenticationException(new OAuth2Error("invalid_token", "Invalid token audience", null));
        }
        if (!(jwt.getClaims().get("realm_access") instanceof Map<?, ?> realm)
                || !(realm.get("roles") instanceof Collection<?> roles)) return List.of();
        // Administration is exclusive even when Keycloak groups grant additional roles.
        if (roles.contains("admin")) return List.of(new SimpleGrantedAuthority("ROLE_admin"));
        return roles.stream().filter(String.class::isInstance).map(String.class::cast).filter(ROLES::contains)
                .distinct().<GrantedAuthority>map(role -> new SimpleGrantedAuthority("ROLE_" + role)).toList();
    }
}
