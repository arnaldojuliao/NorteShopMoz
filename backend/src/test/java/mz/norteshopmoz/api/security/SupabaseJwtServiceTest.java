package mz.norteshopmoz.api.security;

import static org.assertj.core.api.Assertions.assertThat;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.Curve;
import com.nimbusds.jose.jwk.ECKey;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.sun.net.httpserver.HttpServer;
import io.jsonwebtoken.Jwts;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import mz.norteshopmoz.api.config.AppProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * Validação dos access tokens Supabase via JWKS (servidor local no teste):
 * assinatura, issuer, audience, expiração e mapeamento dos metadados.
 */
class SupabaseJwtServiceTest {

    private HttpServer server;
    private KeyPair keyPair;
    private KeyPair ecKeyPair;
    private AtomicInteger jwksRequests;
    private String baseUrl;
    private String issuer;
    private SupabaseJwtService service;

    @BeforeEach
    void setUp() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        keyPair = generator.generateKeyPair();

        KeyPairGenerator ecGenerator = KeyPairGenerator.getInstance("EC");
        ecGenerator.initialize(new ECGenParameterSpec("secp256r1"));
        ecKeyPair = ecGenerator.generateKeyPair();

        RSAKey jwk = new RSAKey.Builder((RSAPublicKey) keyPair.getPublic())
                .keyID("rsa-key")
                .algorithm(JWSAlgorithm.RS256)
                .build();
        ECKey ecJwk = new ECKey.Builder(Curve.P_256, (ECPublicKey) ecKeyPair.getPublic())
                .keyID("ec-key")
                .algorithm(JWSAlgorithm.ES256)
                .build();
        String jwks = new JWKSet(List.of(jwk, ecJwk)).toString();
        jwksRequests = new AtomicInteger();

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/auth/v1/.well-known/jwks.json", exchange -> {
            jwksRequests.incrementAndGet();
            byte[] body = jwks.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        server.start();

        baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
        issuer = baseUrl + "/auth/v1";
        AppProperties props = new AppProperties(null, null, null, null, null, null, null, null,
                new AppProperties.Supabase(baseUrl, null, null, "authenticated", null));
        service = new SupabaseJwtService(props);
    }

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop(0);
        }
    }

    private String token(Map<String, Object> overrides, KeyPair signingKey) {
        Instant now = Instant.now();
        var builder = Jwts.builder()
                .header().keyId("rsa-key").and()
                .subject("11111111-1111-1111-1111-111111111111")
                .issuer(issuer)
                .audience().add("authenticated").and()
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(300)))
                .claim("email", "ana@example.com")
                .claim("phone", "+258840000000")
                .claim("session_id", "session-1")
                .claim("user_metadata", Map.of(
                        "full_name", "Ana Silva",
                        "avatar_url", "https://img.example/ana.png"))
                .claim("app_metadata", Map.of("provider", "google"));
        if (overrides != null) {
            overrides.forEach(builder::claim);
        }
        return builder.signWith((RSAPrivateKey) signingKey.getPrivate(), Jwts.SIG.RS256).compact();
    }

    @Test
    void tokenValidoExtraiIdentidadeEMetadados() {
        Optional<SupabaseIdentity> result = service.validate(token(null, keyPair));

        assertThat(result).isPresent();
        SupabaseIdentity id = result.get();
        assertThat(id.sub()).isEqualTo("11111111-1111-1111-1111-111111111111");
        assertThat(id.email()).isEqualTo("ana@example.com");
        assertThat(id.fullName()).isEqualTo("Ana Silva");
        assertThat(id.avatar()).isEqualTo("https://img.example/ana.png");
        assertThat(id.phone()).isEqualTo("+258840000000");
        assertThat(id.provider()).isEqualTo("google");
        assertThat(id.emailVerified()).isTrue();
        assertThat(id.sessionId()).isEqualTo("session-1");
    }

    @Test
    void tokenAssinadoComChaveECC_ES256_eAceite() {
        Instant now = Instant.now();
        String token = Jwts.builder()
                .header().keyId("ec-key").and()
                .subject("22222222-2222-2222-2222-222222222222")
                .issuer(issuer)
                .audience().add("authenticated").and()
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(300)))
                .claim("email", "joao@example.com")
                .claim("user_metadata", Map.of("full_name", "João Macuácua"))
                .signWith((ECPrivateKey) ecKeyPair.getPrivate(), Jwts.SIG.ES256)
                .compact();

        Optional<SupabaseIdentity> result = service.validate(token);

        assertThat(result).isPresent();
        assertThat(result.get().sub()).isEqualTo("22222222-2222-2222-2222-222222222222");
        assertThat(result.get().fullName()).isEqualTo("João Macuácua");
    }

    @Test
    void jwksFicaEmCacheEntrePedidos() {
        assertThat(service.validate(token(null, keyPair))).isPresent();
        assertThat(service.validate(token(null, keyPair))).isPresent();

        assertThat(jwksRequests.get()).isEqualTo(1);
    }

    @Test
    void tokenComIssuerErradoEhRejeitado() {
        String bad = token(Map.of("iss", "https://outro.supabase.co/auth/v1"), keyPair);

        assertThat(service.validate(bad)).isEmpty();
    }

    @Test
    void tokenComAudienceErradaEhRejeitada() {
        Instant now = Instant.now();
        String bad = Jwts.builder()
                .subject("11111111-1111-1111-1111-111111111111")
                .issuer(issuer)
                .audience().add("outra").and()
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(300)))
                .signWith((RSAPrivateKey) keyPair.getPrivate(), Jwts.SIG.RS256)
                .compact();

        assertThat(service.validate(bad)).isEmpty();
    }

    @Test
    void tokenExpiradoEhRejeitado() {
        Instant past = Instant.now().minusSeconds(900);
        String bad = Jwts.builder()
                .subject("11111111-1111-1111-1111-111111111111")
                .issuer(issuer)
                .audience().add("authenticated").and()
                .issuedAt(Date.from(past.minusSeconds(300)))
                .expiration(Date.from(past))
                .signWith((RSAPrivateKey) keyPair.getPrivate(), Jwts.SIG.RS256)
                .compact();

        assertThat(service.validate(bad)).isEmpty();
    }

    @Test
    void tokenAssinadoPorOutraChaveEhRejeitado() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        KeyPair other = generator.generateKeyPair();

        assertThat(service.validate(token(null, other))).isEmpty();
    }

    @Test
    void semSupabaseConfiguradoValidacaoFicaDesligada() {
        AppProperties disabled = new AppProperties(null, null, null, null, null, null, null, null,
                new AppProperties.Supabase("", "", "", "", ""));
        SupabaseJwtService off = new SupabaseJwtService(disabled);

        assertThat(off.isEnabled()).isFalse();
        assertThat(off.validate(token(null, keyPair))).isEmpty();
    }
}
