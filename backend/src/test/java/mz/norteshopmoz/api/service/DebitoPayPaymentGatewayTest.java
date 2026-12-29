package mz.norteshopmoz.api.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import mz.norteshopmoz.api.config.AppProperties;
import mz.norteshopmoz.api.exception.ApiException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * Adaptador da Debito Pay, exercitado contra um servidor local que faz de provedor.
 *
 * <p>Verifica o que um gateway não pode errar: o contrato exato enviado (caminho,
 * método HTTP, credenciais e campos), a extração do {@code payment_id} e do
 * {@code checkout_url}, e a tradução de cada falha (recusa, credenciais
 * inválidas, limite de pedidos, indisponibilidade, resposta sem id) num erro de
 * negócio distinto — nunca num sucesso.</p>
 */
class DebitoPayPaymentGatewayTest {

    private static final String MERCHANT_ID = "MERCHANT-UUID-TESTE";
    private static final String WALLET_CODE = "12345";

    private HttpServer server;
    private String baseUrl;
    private final List<String> requests = new CopyOnWriteArrayList<>();
    private volatile int responseStatus = 200;
    private volatile String responseBody = "{}";

    @BeforeEach
    void startServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            requests.add(exchange.getRequestMethod() + " " + exchange.getRequestURI()
                    + " auth=" + exchange.getRequestHeaders().getFirst("Authorization")
                    + " body=" + body);
            byte[] out = responseBody.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(responseStatus, out.length);
            exchange.getResponseBody().write(out);
            exchange.close();
        });
        server.start();
        baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @AfterEach
    void stopServer() {
        server.stop(0);
    }

    private DebitoPayPaymentGateway gateway() {
        return new DebitoPayPaymentGateway(props("live", baseUrl, "chave-teste", "segredo"),
                HttpClient.newHttpClient());
    }

    private static AppProperties props(String mode, String baseUrl, String apiKey, String secret) {
        return new AppProperties(null, null, null, null, null,
                new AppProperties.Payments(mode, baseUrl, apiKey, MERCHANT_ID, WALLET_CODE, secret,
                        "https://loja.mz/api/payments/webhook", "https://loja.mz/pedidos", 5_000),
                null, null, null);
    }

    private static String cardResponse(String id, String checkoutUrl) {
        return "{\"success\":true,\"payment_id\":\"" + id + "\",\"payment_method\":\"visa_mastercard\","
                + "\"status\":\"pending\",\"checkout_url\":\"" + checkoutUrl + "\"}";
    }

    @Test
    void charge_cartao_criaPedidoComOContratoDaDebitoPay() {
        responseBody = cardResponse("uuid-card",
                "https://debitopay.com/checkout/card?payment_id=uuid-card");

        PaymentGateway.PaymentCharge charge = gateway().charge("NSM-TESTE", "card",
                null, null, new BigDecimal("15900.00"), "MZN", null);

        assertThat(charge.reference()).isEqualTo("uuid-card");
        assertThat(charge.checkoutUrl()).isEqualTo("https://debitopay.com/checkout/card?payment_id=uuid-card");
        assertThat(charge.redirectRequired()).isTrue();

        String request = requests.getFirst();
        assertThat(request).startsWith("POST /payment-orchestrator");
        assertThat(request).contains("auth=Bearer chave-teste");
        assertThat(request).contains("\"action\":\"process\"");
        assertThat(request).contains("\"payment_method\":\"visa_mastercard\"");
        assertThat(request).contains("\"merchant_id\":\"" + MERCHANT_ID + "\"");
        assertThat(request).contains("\"wallet_code\":\"" + WALLET_CODE + "\"");
        assertThat(request).contains("\"amount\":15900.00");
        assertThat(request).contains("\"currency\":\"MZN\"");
        assertThat(request).contains("\"source\":\"gateway\"");
        assertThat(request).contains("\"source_id\":\"NSM-TESTE\"");
        assertThat(request).contains("\"return_url\":\"https://loja.mz/pedidos\"");
        // O checkout do cartão é hospedado pela Debito Pay: a loja não envia
        // telefone nem dados do cartão.
        assertThat(request).doesNotContain("\"phone\"");
        assertThat(request).doesNotContain("cardNumber");
        assertThat(request).doesNotContain("cardLast4");
    }

    @Test
    void charge_mpesa_enviaTelefoneNormalizadoEPodeSerConfirmadoSemCheckoutUrl() {
        responseBody = "{\"success\":true,\"payment_id\":\"uuid-mpesa\",\"payment_method\":\"mpesa\","
                + "\"status\":\"success\",\"transactionId\":\"DD55JOL0XYT\",\"reference\":\"DD55JOL0XYT\"}";

        PaymentGateway.PaymentCharge charge = gateway().charge("NSM-MPESA", "mpesa",
                "+258 84 123 4567", null, new BigDecimal("150"), "MZN", null);

        assertThat(charge.reference()).isEqualTo("uuid-mpesa");
        assertThat(charge.checkoutUrl()).isNull();
        assertThat(charge.redirectRequired()).isFalse();
        String request = requests.getFirst();
        assertThat(request).contains("\"payment_method\":\"mpesa\"");
        assertThat(request).contains("\"phone\":\"258841234567\"");
        assertThat(request).contains("\"amount\":150.00");
    }

    @Test
    void charge_mpesa_comNumeroLocal_prefichaCom258() {
        responseBody = "{\"success\":true,\"payment_id\":\"uuid-mpesa\",\"status\":\"success\"}";

        gateway().charge("NSM-1", "mpesa", "841234567", null, BigDecimal.TEN, "MZN", null);

        assertThat(requests.getFirst()).contains("\"phone\":\"258841234567\"");
    }

    @Test
    void charge_emolaEMkesh_usamOsMetodosDaDebitoPay() {
        responseBody = "{\"success\":true,\"payment_id\":\"uuid-mobile\",\"status\":\"pending\","
                + "\"awaiting_confirmation\":true}";

        gateway().charge("NSM-1", "emola", "861234567", null, BigDecimal.TEN, "MZN", null);
        gateway().charge("NSM-2", "mkesh", "821234567", null, BigDecimal.TEN, "MZN", null);

        assertThat(requests.get(0)).contains("\"payment_method\":\"emola\"");
        assertThat(requests.get(0)).contains("\"phone\":\"258861234567\"");
        assertThat(requests.get(1)).contains("\"payment_method\":\"mkesh\"");
        assertThat(requests.get(1)).contains("\"phone\":\"258821234567\"");
    }

    @Test
    void charge_mobileSemTelefone_falhaAntesDeChamarOProvedor() {
        assertThatThrownBy(() -> gateway().charge("NSM-1", "mpesa", null, null,
                BigDecimal.TEN, "MZN", null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("telemóvel");
        assertThat(requests).isEmpty();
    }

    @Test
    void charge_metodoForaDoContrato_falhaAntesDeChamarOProvedor() {
        assertThatThrownBy(() -> gateway().charge("NSM-1", "paypal", null, null,
                BigDecimal.TEN, "MZN", null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("sem suporte");
        assertThat(requests).isEmpty();
    }

    @Test
    void charge_valorNaoPositivo_falhaAntesDeChamarOProvedor() {
        assertThatThrownBy(() -> gateway().charge("NSM-1", "mpesa", "841234567", null,
                BigDecimal.ZERO, "MZN", null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(requests).isEmpty();
    }

    @Test
    void charge_cartaoSemCheckoutUrl_nuncaViraSucesso() {
        responseBody = "{\"success\":true,\"payment_id\":\"uuid-card\",\"status\":\"pending\"}";

        assertThatThrownBy(() -> gateway().charge("NSM-1", "card", null, null,
                BigDecimal.TEN, "MZN", null))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("página de pagamento");
    }

    @Test
    void charge_semPaymentId_nuncaViraSucesso() {
        responseBody = "{\"success\":true,\"status\":\"pending\"}";

        assertThatThrownBy(() -> gateway().charge("NSM-1", "mpesa", "841234567", null,
                BigDecimal.TEN, "MZN", null))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("Resposta inválida");
    }

    @Test
    void charge_provedorIndisponivel_devolve503() {
        responseStatus = 503;
        responseBody = "{\"success\":false,\"error\":\"INTERNAL_ERROR\"}";

        assertThatThrownBy(() -> gateway().charge("NSM-1", "mpesa", "841234567", null,
                BigDecimal.TEN, "MZN", null))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("indisponível");
    }

    @Test
    void charge_credenciaisInvalidas_devolve503SemExporOProblemaAoCliente() {
        responseStatus = 401;
        responseBody = "{\"success\":false,\"error\":\"INVALID_API_KEY\"}";

        assertThatThrownBy(() -> gateway().charge("NSM-1", "mpesa", "841234567", null,
                BigDecimal.TEN, "MZN", null))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("temporariamente indisponíveis");
    }

    @Test
    void charge_limiteDePedidos_devolve503Transitorio() {
        responseStatus = 429;
        responseBody = "{\"success\":false,\"error\":\"RATE_LIMITED\"}";

        assertThatThrownBy(() -> gateway().charge("NSM-1", "mpesa", "841234567", null,
                BigDecimal.TEN, "MZN", null))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("Demasiados pagamentos");
    }

    @Test
    void charge_recusadoPeloProvedor_devolve400() {
        responseStatus = 400;
        responseBody = "{\"success\":false,\"error\":\"INVALID_AMOUNT\"}";

        assertThatThrownBy(() -> gateway().charge("NSM-1", "mpesa", "841234567", null,
                BigDecimal.TEN, "MZN", null))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("não autorizado");
    }

    @Test
    void refund_naoDisponivelNaApi_falhaEmVezDeAssumirSucesso() {
        assertThatThrownBy(() -> gateway().refund("uuid-1", new BigDecimal("100")))
                .isInstanceOf(UnsupportedOperationException.class)
                .hasMessageContaining("painel da Debito Pay");
        assertThat(requests).isEmpty();
    }

    @Test
    void modoLiveSemCredenciais_naoArranca() {
        assertThatThrownBy(() -> new DebitoPayPaymentGateway(
                props("live", baseUrl, "", "segredo"), HttpClient.newHttpClient()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("PAYMENTS_API_KEY");
    }

    @Test
    void modoLiveSemMerchantIdOuWalletCode_naoArranca() {
        AppProperties semMerchant = new AppProperties(null, null, null, null, null,
                new AppProperties.Payments("live", baseUrl, "chave", "", WALLET_CODE, "segredo",
                        null, null, 5_000), null, null, null);
        AppProperties semWallet = new AppProperties(null, null, null, null, null,
                new AppProperties.Payments("live", baseUrl, "chave", MERCHANT_ID, "", "segredo",
                        null, null, 5_000), null, null, null);

        assertThatThrownBy(() -> new DebitoPayPaymentGateway(semMerchant, HttpClient.newHttpClient()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("PAYMENTS_MERCHANT_ID");
        assertThatThrownBy(() -> new DebitoPayPaymentGateway(semWallet, HttpClient.newHttpClient()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("PAYMENTS_WALLET_CODE");
    }

    @Test
    void modoLiveSemBaseUrl_usaOPadraoDaDebitoPay() {
        DebitoPayPaymentGateway gateway = new DebitoPayPaymentGateway(
                props("live", "  ", "chave-teste", "segredo"), HttpClient.newHttpClient());

        assertThat(gateway.hostedCheckout()).isTrue();
        assertThat(gateway.hostedCheckout("card")).isTrue();
        assertThat(gateway.hostedCheckout("mpesa")).isFalse();
    }
}
