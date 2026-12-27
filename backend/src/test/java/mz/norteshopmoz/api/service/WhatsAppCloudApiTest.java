package mz.norteshopmoz.api.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import mz.norteshopmoz.api.config.AppProperties;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderAddress;
import mz.norteshopmoz.api.domain.OrderItem;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * Adaptador WhatsApp Cloud API (Meta) — endpoint, payload de texto livre e de
 * template aprovado, e comportamento fail-open sem credenciais.
 */
class WhatsAppCloudApiTest {

    private static final String ADMIN_PHONE = "+258 84 123 4567";
    private static final String PHONE_NUMBER_ID = "123456789";
    private static final String TOKEN = "token-da-meta";

    private HttpServer server;
    private final ObjectMapper objectMapper = new ObjectMapper();

    private JsonNode lastBody;
    private String lastAuthorization;
    private String lastPath;
    private CountDownLatch received;

    @BeforeEach
    void startFakeGraphApi() throws IOException {
        received = new CountDownLatch(1);
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            byte[] raw = exchange.getRequestBody().readAllBytes();
            try {
                lastBody = objectMapper.readTree(raw);
                lastAuthorization = exchange.getRequestHeaders().getFirst("Authorization");
                lastPath = exchange.getRequestURI().getPath();
            } catch (Exception e) {
                // Corpo inválido: o teste falha nas asserções do payload.
            }
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
            received.countDown();
        });
        server.start();
    }

    @AfterEach
    void stopFakeGraphApi() {
        if (server != null) {
            server.stop(0);
        }
    }

    private String baseUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    private WhatsAppNotificationService service(String phoneNumberId, String apiVersion,
                                                String templateName, String templateLanguage) {
        AppProperties props = new AppProperties(
                null, null,
                new AppProperties.Mail(null, "loja@norteshopmoz.com", "https://loja.mz"),
                null, null, null, null,
                new AppProperties.Whatsapp("cloud", baseUrl(), TOKEN, ADMIN_PHONE,
                        phoneNumberId, apiVersion, templateName, templateLanguage), null);
        return new WhatsAppNotificationService(mock(UserRepository.class), props);
    }

    private Order orderWithoutLink() {
        return Order.builder()
                .id("NSM-CLOUD-1")
                .date(Instant.now())
                .items(new ArrayList<>(List.of(
                        OrderItem.builder()
                                .productId("p-1").slug("camisola").name("Camisola")
                                .image("img.jpg").price(new BigDecimal("900")).qty(1).build())))
                .subtotal(new BigDecimal("900"))
                .shipping(BigDecimal.ZERO)
                .discount(BigDecimal.ZERO)
                .total(new BigDecimal("900"))
                .status(OrderStatus.AGUARDA_PAGAMENTO)
                .address(OrderAddress.builder()
                        .fullName("Cliente Cloud").phone("841234567")
                        .email("cliente@example.com").address("Rua 1")
                        .city("Maputo").province("Maputo").build())
                .paymentMethod("M-Pesa")
                .build();
    }

    @Test
    void enviaTextoParaOMessagesEndpointDaCloudApi() throws Exception {
        // apiVersion vazio → usa a versão por omissão (v21.0).
        WhatsAppNotificationService service = service(PHONE_NUMBER_ID, "", null, null);
        assertThat(service.enabled()).isTrue();

        service.sendPaymentLinkRequestToAdmin(orderWithoutLink());

        assertThat(received.await(5, TimeUnit.SECONDS))
                .as("a Cloud API falsa recebeu o POST")
                .isTrue();
        assertThat(lastPath).isEqualTo("/v21.0/" + PHONE_NUMBER_ID + "/messages");
        assertThat(lastAuthorization).isEqualTo("Bearer " + TOKEN);
        assertThat(lastBody.path("messaging_product").asText()).isEqualTo("whatsapp");
        assertThat(lastBody.path("to").asText()).isEqualTo("258841234567");
        assertThat(lastBody.path("type").asText()).isEqualTo("text");
        assertThat(lastBody.path("text").path("preview_url").asBoolean()).isFalse();
        assertThat(lastBody.path("text").path("body").asText())
                .contains("NSM-CLOUD-1")
                .contains("Camisola")
                .contains("https://loja.mz/admin");
    }

    @Test
    void comTemplateEnviaTemplateAprovadoComOTextoComoParametro() throws Exception {
        WhatsAppNotificationService service = service(
                PHONE_NUMBER_ID, "v22.0", "order_update", "pt_PT");
        assertThat(service.enabled()).isTrue();

        service.sendPaymentLinkRequestToAdmin(orderWithoutLink());

        assertThat(received.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(lastPath).isEqualTo("/v22.0/" + PHONE_NUMBER_ID + "/messages");
        assertThat(lastAuthorization).isEqualTo("Bearer " + TOKEN);
        assertThat(lastBody.path("type").asText()).isEqualTo("template");
        JsonNode template = lastBody.path("template");
        assertThat(template.path("name").asText()).isEqualTo("order_update");
        assertThat(template.path("language").path("code").asText()).isEqualTo("pt_PT");
        JsonNode component = template.path("components").path(0);
        assertThat(component.path("type").asText()).isEqualTo("body");
        assertThat(component.path("parameters").path(0).path("type").asText()).isEqualTo("text");
        assertThat(component.path("parameters").path(0).path("text").asText())
                .contains("NSM-CLOUD-1")
                .contains("https://loja.mz/admin");
    }

    @Test
    void semTokenOuPhoneNumberIdCanalFicaDesligadoENaoEnvia() throws Exception {
        WhatsAppNotificationService semToken = new WhatsAppNotificationService(
                mock(UserRepository.class),
                new AppProperties(null, null,
                        new AppProperties.Mail(null, "loja@norteshopmoz.com", "https://loja.mz"),
                        null, null, null, null,
                        new AppProperties.Whatsapp("cloud", baseUrl(), "", ADMIN_PHONE,
                                PHONE_NUMBER_ID, null, null, null), null));
        assertThat(semToken.enabled()).isFalse();
        semToken.sendPaymentLinkRequestToAdmin(orderWithoutLink());

        WhatsAppNotificationService semNumero = service("", null, null, null);
        assertThat(semNumero.enabled()).isFalse();
        semNumero.sendPaymentLinkRequestToAdmin(orderWithoutLink());

        assertThat(received.await(1, TimeUnit.SECONDS))
                .as("nada foi enviado sem credenciais completas da Cloud API")
                .isFalse();
        assertThat(lastBody).isNull();
    }
}
