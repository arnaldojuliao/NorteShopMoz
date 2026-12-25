package mz.norteshopmoz.api.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import io.lettuce.core.RedisConnectionException;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;

/**
 * Sonda de conectividade ao Redis. O que importa garantir: distingue «o nome não
 * resolve» de «resolve mas não responde» — a correção é diferente —, e nunca
 * propaga a exceção (a loja degrada, não morre).
 */
class RedisConnectivityProbeTest {

    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);

    @SuppressWarnings("unchecked")
    private void pingReturns(String value) {
        when(redis.execute(any(RedisCallback.class))).thenReturn(value);
    }

    @SuppressWarnings("unchecked")
    private void pingThrows(RuntimeException error) {
        when(redis.execute(any(RedisCallback.class))).thenThrow(error);
    }

    @Test
    void redisSaudavelNaoTemProblema() {
        pingReturns("PONG");
        RedisConnectivityProbe probe = new RedisConnectivityProbe(redis, "localhost", 6379);

        assertThat(probe.diagnose()).isNull();
    }

    @Test
    void redisQueRespondeVazioEUmProblema() {
        pingReturns(null);
        RedisConnectivityProbe probe = new RedisConnectivityProbe(redis, "localhost", 6379);

        assertThat(probe.diagnose()).contains("PING");
    }

    @Test
    void redisQueNaoAceitaLigacoesTemDiagnosticoProprio() {
        pingThrows(new RedisConnectionException("Unable to connect to redis/localhost:6379"));
        RedisConnectivityProbe probe = new RedisConnectivityProbe(redis, "localhost", 6379);

        assertThat(probe.diagnose()).contains("resolve mas não aceita ligações");
    }

    /**
     * O diagnóstico distingue um nome que não resolve (DNS/host errado) de um
     * Redis que resolve mas não aceita ligações — a correção é diferente.
     */
    @Test
    void nomeQueNaoResolveApontaParaOContentorForaDaRede() {
        RedisConnectivityProbe probe = new RedisConnectivityProbe(
                redis, "redis-de-teste-inexistente.invalid", 6379);

        assertThat(probe.diagnose()).startsWith("o nome").contains("não se resolve");
    }

    /** Uma falha nunca pode escapar da sonda: o arranque tem de continuar. */
    @Test
    void sondaDoArranqueNuncaLancaEDegrada() {
        pingThrows(new RedisConnectionException("Unable to connect to redis/localhost:6379"));
        RedisConnectivityProbe probe = new RedisConnectivityProbe(redis, "localhost", 6379);

        probe.probeOnStartup();

        assertThat(probe.isReachable()).isFalse();
    }
}
