package mz.norteshopmoz.api.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * Subscrição Web Push de um dispositivo/navegador do utilizador.
 *
 * <p>O endpoint e as chaves (p256dh/auth) são gerados pelo browser ao ativar as
 * notificações e permitem ao backend enviar notificações do sistema mesmo com
 * a aplicação fechada (Push API + Service Worker).</p>
 */
@Entity
@Table(name = "push_subscriptions")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PushSubscription {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false, length = 64)
    private String userId;

    /** URL do serviço de push do navegador (FCM, Mozilla, Apple, …). */
    @Column(nullable = false, unique = true, length = 1024)
    private String endpoint;

    /** Chave pública P-256 do browser (base64url). */
    @Column(nullable = false, length = 255)
    private String p256dh;

    /** Segredo de autenticação do browser (base64url, 16 bytes). */
    @Column(nullable = false, length = 255)
    private String auth;

    @Column(name = "user_agent", length = 300)
    private String userAgent;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    public void prePersist() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }
}
