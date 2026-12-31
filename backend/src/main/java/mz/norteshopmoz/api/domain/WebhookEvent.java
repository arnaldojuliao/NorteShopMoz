package mz.norteshopmoz.api.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** Registo durável de notificações de pagamento já processadas (anti-replay). */
@Entity
@Table(name = "webhook_events")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class WebhookEvent {

    /** Identificador idempotente (ex.: paymentId + ":" + event). */
    @Id
    @Column(length = 160)
    private String id;

    @Column(name = "payment_id", nullable = false, length = 100)
    private String paymentId;

    @Column(name = "event_type", nullable = false, length = 60)
    private String eventType;

    @Column(name = "order_id", length = 40)
    private String orderId;

    @Column(name = "received_at", nullable = false)
    private Instant receivedAt;
}
