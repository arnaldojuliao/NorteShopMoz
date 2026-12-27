package mz.norteshopmoz.api.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import io.jsonwebtoken.Claims;
import jakarta.servlet.FilterChain;
import java.util.Date;
import java.util.Optional;
import mz.norteshopmoz.api.config.JwtCookieService;
import mz.norteshopmoz.api.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/** Integração do filtro JWT com access tokens Supabase (role local, ban, precedência legacy). */
class JwtAuthenticationFilterSupabaseTest {

    private JwtService jwtService;
    private SessionRevocationService sessionRevocationService;
    private SessionIdleService sessionIdleService;
    private JwtCookieService jwtCookieService;
    private UserRepository userRepository;
    private RoleCache roleCache;
    private SupabaseJwtService supabaseJwtService;
    private SupabaseUserService supabaseUserService;
    private JwtAuthenticationFilter filter;
    private MockHttpServletResponse response;
    private FilterChain chain;

    @BeforeEach
    void setUp() {
        jwtService = mock(JwtService.class);
        sessionRevocationService = mock(SessionRevocationService.class);
        sessionIdleService = mock(SessionIdleService.class);
        jwtCookieService = mock(JwtCookieService.class);
        userRepository = mock(UserRepository.class);
        roleCache = mock(RoleCache.class);
        supabaseJwtService = mock(SupabaseJwtService.class);
        supabaseUserService = mock(SupabaseUserService.class);
        filter = new JwtAuthenticationFilter(jwtService, sessionRevocationService, sessionIdleService,
                jwtCookieService, userRepository, roleCache, supabaseJwtService, supabaseUserService);
        response = new MockHttpServletResponse();
        chain = mock(FilterChain.class);
        when(jwtCookieService.getAccessToken(any())).thenReturn(Optional.empty());
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private static SupabaseIdentity identity() {
        return new SupabaseIdentity("sub-1", "ana@example.com", "Ana", null, null, "email", true, "sess-1");
    }

    @Test
    void bearerSupabaseAutenticaComRoleEBloqueioDaBaseLocal() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/auth/me");
        request.addHeader("Authorization", "Bearer sb-token");
        when(supabaseJwtService.isEnabled()).thenReturn(true);
        when(supabaseJwtService.validate("sb-token")).thenReturn(Optional.of(identity()));
        when(supabaseUserService.resolveOrProvision(any()))
                .thenReturn(new SupabaseUserService.LocalUser(
                        "local-1", "ana@example.com", "Ana Local", "ADMIN", false));

        filter.doFilter(request, response, chain);

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        assertThat(auth).isNotNull();
        assertThat(auth.getAuthorities()).extracting("authority").containsExactly("ROLE_ADMIN");
        UserPrincipal principal = (UserPrincipal) auth.getPrincipal();
        assertThat(principal.id()).isEqualTo("local-1");
        assertThat(principal.fullName()).isEqualTo("Ana Local");
        assertThat(principal.role()).isEqualTo("ADMIN");
        assertThat(principal.sessionId()).isEqualTo("sess-1");
        verify(chain).doFilter(request, response);
    }

    @Test
    void contaBloqueadaRecebe403ENaoSegueCadeia() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/auth/me");
        request.addHeader("Authorization", "Bearer sb-token");
        when(supabaseJwtService.isEnabled()).thenReturn(true);
        when(supabaseJwtService.validate("sb-token")).thenReturn(Optional.of(identity()));
        when(supabaseUserService.resolveOrProvision(any()))
                .thenReturn(new SupabaseUserService.LocalUser(
                        "local-1", "ana@example.com", "Ana", "CUSTOMER", true));

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(403);
        assertThat(response.getContentAsString()).contains("bloqueada");
        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void tokenInvalidoSegueComoAnonimo() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/orders");
        request.addHeader("Authorization", "Bearer lixo");
        when(supabaseJwtService.isEnabled()).thenReturn(true);
        when(supabaseJwtService.validate("lixo")).thenReturn(Optional.empty());

        filter.doFilter(request, response, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        verify(chain).doFilter(request, response);
        verify(supabaseUserService, never()).resolveOrProvision(any());
    }

    @Test
    void cookieLegacyMantemPrecedenciaSobreBearer() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/auth/me");
        request.addHeader("Authorization", "Bearer sb-token");
        when(jwtCookieService.getAccessToken(request)).thenReturn(Optional.of("legacy-cookie"));
        Claims claims = mock(Claims.class);
        when(claims.get("typ", String.class)).thenReturn("access");
        when(claims.get("uid", String.class)).thenReturn("legacy-user");
        when(claims.get("role", String.class)).thenReturn("CUSTOMER");
        when(claims.get("sid", String.class)).thenReturn("sid-1");
        when(claims.get("name", String.class)).thenReturn("Legacy");
        when(claims.getSubject()).thenReturn("legacy@example.com");
        Date issued = new Date();
        when(claims.getIssuedAt()).thenReturn(issued);
        when(jwtService.parseClaims("legacy-cookie")).thenReturn(claims);
        when(sessionRevocationService.isRevoked("legacy-user", issued.getTime())).thenReturn(false);
        when(sessionIdleService.isActiveAndTouch("sid-1")).thenReturn(true);
        when(roleCache.get("legacy-user")).thenReturn("ADMIN");

        filter.doFilter(request, response, chain);

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        assertThat(auth).isNotNull();
        assertThat(auth.getAuthorities()).extracting("authority").containsExactly("ROLE_ADMIN");
        assertThat(((UserPrincipal) auth.getPrincipal()).id()).isEqualTo("legacy-user");
        verify(supabaseJwtService, never()).validate(any());
        verify(chain).doFilter(request, response);
    }
}
