package mz.norteshopmoz.api.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import io.jsonwebtoken.Claims;
import jakarta.servlet.FilterChain;
import java.util.Optional;
import mz.norteshopmoz.api.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/**
 * Pedidos com Authorization: Bearer (Supabase) ficam isentos de CSRF, mas a
 * sessão legacy por cookie continua a exigir X-CSRF-Token.
 */
class CsrfProtectionFilterBearerTest {

    private JwtCookieService jwtCookieService;
    private JwtService jwtService;
    private CsrfProtectionFilter filter;
    private MockHttpServletResponse response;
    private FilterChain chain;

    @BeforeEach
    void setUp() {
        jwtCookieService = mock(JwtCookieService.class);
        jwtService = mock(JwtService.class);
        filter = new CsrfProtectionFilter(jwtCookieService, jwtService);
        response = new MockHttpServletResponse();
        chain = mock(FilterChain.class);
        when(jwtCookieService.getAccessToken(any())).thenReturn(Optional.empty());
    }

    private MockHttpServletRequest request(String method, String path) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setRequestURI(path);
        return request;
    }

    @Test
    void bearerSemSessaoDeCookieDispensaCsrf() throws Exception {
        MockHttpServletRequest request = request("PUT", "/api/auth/me/avatar");
        request.addHeader("Authorization", "Bearer sb-token");

        filter.doFilter(request, response, chain);

        verify(chain).doFilter(request, response);
        verify(jwtCookieService, never()).validateCsrf(any());
        assertThat(response.getStatus()).isEqualTo(200);
    }

    @Test
    void semBearerNemCsrfContinuaBloqueado() throws Exception {
        MockHttpServletRequest request = request("PUT", "/api/favorites");
        when(jwtCookieService.validateCsrf(request)).thenReturn(false);

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(403);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void bearerLegacyContinuaAExigirCsrf() throws Exception {
        MockHttpServletRequest request = request("POST", "/api/orders/admin/o-1/payment-link");
        request.addHeader("Authorization", "Bearer legacy-access");
        Claims claims = mock(Claims.class);
        when(claims.get("typ", String.class)).thenReturn("access");
        when(jwtService.parseClaims("legacy-access")).thenReturn(claims);
        when(jwtCookieService.validateCsrf(request)).thenReturn(false);

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(403);
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void sessaoDeCookieComBearerAindaExigeCsrf() throws Exception {
        MockHttpServletRequest request = request("POST", "/api/auth/me/avatar");
        request.addHeader("Authorization", "Bearer sb-token");
        when(jwtCookieService.getAccessToken(request)).thenReturn(Optional.of("legacy-token"));
        Claims claims = mock(Claims.class);
        when(claims.get("typ", String.class)).thenReturn("access");
        when(jwtService.parseClaims("legacy-token")).thenReturn(claims);
        when(jwtCookieService.validateCsrf(request)).thenReturn(false);

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(403);
        verify(chain, never()).doFilter(any(), any());
    }
}
