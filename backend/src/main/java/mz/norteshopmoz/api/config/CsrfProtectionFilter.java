package mz.norteshopmoz.api.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URI;
import java.util.List;
import java.util.Set;
import mz.norteshopmoz.api.config.AppProperties;
import mz.norteshopmoz.api.security.ClientIpResolver;
import mz.norteshopmoz.api.security.JwtService;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * Filtro CSRF baseado no padrão Double-Submit Cookie.
 * 
 * Protege endpoints que modificam estado (POST, PUT, PATCH, DELETE)
 * exceto endpoints públicos de autenticação (login, register, refresh).
 * 
 * O CSRF token é:
 * - Gerado no login/refresh e guardado em cookie HttpOnly=false (legível por JS)
 * - Enviado pelo frontend no header X-CSRF-Token
 * - Validado aqui comparando header com cookie
 */
@Component
public class CsrfProtectionFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(CsrfProtectionFilter.class);

    private final JwtCookieService jwtCookieService;
    private final JwtService jwtService;
    private final List<String> allowedOrigins;

    /**
     * Endpoints públicos que NÃO precisam de CSRF — correspondência EXATA.
     * Não usar prefixos aqui: um prefixo "/api/orders" isentaria também
     * PATCH /api/orders/{id}/status e DELETE /api/orders/{id}, que alteram
     * estado autenticado e têm de ser validados.
     */
    private static final String[] CSRF_EXEMPT_PATHS = {
            "/api/auth/login",
            "/api/auth/register",
            "/api/auth/social",
            "/api/auth/refresh",
            "/api/auth/verify-email",
            "/api/auth/forgot-password",
            "/api/auth/reset-password",
            "/api/newsletter/subscribe",
            "/api/payments/webhook",         // autenticado por HMAC do gateway
            "/actuator/health",
            "/actuator/info"
    };

    /**
     * Isentos apenas quando o pedido é <strong>anónimo</strong> (convidado): o
     * checkout e o carrinho de convidado não têm sessão e não podem
     * apresentar token CSRF.
     *
     * <p>Um pedido AUTENTICADO ao mesmo path (ex.: {@code PUT /api/cart} com
     * conta) continua a exigir CSRF. Antes estes paths estavam na lista de
     * isenção incondicional, pelo que o carrinho/checkout autenticados ficavam
     * sem proteção CSRF.</p>
     */
    private static final Set<String> GUEST_EXEMPT_PATHS = Set.of(
            "/api/orders/validate-coupon",   // público (convidado valida cupão)
            "/api/cart"                      // PUT (guest cart) - usa X-Guest-Id
    );

    /** Compatibilidade: mantido apenas para documentação/eventuais referências. */
    private static final String[] CSRF_REQUIRED_PREFIXES = {
            "/api/"
    };

    /** Construtor usado pelo Spring (origens permitidas para validar Origin/Referer). */
    @Autowired
    public CsrfProtectionFilter(JwtCookieService jwtCookieService, JwtService jwtService,
            AppProperties props) {
        this.jwtCookieService = jwtCookieService;
        this.jwtService = jwtService;
        this.allowedOrigins = props == null || props.cors() == null || props.cors().allowedOrigins() == null
                ? List.of() : props.cors().allowedOrigins();
    }

    /** Construtor de testes/compatibilidade (sem lista de origens configurada). */
    public CsrfProtectionFilter(JwtCookieService jwtCookieService, JwtService jwtService) {
        this(jwtCookieService, jwtService, null);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {

        String method = request.getMethod();
        String path = request.getRequestURI();

        // Safe methods não precisam de CSRF
        if ("GET".equals(method) || "HEAD".equals(method) || "OPTIONS".equals(method)) {
            filterChain.doFilter(request, response);
            return;
        }

        // Verifica se path está na lista de isenção (correspondência exata —
        // ver nota em CSRF_EXEMPT_PATHS).
        for (String exempt : CSRF_EXEMPT_PATHS) {
            if (path.equals(exempt)) {
                filterChain.doFilter(request, response);
                return;
            }
        }

        // Pedidos com Authorization: Bearer Supabase não usam credenciais
        // ambientes de cookie — um site terceiro não consegue definir o
        // cabeçalho Authorization cross-origin. Ficam isentos de CSRF desde que
        // não exista sessão de cookie legacy válida (essa continua a exigir
        // X-CSRF-Token). Cobre /api/auth/me, /api/favorites, /api/addresses,
        // /api/admin, etc. no frontend com Supabase.
        //
        // Um Bearer JWT local (legado) NÃO é isento: mantém o contrato
        // histórico de exigir o double-submit nas escritas.
        String bearer = bearerToken(request);
        if (bearer != null
                && !isLegacyAccessToken(bearer)
                && !hasValidSessionCookie(request)) {
            filterChain.doFilter(request, response);
            return;
        }

        // Isenção só para convidados: sem sessão de COOKIE válida não há token
        // CSRF a apresentar. Com sessão de cookie (browser), o mesmo path tem de
        // validar CSRF. Autenticação por Bearer não é suscetível a CSRF (o
        // atacante não consegue definir o cabeçalho Authorization a partir de
        // outro site), pelo que fica isenta — não parte clientes API/mobile.
        boolean legacyBearer = bearer != null && isLegacyAccessToken(bearer);
        if (GUEST_EXEMPT_PATHS.contains(path)
                && !legacyBearer
                && !hasValidSessionCookie(request)) {
            filterChain.doFilter(request, response);
            return;
        }

        // Defesa em profundidade contra CSRF: valida Origin/Referer quando o
        // browser os envia (o CORS sozinho não protege formulários simples).
        if (!isOriginAllowed(request)) {
            log.warn("Origem recusada para {} {} (Origin/Referer fora da allowlist) de IP {}",
                    method, path, getClientIp(request));
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"error\":\"Origem não permitida\"}");
            return;
        }

        // Default-deny: qualquer método mutante não isento acima exige CSRF.
        // Não há caminho que "passa por esquecimento" ao adicionar endpoints.
        if (!jwtCookieService.validateCsrf(request)) {
            log.warn("CSRF validation failed for {} {} from IP {}", method, path, getClientIp(request));
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"error\":\"CSRF token inválido ou ausente\"}");
            return;
        }

        filterChain.doFilter(request, response);
    }

    /**
     * Existe um access token VÁLIDO no cookie {@code nsm_at}?
     *
     * <p>Só a sessão de cookie (browser) ativa a exigência de CSRF nos paths de
     * convidado — é a única credencial ambiente que um site terceiro pode enviar
     * em nome do utilizador. Um cookie ausente, inválido ou expirado é tratado
     * como convidado; nesse caso a autenticação a seguir devolve 401 nas rotas
     * protegidas, pelo que não há perda de segurança.</p>
     */
    private boolean hasValidSessionCookie(HttpServletRequest request) {
        String token = jwtCookieService.getAccessToken(request).orElse(null);
        if (token == null || token.isBlank()) {
            return false;
        }
        try {
            return "access".equals(jwtService.parseClaims(token).get("typ", String.class));
        } catch (Exception e) {
            return false;
        }
    }

    /** Valor do header {@code Authorization: Bearer <token>} ou {@code null}. */
    private static String bearerToken(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        if (header == null || !header.startsWith("Bearer ")) {
            return null;
        }
        String token = header.substring(7).trim();
        return token.isEmpty() ? null : token;
    }

    /**
     * O bearer é um access token do JWT local (legado HS256)? Tokens de outro
     * emissor (ex.: Supabase, RS256/ES256) lançam exceção ao validar aqui e não
     * são considerados legados.
     */
    private boolean isLegacyAccessToken(String token) {
        try {
            var claims = jwtService.parseClaims(token);
            return claims != null && "access".equals(claims.get("typ", String.class));
        } catch (Exception e) {
            return false;
        }
    }

    /** IP do cliente resolvido de forma segura (usado apenas nos logs). */
    private String getClientIp(HttpServletRequest request) {
        return ClientIpResolver.resolve(request);
    }

    /**
     * Valida Origin/Referer quando presentes. Sem cabeçalhos (clientes não
     * browser/testes) devolve true; browsers enviam sempre pelo menos Origin em
     * pedidos mutantes cross-site.
     */
    private boolean isOriginAllowed(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        if (origin == null || origin.isBlank()) {
            String referer = request.getHeader("Referer");
            if (referer == null || referer.isBlank()) {
                return true;
            }
            try {
                URI uri = URI.create(referer);
                origin = uri.getScheme() + "://" + uri.getAuthority();
            } catch (IllegalArgumentException e) {
                return false;
            }
        }
        String normalized = origin.trim().replaceAll("/+$", "");
        for (String allowed : allowedOrigins) {
            if (allowed != null && allowed.trim().replaceAll("/+$", "").equalsIgnoreCase(normalized)) {
                return true;
            }
        }
        // Mesma origem do pedido (ex.: frontend servido pelo mesmo domínio nginx).
        try {
            URI uri = URI.create(normalized);
            String requestScheme = request.getScheme();
            String requestHost = request.getHeader("X-Forwarded-Host");
            if (requestHost == null || requestHost.isBlank()) {
                requestHost = request.getHeader("Host");
            }
            if (requestHost == null || requestHost.isBlank()) {
                requestHost = request.getServerName() + (request.getServerPort() > 0
                        && request.getServerPort() != 80 && request.getServerPort() != 443
                        ? ":" + request.getServerPort() : "");
            }
            return uri.getHost() != null
                    && uri.getScheme() != null
                    && requestScheme != null
                    && uri.getScheme().equalsIgnoreCase(requestScheme)
                    && (uri.getRawAuthority() != null
                            && uri.getRawAuthority().equalsIgnoreCase(requestHost));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}