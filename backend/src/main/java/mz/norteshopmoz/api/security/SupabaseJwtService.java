package mz.norteshopmoz.api.security;

import java.time.Duration;
import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import mz.norteshopmoz.api.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.concurrent.ConcurrentMapCache;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

/**
 * Validação dos access tokens emitidos pelo Supabase Auth.
 *
 * <p>O Supabase assina os JWTs com chaves assimétricas (RS256/ES256) públicas
 * no endpoint JWKS do projeto ({@code /auth/v1/.well-known/jwks.json}). A
 * validação verifica assinatura, expiração, {@code iss} e {@code aud}; a
 * identidade resultante ({@code sub}, email, metadados) é depois resolvida para
 * uma linha local de {@code public.users} por {@link SupabaseUserService}.</p>
 *
 * <p>Desligado quando {@code app.supabase.url}/{@code app.supabase.jwks-url}
 * estão vazios (dev/testes sem credenciais Supabase): o fluxo legado de JWT
 * local/cookies continua intacto.</p>
 */
@Service
public class SupabaseJwtService {

    private static final Logger log = LoggerFactory.getLogger(SupabaseJwtService.class);

    /** Timeouts curtos para o pedido JWKS não prender threads do Tomcat. */
    private static final Duration JWKS_CONNECT_TIMEOUT = Duration.ofSeconds(2);
    private static final Duration JWKS_READ_TIMEOUT = Duration.ofSeconds(3);

    private final boolean enabled;
    private final JwtDecoder decoder;

    @Autowired
    public SupabaseJwtService(AppProperties props) {
        this(props, buildDecoder(props));
    }

    /**
     * Construtor para testes: permite injetar um {@link JwtDecoder} próprio
     * (ex.: chave pública fixa) sem levantar um servidor JWKS.
     */
    public SupabaseJwtService(AppProperties props, JwtDecoder decoder) {
        AppProperties.Supabase supabase = props.supabaseConfig();
        this.enabled = supabase.enabled();
        this.decoder = this.enabled ? decoder : null;
    }

    /** Valida o token Supabase. Devolve vazio se inválido/expirado/desligado. */
    public Optional<SupabaseIdentity> validate(String token) {
        if (!enabled || decoder == null || token == null || token.isBlank()) {
            return Optional.empty();
        }
        try {
            Jwt jwt = decoder.decode(token);
            String sub = jwt.getSubject();
            if (sub == null || sub.isBlank()) {
                return Optional.empty();
            }
            Map<String, Object> userMetadata = claimMap(jwt, "user_metadata");
            Map<String, Object> appMetadata = claimMap(jwt, "app_metadata");
            String email = stringClaim(jwt, "email");
            String fullName = firstNonBlank(
                    stringValue(userMetadata.get("full_name")),
                    stringValue(userMetadata.get("name")),
                    stringClaim(jwt, "name"));
            String avatar = firstNonBlank(
                    stringValue(userMetadata.get("avatar_url")),
                    stringValue(userMetadata.get("picture")),
                    stringClaim(jwt, "avatar_url"));
            String phone = stringClaim(jwt, "phone");
            String provider = firstNonBlank(
                    stringValue(appMetadata.get("provider")),
                    stringValue(userMetadata.get("provider")),
                    stringClaim(jwt, "provider"));
            boolean emailVerified = booleanValue(jwt.getClaims().get("email_verified"))
                    || booleanValue(userMetadata.get("email_verified"))
                    || (provider != null && !provider.equalsIgnoreCase("email"));
            String sessionId = stringClaim(jwt, "session_id");
            return Optional.of(new SupabaseIdentity(sub, email, fullName, avatar, phone,
                    provider, emailVerified, sessionId));
        } catch (JwtException | IllegalArgumentException ex) {
            log.debug("Token Supabase rejeitado: {}", ex.getMessage());
            return Optional.empty();
        } catch (Exception ex) {
            // Falha ao obter JWKS (rede/timeout): trata o pedido como anónimo, sem
            // derrubar a API. O cliente renova/repete; o fluxo legado continua disponível.
            log.warn("Não foi possível validar token Supabase (JWKS indisponível?): {}", ex.getMessage());
            return Optional.empty();
        }
    }

    public boolean isEnabled() {
        return enabled;
    }

    private static JwtDecoder buildDecoder(AppProperties props) {
        AppProperties.Supabase supabase = props.supabaseConfig();
        if (!supabase.enabled()) {
            return null;
        }
        String jwksUrl = supabase.resolvedJwksUrl();
        String issuer = supabase.resolvedIssuer();
        String audience = supabase.resolvedAudience();
        if (jwksUrl.isBlank()) {
            throw new IllegalStateException("app.supabase.url/jwks-url inválido: não foi possível determinar o JWKS.");
        }
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(JWKS_CONNECT_TIMEOUT);
        requestFactory.setReadTimeout(JWKS_READ_TIMEOUT);
        // O Supabase emite ECC (P-256, ES256) ou RSA (RS256) conforme as chaves
        // de assinatura do projeto. O NimbusJwtDecoder só aceita RS256 por
        // omissão — sem declarar ES256, os projetos com a chave ECC (omissão
        // atual do Supabase) viam todos os tokens rejeitados.
        //
        // A cache evita um GET ao JWKS por cada pedido autenticado (o builder
        // usa NoOpCache por omissão); a rotação de chaves é refrescada pela
        // própria cache do Nimbus quando o kid deixa de ser reconhecido/TTL.
        NimbusJwtDecoder nimbus = NimbusJwtDecoder.withJwkSetUri(jwksUrl)
                .jwsAlgorithms(algorithms -> {
                    algorithms.add(SignatureAlgorithm.RS256);
                    algorithms.add(SignatureAlgorithm.ES256);
                })
                .cache(new ConcurrentMapCache("supabase-jwks"))
                .restOperations(new RestTemplate(requestFactory))
                .build();
        OAuth2TokenValidator<Jwt> issuerValidator = issuer.isBlank()
                ? JwtValidators.createDefault()
                : JwtValidators.createDefaultWithIssuer(issuer);
        OAuth2TokenValidator<Jwt> audienceValidator = audienceValidator(audience);
        nimbus.setJwtValidator(new DelegatingOAuth2TokenValidator<>(issuerValidator, audienceValidator));
        return nimbus;
    }

    private static OAuth2TokenValidator<Jwt> audienceValidator(String expected) {
        return token -> {
            Object aud = token.getClaims().get("aud");
            boolean matches = false;
            if (aud instanceof String value) {
                matches = expected.equals(value);
            } else if (aud instanceof Collection<?> values) {
                matches = values.stream().anyMatch(expected::equals);
            }
            return matches
                    ? OAuth2TokenValidatorResult.success()
                    : OAuth2TokenValidatorResult.failure(
                            new OAuth2Error("invalid_token", "Audience inválida no token Supabase", null));
        };
    }

    private static Map<String, Object> claimMap(Jwt jwt, String name) {
        Object value = jwt.getClaims().get(name);
        if (value instanceof Map<?, ?> map) {
            @SuppressWarnings("unchecked")
            Map<String, Object> cast = (Map<String, Object>) map;
            return cast;
        }
        return Map.of();
    }

    private static String stringClaim(Jwt jwt, String name) {
        return stringValue(jwt.getClaims().get(name));
    }

    private static String stringValue(Object value) {
        if (value instanceof String s && !s.isBlank()) {
            return s.trim();
        }
        return null;
    }

    private static boolean booleanValue(Object value) {
        if (value instanceof Boolean b) {
            return b;
        }
        return value instanceof String s && "true".equalsIgnoreCase(s.trim());
    }

    private static String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) {
                return value;
            }
        }
        return null;
    }
}
