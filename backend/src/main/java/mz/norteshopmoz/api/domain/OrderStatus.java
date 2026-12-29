package mz.norteshopmoz.api.domain;

import com.fasterxml.jackson.annotation.JsonValue;
import java.util.List;
import java.util.Optional;

/**
 * Estado do pedido — serializado com os rótulos em português do contrato do
 * frontend.
 *
 * <p>A progressão vive em {@link #timelinePosition()} (explícita, não depende
 * da ordem de declaração do enum) e as regras de transição em
 * {@link #canTransitionTo(OrderStatus)}. Assim, inserir ou reordenar constantes
 * não altera silenciosamente o fluxo dos pedidos.</p>
 */
public enum OrderStatus {
    /**
     * Pagamento online criado mas ainda não confirmado (checkout hospedado da
     * Debito Pay): o cliente foi redirecionado para pagar e o pedido só avança
     * quando chega a notificação assinada. Antes, o pedido nascia já em
     * "Pagamento confirmado" — marcava como pago algo que ainda podia falhar ou
     * nunca chegar a ser pago.
     */
    AGUARDA_PAGAMENTO("Aguarda pagamento"),
    PEDIDO_RECEBIDO("Pedido recebido"),
    PAGAMENTO_CONFIRMADO("Pagamento confirmado"),
    EM_PREPARACAO("Em preparação"),
    ENVIADO("Enviado"),
    EM_TRANSITO("Em trânsito"),
    ENTREGUE("Entregue"),
    CANCELADO("Cancelado");

    /**
     * Estados em que o pagamento já está confirmado — os únicos que contam como
     * receita nas estatísticas. `CANCELADO` fica de fora (o valor cancelado é
     * reportado à parte).
     */
    private static final List<OrderStatus> PAID_STATUSES = List.of(
            PAGAMENTO_CONFIRMADO,
            EM_PREPARACAO,
            ENVIADO,
            EM_TRANSITO,
            ENTREGUE);

    private final String label;

    OrderStatus(String label) {
        this.label = label;
    }

    @JsonValue
    public String getLabel() {
        return label;
    }

    /** Resolve pelo rótulo português ou pelo nome do enum (case-insensitive). */
    public static Optional<OrderStatus> fromLabel(String value) {
        if (value == null) {
            return Optional.empty();
        }
        String trimmed = value.trim();
        for (OrderStatus s : values()) {
            if (s.label.equalsIgnoreCase(trimmed) || s.name().equalsIgnoreCase(trimmed)) {
                return Optional.of(s);
            }
        }
        return Optional.empty();
    }

    /** Estados com pagamento confirmado (ordem de leitura; cancelado excluído). */
    public static List<OrderStatus> paidStatuses() {
        return PAID_STATUSES;
    }

    /**
     * Posição explícita na timeline de progressão. `CANCELADO` fica fora
     * (-1): é terminal e nunca entra na comparação de avanço.
     */
    private int timelinePosition() {
        return switch (this) {
            case AGUARDA_PAGAMENTO -> 0;
            case PEDIDO_RECEBIDO -> 1;
            case PAGAMENTO_CONFIRMADO -> 2;
            case EM_PREPARACAO -> 3;
            case ENVIADO -> 4;
            case EM_TRANSITO -> 5;
            case ENTREGUE -> 6;
            case CANCELADO -> -1;
        };
    }

    /** O pagamento já foi confirmado (inclui estados posteriores à confirmação). */
    public boolean isPaid() {
        return PAID_STATUSES.contains(this);
    }

    /** Ainda antes da confirmação do pagamento (aguarda pagamento ou recebido). */
    public boolean isBeforePaymentConfirmation() {
        return this == AGUARDA_PAGAMENTO || this == PEDIDO_RECEBIDO;
    }

    /** Estado terminal: não volta a avançar nem pode ser cancelado de novo. */
    public boolean isTerminal() {
        return this == ENTREGUE || this == CANCELADO;
    }

    /**
     * Indica se o pedido pode transitar de {@code this} para {@code next}.
     *
     * <ul>
     *   <li>{@code CANCELADO}: a decisão de cancelar é validada pelo serviço de
     *       ciclo de vida (dono/admin, estado não terminal) — aqui admite-se o
     *       alvo para o serviço produzir a mensagem específica.</li>
     *   <li>De {@code CANCELADO} não há saída.</li>
     *   <li>Mesmo estado é idempotente (repetir um PATCH/atualização).</li>
     *   <li>De {@code ENTREGUE} não há avanço.</li>
     *   <li>Nos restantes, só para a frente na timeline (saltos para a frente
     *       continuam permitidos, como antes).</li>
     * </ul>
     */
    public boolean canTransitionTo(OrderStatus next) {
        if (next == null) {
            return false;
        }
        if (next == CANCELADO) {
            return true;
        }
        if (this == CANCELADO) {
            return false;
        }
        if (next == this) {
            return true;
        }
        if (this == ENTREGUE) {
            return false;
        }
        return next.timelinePosition() > this.timelinePosition();
    }
}
