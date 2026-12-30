package mz.norteshopmoz.api.domain;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.Fetch;
import org.hibernate.annotations.FetchMode;

/**
 * Pedido — espelha o contrato Order do frontend.
 * (id, date, items, subtotal, shipping, discount, total, status, address, paymentMethod)
 */
@Entity
@Table(name = "orders")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Order {

    @Id
    @Column(length = 40)
    private String id;

    @Column(nullable = false, updatable = false)
    private Instant date;

    /** Utilizador autenticado que fez o pedido (nullable até a autenticação estar ligada). */
    @Column(length = 40)
    private String userId;

    // `@Fetch(SUBSELECT)` (e não um JOIN EAGER): as listagens paginadas
    // (admin e histórico) não podem participar num join de coleção, ou o
    // Hibernate aplica o LIMIT em memória e carrega a tabela de pedidos inteira —
    // sintoma clássico de memória a crescer sem limite com o histórico. Com
    // SUBSELECT, a página é cortada no SQL e a coleção é carregada com um único
    // SELECT adicional por página (em vez de N+1), mantendo-se EAGER para a
    // serialização não precisar de sessão aberta.
    @OneToMany(cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.EAGER)
    @JoinColumn(name = "order_id", nullable = false)
    @OrderColumn(name = "position")
    @Fetch(FetchMode.SUBSELECT)
    @Builder.Default
    private List<OrderItem> items = new ArrayList<>();

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal subtotal;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal shipping;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal discount;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal total;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 30)
    private OrderStatus status;

    @Embedded
    private OrderAddress address;

    /** Código promocional aplicado, se existir. */
    @Column(length = 40)
    private String couponCode;

    @Column(nullable = false, length = 80)
    private String paymentMethod;

    /** Referência da cobrança online (M-Pesa/e-Mola/mKesh/cartão) — null se o gateway não a devolveu. */
    @Column(length = 80)
    private String paymentReference;

    /**
     * Código de rastreamento do envio (definido pela operação quando o pedido
     * avança para "Enviado"/"Em trânsito" — ex.: número da transportadora).
     * Aparece na página de acompanhamento do cliente.
     */
    @Column(length = 80)
    private String trackingCode;

    /**
     * Momento em que o pedido passou a "Entregue" — base da janela de devolução
     * (7 dias após a receção, não após a criação do pedido).
     */
    @Column(name = "delivered_at")
    private Instant deliveredAt;

    /** Quantos lembretes de pagamento já foram enviados (máximo 2: dias 5 e 10). */
    @Column(nullable = false)
    @Builder.Default
    private int paymentReminderCount = 0;

    /** Momento do último lembrete de pagamento enviado. */
    @Column(name = "last_payment_reminder_at")
    private Instant lastPaymentReminderAt;

    /**
     * URL da página de pagamento do provedor (Debito Pay), devolvida pelo
     * gateway no checkout (cartão). Mobile money não devolve URL: o pedido é
     * enviado diretamente para o telemóvel do cliente.
     *
     * <p>Persistido (V12) de propósito: se o cliente fechar o browser sem pagar,
     * a página de acompanhamento (/pedido/{id}) continua a poder enviá-lo para
     * pagar — e o email de confirmação inclui o botão "Pagar agora". Para
     * pedidos em estados seguintes fica null (o webhook limpa-o ao confirmar).</p>
     */
    @Column(length = 500)
    private String checkoutUrl;
}
