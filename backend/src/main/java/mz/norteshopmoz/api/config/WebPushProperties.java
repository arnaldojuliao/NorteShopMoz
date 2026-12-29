package mz.norteshopmoz.api.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Configuração das notificações Web Push (PWA / telemóvel).
 *
 * <p>Sem {@code publicKey}/{@code privateKey} válidos (par VAPID P-256) o canal
 * fica desligado: o endpoint público responde {@code enabled=false} e o
 * frontend não pede permissão ao utilizador. Gere um par com
 * {@code scripts/generate-vapid-keys.mjs} ou {@code npx web-push generate-vapid-keys}.</p>
 */
@ConfigurationProperties(prefix = "app.webpush")
public record WebPushProperties(String publicKey, String privateKey, String subject) {

    /** Assunto VAPID (mailto: ou https:). Obrigatório pelo protocolo quando ativo. */
    public String resolvedSubject() {
        if (subject != null && !subject.isBlank()) {
            return subject.trim();
        }
        return "mailto:suporte@norteshopmoz.com";
    }

    public boolean configured() {
        return publicKey != null && !publicKey.isBlank()
                && privateKey != null && !privateKey.isBlank();
    }
}
