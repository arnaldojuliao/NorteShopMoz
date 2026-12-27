package mz.norteshopmoz.api.service;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderItem;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.domain.StockMovement;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.OrderRepository;
import mz.norteshopmoz.api.repository.ProductRepository;
import mz.norteshopmoz.api.security.UserPrincipal;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Ciclo de vida do pedido depois da criação: cancelamento, transições de
 * estado (timeline), expiração de pagamentos abandonados e link de pagamento
 * definido pelo admin.
 *
 * <p>Extraído do {@link OrderService} (que fica só com a criação/checkout): as
 * regras de progressão vivem em {@link OrderStatus#canTransitionTo(OrderStatus)}
 * — explícitas, não na ordem de declaração do enum.</p>
 */
@Service
public class OrderLifecycleService {

    private static final Logger log = LoggerFactory.getLogger(OrderLifecycleService.class);

    private final OrderRepository orderRepository;
    private final ProductRepository productRepository;
    private final EmailService emailService;
    private final PaymentService paymentService;
    private final CouponService couponService;
    private final StockService stockService;
    private final WhatsAppNotificationService whatsApp;

    public OrderLifecycleService(OrderRepository orderRepository, ProductRepository productRepository,
            EmailService emailService, PaymentService paymentService, CouponService couponService,
            StockService stockService, WhatsAppNotificationService whatsApp) {
        this.orderRepository = orderRepository;
        this.productRepository = productRepository;
        this.emailService = emailService;
        this.paymentService = paymentService;
        this.couponService = couponService;
        this.stockService = stockService;
        this.whatsApp = whatsApp;
    }

    // ── Cancelamento ─────────────────────────────────────────────────────────────

    /**
     * Cancela um pedido existente (só o dono ou admin).
     * Restaura o stock e ajusta o contador sold, e envia email de cancelamento.
     *
     * <p>Só pode ser cancelado enquanto não estiver entregue ou já cancelado.
     */
    @Transactional
    public Order cancelOrder(String id, UserPrincipal principal) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Pedido não encontrado"));

        boolean admin = principal != null && "ADMIN".equalsIgnoreCase(principal.role());
        if (!admin && order.getUserId() == null) {
            throw ApiException.forbidden("Não tem permissões para cancelar este pedido");
        }
        if (!admin && !order.getUserId().equals(principal.id())) {
            throw ApiException.forbidden("Só pode cancelar os seus próprios pedidos");
        }

        return applyCancellation(order, false);
    }

    /**
     * Cancela o pedido: marca o estado, repõe stock/vendas dos itens e envia o
     * email de cancelamento. Assume que as validações de estado já foram feitas.
     */
    private Order applyCancellation(Order order, boolean onlyIfAwaitingPayment) {
        OrderStatus current = order.getStatus();
        if (current == OrderStatus.CANCELADO) {
            throw ApiException.badRequest("Este pedido já foi cancelado");
        }
        if (current == OrderStatus.ENTREGUE) {
            throw ApiException.badRequest("Não é possível cancelar um pedido já entregue");
        }

        // Agrupa os itens ANTES da transição — a atualização em massa limpa o
        // contexto de persistência.
        Map<String, Integer> toRestore = new LinkedHashMap<>();
        for (OrderItem item : order.getItems()) {
            toRestore.merge(item.getProductId(), item.getQty(), Integer::sum);
        }

        // Transição ATÓMICA para CANCELADO. Só a chamada que efetivamente afeta a
        // linha repõe o stock — sem isto, dois cancelamentos simultâneos (dono +
        // admin, ou duplo clique) passavam ambos pela verificação de estado acima
        // e repunham o stock DUAS vezes, inflando o inventário (oversell futuro).
        int transitioned = onlyIfAwaitingPayment
                ? orderRepository.markCancelledIfAwaitingPayment(order.getId(),
                        OrderStatus.CANCELADO, OrderStatus.AGUARDA_PAGAMENTO)
                : orderRepository.markCancelled(order.getId(),
                        OrderStatus.CANCELADO, OrderStatus.ENTREGUE);
        if (transitioned == 0) {
            // Na expiração pode ter sido o webhook a confirmar entretanto: não é
            // um erro de utilizador, é a corrida resolvida a favor do pagamento.
            throw ApiException.badRequest(onlyIfAwaitingPayment
                    ? "O pedido deixou de estar à espera de pagamento"
                    : "Este pedido já foi cancelado");
        }
        order.setStatus(OrderStatus.CANCELADO);
        Order cancelled = order;

        restoreStockAndSold(toRestore, order.getId());
        // O cupão consumido no checkout volta a poder ser usado: sem isto, um
        // pedido cancelado queimava uma utilização do limite para sempre.
        if (order.getCouponCode() != null && !order.getCouponCode().isBlank()) {
            couponService.release(order.getCouponCode());
        }

        // Pedido já pago: cancelar sem devolver o dinheiro deixava o cliente sem
        // produto e sem reembolso. O estorno corre depois do commit (chamada
        // externa); uma falha fica registada como incidência REFUND_FAILED.
        final boolean alreadyPaid = current.isPaid();
        final String paidReference = order.getPaymentReference();
        final BigDecimal paidAmount = order.getTotal();

        // Email SÓ após commit — um rollback a seguir não pode anunciar um
        // cancelamento que não aconteceu.
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                if (alreadyPaid && paidReference != null && paidAmount != null
                        && paidAmount.signum() > 0) {
                    paymentService.refund(paidReference, paidAmount, cancelled.getId());
                }
                emailService.sendOrderCancellation(cancelled);
                whatsApp.sendOrderStatusUpdate(cancelled);
            }
        });
        return cancelled;
    }

    /**
     * Restaura stock e vendas depois de um cancelamento (agrupa por produto).
     * Usa o UPDATE atómico do repositório: repor em paralelo com um checkout
     * nunca perde uma das atualizações.
     */
    private void restoreStockAndSold(Map<String, Integer> toRestore, String orderId) {
        for (Map.Entry<String, Integer> e : toRestore.entrySet()) {
            productRepository.restoreStockAndSold(e.getKey(), e.getValue());
            // Histórico: a reposição é um movimento de entrada (mesma transação).
            stockService.recordAutomatic(e.getKey(), e.getValue(),
                    StockMovement.REASON_CANCELLATION,
                    orderId == null ? null : "Cancelamento do pedido " + orderId);
        }
    }

    // ── Transição de estado (admin) ───────────────────────────────────────────────

    /**
     * Atualiza o estado de um pedido (admin) — apenas transições para a frente
     * na timeline dos estados; recuar ou um estado inválido → 400.
     */
    @Transactional
    public Order updateStatus(String id, String statusLabel) {
        return updateStatus(id, statusLabel, null);
    }

    /**
     * Atualiza o estado e, opcionalmente, o código de tracking do envio.
     * O tracking é definido tipicamente quando o pedido avança para
     * "Enviado"/"Em trânsito" (número da transportadora) e passa a aparecer na
     * página de acompanhamento do cliente.
     *
     * @param trackingCode novo código (null/vazio = manter o atual; prefixo
     *                     {@code "-"} = limpar — útil para corrigir um erro)
     */
    @Transactional
    public Order updateStatus(String id, String statusLabel, String trackingCode) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Pedido não encontrado"));
        OrderStatus next = OrderStatus.fromLabel(statusLabel)
                .orElseThrow(() -> ApiException.badRequest("Estado inválido: " + statusLabel));
        if (!order.getStatus().canTransitionTo(next)) {
            throw ApiException.badRequest("Transição inválida: não é possível recuar de "
                    + order.getStatus().getLabel() + " para " + next.getLabel());
        }
        // Cancelar por aqui tem de repor o stock — igual ao DELETE /api/orders/{id}.
        // Sem isto, o stock decrementado na criação ficava perdido para sempre.
        if (next == OrderStatus.CANCELADO) {
            return applyCancellation(order, false);
        }
        order.setStatus(next);
        if (trackingCode != null) {
            String trimmed = trackingCode.trim();
            if (trimmed.equals("-")) {
                order.setTrackingCode(null); // "-" limpa explicitamente (correção de erro)
            } else if (!trimmed.isEmpty()) {
                order.setTrackingCode(trimmed.length() > 80 ? trimmed.substring(0, 80) : trimmed);
            }
            // vazio = não altera (o frontend só envia o campo quando o preenche)
        }
        Order updated = orderRepository.save(order);
        // Email de atualização do estado (assíncrono e só após commit) + WhatsApp
        // quando o cliente tem a preferência ligada.
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                emailService.sendOrderStatusUpdate(updated);
                whatsApp.sendOrderStatusUpdate(updated);
            }
        });
        return updated;
    }

    // ── Expiração de pagamentos abandonados ──────────────────────────────────────

    /**
     * Cancela os pedidos em "Aguarda pagamento" criados antes do corte e repõe o
     * stock — o carrinho do checkout é pago fora da loja (PaySuite/página do
     * provedor) e um cliente que desista deixa o stock reservado para sempre se
     * ninguém cancelar. Corre agendado ({@code AbandonedOrderCleanup},
     * {@code app.orders.payment-expiry-minutes}, 24 h por omissão; 0 = desligado).
     *
     * <p>O {@code applyCancellation} faz tudo o que um cancelamento manual faz:
     * transição atómica ({@code markCancelled} — imune a corridas com um cliente
     * que pague no último minuto), reposição de stock e email de cancelamento.
     * Falhas isoladas não abortam o lote (um pedido estranho não bloqueia os
     * restantes).</p>
     *
     * @return número de pedidos expirados e cancelados
     */
    @Transactional
    public int expireStaleAwaitingPayment(Instant cutoff) {
        List<Order> stale = orderRepository.findByStatusAndDateBefore(
                OrderStatus.AGUARDA_PAGAMENTO, cutoff);
        int expired = 0;
        for (Order order : stale) {
            try {
                applyCancellation(order, true);
                expired++;
            } catch (RuntimeException e) {
                // Já cancelado/entregue entretanto, ou erro pontual: segue o lote.
                log.warn("Expiração: não foi possível cancelar o pedido {} — {}",
                        order.getId(), e.getMessage());
            }
        }
        return expired;
    }

    /**
     * Admin cola o link de pagamento de um pedido em «Aguarda pagamento».
     *
     * <p>Serve o caso em que o gateway não devolveu link no checkout (ou o
     * pedido foi criado sem gateway). Ao gravar, o cliente é avisado por email
     * e WhatsApp — e a página de acompanhamento passa a mostrar «Pagar agora».
     * É o ÚNICO caminho para um link: o cliente não gera o seu próprio (cobranças
     * novas sem supervisão criariam pagamentos duplicados).</p>
     */
    @Transactional
    public Order setPaymentLinkByAdmin(String id, String url) {
        Order order = orderRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Pedido não encontrado"));
        if (order.getStatus() != OrderStatus.AGUARDA_PAGAMENTO) {
            throw ApiException.badRequest("Este pedido não está à espera de pagamento (estado: "
                    + order.getStatus().getLabel() + ")");
        }
        String link = url == null ? "" : url.trim();
        if (link.isEmpty() || link.length() > 500
                || !(link.startsWith("https://") || link.startsWith("http://"))) {
            throw ApiException.badRequest("Link de pagamento inválido — use um URL http(s) até 500 caracteres.");
        }
        order.setCheckoutUrl(link);
        Order saved = orderRepository.save(order);
        log.info("Link de pagamento definido manualmente para o pedido {}", order.getId());
        // Notificação só DEPOIS DO COMMIT: um rollback nunca pode ter avisado o cliente.
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                emailService.sendPaymentLinkReady(saved);
                whatsApp.sendPaymentLinkReady(saved);
            }
        });
        return saved;
    }
}
