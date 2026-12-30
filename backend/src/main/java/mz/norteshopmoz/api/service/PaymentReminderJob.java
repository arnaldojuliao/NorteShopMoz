package mz.norteshopmoz.api.service;

import java.time.Duration;
import java.time.Instant;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Lembretes de pagamento para pedidos em «Aguarda pagamento».
 *
 * <p>O cliente recebe no máximo <strong>dois</strong> emails a pedir para
 * concluir o pagamento:</p>
 * <ul>
 *   <li>o 1.º ao 5.º dia após a criação do pedido;</li>
 *   <li>o 2.º (último) ao 10.º dia — cinco dias depois do primeiro.</li>
 * </ul>
 *
 * <p>Depois do segundo lembrete o pedido deixa de ser selecionado pelo
 * repositório ({@code paymentReminderCount >= 2}), pelo que o sistema para de
 * notificar mesmo que o pagamento continue pendente.</p>
 *
 * <p>Corre de hora a hora com lock distribuído (uma só réplica executa) e é
 * idempotente: o contador é incrementado com UPDATE condicional antes do envio,
 * impedindo lembretes duplicados em execuções concorrentes.</p>
 */
@Component
public class PaymentReminderJob {

    private static final Logger log = LoggerFactory.getLogger(PaymentReminderJob.class);

    private final OrderLifecycleService orderLifecycleService;
    private final int firstReminderDays;
    private final int secondReminderDays;

    public PaymentReminderJob(
            OrderLifecycleService orderLifecycleService,
            @Value("${app.orders.payment-reminder-first-days:5}") int firstReminderDays,
            @Value("${app.orders.payment-reminder-second-days:10}") int secondReminderDays) {
        this.orderLifecycleService = orderLifecycleService;
        this.firstReminderDays = firstReminderDays;
        this.secondReminderDays = secondReminderDays;
    }

    /**
     * Configuração válida: primeiro lembrete positivo e segundo depois do
     * primeiro (ex.: 5 e 10 dias). Valores inválidos desligam o job em vez de
     * enviarem lembretes fora de ordem.
     */
    public boolean isEnabled() {
        return firstReminderDays > 0 && secondReminderDays > firstReminderDays;
    }

    @Scheduled(
            initialDelayString = "${app.orders.payment-reminder-initial-delay-ms:300000}", // 5 min
            fixedDelayString = "${app.orders.payment-reminder-check-ms:3600000}")         // 1 h
    @SchedulerLock(
            name = "paymentReminderJob",
            lockAtMostFor = "PT10M",
            lockAtLeastFor = "PT1M")
    public void run() {
        if (!isEnabled()) {
            return;
        }
        try {
            Instant now = Instant.now();
            // 2.º lembrete = 5 dias depois do 1.º (segundo - primeiro).
            int gapDays = secondReminderDays - firstReminderDays;
            int sent = orderLifecycleService.sendDuePaymentReminders(
                    now.minus(Duration.ofDays(firstReminderDays)),
                    now.minus(Duration.ofDays(gapDays)));
            if (sent > 0) {
                log.info("Lembretes de pagamento enviados: {} (1.º ao {}.º dia, 2.º ao {}.º dia).",
                        sent, firstReminderDays, secondReminderDays);
            }
        } catch (RuntimeException e) {
            // O job nunca pode derrubar a API: loga e deixa a próxima hora tratar.
            log.error("Envio de lembretes de pagamento falhou (repete na próxima hora)", e);
        }
    }
}
