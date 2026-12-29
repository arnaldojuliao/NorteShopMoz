package mz.norteshopmoz.api.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import mz.norteshopmoz.api.config.AppProperties;
import mz.norteshopmoz.api.exception.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Gateway de pagamento REAL — adaptador para a <strong>Debito Pay</strong>
 * (M-Pesa, e-Mola, mKesh e cartões Visa/Mastercard em Moçambique).
 *
 * <p>Ativo apenas com {@code app.payments.mode=live} (env {@code PAYMENTS_MODE}).
 * Sem {@code api-key}, {@code merchant-id} ou {@code wallet-code} a aplicação
 * <strong>não arranca</strong>: um gateway marcado como real mas sem credenciais
 * criaria pedidos de pagamento que nunca seriam cobrados — o pior erro possível
 * numa loja.</p>
 *
 * <h2>Contrato (debitopay.com/developers/payments-api)</h2>
 *
 * <ul>
 *   <li><b>Criar pagamento</b> — {@code POST {base-url}/payment-orchestrator} com
 *       {@code Authorization: Bearer {api-key}} e corpo
 *       {@code {action: "process", payment_method, merchant_id, wallet_code,
 *       amount, currency, source, source_id, phone?, return_url?}}.
 *       {@code payment_method} ∈ {@code mpesa | emola | mkesh | visa_mastercard}.
 *       Resposta 200: {@code success}, {@code payment_id}, {@code status} e,
 *       para cartão, {@code checkout_url}.</li>
 *   <li><b>Confirmação</b> — mobile money pode confirmar de forma síncrona
 *       (M-Pesa) ou assíncrona por callback; cartão confirma no checkout
 *       hospedado da Debito Pay. O resultado final é sempre reconciliado pelo
 *       webhook assinado ({@code payment.completed}/{@code payment.failed}, ver
 *       {@link PaymentWebhookService}).</li>
 * </ul>
 *
 * <p>O cartão usa <strong>checkout hospedado</strong> ({@link #hostedCheckout(String)}
 * {@code = true}): o cliente é redirecionado para a página da Debito Pay, onde
 * introduz os dados do cartão. Mobile money exige o número de telemóvel do
 * cliente (enviado pela loja) para despoletar o pedido de pagamento no
 * telemóvel.</p>
 *
 * <p><strong>Segredos</strong>: a chave de API nunca é registada em log nem
 * devolvida ao cliente; a resposta do provedor só em nível DEBUG.</p>
 */
@Component
@ConditionalOnProperty(name = "app.payments.mode", havingValue = "live")
public class DebitoPayPaymentGateway implements PaymentGateway {

    private static final Logger log = LoggerFactory.getLogger(DebitoPayPaymentGateway.class);

    /** Raiz da API da Debito Pay. Sobrepõe-se com PAYMENTS_BASE_URL. */
    private static final String DEFAULT_BASE_URL = "https://api.debitopay.com/functions/v1";

    private static final String ORCHESTRATOR_PATH = "/payment-orchestrator";

    /** Limite prático da referência enviada como source_id. */
    private static final int MAX_REFERENCE = 50;

    private final String baseUrl;
    private final String apiKey;
    private final String merchantId;
    private final String walletCode;
    private final String returnUrl;
    private final Duration timeout;
    private final HttpClient http;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Autowired
    public DebitoPayPaymentGateway(AppProperties props) {
        this(props, null);
    }

    /** Construtor de teste: permite injetar um {@link HttpClient} próprio. */
    DebitoPayPaymentGateway(AppProperties props, HttpClient httpClient) {
        AppProperties.Payments cfg = props.payments();
        String configuredBase = cfg == null ? null : cfg.baseUrl();
        this.baseUrl = (configuredBase == null || configuredBase.isBlank()
                ? DEFAULT_BASE_URL : configuredBase.trim()).replaceAll("/+$", "");
        this.apiKey = cfg == null || cfg.apiKey() == null ? "" : cfg.apiKey().trim();
        this.merchantId = cfg == null || cfg.merchantId() == null ? "" : cfg.merchantId().trim();
        this.walletCode = cfg == null || cfg.walletCode() == null ? "" : cfg.walletCode().trim();
        this.returnUrl = blankToNull(cfg == null ? null : cfg.returnUrl());
        this.timeout = cfg == null ? Duration.ofSeconds(15) : cfg.timeout();

        if (apiKey.isBlank() || merchantId.isBlank() || walletCode.isBlank()) {
            throw new IllegalStateException("""
                    app.payments.mode=live exige app.payments.api-key, merchant-id e wallet-code \
                    (env PAYMENTS_API_KEY, PAYMENTS_MERCHANT_ID e PAYMENTS_WALLET_CODE) — obtenha \
                    as credenciais em Debito Pay > Settings > API Keys/API. Sem credenciais, um \
                    gateway marcado como real criaria pedidos de pagamento que nunca chegam a \
                    ser cobrados. Defina as variáveis ou volte a PAYMENTS_MODE=simulated \
                    (a loja fica no ar; os pagamentos online respondem 503 e o checkout \
                    desativa-os).""");
        }
        this.http = httpClient != null ? httpClient : buildHttpClient();
        log.info("Gateway de pagamento Debito Pay ligado a {} (timeout {} ms)", baseUrl,
                timeout.toMillis());
    }

    @Override
    public boolean hostedCheckout() {
        return true;
    }

    /**
     * Só o cartão usa checkout hospedado. Mobile money precisa do número do
     * cliente para a Debito Pay enviar o pedido de pagamento (USSD push/STK).
     */
    @Override
    public boolean hostedCheckout(String methodId) {
        return "card".equalsIgnoreCase(methodId == null ? "" : methodId.trim());
    }

    @Override
    public PaymentCharge charge(String reference, String methodId, String phone, String cardLast4,
                                BigDecimal amount, String currency, String description) {
        if (amount == null || amount.signum() <= 0) {
            // A Debito Pay só aceita valores positivos — rejeitar aqui evita um
            // pedido de pagamento inválido e a confusão de um erro genérico do provedor.
            throw new IllegalArgumentException("Valor de cobrança inválido: " + amount);
        }
        String method = mapMethod(methodId);
        String safeReference = truncate(requireText(reference, "referência"), MAX_REFERENCE);
        boolean hostedCard = "visa_mastercard".equals(method);
        String normalizedPhone = null;
        if (!hostedCard) {
            normalizedPhone = normalizePhone(phone);
            if (normalizedPhone == null) {
                throw new IllegalArgumentException(
                        "Falta o número de telemóvel do cliente para pagar com " + methodId);
            }
        }

        ObjectNode body = objectMapper.createObjectNode();
        body.put("action", "process");
        body.put("payment_method", method);
        body.put("merchant_id", merchantId);
        body.put("wallet_code", walletCode);
        // Valor numérico: o total é o recalculado no servidor, sem arredondamentos
        // de vírgula flutuante.
        body.put("amount", amount.setScale(2, RoundingMode.HALF_UP));
        body.put("currency", currency == null || currency.isBlank() ? "MZN" : currency.trim());
        body.put("source", "gateway");
        body.put("source_id", safeReference);
        if (normalizedPhone != null) {
            body.put("phone", normalizedPhone);
        }
        if (returnUrl != null) {
            body.put("return_url", returnUrl);
        }

        HttpResponse<String> response = send(
                HttpRequest.newBuilder(URI.create(baseUrl + ORCHESTRATOR_PATH))
                        .timeout(timeout)
                        .header("Content-Type", "application/json")
                        .header("Accept", "application/json")
                        .header("Authorization", "Bearer " + apiKey)
                        .POST(HttpRequest.BodyPublishers.ofString(body.toString())),
                "criação do pagamento " + safeReference);

        JsonNode root = parse(response.body());
        if (root != null && root.has("success") && !root.path("success").asBoolean(true)) {
            log.warn("Debito Pay recusou o pagamento {}: {}", safeReference,
                    truncate(response.body()));
            throw ApiException.badRequest(
                    "Pagamento não autorizado pelo gateway. Confirme os dados e tente novamente.");
        }
        JsonNode data = responseData(root);
        String paymentId = firstNonBlank(text(data, "payment_id"), text(data, "id"));
        String checkoutUrl = text(data, "checkout_url");
        if (paymentId == null) {
            // 2xx sem id: pagamento sem identificador não é reconciliável (nem
            // confirmável por webhook) — trata-se como falha em vez de gravar o
            // pedido com uma referência órfã.
            log.error("Resposta da Debito Pay sem payment_id (HTTP {}): {}",
                    response.statusCode(), truncate(response.body()));
            throw ApiException.serviceUnavailable(
                    "Resposta inválida do gateway de pagamento — tente novamente.");
        }
        if (hostedCard && (checkoutUrl == null || checkoutUrl.isBlank())) {
            // Sem checkout_url o cliente não tem como pagar o cartão na página da
            // Debito Pay — melhor falhar com um erro claro do que deixá-lo num impasse.
            log.error("Resposta da Debito Pay sem checkout_url (HTTP {}) para o pagamento {}",
                    response.statusCode(), paymentId);
            throw ApiException.serviceUnavailable(
                    "Gateway de pagamento não devolveu a página de pagamento — tente novamente.");
        }
        log.info("Pagamento Debito Pay criado (método {}, valor {} {}, id {})",
                method, amount, currency, paymentId);
        return new PaymentCharge(paymentId, blankToNull(checkoutUrl));
    }

    /**
     * A API pública da Debito Pay documentada não expõe estorno de pagamentos.
     * O estorno é tratado manualmente no painel da Debito Pay; a chamada falha
     * de forma explícita para que a operação fique registada como incidência
     * ({@code REFUND_FAILED}) em vez de se assumir um sucesso que não aconteceu.
     */
    @Override
    public void refund(String reference, BigDecimal amount) {
        throw new UnsupportedOperationException(
                "A Debito Pay não disponibiliza estorno através da API — faça o estorno no "
                        + "painel da Debito Pay (pagamento " + reference + ").");
    }

    /* ── Tradução para o contrato da Debito Pay ──────────────────────────── */

    /**
     * Mapeia o id interno do método para o {@code payment_method} da Debito Pay
     * ({@code mpesa | emola | mkesh | visa_mastercard}). Um método fora do
     * contrato falha antes de chamar o provedor.
     */
    private static String mapMethod(String methodId) {
        return switch (methodId == null ? "" : methodId.trim().toLowerCase()) {
            case "mpesa", "m-pesa" -> "mpesa";
            case "emola", "e-mola" -> "emola";
            case "mkesh", "m-kesh" -> "mkesh";
            case "card", "credit_card", "creditcard", "visa_mastercard" -> "visa_mastercard";
            default -> throw new IllegalArgumentException("Método de pagamento sem suporte no gateway: "
                    + methodId);
        };
    }

    /** Normaliza para o formato internacional aceite pela Debito Pay (258XXXXXXXXX). */
    private static String normalizePhone(String phone) {
        if (phone == null || phone.isBlank()) {
            return null;
        }
        String digits = phone.replaceAll("[^0-9]", "");
        if (digits.isBlank()) {
            return null;
        }
        if (digits.length() == 9) {
            return "258" + digits;
        }
        return digits;
    }

    /* ── Extração da resposta ────────────────────────────────────────────── */

    private JsonNode responseData(JsonNode root) {
        if (root == null) {
            return objectMapper.createObjectNode();
        }
        JsonNode data = root.get("data");
        return data != null && data.isObject() ? data : root;
    }

    private JsonNode parse(String responseBody) {
        if (responseBody == null || responseBody.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readTree(responseBody);
        } catch (IOException e) {
            log.warn("Resposta da Debito Pay não é JSON válido: {}", truncate(responseBody));
            return null;
        }
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node == null ? null : node.get(field);
        if (value == null || value.isNull()) {
            return null;
        }
        String s = value.asText();
        return s.isBlank() ? null : s;
    }

    private static String firstNonBlank(String a, String b) {
        return a != null && !a.isBlank() ? a : (b != null && !b.isBlank() ? b : null);
    }

    /* ── Infraestrutura ──────────────────────────────────────────────────── */

    /**
     * Executa o pedido e traduz o resultado em erro de negócio.
     *
     * <p>Um erro do gateway <strong>nunca</strong> pode parecer sucesso: um
     * timeout, um 5xx ou uma ligação recusada devolvem 503 (o cliente pode
     * tentar de novo) e uma recusa do provedor devolve 400 com uma mensagem
     * genérica — a mensagem crua do provedor não é reenviada ao browser.</p>
     *
     * <p>Mapa de erros da Debito Pay: 400/404/422 dados inválidos, 401 chave
     * inválida, 403 domínio/número não autorizado, 429 limite de pedidos,
     * 5xx falha do gateway/upstream.</p>
     */
    private HttpResponse<String> send(HttpRequest.Builder builder, String description) {
        HttpResponse<String> response;
        try {
            response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString());
        } catch (IOException | InterruptedException e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            log.error("Falha de rede na Debito Pay ({})", description, e);
            throw ApiException.serviceUnavailable(
                    "Não foi possível contactar o gateway de pagamento — tente novamente.");
        }

        int status = response.statusCode();
        if (status >= 200 && status < 300) {
            return response;
        }
        if (status == 429) {
            log.warn("Debito Pay recusou {} por limite de pedidos (HTTP 429)", description);
            throw ApiException.serviceUnavailable(
                    "Demasiados pagamentos em curso — tente novamente dentro de instantes.");
        }
        if (status >= 500) {
            log.error("Debito Pay indisponível (HTTP {}) em {}", status, description);
            throw ApiException.serviceUnavailable(
                    "Gateway de pagamento indisponível — tente novamente.");
        }
        if (status == 401) {
            // Chave inválida/revogada: problema de configuração da loja, não do
            // cliente. Fica no log em ERROR para o operador ver; o cliente recebe
            // uma mensagem genérica (nunca se expõe detalhe de credenciais).
            log.error("Debito Pay rejeitou as credenciais (HTTP 401) em {} — verifique PAYMENTS_API_KEY",
                    description);
            throw ApiException.serviceUnavailable(
                    "Pagamentos online temporariamente indisponíveis. Tente novamente mais tarde.");
        }
        log.warn("Debito Pay recusou {} (HTTP {}): {}", description, status,
                truncate(response.body()));
        throw ApiException.badRequest(
                "Pagamento não autorizado pelo gateway. Confirme os dados e tente novamente.");
    }

    /** Cliente HTTP que respeita HTTPS_PROXY/HTTP_PROXY (igual ao CloudinaryService). */
    private static HttpClient buildHttpClient() {
        HttpClient.Builder builder = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10));
        String proxyUrl = firstNonBlank(System.getenv("HTTPS_PROXY"), System.getenv("https_proxy"));
        if (proxyUrl == null) {
            proxyUrl = firstNonBlank(System.getenv("HTTP_PROXY"), System.getenv("http_proxy"));
        }
        if (proxyUrl != null) {
            try {
                URI uri = URI.create(proxyUrl);
                int port = uri.getPort() == -1 ? 8080 : uri.getPort();
                builder.proxy(ProxySelector.of(new InetSocketAddress(uri.getHost(), port)));
            } catch (IllegalArgumentException ignored) {
                // URL de proxy inválida — segue sem proxy.
            }
        }
        return builder.build();
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String requireText(String value, String what) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Falta a " + what + " do pagamento");
        }
        return value.trim();
    }

    private static String truncate(String s, int max) {
        return s.length() <= max ? s : s.substring(0, max);
    }

    /** Recorte para logs — uma resposta do provedor nunca vai inteira para o log. */
    private static String truncate(String s) {
        if (s == null) {
            return "";
        }
        return s.length() <= 300 ? s : s.substring(0, 300) + "…";
    }
}
