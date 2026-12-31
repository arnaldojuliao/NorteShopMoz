package mz.norteshopmoz.api.service;

import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Locale;
import java.util.Set;
import javax.imageio.ImageIO;
import mz.norteshopmoz.api.exception.ApiException;

/**
 * Validação de imagens por assinatura mágica e reencodificação quando o JDK
 * consegue descodificar (JPEG/PNG/GIF), removendo payloads/polyglots.
 */
public final class ImageValidation {

    public static final Set<String> ALLOWED_MIME = Set.of(
            "image/jpeg", "image/png", "image/webp", "image/gif", "image/avif");

    private ImageValidation() {
    }

    /** Detecta o tipo real pelos primeiros bytes; null se não for imagem suportada. */
    public static String detectMime(byte[] bytes) {
        if (bytes == null || bytes.length < 12) {
            return null;
        }
        if ((bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if ((bytes[0] & 0xFF) == 0x89 && bytes[1] == 'P' && bytes[2] == 'N' && bytes[3] == 'G'
                && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A) {
            return "image/png";
        }
        String ascii6 = new String(bytes, 0, 6, java.nio.charset.StandardCharsets.US_ASCII);
        if ("GIF87a".equals(ascii6) || "GIF89a".equals(ascii6)) {
            return "image/gif";
        }
        if (bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return "image/webp";
        }
        String ascii12 = new String(bytes, 0, Math.min(12, bytes.length),
                java.nio.charset.StandardCharsets.US_ASCII);
        if (bytes.length >= 12 && ascii12.substring(4).startsWith("ftyp")) {
            String box = new String(bytes, 8, 4, java.nio.charset.StandardCharsets.US_ASCII)
                    .toLowerCase(Locale.ROOT);
            if ("avif".equals(box) || "avis".equals(box) || "mif1".equals(box)) {
                return "image/avif";
            }
        }
        return null;
    }

    /**
     * Valida que os bytes são uma imagem permitida e, para formatos descodificáveis
     * pelo JDK, reencoda para PNG/JPEG de modo a remover metadata/polyglot.
     *
     * @return resultado com bytes saneados e MIME real
     */
    public static ValidatedImage validate(byte[] bytes, Set<String> allowedMimes) {
        if (bytes == null || bytes.length == 0) {
            throw ApiException.badRequest("Imagem vazia");
        }
        String detected = detectMime(bytes);
        if (detected == null || !ALLOWED_MIME.contains(detected)
                || (allowedMimes != null && !allowedMimes.contains(detected))) {
            throw ApiException.badRequest("Conteúdo não é uma imagem válida/permitida");
        }
        if ("image/jpeg".equals(detected) || "image/png".equals(detected) || "image/gif".equals(detected)) {
            try {
                BufferedImage image = ImageIO.read(new ByteArrayInputStream(bytes));
                if (image == null || image.getWidth() <= 0 || image.getHeight() <= 0) {
                    throw ApiException.badRequest("Imagem inválida");
                }
                if (image.getWidth() > 8000 || image.getHeight() > 8000) {
                    throw ApiException.badRequest("Imagem demasiado grande");
                }
                boolean jpeg = "image/jpeg".equals(detected);
                BufferedImage safe = new BufferedImage(image.getWidth(), image.getHeight(),
                        jpeg ? BufferedImage.TYPE_INT_RGB : BufferedImage.TYPE_INT_ARGB);
                Graphics2D g = safe.createGraphics();
                try {
                    if (jpeg) {
                        g.setColor(java.awt.Color.WHITE);
                        g.fillRect(0, 0, safe.getWidth(), safe.getHeight());
                    }
                    g.drawImage(image, 0, 0, null);
                } finally {
                    g.dispose();
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (!ImageIO.write(safe, jpeg ? "jpg" : "png", out)) {
                    throw ApiException.badRequest("Imagem inválida");
                }
                return new ValidatedImage(out.toByteArray(), jpeg ? "image/jpeg" : "image/png");
            } catch (ApiException e) {
                throw e;
            } catch (Exception e) {
                throw ApiException.badRequest("Imagem inválida");
            }
        }
        return new ValidatedImage(bytes, detected);
    }

    public static String extensionFor(String mime) {
        return switch (mime) {
            case "image/jpeg" -> ".jpg";
            case "image/png" -> ".png";
            case "image/webp" -> ".webp";
            case "image/gif" -> ".gif";
            case "image/avif" -> ".avif";
            default -> "";
        };
    }

    public static String mimeForExtension(String ext) {
        return switch (ext == null ? "" : ext.toLowerCase(Locale.ROOT)) {
            case "jpg", "jpeg" -> "image/jpeg";
            case "png" -> "image/png";
            case "webp" -> "image/webp";
            case "gif" -> "image/gif";
            case "avif" -> "image/avif";
            default -> "";
        };
    }

    public record ValidatedImage(byte[] bytes, String mime) {}
}
