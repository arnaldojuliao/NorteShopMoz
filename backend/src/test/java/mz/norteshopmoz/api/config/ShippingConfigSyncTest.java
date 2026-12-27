package mz.norteshopmoz.api.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/**
 * Contrato de sincronização das regras de envio entre backend e frontend.
 *
 * <p>O frontend consome `GET /api/shipping` (fonte de verdade no
 * {@link ShippingConfig}) mas mantém uma cópia local como fallback quando a API
 * está em baixo e em páginas estáticas. Esta cópia já causou risco de drift
 * silencioso (taxas/prazos diferentes entre o que o cliente vê e o que o
 * servidor cobra). O teste falha no CI quando as duas tabelas divergem.</p>
 */
class ShippingConfigSyncTest {

    private static final Pattern PROVINCE = Pattern.compile(
            "\\{\\s*name:\\s*\"([^\"]+)\"\\s*,\\s*fee:\\s*(\\d+)\\s*,\\s*days:\\s*\\[(\\d+)\\s*,\\s*(\\d+)\\]\\s*}");

    private final ShippingConfig config = new ShippingConfig();

    /** O ficheiro vive em frontend/; o Maven corre com cwd em backend/ (ou na raiz). */
    private static Path repoFile(String relative) {
        Path direct = Path.of(relative);
        if (Files.isRegularFile(direct)) {
            return direct;
        }
        Path fromBackend = Path.of("..").resolve(relative);
        if (Files.isRegularFile(fromBackend)) {
            return fromBackend;
        }
        throw new IllegalStateException("Ficheiro do frontend não encontrado: " + relative);
    }

    @Test
    void provinciasDoBackendEspelhamAsDoFrontend() throws IOException {
        String ts = Files.readString(repoFile("frontend/src/lib/data/provinces.ts"));
        Matcher matcher = PROVINCE.matcher(ts);
        List<String> frontend = new ArrayList<>();
        while (matcher.find()) {
            frontend.add(matcher.group(1) + "|" + matcher.group(2) + "|"
                    + matcher.group(3) + "-" + matcher.group(4));
        }
        assertThat(frontend)
                .as("tabela de províncias lida de frontend/src/lib/data/provinces.ts")
                .hasSize(11);

        List<String> backend = config.provinces().stream()
                .map(p -> p.name() + "|" + p.fee().toBigIntegerExact() + "|"
                        + p.minDays() + "-" + p.maxDays())
                .toList();

        assertThat(backend)
                .as("backend (ShippingConfig) e frontend (provinces.ts) têm de coincidir em nome, taxa e prazo")
                .containsExactlyElementsOf(frontend);
    }

    @Test
    void limiteDeEnvioGratisCoincideComOFrontend() throws IOException {
        String ts = Files.readString(repoFile("frontend/src/lib/shipping.ts"));
        Matcher matcher = Pattern.compile("LOCAL_FREE_SHIPPING_THRESHOLD\\s*=\\s*(\\d+)").matcher(ts);
        assertThat(matcher.find()).as("LOCAL_FREE_SHIPPING_THRESHOLD em shipping.ts").isTrue();
        BigDecimal frontendThreshold = new BigDecimal(matcher.group(1));
        assertThat(ShippingConfig.FREE_SHIPPING_THRESHOLD)
                .as("limite de envio grátis backend vs frontend")
                .isEqualByComparingTo(frontendThreshold);
    }
}
