package mz.norteshopmoz.api.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import mz.norteshopmoz.api.config.AppProperties;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderAddress;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.domain.UserAccount;
import mz.norteshopmoz.api.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * Notificações WhatsApp ao cliente (preferência {@code notifWhatsappOrder}) —
 * pedido de confirmação/atualização de estado.
 *
 * <p>Um {@link HttpServer} do próprio JDK faz de provedor: guarda o POST
 * {@code {to, message}} e os cabeçalhos, para o teste verificar o destinatário,
 * o conteúdo e o Bearer.</p>
 */
class WhatsAppNotificationServiceTest {

    private static final String USER_ID = "u-1";
    private static final String CUSTOMER_PHONE = "+258 84 123 4567";

    private HttpServer server;
    private final ObjectMapper objectMapper = new ObjectMapper();

    /** Último pedido recebido pelo provedor falso. */
    private JsonNode lastBody;
    private String lastAuthorization;
    private CountDownLatch received;

    @BeforeEach
    void startFakeProvider() throws IOException {
        received = new CountDownLatch(1);
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/send", exchange -> {
            byte[] raw = exchange.getRequestBody().readAllBytes();
            try {
                lastBody = objectMapper.readTree(raw);
                lastAuthorization = exchange.getRequestHeaders().getFirst("Authorization");
            } catch (Exception e) {
                // Corpo inválido: o teste falha na asserção do destinatário.
            }
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
            received.countDown();
        });
        server.start();
    }

    @AfterEach
    void stopFakeProvider() {
        if (server != null) {
            server.stop(0);
        }
    }

    private String apiUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/send";
    }

    private WhatsAppNotificationService service(String provider, String url,
            boolean notifWhatsappOrder, String accountPhone) {
        UserRepository users = mock(UserRepository.class);
        when(users.findById(USER_ID)).thenReturn(Optional.of(UserAccount.builder()
                .id(USER_ID)
                .phone(accountPhone)
                .notifWhatsappOrder(notifWhatsappOrder)
                .build()));
        AppProperties props = new AppProperties(
                null, null,
                new AppProperties.Mail(null, "loja@norteshopmoz.com", "https://loja.mz"),
                null, null, null, null,
                new AppProperties.Whatsapp(provider, url, "segredo-do-provedor",
                        null, null, null, null), null);
        return new WhatsAppNotificationService(users, props);
    }

    private WhatsAppNotificationService service() {
        return service("generic", apiUrl(), true, CUSTOMER_PHONE);
    }

    private Order order() {
        return Order.builder()
                .id("NSM-CLIENTE-1")
                .userId(USER_ID)
                .date(Instant.now())
                .subtotal(new BigDecimal("1900"))
                .shipping(BigDecimal.ZERO)
                .discount(BigDecimal.ZERO)
                .total(new BigDecimal("1900"))
                .status(OrderStatus.ENVIADO)
                .trackingCode("TRK-123")
                .address(OrderAddress.builder()
                        .fullName("Cliente Teste").phone("841234567")
                        .email("cliente@example.com").address("Rua 1")
                        .city("Maputo").province("Maputo").build())
                .paymentMethod("M-Pesa")
                .build();
    }

    @Test
    void enviaAtualizacaoDeEstadoParaOCliente() throws Exception {
        service().sendOrderStatusUpdate(order());

        assertThat(received.await(5, TimeUnit.SECONDS))
                .as("o provedor falso recebeu o POST")
                .isTrue();

        assertThat(lastBody.path("to").asText()).isEqualTo("258841234567");
        String message = lastBody.path("message").asText();
        assertThat(message)
                .contains("NSM-CLIENTE-1")
                .contains("Enviado")
                .contains("TRK-123")
                .contains("https://loja.mz/pedido/NSM-CLIENTE-1");
        assertThat(lastAuthorization).isEqualTo("Bearer segredo-do-provedor");
    }

    @Test
    void providerDesconhecidoCaiEmGeneric() throws Exception {
        service("provedor-desconhecido", apiUrl(), true, CUSTOMER_PHONE)
                .sendOrderConfirmation(order());

        assertThat(received.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(lastBody.path("message").asText()).contains("NSM-CLIENTE-1");
        assertThat(lastAuthorization).isEqualTo("Bearer segredo-do-provedor");
    }

    @Test
    void semCredenciaisNaoEnviaNada() throws Exception {
        WhatsAppNotificationService service = service("generic", "", true, CUSTOMER_PHONE);

        assertThat(service.enabled()).isFalse();
        service.sendOrderStatusUpdate(order());

        assertThat(received.await(1, TimeUnit.SECONDS))
                .as("nada foi enviado sem WHATSAPP_API_URL")
                .isFalse();
        assertThat(lastBody).isNull();
    }

    @Test
    void semPreferenciaOuTelefoneNaoEnvia() throws Exception {
        service("generic", apiUrl(), false, CUSTOMER_PHONE).sendOrderStatusUpdate(order());
        assertThat(received.await(1, TimeUnit.SECONDS)).isFalse();

        service("generic", apiUrl(), true, "").sendOrderStatusUpdate(order());
        assertThat(received.await(1, TimeUnit.SECONDS)).isFalse();
        assertThat(lastBody).isNull();
    }

    @Test
    void pedidoInexistenteOuDeConvidadoNaoEnvia() throws Exception {
        Order guest = order();
        guest.setUserId(null);
        service().sendOrderStatusUpdate(guest);
        service().sendOrderStatusUpdate(null);

        assertThat(received.await(1, TimeUnit.SECONDS)).isFalse();
    }
}
