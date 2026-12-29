package mz.norteshopmoz.api.config;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Configuração tipada do prefixo `app.*`
 * (JWT + CORS + email + login social + cookies + pagamentos).
 */
@ConfigurationProperties(prefix = "app")
public record AppProperties(Jwt jwt, Cors cors, Mail mail, Social social, Cookie cookie, Payments payments,
                            Audit audit, Whatsapp whatsapp, Supabase supabase) {

    /**
     * Configuração do Supabase Auth (emissor dos tokens de identidade).
     *
     * <p>O Spring Boot continua a ser a fonte de verdade para role, bloqueios
     * ({@code banned}) e dados de negócio; o Supabase só emite o JWT assimétrico
     * validado aqui via JWKS. {@code url} vazio = validação Supabase desligada
     * (fluxo legado de cookies/JWT local continua a funcionar).</p>
     *
     * <ul>
     *   <li>{@code url} — URL do projeto Supabase (ex.: {@code https://abc.supabase.co}).</li>
     *   <li>{@code jwksUrl} — opcional; por omissão {@code <url>/auth/v1/.well-known/jwks.json}.</li>
     *   <li>{@code issuer} — opcional; por omissão {@code <url>/auth/v1}.</li>
     *   <li>{@code audience} — por omissão {@code authenticated}.</li>
     *   <li>{@code serviceRoleKey} — reservado para operações administrativas
     *       futuras (nunca usado no browser nem exposto no frontend).</li>
     * </ul>
     */
    public record Supabase(String url, String jwksUrl, String issuer, String audience, String serviceRoleKey) {

        private static String trimSlashes(String value) {
            return value == null ? "" : value.trim().replaceAll("/+$", "");
        }

        private static boolean hasText(String value) {
            return value != null && !value.isBlank();
        }

        /** Verdadeiro quando há URL (ou JWKS) configurado para validar tokens. */
        public boolean enabled() {
            return hasText(url) || hasText(jwksUrl);
        }

        /** URL efetiva do conjunto de chaves públicas (JWKS). */
        public String resolvedJwksUrl() {
            if (hasText(jwksUrl)) {
                return trimSlashes(jwksUrl);
            }
            String base = trimSlashes(url);
            return base.isEmpty() ? "" : base + "/auth/v1/.well-known/jwks.json";
        }

        /** Emissor esperado no claim {@code iss}. */
        public String resolvedIssuer() {
            if (hasText(issuer)) {
                // Remove apenas a barra final (o issuer do Supabase não tem slash).
                return trimSlashes(issuer);
            }
            String base = trimSlashes(url);
            return base.isEmpty() ? "" : base + "/auth/v1";
        }

        /** Audiência esperada no claim {@code aud}. */
        public String resolvedAudience() {
            return hasText(audience) ? audience.trim() : "authenticated";
        }
    }

    /** Configuração Supabase segura mesmo quando o bloco não foi ligado. */
    public Supabase supabaseConfig() {
        return supabase != null ? supabase
                : new Supabase(null, null, null, null, null);
    }

    public record Jwt(String secret, long expirationSeconds, long refreshExpirationSeconds) {
        public Duration expiration() {
            return Duration.ofSeconds(expirationSeconds);
        }

        public Duration refreshExpiration() {
            return Duration.ofSeconds(refreshExpirationSeconds);
        }
    }

    public record Cors(List<String> allowedOrigins) {}

    /** Email transacional (Resend). `resendApiKey` vazio → modo dev (não envia). */
    public record Mail(String resendApiKey, String from, String baseUrl) {}

    /**
     * Login social (Google/Facebook). IDs vazios → funcionalidade desativada
     * (o frontend oculta os botões quando as variáveis NEXT_PUBLIC_* faltam).
     */
    public record Social(String googleClientId, String facebookAppId, String facebookAppSecret) {}

    /** Configuração de cookies seguros para JWT. */
    public record Cookie(boolean secure, String domain) {
        // secure=true em produção (HTTPS), false em dev (HTTP localhost)
        // domain=vazio para localhost, ex: ".norteshopmoz.com" para subdomínios em produção
    }

    /**
     * Gateway de pagamento (Debito Pay — M-Pesa / e-Mola / mKesh / cartão).
     *
     * <p>{@code mode=simulated} (omissão) usa o gateway simulado — só em
     * dev/testes, nunca em produção. {@code mode=live} registra o adaptador real
     * ({@link mz.norteshopmoz.api.service.DebitoPayPaymentGateway}) e exige
     * {@code api-key}, {@code merchant-id} e {@code wallet-code}: sem eles a
     * aplicação <strong>não arranca</strong>, porque um gateway "live" sem
     * credenciais aceitaria pedidos que nunca chegariam a ser cobrados.</p>
     *
     * <ul>
     *   <li>{@code base-url} — raiz da API do provedor (omissão:
     *       {@code https://api.debitopay.com/functions/v1}); em sandbox usa-se
     *       a mesma URL com uma chave {@code sk_sandbox_…}.</li>
     *   <li>{@code api-key} — chave do comerciante ({@code sk_live_…} ou
     *       {@code sk_sandbox_…}), enviada em {@code Authorization: Bearer …}.</li>
     *   <li>{@code merchant-id} / {@code wallet-code} — identificadores públicos
     *       do merchant (UUID) e da carteira (código de 5 dígitos) obtidos em
     *       Debito Pay &gt; Settings &gt; API.</li>
     *   <li>{@code webhook-secret} — segredo partilhado que assina as notificações
     *       assíncronas ({@code POST /api/payments/webhook}, cabeçalhos
     *       {@code X-DebitoPay-Signature} e {@code X-DebitoPay-Timestamp}).
     *       Vazio → o endpoint responde 503 e nenhum pedido é confirmado por essa
     *       via (nunca aceita notificações não assinadas).</li>
     *   <li>{@code webhook-url} / {@code return-url} — URLs públicos da loja (para
     *       onde o provedor notifica e para onde devolve o cliente depois de pagar).
     *       O webhook configura-se no painel da Debito Pay; {@code return-url} é
     *       enviado em cada pagamento.</li>
     * </ul>
     */
    public record Payments(String mode, String baseUrl, String apiKey, String merchantId,
                           String walletCode, String webhookSecret, String webhookUrl,
                           String returnUrl, long timeoutMs) {

        /** Timeout de cada chamada ao gateway (ligação e resposta). */
        public Duration timeout() {
            return Duration.ofMillis(timeoutMs > 0 ? timeoutMs : 15_000);
        }

        /** Verdadeiro quando a integração real está ativa. */
        public boolean live() {
            return "live".equalsIgnoreCase(mode);
        }
    }

    /**
     * Export opcional de auditoria para um destino externo (SIEM — Elastic,
     * Splunk, Datadog, endpoint próprio). {@code webhook-url} vazio → desligado:
     * os eventos continuam a ir para o log {@code AUDIT} (o padrão de sempre).
     * Falhas de entrega são apenas logadas — a auditoria nunca pode derrubar o
     * fluxo que está a auditar.
     */
    public record Audit(String webhookUrl) {}

    /**
     * Canal de notificações WhatsApp, consumidor das preferências
     * {@code notifWhatsapp*} que o utilizador já podia ligar em
     * {@code /configuracoes} (e que eram gravadas sem consumidor).
     *
     * <p>Dois modos, escolhidos por {@code provider} (env
     * {@code WHATSAPP_PROVIDER}):</p>
     * <ul>
     *   <li>{@code generic} (omissão) — qualquer provedor com um {@code POST}
     *       JSON {@code {to, message}} e um {@code Bearer} serve (Confirme.io,
     *       Twilio via adaptador, endpoint próprio), configurado em
     *       {@code api-url}.</li>
     *   <li>{@code cloud} (ou {@code meta}) — WhatsApp Cloud API oficial da
     *       Meta: {@code POST https://graph.facebook.com/{api-version}/
     *       {phone-number-id}/messages} com {@code Authorization: Bearer
     *       {api-token}}. Exige {@code phoneNumberId} e {@code apiToken};
     *       {@code api-url} é opcional e, se definido, substitui a base
     *       {@code https://graph.facebook.com} (proxy/sandbox). Sem
     *       {@code templateName} envia texto livre (só aceite dentro da janela
     *       de 24h após o cliente escrever); com {@code templateName} envia um
     *       template aprovado com o texto como parâmetro {@code {{1}}} do
     *       corpo.</li>
     * </ul>
     *
     * <p>Sem credenciais válidas o canal fica desligado (o backend loga em vez
     * de enviar; o email continua a ser o canal garantido). Falha aberta —
     * nunca bloqueia o pedido nem o email por causa do WhatsApp.</p>
     */
    public record Whatsapp(String provider, String apiUrl, String apiToken,
                           String phoneNumberId, String apiVersion, String templateName,
                           String templateLanguage) {}
}
