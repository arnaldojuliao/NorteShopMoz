package mz.norteshopmoz.api.repository;

import mz.norteshopmoz.api.domain.WebhookEvent;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WebhookEventRepository extends JpaRepository<WebhookEvent, String> {
}
