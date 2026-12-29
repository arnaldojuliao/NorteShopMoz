package mz.norteshopmoz.api.service;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import mz.norteshopmoz.api.config.ShippingConfig;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderAddress;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.domain.Product;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.OrderRepository;
import mz.norteshopmoz.api.repository.ProductRepository;
import mz.norteshopmoz.api.web.dto.OrderRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Ordem das operações do checkout e compensação de pagamento.
 *
 * <p>O bug original: o gateway era chamado <strong>antes</strong> de reservar o
 * stock. Se o stock esgotasse (ou o cupão atingisse o limite de usos), o pedido
 * falhava com 400 e o cliente ficava cobrado — sem pedido e sem forma de
 * estorno, porque o {@code PaymentGateway} nem tinha {@code refund}.</p>
 *
 * <p>O segundo problema (este teste): a cobrança passou a correr
 * <strong>dentro</strong> da transação de escrita, o que segurava uma ligação do
 * pool JDBC e o lock da linha do cupão durante toda a latência do gateway. Agora
 * a cobrança corre fora da transação e as escritas (stock + cupão + pedido)
 * ficam numa transação curta; uma falha aí reverte tudo e estorna a cobrança.</p>
 *
 * <p>Teste unitário puro (Mockito, sem Spring): a transação é um
 * {@link TransactionTemplate} sobre um gestor que executa o callback
 * imediatamente e propaga os erros como o real faria.</p>
 */
class OrderServicePaymentFlowTest {

    private static final String PRODUCT_ID = "p-001";

    private final OrderRepository orders = mock(OrderRepository.class);
    private final ProductRepository products = mock(ProductRepository.class);
    private final EmailService emails = mock(EmailService.class);
    private final ShippingConfig shipping = mock(ShippingConfig.class);
    private final OrderIdempotencyService idempotency = mock(OrderIdempotencyService.class);
    private final PaymentService payments = mock(PaymentService.class);
    private final CouponService coupons = mock(CouponService.class);
    private final OrderThrottleService throttle = mock(OrderThrottleService.class);
    private final StockService stockService = mock(StockService.class);
    private final WhatsAppNotificationService whatsApp = mock(WhatsAppNotificationService.class);
    private final WebPushService webPush = mock(WebPushService.class);

    private final OrderService service = new OrderService(
            orders, products, emails, shipping, idempotency, payments, coupons, throttle,
            stockService, whatsApp, webPush, immediateTransactions());

    private static final PaymentService.PaymentMethodInfo MPESA =
            new PaymentService.PaymentMethodInfo("mpesa", "M-Pesa", List.of("MPESA"), true, false);

    /**
     * Gestor de transações sem base de dados: o {@code TransactionTemplate}
     * executa o callback diretamente e trata o erro (rollback + propagação),
     * como o gestor real faz.
     */
    private static TransactionTemplate immediateTransactions() {
        return new TransactionTemplate(new AbstractPlatformTransactionManager() {
            @Override
            protected Object doGetTransaction() {
                return new Object();
            }

            @Override
            protected void doBegin(Object transaction, TransactionDefinition definition) {
            }

            @Override
            protected void doCommit(DefaultTransactionStatus status) {
            }

            @Override
            protected void doRollback(DefaultTransactionStatus status) {
            }
        });
    }

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        when(shipping.isValidProvince(anyString())).thenReturn(true);
        when(shipping.feeFor(anyString())).thenReturn(new BigDecimal("120"));
        when(products.findById(PRODUCT_ID)).thenReturn(Optional.of(productWithStock(1)));
        when(products.decrementStockAndSold(eq(PRODUCT_ID), anyInt())).thenReturn(1);
        when(payments.resolve(anyString())).thenReturn(Optional.of(MPESA));
        when(payments.authorize(any(), any(), any(), any()))
                .thenReturn(PaymentGateway.PaymentCharge.confirmed("MP-TESTE12345"));
        when(orders.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
    }

    @Test
    void cobraForaDaTransacaoDeEscrita() {
        service.createOrder(request(), null, null);

        // A cobrança (chamada externa) acontece ANTES de a transação de escrita
        // começar — nunca com o lock do cupão e uma ligação do pool presos.
        InOrder inOrder = inOrder(payments, products, orders);
        inOrder.verify(payments).authorize(any(), any(), any(), any());
        inOrder.verify(products).decrementStockAndSold(PRODUCT_ID, 1);
        inOrder.verify(orders).save(any());
    }

    @Test
    void naoCobraNemGravaQuandoOProdutoJaEstaEsgotado() {
        when(products.findById(PRODUCT_ID)).thenReturn(Optional.of(productWithStock(0)));

        assertThatThrownBy(() -> service.createOrder(request(), null, null))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("Produto esgotado");

        verify(payments, never()).authorize(any(), any(), any(), any());
        verify(products, never()).decrementStockAndSold(anyString(), anyInt());
        verify(orders, never()).save(any());
    }

    @Test
    void estornaQuandoAUltimaUnidadeEhLevadaPorOutroCheckout() {
        // A pré-validação passou (stock=1) mas o UPDATE atómico não afetou linhas:
        // outro checkout levou a unidade entretanto. Já houve cobrança → estorno.
        when(products.decrementStockAndSold(eq(PRODUCT_ID), anyInt())).thenReturn(0);

        assertThatThrownBy(() -> service.createOrder(request(), null, null))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("Stock insuficiente");

        verify(payments).refund(eq("MP-TESTE12345"), any(), any());
        verify(orders, never()).save(any());
    }

    @Test
    void estornaQuandoOPedidoFalhaDepoisDaCobranca() {
        when(orders.save(any())).thenThrow(new IllegalStateException("falha ao gravar"));

        assertThatThrownBy(() -> service.createOrder(request(), null, null))
                .isInstanceOf(IllegalStateException.class);

        // A transação reverteu (stock e cupão voltam atrás) e a cobrança foi
        // devolvida ao cliente (mesmo estorno, agora com o valor cobrado).
        verify(payments).refund(eq("MP-TESTE12345"), any(), any());
    }

    @Test
    void naoEstornaQuandoOPedidoEConfirmado() {
        service.createOrder(request(), null, null);

        verify(payments, never()).refund(any(), any());
    }

    @Test
    void checkoutHospedado_deixaOPedidoAPagarComOCheckoutUrl() {
        // Debito Pay: o pagamento é criado mas só é confirmado por webhook. O pedido
        // tem de nascer em "Aguarda pagamento" — marcá-lo como pago aqui dava
        // mercadoria entregue antes de o dinheiro entrar.
        when(payments.authorize(any(), any(), any(), any()))
                .thenReturn(PaymentGateway.PaymentCharge.redirect(
                        "01H8X9", "https://debitopay.com/checkout/01H8X9"));

        Order order = service.createOrder(request(), null, null);

        assertThat(order.getStatus()).isEqualTo(OrderStatus.AGUARDA_PAGAMENTO);
        assertThat(order.getCheckoutUrl()).isEqualTo("https://debitopay.com/checkout/01H8X9");
        assertThat(order.getPaymentReference()).isEqualTo("01H8X9");
    }

    @Test
    void retryPayment_devolveLinkExistenteSemCobrarOutraVez() {
        Order order = Order.builder()
                .id("NSM-PAGO-1")
                .userId("u-1")
                .status(OrderStatus.AGUARDA_PAGAMENTO)
                .total(new BigDecimal("1000"))
                .paymentMethod("Cartão Visa / Mastercard")
                .checkoutUrl("https://debitopay.com/checkout/card?x=1")
                .build();
        when(orders.findById("NSM-PAGO-1")).thenReturn(Optional.of(order));

        Order result = service.retryPayment("NSM-PAGO-1", "u-1", null);

        assertThat(result.getCheckoutUrl()).isEqualTo("https://debitopay.com/checkout/card?x=1");
        verify(payments, never()).authorize(any(), any(), any(), any());
    }

    @Test
    void retryPayment_mobileReenviaECriaNovaReferencia() {
        Order order = Order.builder()
                .id("NSM-PEND-1")
                .userId("u-1")
                .status(OrderStatus.AGUARDA_PAGAMENTO)
                .total(new BigDecimal("500"))
                .paymentMethod("M-Pesa")
                .address(OrderAddress.builder().phone("841234567").build())
                .build();
        when(orders.findById("NSM-PEND-1")).thenReturn(Optional.of(order));
        when(payments.authorize(eq(MPESA), eq("NSM-PEND-1"), any(), eq(new BigDecimal("500"))))
                .thenReturn(PaymentGateway.PaymentCharge.redirect("NOVA-REF", null));
        when(orders.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        Order updated = service.retryPayment("NSM-PEND-1", "u-1", null);

        assertThat(updated.getPaymentReference()).isEqualTo("NOVA-REF");
        verify(payments).authorize(eq(MPESA), eq("NSM-PEND-1"), any(), eq(new BigDecimal("500")));
    }

    @Test
    void retryPayment_recusaPedidoDeOutroUtilizador() {
        Order order = Order.builder()
                .id("NSM-OUTRO")
                .userId("dono")
                .status(OrderStatus.AGUARDA_PAGAMENTO)
                .paymentMethod("M-Pesa")
                .build();
        when(orders.findById("NSM-OUTRO")).thenReturn(Optional.of(order));

        assertThatThrownBy(() -> service.retryPayment("NSM-OUTRO", "intruso", null))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("Não tem acesso");
        verify(payments, never()).authorize(any(), any(), any(), any());
    }

    @Test
    void semReferenciaDeCobrancaNaoEstornaNada() {
        // Defensivo: sem referência devolvida pelo gateway não há nada a estornar.
        when(payments.authorize(any(), any(), any(), any())).thenReturn(null);
        when(orders.save(any())).thenThrow(new IllegalStateException("falha ao gravar"));

        assertThatThrownBy(() -> service.createOrder(request(), null, null))
                .isInstanceOf(IllegalStateException.class);

        verify(payments, never()).refund(any(), any());
    }

    private static OrderRequest request() {
        return new OrderRequest(
                List.of(new OrderRequest.ItemRequest(PRODUCT_ID, "product-slug", "Product", "img.jpg",
                        new BigDecimal("1000"), 1, null)),
                new BigDecimal("1000"),
                new BigDecimal("100"),
                BigDecimal.ZERO,
                new BigDecimal("1100"),
                new OrderRequest.AddressRequest("John", "+258840000000", "buyer@example.com",
                        "Street", "City", "Maputo Cidade", null, null, null),
                "m-pesa",
                new OrderRequest.PaymentInfoRequest("+258840000000", null),
                null);
    }

    private static Product productWithStock(int stock) {
        return Product.builder()
                .id(PRODUCT_ID)
                .slug("product-slug")
                .name("Product")
                .category("eletronicos")
                .price(new BigDecimal("1000"))
                .stock(stock)
                .sold(0)
                .shortDescription("teste")
                .images(List.of("img.jpg"))
                .description(List.of())
                .specs(List.of())
                .badges(List.of())
                .deliveryDays(List.of(3, 7))
                .tags(List.of())
                .build();
    }
}
