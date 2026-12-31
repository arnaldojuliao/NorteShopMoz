package mz.norteshopmoz.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.net.InetAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Locale;
import mz.norteshopmoz.api.exception.ApiException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPrivateKeySpec;
import java.security.spec.ECPublicKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import mz.norteshopmoz.api.config.WebPushProperties;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.PushSubscription;
import mz.norteshopmoz.api.repository.PushSubscriptionRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Web Push (RFC 8030/8291/8292) — notificações do sistema no telemóvel mesmo
 * com a aplicação fechada.
 *
 * <p>Implementação sem dependências externas: a encriptação do payload
 * (aes128gcm, ECDH P-256 + HKDF-SHA256) e o JWT VAPID (ES256) usam apenas o
 * JDK. O envio é assíncrono e best-effort — uma falha de push nunca bloqueia
 * nem falha o pedido/transação que o originou.</p>
 *
 * <p>Subscrições que o serviço de push recuse com 404/410 (expiradas ou
 * revogadas) são removidas automaticamente.</p>
 */
@Service
public class WebPushService {

    private static final Logger log = LoggerFactory.getLogger(WebPushService.class);

    private static final Duration SEND_TIMEOUT = Duration.ofSeconds(8);
    private static final int TTL_SECONDS = 24 * 60 * 60;
    private static final int RECORD_SIZE = 4096;
    private static final int VAPID_LIFETIME_SECONDS = 12 * 60 * 60;
    private static final Base64.Encoder B64URL = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64URL_DECODER = Base64.getUrlDecoder();

    private final PushSubscriptionRepository repository;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient http;
    private final SecureRandom random = new SecureRandom();

    private final String publicKey;
    private final String privateKey;
    private final String subject;
    private final ECPrivateKeySpec privateKeySpec;
    private final ECParameterSpec ecParams;
    /** Apenas para testes locais com servidor HTTP em loopback; nunca em produção. */
    private final boolean allowLocalTestEndpoints;

    /** Hosts oficiais dos serviços de Web Push aceites (sufixo exato). */
    private static final List<String> ALLOWED_PUSH_HOSTS = List.of(
            "fcm.googleapis.com",
            "updates.push.services.mozilla.com",
            "push.services.mozilla.com",
            "web.push.apple.com",
            "push.apple.com");

    public WebPushService(PushSubscriptionRepository repository, WebPushProperties props) {
        this(repository, props, false);
    }

    WebPushService(PushSubscriptionRepository repository, WebPushProperties props,
            boolean allowLocalTestEndpoints) {
        this.repository = repository;
        this.allowLocalTestEndpoints = allowLocalTestEndpoints;
        this.publicKey = props == null ? null : trimToNull(props.publicKey());
        this.privateKey = props == null ? null : trimToNull(props.privateKey());
        this.subject = props == null ? "mailto:suporte@norteshopmoz.com" : props.resolvedSubject();
        this.http = HttpClient.newBuilder()
                .connectTimeout(SEND_TIMEOUT)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();

        ECParameterSpec params = ecParams();
        this.ecParams = params;
        ECPrivateKeySpec spec = null;
        if (publicKey != null && privateKey != null) {
            try {
                byte[] pub = B64URL_DECODER.decode(publicKey);
                if (pub.length != 65 || pub[0] != 0x04) {
                    throw new IllegalArgumentException("VAPID_PUBLIC_KEY deve ser um ponto EC P-256 não comprimido (65 bytes)");
                }
                decodePublicKey(publicKey, params);
                BigInteger d = new BigInteger(1, B64URL_DECODER.decode(privateKey));
                spec = new ECPrivateKeySpec(d, params);
                // Valida que a chave privada é utilizável para assinar.
                signJose("teste".getBytes(StandardCharsets.UTF_8), spec);
                log.info("Web Push ativo (VAPID configurado)");
            } catch (Exception e) {
                log.warn("Web Push DESLIGADO — chaves VAPID inválidas: {}", e.getMessage());
                spec = null;
            }
        } else {
            log.info("Web Push desligado (VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY vazios)");
        }
        this.privateKeySpec = spec;
    }

    /** Verdadeiro quando as chaves VAPID estão configuradas e válidas. */
    public boolean enabled() {
        return privateKeySpec != null;
    }

    /** Chave pública VAPID em base64url (null quando desligado). */
    public String publicKey() {
        return enabled() ? publicKey : null;
    }

    @Transactional
    public void subscribe(String userId, String endpoint, String p256dh, String auth, String userAgent) {
        if (userId == null || userId.isBlank()) {
            throw new IllegalArgumentException("userId obrigatório");
        }
        String normalizedEndpoint = normalizeEndpoint(endpoint, true);
        if (p256dh == null || p256dh.isBlank() || auth == null || auth.isBlank()) {
            throw new IllegalArgumentException("Subscrição push inválida");
        }
        try {
            decodePublicKey(p256dh, ecParams);
            byte[] authBytes = B64URL_DECODER.decode(auth.trim());
            if (authBytes.length != 16) {
                throw new IllegalArgumentException("auth inválido");
            }
        } catch (Exception e) {
            throw ApiException.badRequest("Chaves de subscrição push inválidas");
        }
        Optional<PushSubscription> existing = repository.findByEndpoint(normalizedEndpoint);
        if (existing.isPresent()) {
            PushSubscription found = existing.get();
            if (found.getUserId() != null && !found.getUserId().equals(userId)) {
                // Nunca transferir silenciosamente a subscrição de outro utilizador.
                throw ApiException.conflict("Esta subscrição push já pertence a outra conta");
            }
            found.setP256dh(p256dh.trim());
            found.setAuth(auth.trim());
            if (userAgent != null && !userAgent.isBlank()) {
                found.setUserAgent(userAgent.length() > 300 ? userAgent.substring(0, 300) : userAgent);
            }
            repository.save(found);
            return;
        }
        if (repository.findByUserId(userId).size() >= 25) {
            throw ApiException.badRequest("Demasiadas subscrições push para esta conta");
        }
        PushSubscription sub = PushSubscription.builder()
                .endpoint(normalizedEndpoint)
                .userId(userId)
                .p256dh(p256dh.trim())
                .auth(auth.trim())
                .createdAt(Instant.now())
                .build();
        if (userAgent != null && !userAgent.isBlank()) {
            sub.setUserAgent(userAgent.length() > 300 ? userAgent.substring(0, 300) : userAgent);
        }
        repository.save(sub);
    }

    @Transactional
    public void unsubscribe(String userId, String endpoint) {
        if (userId == null || endpoint == null || endpoint.isBlank()) {
            return;
        }
        repository.deleteByUserIdAndEndpoint(userId, endpoint.trim());
    }

    /** Confirmação de criação do pedido (o mesmo evento que gera a notificação na app). */
    public void sendOrderConfirmation(Order order) {
        if (order == null || order.getUserId() == null || order.getUserId().isBlank()) {
            return;
        }
        String body = "O seu pedido " + order.getId() + " foi registado com sucesso.";
        sendToUser(order.getUserId(), "Pedido registado", body,
                "/pedido/" + order.getId(), "order-created:" + order.getId());
    }

    /** Atualização de estado (inclui cancelamento e pagamento confirmado). */
    public void sendOrderStatusUpdate(Order order) {
        if (order == null || order.getUserId() == null || order.getUserId().isBlank()) {
            return;
        }
        String label = order.getStatus() == null ? "" : order.getStatus().getLabel();
        String body = "O pedido " + order.getId() + " está agora: " + label + ".";
        String tag = "order-status:" + order.getId() + ":" + label;
        sendToUser(order.getUserId(), "Atualização do pedido", body,
                "/pedido/" + order.getId(), tag);
    }

    /**
     * Envia uma notificação a todas as subscrições do utilizador. Best-effort:
     * devolve imediatamente; cada envio corre em segundo plano.
     */
    public void sendToUser(String userId, String title, String body, String url, String tag) {
        if (!enabled() || userId == null || userId.isBlank()) {
            return;
        }
        List<PushSubscription> subscriptions;
        try {
            subscriptions = repository.findByUserId(userId);
        } catch (RuntimeException e) {
            log.warn("Não foi possível ler subscrições push do utilizador {} (ignorado)", userId, e);
            return;
        }
        if (subscriptions.isEmpty()) {
            return;
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("title", title);
        payload.put("body", body);
        payload.put("url", url);
        payload.put("tag", tag);
        byte[] payloadBytes;
        try {
            payloadBytes = objectMapper.writeValueAsBytes(payload);
        } catch (Exception e) {
            log.warn("Payload push inválido (ignorado): {}", e.getMessage());
            return;
        }
        for (PushSubscription subscription : subscriptions) {
            sendAsync(subscription, payloadBytes);
        }
    }

    private void sendAsync(PushSubscription subscription, byte[] payload) {
        try {
            URI uri = validatedEndpointUri(subscription.getEndpoint());
            byte[] body = encrypt(subscription, payload);
            String jwt = vapidJwt(uri);
            HttpRequest request = HttpRequest.newBuilder(uri)
                    .timeout(SEND_TIMEOUT)
                    .header("Content-Type", "application/octet-stream")
                    .header("Content-Encoding", "aes128gcm")
                    .header("TTL", String.valueOf(TTL_SECONDS))
                    .header("Urgency", "high")
                    .header("Authorization", "vapid t=" + jwt + ", k=" + publicKey)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body))
                    .build();
            http.sendAsync(request, HttpResponse.BodyHandlers.ofString())
                    .whenComplete((response, error) -> {
                        if (error != null) {
                            log.warn("Envio push falhou (ignorado): {}", error.toString());
                            return;
                        }
                        int status = response.statusCode();
                        if (status == 404 || status == 410) {
                            // Subscrição expirada/revogada — deixar de tentar.
                            try {
                                repository.deleteByEndpoint(subscription.getEndpoint());
                            } catch (RuntimeException ex) {
                                log.debug("Não foi possível remover subscrição push expirada: {}", ex.getMessage());
                            }
                        } else if (status >= 300) {
                            log.warn("Serviço de push recusou notificação: HTTP {} (ignorado)", status);
                        }
                    });
        } catch (Exception e) {
            log.warn("Não foi possível preparar envio push (ignorado): {}", e.getMessage());
        }
    }

    /** Endpoint seguro (HTTPS, host allowlist, sem credenciais na URL). */
    private String normalizeEndpoint(String endpoint, boolean forStore) {
        try {
            URI uri = URI.create(endpoint == null ? "" : endpoint.trim());
            if (!uri.isAbsolute() || uri.getHost() == null || uri.getUserInfo() != null || uri.getFragment() != null) {
                throw new IllegalArgumentException("endpoint inválido");
            }
            String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
            if (allowLocalTestEndpoints && isLoopbackHost(uri.getHost())
                    && ("http".equals(scheme) || "https".equals(scheme))) {
                return uri.toString();
            }
            if (!"https".equals(scheme)) {
                throw new IllegalArgumentException("endpoint tem de usar https://");
            }
            String host = uri.getHost().toLowerCase(Locale.ROOT);
            if (!isAllowedPushHost(host)) {
                throw new IllegalArgumentException("host de Web Push não permitido");
            }
            ensurePublicAddresses(host);
            return uri.toString();
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("Endpoint de Web Push inválido: use https de um serviço de push conhecido");
        } catch (Exception e) {
            throw ApiException.badRequest("Endpoint de Web Push inválido");
        }
    }

    private URI validatedEndpointUri(String endpoint) {
        String normalized = normalizeEndpoint(endpoint, false);
        return URI.create(normalized);
    }

    private static boolean isAllowedPushHost(String host) {
        for (String allowed : ALLOWED_PUSH_HOSTS) {
            if (host.equals(allowed) || host.endsWith("." + allowed)) {
                return true;
            }
        }
        // Windows Notification Service usa subdomínios wns2-*.notify.windows.com
        return host.endsWith(".notify.windows.com") && host.matches("^[a-z0-9-]+\\.notify\\.windows\\.com$");
    }

    private static boolean isLoopbackHost(String host) {
        return "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "::1".equals(host);
    }

    /** Rejeita hosts que resolvam para IPs privados/loopback/link-local (SSRF + DNS rebinding). */
    private static void ensurePublicAddresses(String host) throws Exception {
        for (InetAddress address : InetAddress.getAllByName(host)) {
            if (isBlockedAddress(address)) {
                throw new IllegalArgumentException("endpoint resolve para endereço interno");
            }
        }
    }

    private static boolean isBlockedAddress(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress()
                || address.isLinkLocalAddress() || address.isSiteLocalAddress()
                || address.isMulticastAddress()) {
            return true;
        }
        byte[] raw = address.getAddress();
        if (raw.length == 16) {
            int first = raw[0] & 0xFF;
            // IPv6 unique local fc00::/7
            if ((first & 0xFE) == 0xFC) {
                return true;
            }
        }
        return false;
    }

    // ── Encriptação RFC 8291 (aes128gcm) ───────────────────────────────────────

    private byte[] encrypt(PushSubscription subscription, byte[] plaintext) throws Exception {
        ECParameterSpec params = ecParams;
        PublicKey uaPublic = decodePublicKey(subscription.getP256dh(), params);
        byte[] authSecret = B64URL_DECODER.decode(subscription.getAuth().trim());

        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"), random);
        KeyPair ephemeral = generator.generateKeyPair();
        byte[] asPublic = encodeUncompressed((ECPublicKey) ephemeral.getPublic());
        byte[] uaPublicBytes = encodeUncompressed((ECPublicKey) uaPublic);

        KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
        agreement.init(ephemeral.getPrivate());
        agreement.doPhase(uaPublic, true);
        byte[] ecdhSecret = agreement.generateSecret();

        // PRK_key = HKDF-Extract(auth_secret, ecdh_secret)
        byte[] prkKey = hmacSha256(authSecret, ecdhSecret);
        // IKM = HKDF-Expand(PRK_key, "WebPush: info" || 0x00 || ua_public || as_public, 32)
        ByteArrayOutputStream keyInfo = new ByteArrayOutputStream();
        keyInfo.write("WebPush: info".getBytes(StandardCharsets.US_ASCII));
        keyInfo.write(0x00);
        keyInfo.write(uaPublicBytes);
        keyInfo.write(asPublic);
        byte[] ikm = hkdfExpand(prkKey, keyInfo.toByteArray(), 32);

        byte[] salt = new byte[16];
        random.nextBytes(salt);

        // PRK = HKDF-Extract(salt, IKM)
        byte[] prk = hmacSha256(salt, ikm);
        byte[] cek = hkdfExpand(prk,
                "Content-Encoding: aes128gcm\u0000".getBytes(StandardCharsets.US_ASCII), 16);
        byte[] nonce = hkdfExpand(prk,
                "Content-Encoding: nonce\u0000".getBytes(StandardCharsets.US_ASCII), 12);

        // Registo único: payload || 0x02 (delimitador do último registo).
        byte[] record = Arrays.copyOf(plaintext, plaintext.length + 1);
        record[plaintext.length] = 0x02;

        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
        byte[] ciphertext = cipher.doFinal(record);

        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(salt);
        body.write(ByteBuffer.allocate(4).putInt(RECORD_SIZE).array());
        body.write(asPublic.length); // idlen = 65
        body.write(asPublic);
        body.write(ciphertext);
        return body.toByteArray();
    }

    private static byte[] hmacSha256(byte[] key, byte[] data) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }

    private static byte[] hkdfExpand(byte[] prk, byte[] info, int length) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] previous = new byte[0];
        int counter = 1;
        while (out.size() < length) {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(prk, "HmacSHA256"));
            mac.update(previous);
            mac.update(info);
            mac.update((byte) counter);
            previous = mac.doFinal();
            out.write(previous);
            counter++;
        }
        return Arrays.copyOf(out.toByteArray(), length);
    }

    // ── VAPID (RFC 8292) ───────────────────────────────────────────────────────

    private String vapidJwt(URI endpoint) throws Exception {
        String origin = endpoint.getScheme() + "://" + endpoint.getHost()
                + (endpoint.getPort() == -1 ? "" : ":" + endpoint.getPort());
        String header = B64URL.encodeToString(
                "{\"typ\":\"JWT\",\"alg\":\"ES256\"}".getBytes(StandardCharsets.UTF_8));
        long exp = Instant.now().getEpochSecond() + VAPID_LIFETIME_SECONDS;
        String claims = "{\"aud\":\"" + origin + "\",\"exp\":" + exp
                + ",\"sub\":\"" + subject.replace("\"", "") + "\"}";
        String payload = B64URL.encodeToString(claims.getBytes(StandardCharsets.UTF_8));
        String signingInput = header + "." + payload;
        byte[] signature = signJose(signingInput.getBytes(StandardCharsets.US_ASCII), privateKeySpec);
        return signingInput + "." + B64URL.encodeToString(signature);
    }

    private static byte[] signJose(byte[] data, ECPrivateKeySpec spec) throws Exception {
        PrivateKey key = KeyFactory.getInstance("EC").generatePrivate(spec);
        Signature signature = Signature.getInstance("SHA256withECDSA");
        signature.initSign(key);
        signature.update(data);
        return derToJose(signature.sign());
    }

    /** Converte ECDSA DER (SEQUENCE { r, s }) para o formato JOSE r||s (32+32 bytes). */
    private static byte[] derToJose(byte[] der) {
        int offset = 2;
        if ((der[1] & 0x80) != 0) {
            offset += der[1] & 0x7F;
        }
        if (der[offset++] != 0x02) {
            throw new IllegalStateException("Assinatura DER inválida");
        }
        int rLen = der[offset++];
        byte[] r = Arrays.copyOfRange(der, offset, offset + rLen);
        offset += rLen;
        if (der[offset++] != 0x02) {
            throw new IllegalStateException("Assinatura DER inválida");
        }
        int sLen = der[offset++];
        byte[] s = Arrays.copyOfRange(der, offset, offset + sLen);
        byte[] jose = new byte[64];
        copyUnsigned(r, jose, 0);
        copyUnsigned(s, jose, 32);
        return jose;
    }

    private static void copyUnsigned(byte[] src, byte[] dest, int destOffset) {
        int start = 0;
        while (start < src.length - 1 && src[start] == 0) {
            start++;
        }
        int len = src.length - start;
        if (len > 32) {
            throw new IllegalStateException("Componente ECDSA maior que 32 bytes");
        }
        System.arraycopy(src, start, dest, destOffset + (32 - len), len);
    }

    // ── Chaves EC P-256 ────────────────────────────────────────────────────────

    private static ECParameterSpec ecParams() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
            generator.initialize(new ECGenParameterSpec("secp256r1"));
            ECPublicKey key = (ECPublicKey) generator.generateKeyPair().getPublic();
            return key.getParams();
        } catch (Exception e) {
            throw new IllegalStateException("EC P-256 indisponível", e);
        }
    }

    private static PublicKey decodePublicKey(String base64Url, ECParameterSpec params) throws Exception {
        byte[] raw = B64URL_DECODER.decode(base64Url.trim());
        if (raw.length != 65 || raw[0] != 0x04) {
            throw new IllegalArgumentException("Chave pública P-256 inválida");
        }
        BigInteger x = new BigInteger(1, Arrays.copyOfRange(raw, 1, 33));
        BigInteger y = new BigInteger(1, Arrays.copyOfRange(raw, 33, 65));
        return KeyFactory.getInstance("EC").generatePublic(
                new ECPublicKeySpec(new ECPoint(x, y), params));
    }

    private static byte[] encodeUncompressed(ECPublicKey key) {
        byte[] x = toFixed32(key.getW().getAffineX());
        byte[] y = toFixed32(key.getW().getAffineY());
        byte[] out = new byte[65];
        out[0] = 0x04;
        System.arraycopy(x, 0, out, 1, 32);
        System.arraycopy(y, 0, out, 33, 32);
        return out;
    }

    private static byte[] toFixed32(BigInteger value) {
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

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
