package mz.norteshopmoz.api.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** Agendador dos lembretes de pagamento (5.º e 10.º dia, no máximo dois). */
class PaymentReminderJobTest {

    private final OrderLifecycleService lifecycle = mock(OrderLifecycleService.class);

    @Test
    void usaOsCortesDe5E10Dias() {
        when(lifecycle.sendDuePaymentReminders(any(), any())).thenReturn(2);
        PaymentReminderJob job = new PaymentReminderJob(lifecycle, 5, 10);

        job.run();

        ArgumentCaptor<Instant> first = ArgumentCaptor.forClass(Instant.class);
        ArgumentCaptor<Instant> next = ArgumentCaptor.forClass(Instant.class);
        verify(lifecycle).sendDuePaymentReminders(first.capture(), next.capture());
        // 1.º lembrete para pedidos com 5 dias; o 2.º só 5 dias depois do 1.º
        // (ou seja, ao 10.º dia em operação normal).
        Instant expectedFirst = Instant.now().minus(Duration.ofDays(5));
        assertThat(Math.abs(Duration.between(first.getValue(), expectedFirst).toMinutes()))
                .isLessThanOrEqualTo(1);
        // O corte do 2.º é o intervalo de 5 dias desde o 1.º lembrete.
        assertThat(Math.abs(Duration.between(next.getValue(), expectedFirst).toMinutes()))
                .isLessThanOrEqualTo(1);
    }

    @Test
    void desligadoQuandoConfiguracaoInvalida() {
        PaymentReminderJob job = new PaymentReminderJob(lifecycle, 10, 5);

        assertThat(job.isEnabled()).isFalse();
        job.run();

        verifyNoInteractions(lifecycle);
    }

    @Test
    void falhaNoServicoNaoPropagaParaOAgendador() {
        when(lifecycle.sendDuePaymentReminders(any(), any()))
                .thenThrow(new RuntimeException("base de dados indisponível"));
        PaymentReminderJob job = new PaymentReminderJob(lifecycle, 5, 10);

        assertDoesNotThrow(job::run);
        verify(lifecycle).sendDuePaymentReminders(any(), any());
    }
}
