package mz.norteshopmoz.api.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import mz.norteshopmoz.api.domain.Order;
import mz.norteshopmoz.api.domain.OrderAddress;
import mz.norteshopmoz.api.domain.OrderItem;
import mz.norteshopmoz.api.domain.OrderStatus;
import mz.norteshopmoz.api.repository.OrderRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/**
 * Lembretes de pagamento (pedidos em «Aguarda pagamento»): 1.º ao 5.º dia,
 * 2.º cinco dias depois (10.º dia) e depois o sistema para.
 *
 * <p>Exercita o JPQL real e o UPDATE condicional em H2 (perfil {@code unit-test});
 * o email é substituído por um mock para não fazer chamadas externas.</p>
 */
@SpringBootTest
@ActiveProfiles("unit-test")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class PaymentReminderDbTest {

    @Autowired
    private OrderLifecycleService orderLifecycleService;

    @Autowired
    private OrderRepository orderRepository;

    @MockitoBean
    private EmailService emailService;

    private Order persist(String suffix, OrderStatus status, Instant date,
            int reminderCount, Instant lastReminderAt) {
        Order order = Order.builder()
                .id("NSM-REM-" + suffix)
                .date(date)
                .userId(null)
                .items(List.of(OrderItem.builder()
                        .productId("p-" + suffix)
                        .slug("slug-" + suffix)
                        .name("Produto " + suffix)
                        .image("img.jpg")
                        .price(new BigDecimal("1000"))
                        .qty(1)
                        .build()))
                .subtotal(new BigDecimal("1000"))
                .shipping(new BigDecimal("100"))
                .discount(BigDecimal.ZERO)
                .total(new BigDecimal("1100"))
                .status(status)
                .address(OrderAddress.builder()
                        .fullName("Cliente Teste")
                        .phone("+258840000000")
                        .email("lembrete@exemplo.mz")
                        .address("Rua 1")
                        .city("Maputo")
                        .province("Maputo Cidade")
                        .build())
                .paymentMethod("M-Pesa")
                .paymentReminderCount(reminderCount)
                .lastPaymentReminderAt(lastReminderAt)
                .build();
        return orderRepository.save(order);
    }

    @Test
    void enviaAo5DiaE5DiasDepoisEParaAposDoisLembretes() {
        Instant now = Instant.now();
        Instant firstCutoff = now.minus(Duration.ofDays(5));
        Instant nextReminderCutoff = now.minus(Duration.ofDays(5));

        Order quatroDias = persist("4d", OrderStatus.AGUARDA_PAGAMENTO,
                now.minus(Duration.ofDays(4)), 0, null);
        Order cincoDias = persist("5d", OrderStatus.AGUARDA_PAGAMENTO,
                now.minus(Duration.ofDays(5)).minus(Duration.ofMinutes(1)), 0, null);
        Order dezDias = persist("10d", OrderStatus.AGUARDA_PAGAMENTO,
                now.minus(Duration.ofDays(10)).minus(Duration.ofMinutes(1)),
                1, now.minus(Duration.ofDays(5)).minus(Duration.ofMinutes(1)));
        // 2.º lembrete ainda não faz 5 dias desde o 1.º → não pode sair já.
        Order segundoCedo = persist("cedo", OrderStatus.AGUARDA_PAGAMENTO,
                now.minus(Duration.ofDays(9)), 1, now.minus(Duration.ofDays(4)));
        // Já recebeu os dois lembretes → o sistema para de notificar.
        Order maximo = persist("max", OrderStatus.AGUARDA_PAGAMENTO,
                now.minus(Duration.ofDays(12)), 2, now.minus(Duration.ofDays(7)));
        // Já pago → nunca recebe lembrete.
        Order pago = persist("pago", OrderStatus.PAGAMENTO_CONFIRMADO,
                now.minus(Duration.ofDays(10)).minus(Duration.ofMinutes(1)),
                1, now.minus(Duration.ofDays(5)).minus(Duration.ofMinutes(1)));

        int sent = orderLifecycleService.sendDuePaymentReminders(firstCutoff, nextReminderCutoff);

        assertThat(sent).isEqualTo(2);
        Order cincoAfter = orderRepository.findById(cincoDias.getId()).orElseThrow();
        assertThat(cincoAfter.getPaymentReminderCount()).isEqualTo(1);
        assertThat(cincoAfter.getLastPaymentReminderAt()).isNotNull();
        Order dezAfter = orderRepository.findById(dezDias.getId()).orElseThrow();
        assertThat(dezAfter.getPaymentReminderCount()).isEqualTo(2);
        assertThat(dezAfter.getLastPaymentReminderAt()).isNotNull();

        assertThat(orderRepository.findById(quatroDias.getId()).orElseThrow()
                .getPaymentReminderCount()).isZero();
        assertThat(orderRepository.findById(segundoCedo.getId()).orElseThrow()
                .getPaymentReminderCount()).isEqualTo(1);
        assertThat(orderRepository.findById(maximo.getId()).orElseThrow()
                .getPaymentReminderCount()).isEqualTo(2);
        assertThat(orderRepository.findById(pago.getId()).orElseThrow()
                .getPaymentReminderCount()).isEqualTo(1);

        verify(emailService).sendPaymentReminder(
                argThat(o -> o != null && o.getId().equals(cincoDias.getId())), eq(1));
        verify(emailService).sendPaymentReminder(
                argThat(o -> o != null && o.getId().equals(dezDias.getId())), eq(2));

        // Nova execução imediata: os dois já registaram o lembrete e os restantes
        // continuam dentro do prazo / no máximo — nada é reenviado.
        int again = orderLifecycleService.sendDuePaymentReminders(firstCutoff, nextReminderCutoff);
        assertThat(again).isZero();
        verify(emailService, times(2)).sendPaymentReminder(any(), anyInt());
    }
}
