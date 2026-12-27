package mz.norteshopmoz.api.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * Regras de progressão do pedido — a timeline é explícita em
 * {@link OrderStatus#canTransitionTo(OrderStatus)} e não depende da ordem de
 * declaração do enum.
 */
class OrderStatusTest {

    @Test
    void timelineAvancaEPermiteSaltosMasNaoRecua() {
        assertThat(OrderStatus.AGUARDA_PAGAMENTO.canTransitionTo(OrderStatus.PEDIDO_RECEBIDO)).isTrue();
        assertThat(OrderStatus.PEDIDO_RECEBIDO.canTransitionTo(OrderStatus.PAGAMENTO_CONFIRMADO)).isTrue();
        // Saltos para a frente continuam permitidos (como antes).
        assertThat(OrderStatus.PEDIDO_RECEBIDO.canTransitionTo(OrderStatus.ENTREGUE)).isTrue();
        // Recuar é rejeitado.
        assertThat(OrderStatus.PEDIDO_RECEBIDO.canTransitionTo(OrderStatus.AGUARDA_PAGAMENTO)).isFalse();
        assertThat(OrderStatus.ENTREGUE.canTransitionTo(OrderStatus.EM_TRANSITO)).isFalse();
        assertThat(OrderStatus.EM_PREPARACAO.canTransitionTo(OrderStatus.PEDIDO_RECEBIDO)).isFalse();
    }

    @Test
    void repetirOMesmoEstadoEIdempotente() {
        for (OrderStatus status : OrderStatus.values()) {
            assertThat(status.canTransitionTo(status))
                    .as("mesmo estado: %s", status)
                    .isTrue();
        }
    }

    @Test
    void canceladoNaoVoltaATimeline() {
        for (OrderStatus status : OrderStatus.values()) {
            if (status != OrderStatus.CANCELADO) {
                assertThat(status.canTransitionTo(OrderStatus.CANCELADO))
                        .as("cancelar a partir de %s (o serviço valida as regras de dono/estado)", status)
                        .isTrue();
            }
        }
        assertThat(OrderStatus.CANCELADO.canTransitionTo(OrderStatus.PEDIDO_RECEBIDO)).isFalse();
        assertThat(OrderStatus.CANCELADO.canTransitionTo(OrderStatus.PAGAMENTO_CONFIRMADO)).isFalse();
        assertThat(OrderStatus.CANCELADO.isTerminal()).isTrue();
        assertThat(OrderStatus.ENTREGUE.isTerminal()).isTrue();
        assertThat(OrderStatus.ENVIADO.isTerminal()).isFalse();
    }

    @Test
    void estadosPagosSaoOsDaReceita() {
        assertThat(OrderStatus.paidStatuses()).containsExactly(
                OrderStatus.PAGAMENTO_CONFIRMADO,
                OrderStatus.EM_PREPARACAO,
                OrderStatus.ENVIADO,
                OrderStatus.EM_TRANSITO,
                OrderStatus.ENTREGUE);
        for (OrderStatus status : OrderStatus.values()) {
            assertThat(status.isPaid())
                    .as("isPaid: %s", status)
                    .isEqualTo(OrderStatus.paidStatuses().contains(status));
        }
        assertThat(OrderStatus.CANCELADO.isPaid()).isFalse();
        assertThat(OrderStatus.AGUARDA_PAGAMENTO.isPaid()).isFalse();
        assertThat(OrderStatus.PEDIDO_RECEBIDO.isPaid()).isFalse();
    }

    @Test
    void antesDaConfirmacaoDoPagamento() {
        assertThat(OrderStatus.AGUARDA_PAGAMENTO.isBeforePaymentConfirmation()).isTrue();
        assertThat(OrderStatus.PEDIDO_RECEBIDO.isBeforePaymentConfirmation()).isTrue();
        assertThat(OrderStatus.PAGAMENTO_CONFIRMADO.isBeforePaymentConfirmation()).isFalse();
        assertThat(OrderStatus.CANCELADO.isBeforePaymentConfirmation()).isFalse();
    }

    @Test
    void fromLabelAceitaRotuloOuNomeDoEnum() {
        assertThat(OrderStatus.fromLabel("Aguarda pagamento")).contains(OrderStatus.AGUARDA_PAGAMENTO);
        assertThat(OrderStatus.fromLabel("entregue")).contains(OrderStatus.ENTREGUE);
        assertThat(OrderStatus.fromLabel("inexistente")).isEmpty();
        assertThat(OrderStatus.fromLabel(null)).isEmpty();
    }

    @Test
    void paidStatusesEmOrdemFuncional() {
        List<OrderStatus> paid = OrderStatus.paidStatuses();
        assertThat(paid).doesNotContain(OrderStatus.CANCELADO, OrderStatus.AGUARDA_PAGAMENTO,
                OrderStatus.PEDIDO_RECEBIDO);
    }
}
