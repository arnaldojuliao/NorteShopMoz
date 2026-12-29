package mz.norteshopmoz.api.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import mz.norteshopmoz.api.config.AppProperties;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.PaymentIncident;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.OrderRepository;
import org.junit.jupiter.api.Test;

/**
 * Confirmações assíncronas da Debito Pay: assinatura, idempotência e recusas.
 *
 * <p>O endpoint é público, por isso os casos que interessam são os de ataque e os
 * de repetição: sem assinatura válida nada é confirmado, sem segredo configurado
 * nada é aceite, e uma notificação repetida não altera nada nem volta a gravar.</p>
 */
class PaymentWebhookServiceTest {

    private static final String SECRET = "segredo-partilhado-do-gateway";
    private static final String PAYMENT_ID = "uuid-pending-payment";
    private static final String TIMESTAMP = "2026-04-18T12:02:16Z";

    private final OrderRepository orderRepository = mock(OrderRepository.class);
    private final PaymentIncidentService incidentService = mock(PaymentIncidentService.class);
    private final WebPushService webPush = mock(WebPushService.class);

    private PaymentWebhookService service(String secret) {
        AppProperties props = new AppProperties(null, null, null, null, null,
                new AppProperties.Payments("live", "https://api.debitopay.com/functions/v1", "k",
                        "MERCHANT-UUID", "12345", secret,
                        "https://loja.mz/api/payments/webhook", "https://loja.mz/pedidos", 5_000),
                null, null, null);
        return new PaymentWebhookService(orderRepository, incidentService, webPush, props);
    }

    private static Order order(String id, String paymentId, OrderStatus status) {
        return order(id, paymentId, status, null);
    }

    private static Order order(String id, String paymentId, OrderStatus status,
            java.math.BigDecimal total) {
        return Order.builder()
                .id(id)
                .paymentReference(paymentId)
                .status(status)
                .total(total)
                .build();
    }

    private static String sign(String secret, String timestamp, String body) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        String payload = timestamp == null ? body : timestamp + "." + body;
        return HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
    }

    /** Corpo como a Debito Pay o envia: evento + data (payment_id + source_id). */
    private static String body(String event, String orderReference) {
        return "{\"event\":\"" + event + "\",\"data\":{\"payment_id\":\"" + PAYMENT_ID
                + "\",\"amount\":100.50,\"currency\":\"MZN\",\"method\":\"mpesa\","
                + "\"reference\":\"DD55JOL0XYT\",\"source_id\":\"" + orderReference + "\"}}";
    }

    @Test
    void handle_paymentCompleted_confirmaOPagamentoPendente() throws Exception {
        String payload = body("payment.completed", "NSM-1");
        Order order = order("NSM-1", PAYMENT_ID, OrderStatus.AGUARDA_PAGAMENTO);
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.of(order));

        String orderId = service(SECRET).handle(payload, sign(SECRET, TIMESTAMP, payload), TIMESTAMP);

        assertThat(orderId).isEqualTo("NSM-1");
        assertThat(order.getStatus()).isEqualTo(OrderStatus.PAGAMENTO_CONFIRMADO);
        verify(orderRepository).save(order);
    }

    @Test
    void handle_aceitaOPrefixoSha256NaAssinatura() throws Exception {
        String payload = body("payment.completed", "NSM-1");
        Order order = order("NSM-1", PAYMENT_ID, OrderStatus.AGUARDA_PAGAMENTO);
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.of(order));

        service(SECRET).handle(payload, "sha256=" + sign(SECRET, TIMESTAMP, payload), TIMESTAMP);

        assertThat(order.getStatus()).isEqualTo(OrderStatus.PAGAMENTO_CONFIRMADO);
    }

    @Test
    void handle_semPagamentoGuardado_encontraOPedidoPeloSourceId() throws Exception {
        // Se a gravação do pedido falhou (ou a referência interna mudou), o id do
        // pedido que enviamos como source_id ainda permite ligar o pagamento ao pedido.
        String payload = body("payment.completed", "NSM-1");
        Order order = order("NSM-1", null, OrderStatus.AGUARDA_PAGAMENTO);
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.empty());
        when(orderRepository.findById("NSM-1")).thenReturn(Optional.of(order));

        String orderId = service(SECRET).handle(payload, sign(SECRET, TIMESTAMP, payload), TIMESTAMP);

        assertThat(orderId).isEqualTo("NSM-1");
        assertThat(order.getStatus()).isEqualTo(OrderStatus.PAGAMENTO_CONFIRMADO);
    }

    @Test
    void handle_montanteDivergente_naoConfirmaNemGrava() throws Exception {
        String payload = body("payment.completed", "NSM-1");
        Order order = order("NSM-1", PAYMENT_ID, OrderStatus.AGUARDA_PAGAMENTO,
                new java.math.BigDecimal("90.00"));
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.of(order));

        String orderId = service(SECRET).handle(payload, sign(SECRET, TIMESTAMP, payload), TIMESTAMP);

        assertThat(orderId).isEqualTo("NSM-1");
        assertThat(order.getStatus()).isEqualTo(OrderStatus.AGUARDA_PAGAMENTO);
        verify(orderRepository, never()).save(any());
        verify(incidentService).record(eq("NSM-1"), eq(PAYMENT_ID), eq(PaymentIncident.TYPE_WEBHOOK_FAILED), any());
    }

    @Test
    void handle_moedaDiferente_naoConfirma() throws Exception {
        String payload = "{\"event\":\"payment.completed\",\"data\":{\"payment_id\":\"" + PAYMENT_ID
                + "\",\"amount\":100.50,\"currency\":\"USD\",\"reference\":\"NSM-1\"}}";
        Order order = order("NSM-1", PAYMENT_ID, OrderStatus.AGUARDA_PAGAMENTO,
                new java.math.BigDecimal("100.50"));
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.of(order));

        service(SECRET).handle(payload, sign(SECRET, TIMESTAMP, payload), TIMESTAMP);

        assertThat(order.getStatus()).isEqualTo(OrderStatus.AGUARDA_PAGAMENTO);
        verify(orderRepository, never()).save(any());
        verify(incidentService).record(eq("NSM-1"), eq(PAYMENT_ID), eq(PaymentIncident.TYPE_WEBHOOK_FAILED), any());
    }

    @Test
    void handle_pagamentoAposCancelamento_naoReabreEPedeEstorno() throws Exception {
        String payload = body("payment.completed", "NSM-1");
        Order order = order("NSM-1", PAYMENT_ID, OrderStatus.CANCELADO,
                new java.math.BigDecimal("100.50"));
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.of(order));

        service(SECRET).handle(payload, sign(SECRET, TIMESTAMP, payload), TIMESTAMP);

        assertThat(order.getStatus()).isEqualTo(OrderStatus.CANCELADO);
        verify(orderRepository, never()).save(any());
        verify(incidentService).record(eq("NSM-1"), eq(PAYMENT_ID), eq(PaymentIncident.TYPE_REFUND_FAILED), any());
    }

    @Test
    void handle_assinaturaInvalida_naoConfirmaNada() throws Exception {
        String payload = body("payment.completed", "NSM-1");
        when(orderRepository.findByPaymentReference(PAYMENT_ID))
                .thenReturn(Optional.of(order("NSM-1", PAYMENT_ID, OrderStatus.AGUARDA_PAGAMENTO)));

        assertThatThrownBy(() -> service(SECRET).handle(payload, "deadbeef", TIMESTAMP))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("Assinatura inválida");
        verify(orderRepository, never()).save(any());
    }

    @Test
    void handle_semTimestampDeAssinatura_usaOCorpoCru() throws Exception {
        String payload = body("payment.completed", "NSM-1");
        Order order = order("NSM-1", PAYMENT_ID, OrderStatus.AGUARDA_PAGAMENTO);
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.of(order));

        service(SECRET).handle(payload, sign(SECRET, null, payload), null);

        assertThat(order.getStatus()).isEqualTo(OrderStatus.PAGAMENTO_CONFIRMADO);
    }

    @Test
    void handle_semAssinatura_naoConfirmaNada() {
        assertThatThrownBy(() -> service(SECRET)
                .handle(body("payment.completed", "NSM-1"), null, TIMESTAMP))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("Assinatura inválida");
        verify(orderRepository, never()).save(any());
    }

    @Test
    void handle_semSegredoConfigurado_devolve503() {
        String payload = body("payment.completed", "NSM-1");

        // Nunca aceitar notificações sem segredo configurado: sem isso qualquer
        // pessoa que descobrisse o URL podia confirmar pagamentos inventados.
        // (A assinatura nem chega a ser avaliada — o endpoint recusa primeiro.)
        assertThatThrownBy(() -> service("").handle(payload, "qualquer-assinatura", TIMESTAMP))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("não configurado");
    }

    @Test
    void handle_repetida_eIdempotente() throws Exception {
        String payload = body("payment.completed", "NSM-1");
        Order order = order("NSM-1", PAYMENT_ID, OrderStatus.PAGAMENTO_CONFIRMADO);
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.of(order));

        String orderId = service(SECRET).handle(payload, sign(SECRET, TIMESTAMP, payload), TIMESTAMP);

        assertThat(orderId).isEqualTo("NSM-1");
        verify(orderRepository, never()).save(any());
    }

    @Test
    void handle_referenciaDesconhecida_devolve404() throws Exception {
        String payload = body("payment.completed", "NSM-NAO-EXISTE");
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.empty());
        when(orderRepository.findById("NSM-NAO-EXISTE")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service(SECRET)
                .handle(payload, sign(SECRET, TIMESTAMP, payload), TIMESTAMP))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("desconhecida");
    }

    @Test
    void handle_paymentFailed_naoConfirmaNemCancelaAutomaticamente() throws Exception {
        String payload = body("payment.failed", "NSM-1");
        Order order = order("NSM-1", PAYMENT_ID, OrderStatus.AGUARDA_PAGAMENTO);
        when(orderRepository.findByPaymentReference(PAYMENT_ID)).thenReturn(Optional.of(order));

        String orderId = service(SECRET).handle(payload, sign(SECRET, TIMESTAMP, payload), TIMESTAMP);

        assertThat(orderId).isEqualTo("NSM-1");
        // O pedido fica como está: quem decide cancelar é a operação, olhando para
        // o painel do provedor (pode ser uma tentativa falhada e o cliente repetir).
        assertThat(order.getStatus()).isEqualTo(OrderStatus.AGUARDA_PAGAMENTO);
        verify(orderRepository, never()).save(any());
    }

    @Test
    void handle_corpoInvalido_devolve400() throws Exception {
        String payload = "não é json";
        assertThatThrownBy(() -> service(SECRET)
                .handle(payload, sign(SECRET, TIMESTAMP, payload), TIMESTAMP))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("inválida");
    }
}
