package mz.norteshopmoz.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.UUID;
import mz.norteshopmoz.api.exception.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

/**
 * Envio de imagens de produto para a Cloudinary (armazenamento + CDN) via API
 * REST oficial (upload assinado com SHA-1), usando apenas o {@link HttpClient}
 * do JDK — sem dependência externa.
 *
 * <p>Credenciais configuráveis via {@code CLOUDINARY_CLOUD_NAME},
 * {@code CLOUDINARY_API_KEY} e {@code CLOUDINARY_API_SECRET} — em produção devem
 * vir de variáveis de ambiente.</p>
 */
@Service
public class CloudinaryService {

    private static final String API_BASE = "https://api.cloudinary.com/v1_1/";
    private static final String FOLDER = "norteshopmoz/products";
    private static final String FOLDER_AVATARS = "norteshopmoz/avatars";
    /**
     * Transformações aplicadas às URLs: formato automático (WebP/AVIF), qualidade
     * otimizada e largura máxima de 1600px (o next/image redimensiona a partir daí).
     */
    private static final String TRANSFORMATIONS = "f_auto,q_auto,w_1600";
    /** Avatares: pequenos por natureza — 400px chega para o header/nav. */
    private static final String TRANSFORMATIONS_AVATARS = "f_auto,q_auto,w_400";

    private final HttpClient http;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final String cloudName;
    private final String apiKey;
    private final String apiSecret;

    public CloudinaryService(
            @Value("${app.cloudinary.cloud-name:}") String cloudName,
            @Value("${app.cloudinary.api-key:}") String apiKey,
            @Value("${app.cloudinary.api-secret:}") String apiSecret) {
        this.cloudName = cloudName;
        this.apiKey = apiKey;
        this.apiSecret = apiSecret;
        this.http = buildHttpClient();
    }

    /**
     * Cliente HTTP que respeita as variáveis de proxy padrão (HTTPS_PROXY/HTTP_PROXY)
     * quando presentes — caso contrário liga diretamente. O HttpClient do JDK não lê
     * variáveis de ambiente sozinho, ao contrário de curl.
     */
    private static HttpClient buildHttpClient() {
        HttpClient.Builder builder = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10));
        String proxyUrl = firstNonBlank(System.getenv("HTTPS_PROXY"), System.getenv("https_proxy"));
        if (proxyUrl == null) {
            proxyUrl = firstNonBlank(System.getenv("HTTP_PROXY"), System.getenv("http_proxy"));
        }
        if (proxyUrl != null) {
            try {
                URI uri = URI.create(proxyUrl);
                int port = uri.getPort() == -1 ? 8080 : uri.getPort();
                builder.proxy(ProxySelector.of(new InetSocketAddress(uri.getHost(), port)));
            } catch (IllegalArgumentException ignored) {
                // URL de proxy inválida — segue sem proxy.
            }
        }
        return builder.build();
    }

    private static String firstNonBlank(String a, String b) {
        return a != null && !a.isBlank() ? a : (b != null && !b.isBlank() ? b : null);
    }

    /** Verdadeiro quando as três credenciais estão preenchidas (upload na nuvem). */
    public boolean isConfigured() {
        return !cloudName.isEmpty() && !apiKey.isEmpty() && !apiSecret.isEmpty();
    }

    /**
     * Envia o ficheiro para a Cloudinary (pasta de produtos) e devolve a URL
     * pública segura (HTTPS) para usar na lista {@code images} do produto.
     */
    public String upload(MultipartFile file) {
        try {
            return uploadBytes(file.getBytes(), file.getContentType(), file.getOriginalFilename(),
                    FOLDER, TRANSFORMATIONS);
        } catch (IOException e) {
            throw ApiException.badRequest("Não foi possível ler a imagem enviada");
        }
    }

    /**
     * Envia a foto de perfil (bytes de uma data URL) para a Cloudinary e devolve
     * o link público. A base de dados guarda apenas este link — nunca o base64.
     */
    public String uploadAvatar(byte[] bytes, String contentType) {
        return uploadBytes(bytes, contentType, "avatar" + extensionOf(contentType),
                FOLDER_AVATARS, TRANSFORMATIONS_AVATARS);
    }

    /** Núcleo do upload: multipart assinado + parse da secure_url + transformações. */
    private String uploadBytes(byte[] fileBytes, String contentType, String filename,
            String folder, String transformations) {
        try {
            // Defesa em profundidade: valida assinatura mágica e reencoda quando
            // possível, ignorando o Content-Type declarado pelo cliente.
            ImageValidation.ValidatedImage image = ImageValidation.validate(fileBytes, ImageValidation.ALLOWED_MIME);
            String detectedMime = image.mime();
            String safeFilename = sanitizeFilename(filename);
            if (safeFilename == null || safeFilename.isBlank() || !safeFilename.contains(".")) {
                safeFilename = "imagem" + ImageValidation.extensionFor(detectedMime);
            }
            fileBytes = image.bytes();
            String timestamp = String.valueOf(System.currentTimeMillis() / 1000);
            // Assinatura: parâmetros ordenados por nome (sem file/api_key/cloud_name/signature)
            // concatenados + api_secret, com hash SHA-1.
            String params = "folder=" + folder + "&timestamp=" + timestamp;
            String signature = sha1(params + apiSecret);

            String boundary = "----NSM" + UUID.randomUUID();
            byte[] body = multipartBody(boundary, fileBytes, detectedMime, safeFilename, folder, timestamp, signature);

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(API_BASE + cloudName + "/image/upload"))
                    .timeout(Duration.ofSeconds(30))
                    .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body))
                    .build();

            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw ApiException.badRequest(
                        "A Cloudinary rejeitou a imagem (HTTP " + response.statusCode() + ")");
            }
            String url = objectMapper.readTree(response.body()).path("secure_url").asText(null);
            if (url == null || url.isBlank()) {
                throw ApiException.badRequest("A Cloudinary não devolveu uma URL válida");
            }
            URI parsed = URI.create(url);
            if (!"https".equalsIgnoreCase(parsed.getScheme())
                    || parsed.getHost() == null
                    || !parsed.getHost().toLowerCase(java.util.Locale.ROOT).endsWith("res.cloudinary.com")) {
                throw ApiException.badRequest("A Cloudinary devolveu uma URL inválida");
            }
            return withTransformations(url, transformations);
        } catch (IOException e) {
            throw ApiException.badRequest("Não foi possível enviar a imagem para a Cloudinary");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ApiException.badRequest("Não foi possível enviar a imagem para a Cloudinary");
        }
    }

    /** Insere as transformações na URL após o segmento /image/upload/. */
    private static String withTransformations(String url, String transformations) {
        String marker = "/image/upload/";
        int idx = url.indexOf(marker);
        if (idx < 0) {
            return url;
        }
        int insertAt = idx + marker.length();
        return url.substring(0, insertAt) + transformations + "/" + url.substring(insertAt);
    }

    /** Extensão para o filename a partir do tipo MIME (Cloudinary detecta o formato real). */
    private static String extensionOf(String contentType) {
        if (contentType == null) return "";
        return switch (contentType) {
            case "image/webp" -> ".webp";
            case "image/png" -> ".png";
            case "image/jpeg" -> ".jpg";
            case "image/gif" -> ".gif";
            default -> "";
        };
    }

    /** Corpo multipart/form-data: campos de texto + o ficheiro binário. */
    private byte[] multipartBody(String boundary, byte[] fileBytes, String contentType, String filename,
            String folder, String timestamp, String signature) throws IOException {
        StringBuilder sb = new StringBuilder();
        addField(sb, boundary, "api_key", apiKey);
        addField(sb, boundary, "timestamp", timestamp);
        addField(sb, boundary, "folder", folder);
        addField(sb, boundary, "signature", signature);
        sb.append("--").append(boundary).append("\r\n");
        sb.append("Content-Disposition: form-data; name=\"file\"; filename=\"")
                .append(sanitizeFilename(filename)).append("\"\r\n");
        sb.append("Content-Type: ")
                .append(safeContentType(contentType))
                .append("\r\n\r\n");

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(sb.toString().getBytes(StandardCharsets.UTF_8));
        out.write(fileBytes);
        out.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return out.toByteArray();
    }

    private static void addField(StringBuilder sb, String boundary, String name, String value) {
        sb.append("--").append(boundary).append("\r\n");
        sb.append("Content-Disposition: form-data; name=\"").append(name).append("\"\r\n\r\n");
        sb.append(value).append("\r\n");
    }

    private static String sanitizeFilename(String name) {
        String base = name == null ? "imagem.jpg" : name.replaceAll("[^\\w.\\-]", "_");
        return base.isBlank() ? "imagem.jpg" : base;
    }

    private static String safeContentType(String contentType) {
        if (contentType == null) {
            return "application/octet-stream";
        }
        String normalized = contentType.trim().toLowerCase(java.util.Locale.ROOT);
        if (!ImageValidation.ALLOWED_MIME.contains(normalized)) {
            throw ApiException.badRequest("Tipo de imagem inválido");
        }
        return normalized;
    }

    private static String sha1(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-1");
            return HexFormat.of().formatHex(digest.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-1 indisponível", e);
        }
    }
}
