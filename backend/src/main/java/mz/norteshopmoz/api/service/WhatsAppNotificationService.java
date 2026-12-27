package mz.norteshopmoz.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import mz.norteshopmoz.api.config.AppProperties;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderAddress;
import mz.norteshopmoz.api.domain.OrderItem;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.domain.UserAccount;
import mz.norteshopmoz.api.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Notificações WhatsApp — o consumidor que faltava das preferências
 * {@code notifWhatsapp*}.
 *
 * <p>Os toggles existiam em {@code /configuracoes} e eram gravados na conta,
 * mas nada os lia: o cliente ligava "atualizações por WhatsApp" e não recebia
 * nada. Este serviço envia as atualizações de estado do pedido (e a confirmação
 * de criação) para o provedor configurado em {@code app.whatsapp.provider}:</p>
 *
 * <ul>
 *   <li>{@code generic} (omissão) — qualquer endpoint {@code POST {to, message}}
 *       com Bearer opcional (Confirme.io, adaptador próprio, etc.) em
 *       {@code app.whatsapp.api-url}.</li>
 *   <li>{@code cloud} — WhatsApp Cloud API oficial da Meta
 *       ({@code POST https://graph.facebook.com/{version}/{phone-number-id}/messages}).
 *       Envia texto livre ou, quando {@code app.whatsapp.template-name} está
 *       definido, um template aprovado com o texto como parâmetro {@code {{1}}}.</li>
 * </ul>
 *
 * <h2>Quem recebe</h2>
 *
 * <p>Só contas registadas com {@code notifWhatsappOrder=true} e telefone na
 * conta. Pedidos de convidado <strong>não</strong> recebem WhatsApp — nunca houve
 * consentimento (o telefone da morada é para o entregador, não é um opt-in de
 * marketing/mensagens). O email continua a ser o canal garantido de todos.</p>
 *
 * <h2>Falha aberta</h2>
 *
 * <p>Igual ao email: uma falha do WhatsApp (provedor em baixo, cota esgotada)
 * é logada e ignorada — nunca atrasa o pedido nem substitui o email. Sem
 * {@code api-url} configurada, o serviço loga em DEBUG (modo dev) e sai.</p>
 */
@Service
public class WhatsAppNotificationService {

    private static final Logger log = LoggerFactory.getLogger(WhatsAppNotificationService.class);

    /** Timeout do POST ao provedor — mensagens são best-effort. */
    private static final Duration SEND_TIMEOUT = Duration.ofSeconds(5);

    /** Raiz do Graph API da Meta (sobrepõe-se com WHATSAPP_API_URL em modo cloud). */
    private static final String META_BASE_URL = "https://graph.facebook.com";
    /** Versão do Graph API usada quando WHATSAPP_API_VERSION está vazio. */
    private static final String DEFAULT_META_API_VERSION = "v21.0";
    /** Idioma por omissão do template aprovado (pt_PT). */
    private static final String DEFAULT_TEMPLATE_LANGUAGE = "pt_PT";

    private enum Provider { GENERIC, CLOUD }

    private final UserRepository userRepository;
    private final Provider provider;
    /** Endpoint genérico (provider=generic). Null quando cloud/desligado. */
    private final String apiUrl;
    /** Endpoint completo da Cloud API (provider=cloud). Null quando generic/desligado. */
    private final String cloudEndpoint;
    private final String apiToken;
    /** Template aprovado para mensagens iniciadas pela empresa (null = texto livre). */
    private final String templateName;
    private final String templateLanguage;
    /** Número do admin para avisos operacionais (null = só email). */
    private final String adminPhone;
    private final String storeBaseUrl;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient http;

    public WhatsAppNotificationService(UserRepository userRepository, AppProperties props) {
        this.userRepository = userRepository;
        AppProperties.Whatsapp cfg = props == null ? null : props.whatsapp();
        this.provider = resolveProvider(cfg == null ? null : cfg.provider());
        this.apiToken = blankToNull(cfg == null ? null : cfg.apiToken());
        this.adminPhone = cfg == null ? null : normalizePhone(cfg.adminPhone());
        String configuredUrl = blankToNull(cfg == null ? null : cfg.apiUrl());
        String configuredTemplate = blankToNull(cfg == null ? null : cfg.templateName());
        String configuredLang = blankToNull(cfg == null ? null : cfg.templateLanguage());

        if (provider == Provider.CLOUD) {
            this.apiUrl = null;
            String phoneNumberId = blankToNull(cfg == null ? null : cfg.phoneNumberId());
            String version = blankToNull(cfg == null ? null : cfg.apiVersion());
            if (version == null) {
                version = DEFAULT_META_API_VERSION;
            }
            // Em cloud, api-url é opcional: se definido substitui a base da Meta
            // (proxy/sandbox); caso contrário usa-se graph.facebook.com.
            String base = configuredUrl == null
                    ? META_BASE_URL : configuredUrl.replaceAll("/+$", "");
            // A Cloud API exige token e phone-number-id: sem ambos o canal fica
            // desligado em vez de fazer POSTs que a Meta recusaria sempre.
            this.cloudEndpoint = (apiToken != null && phoneNumberId != null)
                    ? base + "/" + version + "/" + phoneNumberId + "/messages"
                    : null;
            this.templateName = configuredTemplate;
            this.templateLanguage = configuredLang == null ? DEFAULT_TEMPLATE_LANGUAGE : configuredLang;
            if (cloudEndpoint == null) {
                log.warn("Canal WhatsApp Cloud API desligado — falta WHATSAPP_API_TOKEN ou "
                        + "WHATSAPP_PHONE_NUMBER_ID (preferências guardadas, sem envio)");
            } else {
                log.info("Canal WhatsApp Cloud API ligado ({}/{}){}", version, phoneNumberId,
                        templateName == null
                                ? " — texto livre (só dentro da janela de 24h)"
                                : " — template " + templateName);
            }
        } else {
            this.apiUrl = configuredUrl;
            this.cloudEndpoint = null;
            this.templateName = null;
            this.templateLanguage = DEFAULT_TEMPLATE_LANGUAGE;
            if (apiUrl == null) {
                log.info("Canal WhatsApp desligado (WHATSAPP_API_URL vazio) — preferências guardadas, sem envio");
            }
        }
        // Base dos links de acompanhamento (a mesma que o email usa nos seus links).
        String mailBase = props != null && props.mail() != null && props.mail().baseUrl() != null
                && !props.mail().baseUrl().isBlank()
                        ? props.mail().baseUrl().replaceAll("/+$", "") : "";
        this.storeBaseUrl = mailBase;
        this.http = HttpClient.newBuilder()
                .connectTimeout(SEND_TIMEOUT)
                .build();
    }

    /** true quando o provedor está configurado (o frontend pode usar para mostrar o canal como ativo). */
    public boolean enabled() {
        return provider == Provider.CLOUD ? cloudEndpoint != null : apiUrl != null;
    }

    private static Provider resolveProvider(String raw) {
        if (raw != null) {
            String value = raw.trim();
            if (value.equalsIgnoreCase("cloud") || value.equalsIgnoreCase("meta")) {
                return Provider.CLOUD;
            }
            if (!value.isEmpty() && !value.equalsIgnoreCase("generic")) {
                log.warn("WHATSAPP_PROVIDER desconhecido ('{}') — a usar provider=generic", value);
            }
        }
        return Provider.GENERIC;
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    /**
     * Envia a atualização de estado de um pedido (best-effort, assíncrono).
     * Chamado após o commit — um rollback nunca pode ter notificado o cliente.
     */
    public void sendOrderStatusUpdate(Order order) {
        if (order == null) {
            return;
        }
        String message = "Pedido " + order.getId() + ": " + statusLabel(order)
                + (order.getTrackingCode() == null ? "" : " — tracking " + order.getTrackingCode())
                + ". Acompanhe em " + storeBaseUrl() + "/pedido/" + order.getId();
        sendToOrderCustomer(order, message);
    }

    /** Confirmação de criação do pedido (mesma política do email: após commit). */
    public void sendOrderConfirmation(Order order) {
        if (order == null) {
            return;
        }
        String message = "Recebemos o seu pedido " + order.getId() + " (total "
                + order.getTotal() + " MT). Estado: " + statusLabel(order)
                + ". Acompanhe em " + storeBaseUrl() + "/pedido/" + order.getId();
        sendToOrderCustomer(order, message);
    }

    private void sendToOrderCustomer(Order order, String message) {
        if (!enabled() || order.getUserId() == null || order.getUserId().isBlank()) {
            return; // desligado, ou pedido de convidado (sem preferências conhecidas)
        }
        try {
            Optional<UserAccount> user = userRepository.findById(order.getUserId());
            if (user.isEmpty() || !user.get().isNotifWhatsappOrder()) {
                return;
            }
            String phone = normalizePhone(user.get().getPhone());
            if (phone == null) {
                log.debug("Sem telefone na conta {} — WhatsApp ignorado", order.getUserId());
                return;
            }
            send(phone, message);
        } catch (RuntimeException e) {
            log.warn("Falha ao preparar WhatsApp do pedido {} (ignorado)", order.getId(), e);
        }
    }

    /**
     * O link de pagamento foi publicado pelo admin — avisa o cliente que já
     * pode pagar (mesmas preferências do canal; best-effort).
     */
    public void sendPaymentLinkReady(Order order) {
        if (order == null || order.getCheckoutUrl() == null || order.getCheckoutUrl().isBlank()) {
            return;
        }
        String message = "O link de pagamento do pedido " + order.getId()
                + " já está pronto: " + order.getCheckoutUrl();
        sendToOrderCustomer(order, message);
    }

    /**
     * Aviso ao ADMIN: um pedido ficou em «Aguarda pagamento» sem link do
     * gateway. O email é o canal garantido
     * ({@link EmailService#sendPaymentLinkRequest}); este é o empurrão no
     * telemóvel para o link ser colado depressa — o stock está reservado e o
     * prazo do cliente já corre.
     *
     * <p>Sem {@code app.whatsapp.admin-phone} configurado não envia nada (só
     * loga em DEBUG): não há destinatário a inventar.</p>
     */
    public void sendPaymentLinkRequestToAdmin(Order order) {
        if (order == null) {
            return;
        }
        if (!enabled() || adminPhone == null) {
            log.debug("Aviso de link de pagamento ao admin não enviado (canal ou número em falta) — pedido {}",
                    order.getId());
            return;
        }
        OrderAddress a = order.getAddress();
        String resumo = resumoItens(order);
        String message = "Pedido " + order.getId() + " sem link de pagamento"
                + (resumo.isEmpty() ? "" : ": " + resumo)
                + ". Total " + order.getTotal() + " MT"
                + (a == null || a.getPhone() == null || a.getPhone().isBlank()
                        ? "" : " — cliente " + a.getPhone())
                + ". Cole o link em " + storeBaseUrl() + "/admin";
        send(adminPhone, message);
    }

    /** «2× Camisola, 1× Boné» — o suficiente para o admin saber do que se trata. */
    private static String resumoItens(Order order) {
        if (order.getItems() == null || order.getItems().isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        int n = 0;
        for (OrderItem item : order.getItems()) {
            if (n == 3) {
                sb.append(", …");
                break;
            }
            if (n > 0) {
                sb.append(", ");
            }
            sb.append(item.getQty()).append("× ").append(item.getName());
            n++;
        }
        return sb.toString();
    }

    /**
     * POST assíncrono ao provedor — o resultado só interessa ao log.
     *
     * <p>No modo genérico o corpo é {@code {to, message}}; no modo cloud é o
     * payload da WhatsApp Cloud API (texto livre ou template aprovado).</p>
     */
    private void send(String to, String message) {
        if (!enabled()) {
            return;
        }
        try {
            URI uri;
            Map<String, Object> payload;
            if (provider == Provider.CLOUD) {
                uri = URI.create(cloudEndpoint);
                payload = cloudPayload(to, message);
            } else {
                uri = URI.create(apiUrl);
                payload = new LinkedHashMap<>();
                payload.put("to", to);
                payload.put("message", message);
            }
            HttpRequest.Builder builder = HttpRequest.newBuilder(uri)
                    .timeout(SEND_TIMEOUT)
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload)));
            if (apiToken != null) {
                builder.header("Authorization", "Bearer " + apiToken);
            }
            http.sendAsync(builder.build(), HttpResponse.BodyHandlers.ofString())
                    .whenComplete((response, error) -> {
                        if (error != null) {
                            log.warn("Envio WhatsApp falhou (ignorado): {}", error.toString());
                        } else if (response.statusCode() >= 300) {
                            log.warn("Envio WhatsApp recusado pelo provedor: HTTP {} {} (ignorado)",
                                    response.statusCode(), truncate(response.body()));
                        } else {
                            log.info("WhatsApp enviado para {}…", to.substring(0, Math.min(6, to.length())));
                        }
                    });
        } catch (Exception e) {
            log.warn("Envio WhatsApp falhou (ignorado)", e);
        }
    }

    /**
     * Corpo da WhatsApp Cloud API: template aprovado quando configurado (o texto
     * vai como parâmetro {@code {{1}}} do corpo), senão texto livre.
     */
    private Map<String, Object> cloudPayload(String to, String message) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("messaging_product", "whatsapp");
        payload.put("recipient_type", "individual");
        payload.put("to", to);
        if (templateName != null) {
            payload.put("type", "template");
            Map<String, Object> template = new LinkedHashMap<>();
            template.put("name", templateName);
            template.put("language", Map.of("code", templateLanguage));
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("type", "body");
            body.put("parameters", List.of(Map.of("type", "text", "text", message)));
            template.put("components", List.of(body));
            payload.put("template", template);
        } else {
            payload.put("type", "text");
            Map<String, Object> text = new LinkedHashMap<>();
            text.put("preview_url", false);
            text.put("body", message);
            payload.put("text", text);
        }
        return payload;
    }

    /** Resposta do provedor no log sem despejar corpos enormes. */
    private static String truncate(String value) {
        if (value == null) {
            return "";
        }
        return value.length() <= 300 ? value : value.substring(0, 300) + "…";
    }

    /** Rótulo do estado (o mesmo que o frontend mostra). */
    private static String statusLabel(Order order) {
        OrderStatus status = order.getStatus();
        return status == null ? "" : status.getLabel();
    }

    private String storeBaseUrl() {
        return storeBaseUrl;
    }

    /** Só dígitos; null se não parecer um número de telefone. */
    private static String normalizePhone(String phone) {
        if (phone == null || phone.isBlank()) {
            return null;
        }
        String digits = phone.replaceAll("[^0-9]", "");
        return digits.length() >= 9 ? digits : null;
    }
}
