package mz.norteshopmoz.api.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import mz.norteshopmoz.api.config.AppProperties;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.domain.PaymentAttempt;
import mz.norteshopmoz.api.domain.PaymentIncident;
import mz.norteshopmoz.api.domain.WebhookEvent;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.OrderRepository;
import mz.norteshopmoz.api.repository.PaymentAttemptRepository;
import mz.norteshopmoz.api.repository.WebhookEventRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Confirmações assíncronas do gateway de pagamento (webhooks da Debito Pay).
 *
 * <p>Segurança: HMAC-SHA256 obrigatório sobre {@code timestamp + "." + corpo},
 * timestamp obrigatório e recente (anti-replay), deduplicação durável por
 * evento, montante e moeda obrigatórios, lock pessimista na linha do pedido
 * para serializar com cancelamentos/retries e reconciliação de referências
 * antigas via {@code payment_attempts}.</p>
 */
@Service
public class PaymentWebhookService {

    private static final Logger log = LoggerFactory.getLogger(PaymentWebhookService.class);

    private static final String EVENT_PAYMENT_COMPLETED = "payment.completed";
    private static final String EVENT_PAYMENT_FAILED = "payment.failed";
    /** Janela máxima de tolerância para o timestamp assinado. */
    private static final Duration MAX_TIMESTAMP_SKEW = Duration.ofMinutes(5);

    private final OrderRepository orderRepository;
    private final PaymentAttemptRepository paymentAttemptRepository;
    private final WebhookEventRepository webhookEventRepository;
    private final PaymentIncidentService incidentService;
    private final WebPushService webPush;
    private final String webhookSecret;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public PaymentWebhookService(OrderRepository orderRepository,
            PaymentAttemptRepository paymentAttemptRepository,
            WebhookEventRepository webhookEventRepository,
            PaymentIncidentService incidentService, WebPushService webPush,
            AppProperties props) {
        this.orderRepository = orderRepository;
        this.paymentAttemptRepository = paymentAttemptRepository;
        this.webhookEventRepository = webhookEventRepository;
        this.incidentService = incidentService;
        this.webPush = webPush;
        AppProperties.Payments cfg = props.payments();
        this.webhookSecret = cfg == null || cfg.webhookSecret() == null
                ? "" : cfg.webhookSecret().trim();
    }

    /**
     * Compatibilidade para testes/ chamadas antigas sem repositórios de
     * tentativas/eventos? Mantém-se apenas o construtor principal acima.
     */

    @Transactional
    public String handle(String rawBody, String signature, String timestamp) {
        if (webhookSecret.isBlank()) {
            throw ApiException.serviceUnavailable(
                    "Webhook de pagamento não configurado nesta loja.");
        }
        if (timestamp == null || timestamp.isBlank()) {
            throw ApiException.badRequest("Timestamp de assinatura obrigatório.");
        }
        Instant signedAt = parseTimestamp(timestamp);
        if (signedAt == null || Duration.between(signedAt, Instant.now()).abs().compareTo(MAX_TIMESTAMP_SKEW) > 0) {
            log.warn("Notificação de pagamento recusada: timestamp inválido ou expirado");
            throw ApiException.unauthorized("Assinatura inválida ou expirada.");
        }
        if (!signatureMatches(rawBody, signature, timestamp)) {
            log.warn("Notificação de pagamento recusada: assinatura inválida ou ausente");
            throw ApiException.unauthorized("Assinatura inválida.");
        }

        JsonNode payload = parse(rawBody);
        JsonNode data = payload == null ? null : payload.get("data");
        if (data == null || !data.isObject()) {
            throw ApiException.badRequest("Notificação de pagamento inválida: data em falta.");
        }
        String event = text(payload, "event");
        String paymentId = firstText(data, "payment_id", "id");
        String reference = firstText(data, "source_id", "reference");
        if (event == null || paymentId == null) {
            throw ApiException.badRequest("Notificação de pagamento inválida: faltam campos.");
        }
        // amount/currency obrigatórios (validados contra o pedido abaixo).
        if (firstText(data, "amount") == null || firstText(data, "currency") == null) {
            throw ApiException.badRequest("Notificação de pagamento inválida: amount/currency obrigatórios.");
        }

        Optional<PaymentAttempt> attemptOpt = paymentAttemptRepository.findByReference(paymentId);
        Order found = orderRepository.findByPaymentReference(paymentId)
                .or(() -> attemptOpt.flatMap(a -> orderRepository.findById(a.orderId())))
                .or(() -> reference == null ? Optional.empty() : orderRepository.findById(reference))
                .orElseThrow(() -> ApiException.notFound("Referência de pagamento desconhecida."));

        // Lock pessimista: serializa com cancelamento/retry na mesma linha.
        Order order = orderRepository.findByIdForUpdate(found.getId()).orElse(found);

        boolean referenceBelongsToAttempt = attemptOpt.isPresent()
                && order.getId().equals(attemptOpt.get().orderId());
        if (order.getPaymentReference() != null
                && !order.getPaymentReference().equals(paymentId)
                && !referenceBelongsToAttempt) {
            throw ApiException.notFound("Referência de pagamento desconhecida.");
        }

        // Deduplicação durável após resolver o pedido (idempotência/replay).
        String eventKey = paymentId + ":" + event.toLowerCase(java.util.Locale.ROOT);
        if (webhookEventRepository.existsById(eventKey)) {
            return order.getId();
        }

        if (!EVENT_PAYMENT_COMPLETED.equalsIgnoreCase(event)) {
            log.warn("Notificação '{}' para o pedido {} (pagamento {}) — revisão manual necessária",
                    event, order.getId(), paymentId);
            incidentService.record(order.getId(), paymentId, PaymentIncident.TYPE_WEBHOOK_FAILED,
                    "Evento recebido do gateway: " + event);
            saveEvent(eventKey, paymentId, event, order.getId());
            if (attemptOpt.isPresent()) {
                PaymentAttempt attempt = attemptOpt.get();
                attempt.setStatus("FALHADO");
                paymentAttemptRepository.save(attempt);
            }
            return order.getId();
        }

        if (order.getStatus() == OrderStatus.CANCELADO) {
            log.error("Pagamento {} confirmado para o pedido JÁ CANCELADO {} — estorno manual necessário",
                    paymentId, order.getId());
            incidentService.record(order.getId(), paymentId, PaymentIncident.TYPE_REFUND_FAILED,
                    "Pagamento confirmado pelo gateway depois de o pedido ter sido cancelado. "
                            + "É necessário estornar manualmente.");
            saveEvent(eventKey, paymentId, event, order.getId());
            return order.getId();
        }

        if (order.getStatus().isPaid()) {
            boolean samePayment = paymentId.equals(order.getPaymentReference());
            if (!samePayment) {
                // Pagamento duplicado numa referência antiga/outra tentativa.
                incidentService.record(order.getId(), paymentId, PaymentIncident.TYPE_REFUND_FAILED,
                        "Pagamento adicional confirmado para pedido já pago (referência paga: "
                                + order.getPaymentReference() + "). Estornar manualmente.");
            }
            saveEvent(eventKey, paymentId, event, order.getId());
            return order.getId();
        }

        if (order.getStatus().isBeforePaymentConfirmation()) {
            if (!valuesMatchOrder(data, order)) {
                log.error("Notificação de pagamento com montante/moeda divergente — pedido {} (pagamento {})",
                        order.getId(), paymentId);
                incidentService.record(order.getId(), paymentId, PaymentIncident.TYPE_WEBHOOK_FAILED,
                        "Montante ou moeda da notificação não corresponde ao total do pedido "
                                + order.getTotal() + " MZN. Pedido NÃO confirmado.");
                saveEvent(eventKey, paymentId, event, order.getId());
                return order.getId();
            }
            order.setStatus(OrderStatus.PAGAMENTO_CONFIRMADO);
            // Guarda a referência efetivamente paga (crítico para estornos quando
            // o cliente pagou uma tentativa antiga de retryPayment).
            order.setPaymentReference(paymentId);
            order.setCheckoutUrl(null);
            orderRepository.save(order);
            if (attemptOpt.isPresent()) {
                PaymentAttempt attempt = attemptOpt.get();
                attempt.setStatus("CONFIRMADO");
                paymentAttemptRepository.save(attempt);
            }
            saveEvent(eventKey, paymentId, event, order.getId());
            log.info("Pagamento confirmado por webhook para o pedido {}", order.getId());
            if (org.springframework.transaction.support.TransactionSynchronizationManager
                    .isSynchronizationActive()) {
                org.springframework.transaction.support.TransactionSynchronizationManager
                        .registerSynchronization(new org.springframework.transaction.support.TransactionSynchronization() {
                            @Override
                            public void afterCommit() {
                                webPush.sendOrderStatusUpdate(order);
                            }
                        });
            } else {
                webPush.sendOrderStatusUpdate(order);
            }
        }
        return order.getId();
    }

    private void saveEvent(String eventKey, String paymentId, String event, String orderId) {
        if (webhookEventRepository.existsById(eventKey)) {
            return;
        }
        webhookEventRepository.save(WebhookEvent.builder()
                .id(eventKey)
                .paymentId(paymentId)
                .eventType(event)
                .orderId(orderId)
                .receivedAt(Instant.now())
                .build());
    }

    /** amount e currency são obrigatórios; divergência bloqueia a confirmação. */
    private static boolean valuesMatchOrder(JsonNode data, Order order) {
        JsonNode amountNode = data == null ? null : data.get("amount");
        if (amountNode == null || amountNode.isNull() || order.getTotal() == null) {
            return false;
        }
        try {
            BigDecimal notified = amountNode.isNumber()
                    ? amountNode.decimalValue()
                    : new BigDecimal(amountNode.asText().trim());
            if (notified.compareTo(order.getTotal()) != 0) {
                return false;
            }
        } catch (NumberFormatException e) {
            return false;
        }
        String currency = text(data, "currency");
        return currency != null && "MZN".equalsIgnoreCase(currency.trim());
    }

    /** HMAC-SHA256 de timestamp.corpo comparado em tempo constante. */
    private boolean signatureMatches(String rawBody, String signature, String timestamp) {
        if (signature == null || signature.isBlank() || timestamp == null || timestamp.isBlank()) {
            return false;
        }
        String provided = signature.trim().toLowerCase(java.util.Locale.ROOT);
        if (provided.startsWith("sha256=")) {
            provided = provided.substring("sha256=".length());
        }
        String body = rawBody == null ? "" : rawBody;
        String signedPayload = timestamp.trim() + "." + body;
        String expected = hmacHex(signedPayload);
        return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8));
    }

    /** Aceita epoch (segundos/ms) ou ISO-8601; null se inválido. */
    private static Instant parseTimestamp(String timestamp) {
        String value = timestamp.trim();
        try {
            long numeric = Long.parseLong(value);
            if (numeric > 100_000_000_000L) {
                return Instant.ofEpochMilli(numeric);
            }
            return Instant.ofEpochSecond(numeric);
        } catch (NumberFormatException ignored) {
            try {
                return Instant.parse(value);
            } catch (Exception e) {
                return null;
            }
        }
    }

    private String hmacHex(String body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(webhookSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw ApiException.serviceUnavailable("Não foi possível validar a notificação.");
        }
    }

    private JsonNode parse(String rawBody) {
        try {
            return objectMapper.readTree(rawBody == null ? "" : rawBody);
        } catch (IOException e) {
            throw ApiException.badRequest("Notificação de pagamento inválida.");
        }
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node == null ? null : node.get(field);
        if (value == null || value.isNull()) {
            return null;
        }
        String s = value.asText();
        return s.isBlank() ? null : s;
    }

    private static String firstText(JsonNode node, String... fields) {
        for (String field : fields) {
            String value = text(node, field);
            if (value != null) {
                return value;
            }
        }
        return null;
    }
}
