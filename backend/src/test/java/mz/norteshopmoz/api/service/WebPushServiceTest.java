package mz.norteshopmoz.api.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigInteger;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import mz.norteshopmoz.api.config.WebPushProperties;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.domain.PushSubscription;
import mz.norteshopmoz.api.repository.PushSubscriptionRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * Web Push real: VAPID ES256 válido, payload aes128gcm que o browser consegue
 * desencriptar (RFC 8291) e remoção de subscrições expiradas (404/410).
 */
class WebPushServiceTest {

    private static final Base64.Encoder B64URL = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64URL_DECODER = Base64.getUrlDecoder();

    private HttpServer server;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final SecureRandom random = new SecureRandom();

    private KeyPair vapidKeys;
    private KeyPair browserKeys;
    private byte[] authSecret;
    private final AtomicReference<byte[]> receivedBody = new AtomicReference<>();
    private final AtomicReference<String> receivedAuthorization = new AtomicReference<>();
    private final AtomicReference<String> receivedEncoding = new AtomicReference<>();
    private CountDownLatch received;
    private int responseStatus = 201;

    @BeforeEach
    void start() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"), random);
        vapidKeys = generator.generateKeyPair();
        browserKeys = generator.generateKeyPair();
        authSecret = new byte[16];
        random.nextBytes(authSecret);

        received = new CountDownLatch(1);
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/push", exchange -> {
            receivedBody.set(exchange.getRequestBody().readAllBytes());
            receivedAuthorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            receivedEncoding.set(exchange.getRequestHeaders().getFirst("Content-Encoding"));
            exchange.sendResponseHeaders(responseStatus, -1);
            exchange.close();
            received.countDown();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        if (server != null) {
            server.stop(0);
        }
    }

    private static byte[] rawPublic(ECPublicKey key) {
        byte[] x = fixed32(key.getW().getAffineX());
        byte[] y = fixed32(key.getW().getAffineY());
        byte[] out = new byte[65];
        out[0] = 0x04;
        System.arraycopy(x, 0, out, 1, 32);
        System.arraycopy(y, 0, out, 33, 32);
        return out;
    }

    private static byte[] fixed32(BigInteger value) {
        byte[] bytes = value.toByteArray();
        byte[] out = new byte[32];
        int start = 0;
        while (start < bytes.length - 1 && bytes[start] == 0) {
            start++;
        }
        int len = Math.min(32, bytes.length - start);
        System.arraycopy(bytes, bytes.length - len, out, 32 - len, len);
        return out;
    }

    private String endpoint() {
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/push";
    }

    private PushSubscription subscription() {
        return PushSubscription.builder()
                .id(1L)
                .userId("u1")
                .endpoint(endpoint())
                .p256dh(B64URL.encodeToString(rawPublic((ECPublicKey) browserKeys.getPublic())))
                .auth(B64URL.encodeToString(authSecret))
                .build();
    }

    private WebPushService service(PushSubscriptionRepository repository) {
        String pub = B64URL.encodeToString(rawPublic((ECPublicKey) vapidKeys.getPublic()));
        String priv = B64URL.encodeToString(fixed32(((ECPrivateKey) vapidKeys.getPrivate()).getS()));
        return new WebPushService(repository, new WebPushProperties(pub, priv, "mailto:teste@loja.mz"));
    }

    @Test
    void enviaPayloadEncriptadoEValidaVapid() throws Exception {
        PushSubscriptionRepository repository = mock(PushSubscriptionRepository.class);
        PushSubscription sub = subscription();
        when(repository.findByUserId("u1")).thenReturn(List.of(sub));
        WebPushService service = service(repository);
        assertThat(service.enabled()).isTrue();

        service.sendToUser("u1", "Pedido registado", "O seu pedido NSM-1 foi registado.",
                "/pedido/NSM-1", "order-created:NSM-1");

        assertThat(received.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(receivedEncoding.get()).isEqualTo("aes128gcm");

        // VAPID: header ES256, assinatura verificável com a chave pública, aud/sub.
        String auth = receivedAuthorization.get();
        assertThat(auth).startsWith("vapid t=").contains(", k=" + service.publicKey());
        String jwt = auth.substring("vapid t=".length(), auth.indexOf(", k="));
        String[] parts = jwt.split("\\.");
        assertThat(parts).hasSize(3);
        JsonNode header = objectMapper.readTree(B64URL_DECODER.decode(parts[0]));
        JsonNode claims = objectMapper.readTree(B64URL_DECODER.decode(parts[1]));
        assertThat(header.path("alg").asText()).isEqualTo("ES256");
        assertThat(claims.path("aud").asText()).isEqualTo(endpoint().replace("/push", ""));
        assertThat(claims.path("sub").asText()).isEqualTo("mailto:teste@loja.mz");
        assertThat(claims.path("exp").asLong()).isGreaterThan(Instant.now().getEpochSecond());
        byte[] jose = B64URL_DECODER.decode(parts[2]);
        byte[] der = joseToDer(jose);
        Signature verifier = Signature.getInstance("SHA256withECDSA");
        verifier.initVerify(vapidKeys.getPublic());
        verifier.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        assertThat(verifier.verify(der)).isTrue();

        // Desencripta o corpo como o browser faria (RFC 8291 / RFC 8188).
        byte[] body = receivedBody.get();
        byte[] salt = Arrays.copyOfRange(body, 0, 16);
        int idlen = body[20] & 0xFF;
        assertThat(idlen).isEqualTo(65);
        byte[] ephemeralPublic = Arrays.copyOfRange(body, 21, 21 + 65);
        byte[] ciphertext = Arrays.copyOfRange(body, 21 + 65, body.length);

        ECPublicKey ephKey = (ECPublicKey) KeyFactory.getInstance("EC").generatePublic(
                new ECPublicKeySpec(decodePoint(ephemeralPublic, (ECPublicKey) browserKeys.getPublic()),
                        ((ECPublicKey) browserKeys.getPublic()).getParams()));
        KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
        agreement.init(browserKeys.getPrivate());
        agreement.doPhase(ephKey, true);
        byte[] shared = agreement.generateSecret();

        byte[] prkKey = hmac(authSecret, shared);
        ByteArrayOutputStream keyInfo = new ByteArrayOutputStream();
        keyInfo.write("WebPush: info".getBytes(StandardCharsets.US_ASCII));
        keyInfo.write(0x00);
        keyInfo.write(rawPublic((ECPublicKey) browserKeys.getPublic()));
        keyInfo.write(ephemeralPublic);
        byte[] ikm = hkdf(prkKey, keyInfo.toByteArray(), 32);
        byte[] prk = hmac(salt, ikm);
        byte[] cek = hkdf(prk, "Content-Encoding: aes128gcm\u0000".getBytes(StandardCharsets.US_ASCII), 16);
        byte[] nonce = hkdf(prk, "Content-Encoding: nonce\u0000".getBytes(StandardCharsets.US_ASCII), 12);

        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
        byte[] plain = cipher.doFinal(ciphertext);
        assertThat(plain[plain.length - 1]).isEqualTo((byte) 0x02);
        JsonNode payload = objectMapper.readTree(Arrays.copyOf(plain, plain.length - 1));
        assertThat(payload.path("title").asText()).isEqualTo("Pedido registado");
        assertThat(payload.path("body").asText()).isEqualTo("O seu pedido NSM-1 foi registado.");
        assertThat(payload.path("url").asText()).isEqualTo("/pedido/NSM-1");
        assertThat(payload.path("tag").asText()).isEqualTo("order-created:NSM-1");
    }

    @Test
    void subscricaoExpirada410ERemovida() throws Exception {
        responseStatus = 410;
        PushSubscriptionRepository repository = mock(PushSubscriptionRepository.class);
        PushSubscription sub = subscription();
        when(repository.findByUserId("u1")).thenReturn(List.of(sub));
        WebPushService service = service(repository);

        service.sendOrderStatusUpdate(Order.builder()
                .id("NSM-2").userId("u1").status(OrderStatus.ENVIADO).build());

        assertThat(received.await(5, TimeUnit.SECONDS)).isTrue();
        long deadline = System.currentTimeMillis() + 2000;
        while (System.currentTimeMillis() < deadline) {
            try {
                verify(repository).deleteByEndpoint(sub.getEndpoint());
                return;
            } catch (AssertionError ignored) {
                Thread.sleep(30);
            }
        }
        verify(repository).deleteByEndpoint(sub.getEndpoint());
    }

    @Test
    void semChavesVapidFicaDesligadoENaoEnvia() {
        PushSubscriptionRepository repository = mock(PushSubscriptionRepository.class);
        WebPushService service = new WebPushService(repository,
                new WebPushProperties("", "", "mailto:teste@loja.mz"));
        assertThat(service.enabled()).isFalse();
        assertThat(service.publicKey()).isNull();

        service.sendToUser("u1", "titulo", "corpo", "/", "tag");

        verify(repository, never()).findByUserId("u1");
    }

    @Test
    void pedidoDeConvidadoNaoEnvia() {
        PushSubscriptionRepository repository = mock(PushSubscriptionRepository.class);
        WebPushService service = service(repository);
        service.sendOrderConfirmation(Order.builder().id("NSM-3").userId(null).build());
        verify(repository, never()).findByUserId(org.mockito.ArgumentMatchers.anyString());
    }

    private static byte[] hmac(byte[] key, byte[] data) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }

    private static byte[] hkdf(byte[] prk, byte[] info, int len) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] prev = new byte[0];
        int counter = 1;
        while (out.size() < len) {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(prk, "HmacSHA256"));
            mac.update(prev);
            mac.update(info);
            mac.update((byte) counter);
            prev = mac.doFinal();
            out.write(prev);
            counter++;
        }
        return Arrays.copyOf(out.toByteArray(), len);
    }

    private static ECPoint decodePoint(byte[] raw, ECPublicKey reference) {
        return new ECPoint(
                new BigInteger(1, Arrays.copyOfRange(raw, 1, 33)),
                new BigInteger(1, Arrays.copyOfRange(raw, 33, 65)));
    }

    private static byte[] joseToDer(byte[] jose) throws Exception {
        byte[] r = Arrays.copyOfRange(jose, 0, 32);
        byte[] s = Arrays.copyOfRange(jose, 32, 64);
        byte[] rDer = derInt(r);
        byte[] sDer = derInt(s);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(0x30);
        out.write(rDer.length + sDer.length);
        out.write(rDer);
        out.write(sDer);
        return out.toByteArray();
    }

    private static byte[] derInt(byte[] unsigned) {
        int start = 0;
        while (start < unsigned.length - 1 && unsigned[start] == 0) {
            start++;
        }
        byte[] value = Arrays.copyOfRange(unsigned, start, unsigned.length);
        boolean positive = (value[0] & 0x80) == 0;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(0x02);
        out.write(value.length + (positive ? 0 : 1));
        if (!positive) out.write(0x00);
        out.write(value, 0, value.length);
        return out.toByteArray();
    }
}
