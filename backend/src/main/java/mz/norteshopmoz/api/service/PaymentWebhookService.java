package mz.norteshopmoz.api.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import mz.norteshopmoz.api.config.AppProperties;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.domain.PaymentIncident;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.OrderRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Confirmações assíncronas do gateway de pagamento (webhooks da Debito Pay).
 *
 * <p>A Debito Pay cria o pagamento em estado {@code pending} e confirma-o por
 * notificação: {@code payment.completed} quando o cliente paga e
 * {@code payment.failed} quando não. Este serviço é o lado que a recebe e faz o
 * pedido avançar de {@code Aguarda pagamento} para {@code Pagamento confirmado}.</p>
 *
 * <h2>Porque é que a assinatura não é opcional</h2>
 *
 * <p>O endpoint é público (o gateway não tem sessão na loja), portanto qualquer
 * pessoa que descubra o URL pode enviar-lhe um corpo. Sem verificação de
 * assinatura, isso significaria confirmar pagamentos que nunca aconteceram — ou
 * seja, entregar mercadoria de graça. A Debito Pay assina com HMAC-SHA256 de
 * {@code timestamp + "." + corpo cru}, enviado nos cabeçalhos
 * {@code X-DebitoPay-Signature} e {@code X-DebitoPay-Timestamp}, com o segredo
 * {@code app.payments.webhook-secret}. Por compatibilidade aceita-se também o
 * formato antigo (corpo cru apenas, cabeçalho {@code X-Signature}). Sem segredo
 * configurado o endpoint responde 503 em vez de aceitar notificações não
 * assinadas.</p>
 *
 * <h2>Idempotência</h2>
 *
 * <p>A Debito Pay repete notificações com backoff exponencial (até 24h), pelo
 * que confirmar duas vezes tem de ser inofensivo: um pedido já em
 * {@code Pagamento confirmado} (ou num estado posterior) não é tocado —
 * devolve-se o mesmo resultado.</p>
 */
@Service
public class PaymentWebhookService {

    private static final Logger log = LoggerFactory.getLogger(PaymentWebhookService.class);

    /** Eventos da Debito Pay. */
    private static final String EVENT_PAYMENT_COMPLETED = "payment.completed";
    private static final String EVENT_PAYMENT_FAILED = "payment.failed";

    private final OrderRepository orderRepository;
    private final PaymentIncidentService incidentService;
    private final WebPushService webPush;
    private final String webhookSecret;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public PaymentWebhookService(OrderRepository orderRepository,
            PaymentIncidentService incidentService, WebPushService webPush,
            AppProperties props) {
        this.orderRepository = orderRepository;
        this.incidentService = incidentService;
        this.webPush = webPush;
        AppProperties.Payments cfg = props.payments();
        this.webhookSecret = cfg == null || cfg.webhookSecret() == null
                ? "" : cfg.webhookSecret().trim();
    }

    /**
     * Processa uma notificação do gateway.
     *
     * @param rawBody   corpo cru (exatamente os bytes assinados — não o JSON reserializado)
     * @param signature valor do cabeçalho {@code X-DebitoPay-Signature} ({@code <hex>} ou {@code sha256=<hex>})
     * @param timestamp valor do cabeçalho {@code X-DebitoPay-Timestamp} (usado no HMAC; ausente no formato antigo)
     * @return o id do pedido afetado
     * @throws ApiException 503 sem segredo configurado, 401 com assinatura inválida,
     *                      400 com notificação inválida, 404 com referência desconhecida
     */
    @Transactional
    public String handle(String rawBody, String signature, String timestamp) {
        if (webhookSecret.isBlank()) {
            throw ApiException.serviceUnavailable(
                    "Webhook de pagamento não configurado nesta loja.");
        }
        if (!signatureMatches(rawBody, signature, timestamp)) {
            log.warn("Notificação de pagamento recusada: assinatura inválida ou ausente");
            throw ApiException.unauthorized("Assinatura inválida.");
        }

        JsonNode payload = parse(rawBody);
        JsonNode data = payload == null ? null : payload.get("data");
        String event = text(payload, "event");
        // O identificador do pagamento na Debito Pay é o payment_id (guardado no
        // pedido como paymentReference). O source_id/reference é o id do pedido
        // que enviamos como source_id.
        String paymentId = firstText(data, "payment_id", "id");
        String reference = firstText(data, "source_id", "reference");
        if (event == null || paymentId == null) {
            throw ApiException.badRequest("Notificação de pagamento inválida: faltam campos.");
        }

        Order order = orderRepository.findByPaymentReference(paymentId)
                .or(() -> reference == null ? Optional.empty() : orderRepository.findById(reference))
                .orElseThrow(() -> ApiException.notFound("Referência de pagamento desconhecida."));

        // O fallback por `reference` só é seguro quando o pedido ainda não tem
        // referência de pagamento (gravação falhou) ou quando coincide com o id
        // notificado. Sem isto, uma referência arbitrária confirmava outro pedido.
        if (order.getPaymentReference() != null
                && !order.getPaymentReference().equals(paymentId)) {
            throw ApiException.notFound("Referência de pagamento desconhecida.");
        }

        if (!EVENT_PAYMENT_COMPLETED.equalsIgnoreCase(event)) {
            // payment.failed (ou um evento que não conhecemos): o pagamento não foi
            // concluído. Não se cancela automaticamente o pedido — quem decide é a
            // operação, olhando para o painel do provedor. Fica uma incidência
            // ABERTA na fila de reconciliação (antes era só uma linha no log, que
            // ninguém voltava a ver).
            log.warn("Notificação '{}' para o pedido {} (pagamento {}) — revisão manual necessária",
                    event, order.getId(), paymentId);
            incidentService.record(order.getId(), paymentId, PaymentIncident.TYPE_WEBHOOK_FAILED,
                    "Evento recebido do gateway: " + event);
            return order.getId();
        }

        // O dinheiro foi cobrado, mas o pedido já tinha sido cancelado (expiração,
        // cancelamento manual). Não se reabre um pedido cancelado: fica uma
        // incidência para a operação estornar/decidir no painel do provedor.
        if (order.getStatus() == OrderStatus.CANCELADO) {
            log.error("Pagamento {} confirmado para o pedido JÁ CANCELADO {} — estorno manual necessário",
                    paymentId, order.getId());
            incidentService.record(order.getId(), paymentId, PaymentIncident.TYPE_REFUND_FAILED,
                    "Pagamento confirmado pelo gateway depois de o pedido ter sido cancelado. "
                            + "É necessário estornar manualmente.");
            return order.getId();
        }

        if (order.getStatus().isPaid()) {
            // Já confirmado (ou mais à frente): repetição da notificação — sem efeito.
            return order.getId();
        }
        if (order.getStatus().isBeforePaymentConfirmation()) {
            // Montante/moeda: a assinatura prova a origem, mas não que o valor
            // cobrado corresponde ao pedido. Só se confirma com os valores certos.
            if (!valuesMatchOrder(data, order)) {
                log.error("Notificação de pagamento com montante/moeda divergente — pedido {} (pagamento {})",
                        order.getId(), paymentId);
                incidentService.record(order.getId(), paymentId, PaymentIncident.TYPE_WEBHOOK_FAILED,
                        "Montante ou moeda da notificação não corresponde ao total do pedido "
                                + order.getTotal() + " MZN. Pedido NÃO confirmado.");
                return order.getId();
            }
            order.setStatus(OrderStatus.PAGAMENTO_CONFIRMADO);
            // O checkout já passou: o URL de pagamento não deve ficar exposto.
            order.setCheckoutUrl(null);
            orderRepository.save(order);
            log.info("Pagamento confirmado por webhook para o pedido {}", order.getId());
            // Notificação push (sistema) só depois do commit — nunca anunciar uma
            // confirmação que uma falha posterior pudesse reverter.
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

    /**
     * Confirma que o montante e a moeda notificados correspondem ao pedido.
     * Campos ausentes são tolerados (gateways antigos); quando presentes, uma
     * divergência bloqueia a confirmação.
     */
    private static boolean valuesMatchOrder(JsonNode data, Order order) {
        JsonNode amountNode = data == null ? null : data.get("amount");
        if (amountNode != null && !amountNode.isNull() && order.getTotal() != null) {
            try {
                java.math.BigDecimal notified = amountNode.isNumber()
                        ? amountNode.decimalValue()
                        : new java.math.BigDecimal(amountNode.asText().trim());
                if (notified.compareTo(order.getTotal()) != 0) {
                    return false;
                }
            } catch (NumberFormatException e) {
                return false;
            }
        }
        String currency = text(data, "currency");
        return currency == null || "MZN".equalsIgnoreCase(currency);
    }

    /** HMAC-SHA256 do corpo cru (ou timestamp.corpo) comparado em tempo constante. */
    private boolean signatureMatches(String rawBody, String signature, String timestamp) {
        if (signature == null || signature.isBlank()) {
            return false;
        }
        String provided = signature.trim().toLowerCase();
        if (provided.startsWith("sha256=")) {
            provided = provided.substring("sha256=".length());
        }
        String body = rawBody == null ? "" : rawBody;
        String signedPayload = timestamp == null || timestamp.isBlank()
                ? body : timestamp.trim() + "." + body;
        String expected = hmacHex(signedPayload);
        return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8));
    }

    private String hmacHex(String body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(webhookSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            // Falha de criptografia não pode virar "assinatura aceite".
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
