package mz.norteshopmoz.api.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.Map;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.security.UserPrincipal;
import mz.norteshopmoz.api.service.WebPushService;
import mz.norteshopmoz.api.web.dto.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Web Push — chave pública VAPID e registo/remoção das subscrições do browser.
 *
 * <p>A chave pública é pública (o browser precisa dela para subscrever). As
 * subscrições exigem sessão: ficam associadas ao utilizador autenticado.</p>
 */
@RestController
@RequestMapping("/api/push")
public class PushController {

    private final WebPushService webPush;

    public PushController(WebPushService webPush) {
        this.webPush = webPush;
    }

    /** Devolve a chave pública VAPID e se o canal está ativo no servidor. */
    @GetMapping("/public-key")
    public ResponseEntity<?> publicKey() {
        return ResponseEntity.ok(ApiResponse.data(Map.of(
                "enabled", webPush.enabled(),
                "publicKey", webPush.publicKey() == null ? "" : webPush.publicKey())));
    }

    /** Regista (ou atualiza) a subscrição push deste dispositivo para o utilizador. */
    @PostMapping("/subscriptions")
    public ResponseEntity<?> subscribe(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody PushSubscriptionRequest request,
            HttpServletRequest httpRequest) {
        if (principal == null) {
            throw ApiException.unauthorized("Não autenticado");
        }
        if (!webPush.enabled()) {
            throw ApiException.serviceUnavailable("Notificações push não configuradas nesta loja.");
        }
        Keys keys = request.keys();
        if (keys == null || keys.p256dh() == null || keys.auth() == null) {
            throw ApiException.badRequest("Subscrição push inválida: faltam as chaves.");
        }
        webPush.subscribe(principal.id(), request.endpoint(), keys.p256dh(), keys.auth(),
                httpRequest.getHeader("User-Agent"));
        return ResponseEntity.ok(ApiResponse.data(Map.of("subscribed", true)));
    }

    /** Remove a subscrição deste dispositivo (ex.: utilizador desativou/terminou sessão). */
    @PostMapping("/unsubscribe")
    public ResponseEntity<?> unsubscribe(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody UnsubscribeRequest request) {
        if (principal == null) {
            throw ApiException.unauthorized("Não autenticado");
        }
        if (request != null && request.endpoint() != null && !request.endpoint().isBlank()) {
            webPush.unsubscribe(principal.id(), request.endpoint());
        }
        return ResponseEntity.ok(ApiResponse.data(Map.of("unsubscribed", true)));
    }

    public record Keys(@NotBlank String p256dh, @NotBlank String auth) {}

    public record PushSubscriptionRequest(@NotBlank String endpoint, Keys keys) {}

    public record UnsubscribeRequest(String endpoint) {}
}
