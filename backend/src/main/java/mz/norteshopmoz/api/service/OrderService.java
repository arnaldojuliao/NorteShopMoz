package mz.norteshopmoz.api.service;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import mz.norteshopmoz.api.config.ShippingConfig;
import mz.norteshopmoz.api.domain.Coupon;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderAddress;
import mz.norteshopmoz.api.domain.OrderItem;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.domain.Product;
import mz.norteshopmoz.api.domain.StockMovement;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.OrderRepository;
import mz.norteshopmoz.api.repository.ProductRepository;
import mz.norteshopmoz.api.web.dto.OrderRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Criação de pedidos (checkout).
 *
 * <p>Os totais são sempre calculados no servidor a partir do catálogo — o payload do
 * cliente é apenas informativo: subtotal e desconto vêm dos preços reais dos produtos,
 * o envio da tabela de províncias (grátis acima de 5.000 MT), espelhando as regras do
 * frontend. O checkout exige conta (o {@code userId} vem do principal autenticado; o
 * serviço aceita {@code null} apenas para pedidos legados/testes de serviço).</p>
 *
 * <p>Na criação:
 * <ul>
 *   <li>Valida e aplica cupões (subtrai o desconto do cupão ao subtotal calculado).</li>
 *   <li>Cobra no gateway (se o método for online) <strong>fora</strong> da
 *       transação de escrita — ver {@link #createOrder(OrderRequest, String, String)}.</li>
 *   <li>Numa transação curta: reserva o stock de cada produto (UPDATE atómico,
 *       clampado ao disponível), incrementa o contador {@code sold}, consome o
 *       cupão e grava o pedido. Uma falha nessa transação (ou no commit) reverte
 *       tudo e estorna a cobrança — o cliente nunca fica cobrado sem pedido.</li>
 * </ul>
 *
 * <p>Cancelamento, transições de estado e expiração vivem em
 * {@link OrderLifecycleService}; leitura/estatísticas em {@code OrderQueryService}.</p>
 */
@Service
public class OrderService {

    private static final SecureRandom RANDOM = new SecureRandom();

    /** Alfabeto do ID do pedido (alta entropia — não enumerável). */
    private static final char[] ORDER_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".toCharArray();

    private static final int ORDER_ID_LENGTH = 12;

    private final OrderRepository orderRepository;
    private final ProductRepository productRepository;
    private final EmailService emailService;
    private final ShippingConfig shippingConfig;
    private final OrderIdempotencyService idempotency;
    private final PaymentService paymentService;
    private final CouponService couponService;
    private final OrderThrottleService orderThrottle;
    /** Histórico de inventário: cada saída/entrada de stock fica registada. */
    private final StockService stockService;
    /** Canal WhatsApp (preferências notifWhatsappOrder) — best-effort, falha aberta. */
    private final WhatsAppNotificationService whatsApp;
    /** Notificações do sistema (Web Push) — chegam mesmo com a app fechada. */
    private final WebPushService webPush;
    /**
     * Transação programática das escritas do checkout (stock + cupão + pedido).
     * O {@code createOrder} não é {@code @Transactional} porque a cobrança no
     * gateway tem de correr FORA da transação (ver o método).
     */
    private final TransactionTemplate transactions;

    public OrderService(OrderRepository orderRepository, ProductRepository productRepository,
            EmailService emailService, ShippingConfig shippingConfig,
            OrderIdempotencyService idempotency, PaymentService paymentService,
            CouponService couponService, OrderThrottleService orderThrottle,
            StockService stockService, WhatsAppNotificationService whatsApp,
            WebPushService webPush, TransactionTemplate transactions) {
        this.orderRepository = orderRepository;
        this.productRepository = productRepository;
        this.emailService = emailService;
        this.shippingConfig = shippingConfig;
        this.idempotency = idempotency;
        this.paymentService = paymentService;
        this.couponService = couponService;
        this.orderThrottle = orderThrottle;
        this.stockService = stockService;
        this.whatsApp = whatsApp;
        this.webPush = webPush;
        this.transactions = transactions;
    }

    // ── Criação ──────────────────────────────────────────────────────────────────

    /**
     * Cria um pedido (checkout).
     *
     * <p><strong>Não é {@code @Transactional} de propósito.</strong> A cobrança
     * no gateway é uma chamada externa (HTTP, em modo {@code live}) e não pode
     * correr dentro da transação de escrita: nessa versão, cada checkout online
     * segurava durante toda a latência do gateway (a) uma ligação do pool JDBC e
     * (b) o lock de escrita da linha do cupão ({@code findByCodeForUpdate},
     * aberto pelo {@code consume}). Um gateway lento esgotava o pool e derrubava
     * a API inteira — não só o checkout — e os pedidos do mesmo cupão
     * serializavam no lock.</p>
     *
     * <p>Sequência: validar/calcular (leituras) → cobrar → transação curta com
     * stock, cupão e gravação. Qualquer falha na transação (ou no commit)
     * reverte-a e estorna a cobrança em {@code catch}.</p>
     */
    public Order createOrder(OrderRequest request, String userId, String idempotencyKey) {
        // Anti duplo-submit: a mesma chave devolve o pedido já criado (ex.: retry
        // após falha de rede) em vez de criar outro. Verificado ANTES da validação
        // para o retry também passar por erros de validação transitórios.
        if (idempotencyKey != null && !idempotencyKey.isBlank()) {
            Order existing = idempotency.findExisting(userId, idempotencyKey);
            if (existing != null) {
                return existing;
            }
        }
        if (request.items() == null || request.items().isEmpty()) {
            throw ApiException.badRequest("Pedido sem itens");
        }
        if (request.address() == null) {
            throw ApiException.badRequest("Dados de entrega incompletos");
        }
        if (!shippingConfig.isValidProvince(request.address().province())) {
            throw ApiException.badRequest("Província de entrega inválida");
        }

        // Travão do checkout público: recusa ANTES de resolver o catálogo, cobrar
        // ou escrever. Só lê os contadores (as tentativas falhadas não gastam
        // quota). Ver OrderThrottleService para o porquê de ser por contacto e não
        // por IP (CGNAT das operadoras móveis).
        orderThrottle.assertAllowed(request.address().email(), request.address().phone());

        // ── Passagem ÚNICA pelo catálogo ────────────────────────────────────────
        // Antes havia TRÊS ciclos sobre `request.items()` (validação do cupão,
        // cálculo dos totais e o mapa de stock) e cada `resolveProduct` era uma
        // consulta própria — e, como `createOrder` não é `@Transactional`, cada uma
        // abria a sua transação e tirava/devolvia uma ligação ao pool. Com o limite
        // de 50 itens eram ~150 idas à base de dados por checkout, nenhuma servida
        // pela cache (a cache do catálogo é do CatalogService, não do repositório).
        // Resolver cada produto UMA vez corta isso para ~N consultas.
        Map<String, Product> resolved = new HashMap<>();
        List<OrderItem> items = new ArrayList<>();
        // Produto id → quantidade, agregado (duas linhas do mesmo produto somam).
        Map<String, Integer> toDecrement = new LinkedHashMap<>();
        BigDecimal subtotal = BigDecimal.ZERO;

        for (OrderRequest.ItemRequest item : request.items()) {
            Product product = resolveProduct(item, resolved);
            // Stock real do catálogo: esgotado → 400; quantidade acima do stock → clamp.
            int stock = product.getStock();
            if (stock <= 0) {
                throw ApiException.badRequest("Produto esgotado: " + product.getName());
            }
            int qty = Math.min(99, Math.min(Math.max(item.qty(), 1), stock));

            // `price` é o preço promocional real (o que a loja cobra). O
            // `oldPrice` é só a referência riscada no catálogo: a diferença
            // NÃO é um desconto a subtrair outra vez, porque o subtotal já
            // nasce do preço promocional. Subtraí-la duplicava o desconto
            // (produto de 1000 com riscado de 1150 era cobrado a 850).
            BigDecimal price = product.getPrice();
            subtotal = subtotal.add(price.multiply(BigDecimal.valueOf(qty)));

            String image = (product.getImages() != null && !product.getImages().isEmpty())
                    ? product.getImages().get(0)
                    : item.image();

            items.add(OrderItem.builder()
                    .productId(product.getId())
                    .slug(product.getSlug())
                    .name(product.getName())
                    .image(image)
                    .price(price)
                    .qty(qty)
                    .variant(item.variant())
                    .build());

            toDecrement.merge(product.getId(), qty, Integer::sum);
        }

        // Cupão (opcional): validado sobre o subtotal REAL (o mesmo que é cobrado,
        // com as quantidades já clampadas ao stock).
        Coupon coupon = null;
        BigDecimal couponDiscount = BigDecimal.ZERO;
        String rawCoupon = request.couponCode();
        if (rawCoupon != null && !rawCoupon.isBlank()) {
            coupon = couponService.validate(rawCoupon, subtotal);
            couponDiscount = couponService.calculate(coupon, subtotal);
        }

        String paymentMethod = request.paymentMethod() == null
                ? ""
                : request.paymentMethod().trim();
        if (paymentMethod.isEmpty()) {
            throw ApiException.badRequest("Escolha um método de pagamento.");
        }
        // Resolve o método (rótulo ou alias) — desconhecido/removido → 400.
        // Métodos pagos online (M-Pesa/e-Mola/mKesh/cartão) são cobrados no
        // gateway (simulado em dev).
        // A cobrança acontece mais abaixo, FORA da transação de escrita, só depois
        // de reservar a chave de idempotência (ver a ordem das operações).
        PaymentService.PaymentMethodInfo method = paymentService.resolve(paymentMethod)
                .orElseThrow(() -> ApiException.badRequest("Método de pagamento indisponível: " + paymentMethod));

        BigDecimal shipping = subtotal.compareTo(ShippingConfig.FREE_SHIPPING_THRESHOLD) >= 0
                ? BigDecimal.ZERO
                : shippingConfig.feeFor(request.address().province());
        // O único desconto que mexe no total é o cupão — o subtotal já usa os
        // preços promocionais. Clamp a zero como o frontend.
        BigDecimal total = subtotal.subtract(couponDiscount).max(BigDecimal.ZERO).add(shipping);

        // ── Ordem das operações (importante) ────────────────────────────────────
        // 1) validar/calcular (só leituras)  2) cobrar  3) transação curta.
        //
        // A validação acima já rejeita os casos óbvios (produto esgotado, cupão
        // inválido ou com o limite de usos atingido), pelo que a cobrança só
        // acontece para pedidos que passariam. A transação de escrita fica curta
        // e sem chamadas externas lá dentro.
        // Total recalculado no servidor — o valor a cobrar no gateway (o total do
        // payload do cliente é informativo e nunca é usado para cobrar).
        final BigDecimal chargeAmount = total;
        final boolean hasIdempotencyKey = idempotencyKey != null && !idempotencyKey.isBlank();
        // O id do pedido é gerado ANTES da cobrança: é a referência enviada ao
        // provedor de pagamento (única e estável), pelo que o pagamento fica ligado
        // ao pedido já desde a criação — e o webhook de confirmação consegue
        // encontrá-lo mesmo que a transação de escrita falhe a seguir.

        // ── Exclusão atómica antes de cobrar ────────────────────────────────────
        // A verificação no início é apenas uma leitura: entre ela e a gravação,
        // dois pedidos com a mesma Idempotency-Key (duplo clique, retry) passavam
        // ambos e cobravam duas vezes. A reserva SET NX fecha essa janela: quem
        // não a obtém não toca no gateway. Se a reserva for de um pedido já
        // concluído, devolve-se esse pedido; se ainda estiver em curso (outra
        // tentativa a cobrar), responde-se 409 sem cobrar — o cliente reenvia e
        // recebe o pedido que entretanto ficou concluído.
        if (hasIdempotencyKey && !idempotency.reserve(userId, idempotencyKey)) {
            Order concurrent = idempotency.findExisting(userId, idempotencyKey);
            if (concurrent != null) {
                return concurrent;
            }
            throw ApiException.conflict(
                    "Já existe um pedido a ser processado para esta tentativa. Aguarde alguns "
                            + "instantes e verifique os seus pedidos antes de tentar novamente.");
        }

        final String orderId = "NSM-" + newOrderId();
        PaymentGateway.PaymentCharge charge;
        try {
            // Defensivo: um gateway pode não devolver cobrança; nesse caso o pedido
            // fica em «Aguarda pagamento» e só avança com a confirmação do gateway.
            // O telefone de contacto do endereço serve de fallback: a Debito Pay
            // precisa dele para enviar o pedido de pagamento às carteiras móveis.
            charge = paymentService.authorize(method, orderId,
                    paymentInfoWithPhoneFallback(request), chargeAmount);
        } catch (RuntimeException e) {
            // A cobrança não chegou a acontecer (ou foi rejeitada): liberta a
            // reserva para o cliente poder tentar de novo com a mesma chave.
            if (hasIdempotencyKey) {
                idempotency.release(userId, idempotencyKey);
            }
            throw e;
        }

        // Cobrança aceite: um método pago online NUNCA nasce confirmado — só o
        // provedor (webhook assinado) pode dizer que o dinheiro entrou. O pedido
        // fica em "Aguarda pagamento" com o link do gateway (cartão) ou aguarda
        // a confirmação enviada ao telemóvel (carteiras móveis) / webhook.
        final String paymentReference = charge == null ? null : charge.reference();
        final String checkoutUrl = charge == null ? null : charge.checkoutUrl();

        // Cópias finais: as variáveis de cálculo são mutadas nos ciclos acima e
        // por isso não servem num lambda.
        final Coupon appliedCoupon = coupon;
        final List<OrderItem> persistedItems = List.copyOf(items);
        final Map<String, Integer> stockReservation = new LinkedHashMap<>(toDecrement);
        final BigDecimal orderSubtotal = subtotal;
        final BigDecimal orderShipping = shipping;
        final BigDecimal orderDiscount = couponDiscount;
        final BigDecimal orderTotal = chargeAmount;

        try {
            return transactions.execute(status -> {
                // Reserva atómica do stock (0 linhas = esgotou entretanto → 400)
                // e consumo do cupão (row lock, mantido só durante esta
                // transação — e não durante a chamada ao gateway).
                decrementStockAndSold(stockReservation, orderId);
                if (appliedCoupon != null) {
                    couponService.consume(appliedCoupon.getCode());
                }

                Order order = Order.builder()
                        .id(orderId)
                        .date(Instant.now())
                        .userId(userId)
                        .items(persistedItems)
                        .subtotal(orderSubtotal)
                        .shipping(orderShipping)
                        .discount(orderDiscount)
                        .total(orderTotal)
                        // Pago online → "Aguarda pagamento" (só o webhook confirma).
                        .status(OrderStatus.AGUARDA_PAGAMENTO)
                        .address(toAddress(request.address()))
                        .paymentMethod(method.label())
                        .paymentReference(paymentReference)
                        .checkoutUrl(checkoutUrl)
                        .couponCode(appliedCoupon != null ? appliedCoupon.getCode() : null)
                        .build();

                Order saved = orderRepository.save(order);
                // checkoutUrl é persistido (V12) — o merge() copia-o para a
                // instância gerida: o link fica disponível na resposta, no email
                // e na página de acompanhamento do pedido.
                // Email de confirmação SÓ DEPOIS DO COMMIT: era enviado dentro da
                // transação, antes do commit — se o commit falhasse a seguir, o
                // cliente recebia "compra confirmada" de um pedido que não existe.
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCommit() {
                        // Só agora a chave passa a apontar para o pedido: se o
                        // commit tivesse falhado, o `catch` libertava a reserva
                        // (que continua PENDING) e o cliente podia tentar de novo —
                        // em vez de ficar 24h com uma chave a apontar para um
                        // pedido inexistente.
                        idempotency.complete(userId, idempotencyKey, saved);
                        emailService.sendOrderConfirmation(saved);
                        whatsApp.sendOrderConfirmation(saved);
                        webPush.sendOrderConfirmation(saved);
                        // Quota do travão do checkout: só conta pedidos que
                        // existem MESMO (após commit) — ver OrderThrottleService.
                        orderThrottle.recordCreated(saved.getAddress().getEmail(),
                                saved.getAddress().getPhone());
                    }
                });
                return saved;
            });
        } catch (RuntimeException e) {
            // Compensação: a transação já reverteu (stock e cupão voltam ao
            // estado anterior) e falta devolver o dinheiro. Sem referência de
            // cobrança não há nada a estornar. A reserva de idempotência
            // é libertada para o cliente poder repetir a compra. Um estorno que
            // falhe abre uma incidência (REFUND_FAILED) na fila de reconciliação.
            if (hasIdempotencyKey) {
                idempotency.release(userId, idempotencyKey);
            }
            if (paymentReference != null) {
                paymentService.refund(paymentReference, chargeAmount, orderId);
            }
            throw e;
        }
    }

    /**
     * Repete a cobrança de um pedido existente em «Aguarda pagamento» (sem criar
     * outro pedido nem voltar a descontar stock).
     *
     * <p>Se o pedido já tiver um link de pagamento hospedado (cartão), devolve-o
     * sem chamar o gateway outra vez — evita pagamentos duplicados por duplo
     * clique ou retry. Em carteiras móveis, reenvia o pedido de pagamento para o
     * telemóvel indicado (ou o telefone do endereço).</p>
     */
    public Order retryPayment(String orderId, String userId, String phoneOverride) {
        if (userId == null || userId.isBlank()) {
            throw ApiException.unauthorized("Não autenticado");
        }
        Order order = orderRepository.findById(orderId)
                .orElseThrow(() -> ApiException.notFound("Pedido não encontrado"));
        if (order.getUserId() == null || !order.getUserId().equals(userId)) {
            throw ApiException.forbidden("Não tem acesso a este pedido");
        }
        if (order.getStatus() != OrderStatus.AGUARDA_PAGAMENTO) {
            throw ApiException.badRequest("Este pedido já não está à espera de pagamento.");
        }
        if (order.getCheckoutUrl() != null && !order.getCheckoutUrl().isBlank()) {
            return order;
        }
        PaymentService.PaymentMethodInfo method = paymentService.resolve(order.getPaymentMethod())
                .orElseThrow(() -> ApiException.badRequest(
                        "Método de pagamento indisponível: " + order.getPaymentMethod()));
        String phone = phoneOverride != null && !phoneOverride.isBlank()
                ? phoneOverride
                : order.getAddress() == null ? null : order.getAddress().getPhone();
        PaymentGateway.PaymentCharge charge = paymentService.authorize(method, order.getId(),
                new OrderRequest.PaymentInfoRequest(phone, null), order.getTotal());
        if (charge == null) {
            throw ApiException.serviceUnavailable(
                    "Não foi possível iniciar o pagamento — tente novamente.");
        }
        final String newReference = charge.reference();
        final String newCheckoutUrl = charge.checkoutUrl();
        return transactions.execute(status -> {
            Order managed = orderRepository.findById(orderId)
                    .orElseThrow(() -> ApiException.notFound("Pedido não encontrado"));
            if (managed.getStatus() != OrderStatus.AGUARDA_PAGAMENTO) {
                throw ApiException.badRequest("Este pedido já não está à espera de pagamento.");
            }
            managed.setPaymentReference(newReference);
            if (newCheckoutUrl != null && !newCheckoutUrl.isBlank()) {
                managed.setCheckoutUrl(newCheckoutUrl);
            }
            return orderRepository.save(managed);
        });
    }

    /**
     * Garante que o telefone de contacto do endereço é usado quando o payload
     * não traz {@code paymentInfo.phone} (o checkout atual só recolhe o método).
     */
    private static OrderRequest.PaymentInfoRequest paymentInfoWithPhoneFallback(OrderRequest request) {
        OrderRequest.PaymentInfoRequest info = request.paymentInfo();
        String phone = info == null ? null : info.phone();
        String cardLast4 = info == null ? null : info.cardLast4();
        if (phone == null || phone.isBlank()) {
            phone = request.address() == null ? null : request.address().phone();
        }
        return phone == null && cardLast4 == null
                ? null : new OrderRequest.PaymentInfoRequest(phone, cardLast4);
    }

    /**
     * Decrementa stock e incrementa o contador "mais vendidos" por produto.
     *
     * <p>Usa um UPDATE condicional atómico no repositório: dois checkouts
     * concorrentes da última unidade são serializados pela base de dados — o
     * primeiro decrementa, o segundo afecta 0 linhas e o pedido falha com 400
     * em vez de vender a mesma unidade duas vezes (oversell). Um simples lock de
     * leitura não chegava: o Hibernate devolvia a entidade já carregada no
     * contexto de persistência, com o stock obsoleto.</p>
     */
    private void decrementStockAndSold(Map<String, Integer> toDecrement, String orderId) {
        for (Map.Entry<String, Integer> e : toDecrement.entrySet()) {
            String productId = e.getKey();
            int qty = e.getValue();
            int updated = productRepository.decrementStockAndSold(productId, qty);
            if (updated == 0) {
                // Produto inexistente ou sem stock suficiente (outro pedido
                // esgotou-o entretanto) — não se cria um pedido por satisfazer.
                String name = productRepository.findById(productId)
                        .map(Product::getName).orElse(productId);
                throw ApiException.badRequest("Stock insuficiente para " + name
                        + " — o produto esgotou ou já não está disponível.");
            }
            // Histórico de inventário (mesma transação: reverter o pedido reverte
            // o movimento).
            stockService.recordAutomatic(productId, -qty,
                    StockMovement.REASON_CHECKOUT, "Pedido " + orderId);
        }
    }

    /** ID aleatório de 12 caracteres (32^12 ≈ 2^60 — colisões negligenciáveis). */
    private static String newOrderId() {
        StringBuilder sb = new StringBuilder(ORDER_ID_LENGTH);
        for (int i = 0; i < ORDER_ID_LENGTH; i++) {
            sb.append(ORDER_ID_ALPHABET[RANDOM.nextInt(ORDER_ID_ALPHABET.length)]);
        }
        return sb.toString();
    }

    /**
     * Resolve o produto pelo id (ou slug) do catálogo — falha se não existir.
     *
     * @param cache produtos já resolvidos nesta chamada (evita repetir a consulta
     *              quando o carrinho tem o mesmo produto em duas linhas, ex.:
     *              variantes diferentes)
     */
    private Product resolveProduct(OrderRequest.ItemRequest item, Map<String, Product> cache) {
        if (item.productId() != null) {
            Product cached = cache.get("id:" + item.productId());
            if (cached != null) {
                return cached;
            }
            Product product = productRepository.findById(item.productId()).orElse(null);
            if (product != null) {
                cache.put("id:" + item.productId(), product);
                return product;
            }
        }
        if (item.slug() != null) {
            Product cached = cache.get("slug:" + item.slug());
            if (cached != null) {
                return cached;
            }
            Product product = productRepository.findBySlug(item.slug()).orElse(null);
            if (product != null) {
                cache.put("slug:" + item.slug(), product);
                return product;
            }
        }
        throw ApiException.badRequest("Produto não encontrado no catálogo: " + item.name());
    }

    // ── Mapeamento de endereço ───────────────────────────────────────────────────

    private OrderAddress toAddress(OrderRequest.AddressRequest a) {
        return OrderAddress.builder()
                .fullName(a.fullName())
                .phone(a.phone())
                .email(a.email())
                .address(a.address())
                .city(a.city())
                .province(a.province())
                .neighborhood(a.neighborhood())
                .reference(a.reference())
                .notes(a.notes())
                .build();
    }
}
