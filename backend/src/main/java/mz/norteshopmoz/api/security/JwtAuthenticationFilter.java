package mz.norteshopmoz.api.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Date;
import java.util.List;
import java.util.Optional;
import mz.norteshopmoz.api.config.JwtCookieService;
import mz.norteshopmoz.api.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Filtro JWT: valida o token do cookie HttpOnly (nsm_at) ou header
 * Authorization: Bearer.
 *
 * <p>Prioridade: cookie legacy (nsm_at) &gt; header. O header suporta dois
 * formatos:</p>
 * <ul>
 *   <li><strong>JWT local (legado, HS256)</strong> — clientes API/móvel e o
 *       fluxo antigo de cookies; validado com revogação e idle timeout.</li>
 *   <li><strong>Access token Supabase (RS256/ES256)</strong> — validado via
 *       JWKS por {@link SupabaseJwtService}; o {@code sub} é resolvido para a
 *       linha local em {@code public.users} por {@link SupabaseUserService}.
 *       A role efetiva e o bloqueio ({@code banned}) vêm SEMPRE da base local;
 *       uma conta bloqueada recebe 403.</li>
 * </ul>
 */
@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(JwtAuthenticationFilter.class);

    private final JwtService jwtService;
    private final SessionRevocationService sessionRevocationService;
    private final SessionIdleService sessionIdleService;
    private final JwtCookieService jwtCookieService;
    private final UserRepository userRepository;
    private final RoleCache roleCache;
    private final SupabaseJwtService supabaseJwtService;
    private final SupabaseUserService supabaseUserService;

    public JwtAuthenticationFilter(JwtService jwtService,
            SessionRevocationService sessionRevocationService, SessionIdleService sessionIdleService,
            JwtCookieService jwtCookieService,
            UserRepository userRepository,
            RoleCache roleCache,
            SupabaseJwtService supabaseJwtService,
            SupabaseUserService supabaseUserService) {
        this.jwtService = jwtService;
        this.sessionRevocationService = sessionRevocationService;
        this.sessionIdleService = sessionIdleService;
        this.jwtCookieService = jwtCookieService;
        this.userRepository = userRepository;
        this.roleCache = roleCache;
        this.supabaseJwtService = supabaseJwtService;
        this.supabaseUserService = supabaseUserService;
    }

    /** Resultado da tentativa de autenticação Supabase. */
    private enum SupabaseOutcome { NOT_AUTHENTICATED, AUTHENTICATED, REJECTED }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {

        if (SecurityContextHolder.getContext().getAuthentication() == null) {
            // 1) Cookie HttpOnly legacy (browser) — mantém prioridade histórica.
            String cookieToken = jwtCookieService.getAccessToken(request).orElse(null);
            boolean authenticated = cookieToken != null && tryLegacyToken(request, cookieToken);

            // 2) Header Authorization: Bearer — legacy (API/móvel) ou Supabase.
            if (!authenticated) {
                String bearer = bearerToken(request);
                if (bearer != null) {
                    authenticated = tryLegacyToken(request, bearer);
                    if (!authenticated && supabaseJwtService.isEnabled()) {
                        SupabaseOutcome outcome = trySupabaseToken(request, response, bearer);
                        if (outcome == SupabaseOutcome.REJECTED) {
                            return;
                        }
                        authenticated = outcome == SupabaseOutcome.AUTHENTICATED;
                    }
                }
            }
        }
        filterChain.doFilter(request, response);
    }

    /**
     * Valida um JWT local (legado). Só aceita tokens de acesso
     * ({@code typ=access}); aplica revogação e idle timeout do servidor.
     */
    private boolean tryLegacyToken(HttpServletRequest request, String token) {
        try {
            Claims claims = jwtService.parseClaims(token);
            if (claims == null) {
                return false;
            }
            // Só tokens de acesso ("typ"="access"). O refresh token é assinado
            // com a mesma chave e tem validade maior — sem esta verificação
            // passaria como access token no cookie nsm_at ou em
            // Authorization: Bearer, contornando a expiração curta. O refresh
            // tem de passar pelo endpoint /api/auth/refresh.
            if (!"access".equals(claims.get("typ", String.class))) {
                return false;
            }
            String uid = claims.get("uid", String.class);
            Date issuedAt = claims.getIssuedAt();
            // Sessão revogada (ex.: palavra-passe reposta) → segue como anónimo (401 nas rotas protegidas).
            boolean revoked = uid != null && issuedAt != null
                    && sessionRevocationService.isRevoked(uid, issuedAt.getTime());
            // Inatividade (idle timeout) imposta pelo SERVIDOR: o token pode
            // ainda estar dentro da validade criptográfica e a sessão já ter
            // caducado por falta de uso. A verificação também renova a janela
            // (uma só ida ao Redis). Ver SessionIdleService.
            boolean sessionExpired = !sessionIdleService.isActiveAndTouch(
                    claims.get("sid", String.class));
            if (!revoked && !sessionExpired) {
                return authenticateLegacy(request, claims);
            }
        } catch (JwtException | IllegalArgumentException ignored) {
            // token inválido/expirado (ou token Supabase, assinatura diferente)
            // → tenta o caminho Supabase quando aplicável.
        }
        return false;
    }

    /** Valida um access token Supabase e resolve a conta local (role/ban). */
    private SupabaseOutcome trySupabaseToken(HttpServletRequest request, HttpServletResponse response,
            String token) throws IOException {
        Optional<SupabaseIdentity> identityOpt = supabaseJwtService.validate(token);
        if (identityOpt.isEmpty()) {
            return SupabaseOutcome.NOT_AUTHENTICATED;
        }
        SupabaseIdentity identity = identityOpt.get();
        SupabaseUserService.LocalUser local;
        try {
            local = supabaseUserService.resolveOrProvision(identity);
        } catch (Exception ex) {
            // Não autenticar se a resolução local falhar (DB em baixo, etc.).
            log.warn("Não foi possível resolver utilizador local para sub Supabase {}: {}",
                    identity.sub(), ex.getMessage());
            return SupabaseOutcome.NOT_AUTHENTICATED;
        }
        if (local.banned()) {
            writeBannedResponse(response);
            return SupabaseOutcome.REJECTED;
        }
        // Sessões Supabase também estão sujeitas a revogação local (logout,
        // reset de password, ban) e ao idle timeout do servidor.
        long issuedAtMillis = identity.issuedAt() == null
                ? System.currentTimeMillis() : identity.issuedAt().toEpochMilli();
        if (sessionRevocationService.isRevoked(local.id(), issuedAtMillis)) {
            return SupabaseOutcome.NOT_AUTHENTICATED;
        }
        String sessionKey = identity.sessionId() == null || identity.sessionId().isBlank()
                ? "sub:" + identity.sub() : identity.sessionId();
        if (!sessionIdleService.isActiveAndTouchOrStart(sessionKey, issuedAtMillis)) {
            return SupabaseOutcome.NOT_AUTHENTICATED;
        }
        String role = local.role() == null || local.role().isBlank() ? "CUSTOMER" : local.role();
        UserPrincipal principal = new UserPrincipal(local.id(), local.email(), local.fullName(), role,
                identity.sessionId());
        var authentication = new UsernamePasswordAuthenticationToken(
                principal, null, List.of(new SimpleGrantedAuthority("ROLE_" + role)));
        authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
        SecurityContextHolder.getContext().setAuthentication(authentication);
        return SupabaseOutcome.AUTHENTICATED;
    }

    private static String bearerToken(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            String token = header.substring(7).trim();
            return token.isEmpty() ? null : token;
        }
        return null;
    }

    private void writeBannedResponse(HttpServletResponse response) throws IOException {
        if (response.isCommitted()) {
            return;
        }
        response.setStatus(HttpServletResponse.SC_FORBIDDEN);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"error\":\"Esta conta está bloqueada. Contacte o suporte.\"}");
    }

    private boolean authenticateLegacy(HttpServletRequest request, Claims claims) {
        String email = claims.getSubject();
        String uid = claims.get("uid", String.class);
        String name = claims.get("name", String.class);
        String role = claims.get("role", String.class);
        if (uid == null || uid.isBlank()) {
            return false;
        }
        if (role == null || role.isBlank()) {
            role = "CUSTOMER";
        }
        // Releitura do role atual da base de dados (cache TTL de 60 s em
        // RoleCache): promoções/rebaixamentos aplicam-se sem esperar um novo
        // login, SEM uma query de DB por pedido — antes, cada request
        // autenticado ia à base de dados só para ler o role.
        String cached = roleCache.get(uid);
        if (cached == null) {
            var current = userRepository.findById(uid).orElse(null);
            if (current == null) {
                // Utilizador apagado/inexistente: não confiar no claim antigo
                // (um token ADMIN órfão não pode continuar autenticado).
                roleCache.invalidate(uid);
                return false;
            }
            cached = current.getRole() != null && !current.getRole().isBlank()
                    ? current.getRole() : "CUSTOMER";
            roleCache.put(uid, cached);
        }
        if (!cached.isBlank()) {
            role = cached;
        }
        UserPrincipal principal = new UserPrincipal(uid, email, name, role,
                claims.get("sid", String.class));
        var authentication = new UsernamePasswordAuthenticationToken(
                principal, null, List.of(new SimpleGrantedAuthority("ROLE_" + role)));
        authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
        SecurityContextHolder.getContext().setAuthentication(authentication);
        return true;
    }
}
