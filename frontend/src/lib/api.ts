/**
 * Cliente REST da API NorteShopMoz (backend Spring Boot).
 *
 * Ponto único de acesso HTTP ao backend. Características:
 *  - Base URL configurável via NEXT_PUBLIC_API_BASE_URL (padrão: http://localhost:8080);
 *  - timeout curto (4s) para não travar builds SSG nem o runtime quando a API está em baixo;
 *  - cache em memória com TTL (60s) para evitar chamadas repetidas;
 *  - janela de indisponibilidade (30s) — após uma falha, as chamadas seguintes falham
 *    rápido para o fallback local em vez de acumularem timeouts. Os endpoints de
 *    autenticação ficam de fora: são pedidos explícitos do utilizador e falhar o
 *    login ao instante (sem tentar) é pior do que esperar 4 s;
 *  - falha de rede/timeout é convertida em {@link ApiError}(503) com uma mensagem
 *    honesta, para o UI não a apresentar como erro de credenciais nem inventar
 *    causas que não existem.
 *  - credentials: 'include' para enviar cookies HttpOnly (JWT access/refresh + CSRF);
 *  - quando o Supabase Auth está configurado, anexa o access token da sessão
 *    como `Authorization: Bearer` (o backend valida-o via JWKS). O fallback
 *    legado por cookies/CSRF mantém-se quando o Supabase não está configurado.
 */

import { envOr } from "@/lib/env";
import { isSupabaseAuthEnabled } from "@/lib/supabase/env";

// `envOr` (e não `??`) porque um build arg ausente produz string vazia: com
// `API_BASE = ""` o `fetch` do Node rejeita o URL relativo e o SSR/SSG falha.
// Em produção sem a variável, o fallback é same-origin (`""` → `/api/...`),
// nunca `localhost:8080` — um build da Cloudflare sem build vars não pode
// apontar o browser para a máquina do developer.
const FALLBACK_API_BASE = process.env.NODE_ENV === "production" ? "" : "http://localhost:8080";
const configuredApiBase = envOr(process.env.NEXT_PUBLIC_API_BASE_URL, FALLBACK_API_BASE);
// Em produção, um build var antigo com localhost/127.0.0.1 nunca pode ir para
// o bundle: ignorar e usar same-origin (o proxy do Worker encaminha /api).
export const API_BASE = (
  process.env.NODE_ENV === "production" &&
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(configuredApiBase.trim())
    ? ""
    : configuredApiBase
).replace(/\/+$/, "");

/**
 * URL da API usada pelas chamadas que correm no SERVIDOR (route handlers do Next,
 * SSR).
 *
 * `NEXT_PUBLIC_API_BASE_URL` é a URL pública, a que o **browser** chama. Usá-la
 * a partir de dentro do contentor do frontend obriga a resolver o domínio
 * público e a sair e voltar pela internet (DNS/hairpin NAT/TLS) — quando isso
 * falha, o catálogo cai em silêncio para os dados locais e a loja mostra preços
 * e stock desatualizados sem nenhum sinal de avaria.
 *
 * Em produção define-se `API_INTERNAL_BASE_URL=http://api:8080` (o nome do
 * serviço na rede do docker-compose). Sem a variável, mantém-se o
 * comportamento anterior (a URL pública).
 */
const SERVER_API_BASE = envOr(process.env.API_INTERNAL_BASE_URL, "").replace(/\/+$/, "");

/**
 * Alvo do proxy same-origin (`next.config.ts` → rewrites `/api` e `/uploads`).
 *
 * É o backend que o browser usa com sucesso em produção. No servidor serve de
 * segunda tentativa quando `API_INTERNAL_BASE_URL` está definida mas morta
 * (ex.: deploy antigo) — sem isto o SSR devolvia 404 e o ISR congelava-o.
 */
const PROXY_API_BASE = envOr(process.env.API_PROXY_TARGET, "").replace(/\/+$/, "");

/** Bases a tentar, por ordem, no contexto atual. */
function apiBases(): string[] {
  if (typeof window !== "undefined") return [API_BASE];
  const bases = [SERVER_API_BASE, PROXY_API_BASE, API_BASE].filter(Boolean);
  return [...new Set(bases)];
}

/** URL base da API para o contexto atual (no servidor usa a interna, se definida). */
export function apiBaseUrl(): string {
  return apiBases()[0];
}

/** Durante o `next build` (pré-geração) a API pode estar mais lenta: mais tempo e retry. */
const IS_BUILD = process.env.NEXT_PHASE === "phase-production-build";
const REQUEST_TIMEOUT_MS = IS_BUILD ? 20_000 : 4_000;
const CACHE_TTL_MS = 60_000;
/** No build, o catálogo é reutilizado por centenas de páginas — cache mais longo. */
const BUILD_CACHE_TTL_MS = 10 * 60_000;
/** Janela de indisponibilidade após uma falha (evita timeouts em cascata). */
const DOWN_WINDOW_MS = 30_000;

/**
 * Endpoints isentos da janela de indisponibilidade. São pedidos interativos
 * (login, registo, refresh, perfil): o utilizador está à espera de uma resposta,
 * por isso falhar de imediato com "não foi possível ligar" — sem sequer tentar —
 * dava a impressão de rede em baixo quando a API podia estar sã.
 */
function isDownWindowExempt(path: string): boolean {
  return path.startsWith("/api/auth/") || path === "/api/orders";
}

/** Mensagem única para falha de rede/timeout (sem resposta HTTP do backend). */
export const API_UNREACHABLE_MESSAGE =
  "O servidor da loja não respondeu. Verifique a sua ligação e tente novamente.";

const CSRF_STORAGE_KEY = "nsm:csrf";

/**
 * Token CSRF — enviado no header `X-CSRF-Token` nos pedidos que alteram estado
 * (padrão double-submit validado pelo backend, que compara header com cookie).
 *
 * O cookie `nsm_csrf` é host-only: só é legível por JavaScript quando o frontend
 * está no mesmo domínio do cookie. Com a API num subdomínio (ex.:
 * `api.loja.mz`) o `document.cookie` **não** o contém e o header seguia vazio —
 * o backend respondia 403 a todos os pedidos autenticados que alteram estado
 * (favoritos, moradas, carrinho com conta, perfil, cancelamento, painel admin).
 *
 * Por isso o token é também devolvido no corpo do login/registo/refresh e em
 * `GET /api/auth/csrf`, e guardado aqui (memória + sessionStorage). A ordem de
 * leitura é: memória → sessionStorage → cookie → endpoint.
 */
let csrfTokenCache: string | null = null;

/** Guarda (ou limpa) o token CSRF — chamado com o valor das respostas de auth. */
export function setCsrfToken(token: string | null | undefined): void {
  const value = typeof token === "string" && token.trim() ? token.trim() : null;
  csrfTokenCache = value;
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      if (value) window.sessionStorage.setItem(CSRF_STORAGE_KEY, value);
      else window.sessionStorage.removeItem(CSRF_STORAGE_KEY);
    }
  } catch {
    /* armazenamento bloqueado (modo privado) — mantém-se em memória */
  }
}

/** Lê o token guardado em memória ou no sessionStorage (sobrevive a F5). */
function readStoredCsrfToken(): string {
  if (csrfTokenCache) return csrfTokenCache;
  try {
    const stored = typeof window !== "undefined" ? window.sessionStorage?.getItem(CSRF_STORAGE_KEY) : null;
    if (stored) {
      csrfTokenCache = stored;
      return stored;
    }
  } catch {
    /* ignora */
  }
  return "";
}

/** Lê o token do cookie (funciona quando a API é servida no mesmo domínio). */
function readCsrfCookie(): string {
  if (typeof document === "undefined") return "";
  try {
    const match = document.cookie.match(/(?:^|;\s*)nsm_csrf=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : "";
  } catch {
    return "";
  }
}

/** Token CSRF disponível (memória → sessionStorage → cookie). Vazio se nenhum. */
export function getCsrfToken(): string {
  return readStoredCsrfToken() || readCsrfCookie();
}

/**
 * Endpoints públicos de autenticação: isentos de CSRF no backend, por isso não
 * vale a pena ir buscar (ou esperar por) um token antes de os chamar.
 */
const CSRF_FREE_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/social",
  "/api/auth/logout",
  "/api/auth/refresh",
  "/api/auth/revoke-refresh",
  "/api/auth/csrf",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/auth/verify-email",
]);

let csrfRequest: Promise<string> | null = null;

/**
 * Garante um token CSRF: se não houver nenhum conhecido, pede-o ao backend.
 * Chamadas concorrentes partilham o mesmo pedido.
 */
async function ensureCsrfToken(): Promise<string> {
  const known = getCsrfToken();
  if (known) return known;
  if (!csrfRequest) {
    csrfRequest = (async () => {
      try {
        const res = await fetch(`${apiBaseUrl()}/api/auth/csrf`, {
          credentials: "include",
          cache: "no-store",
        });
        if (!res.ok) return "";
        const json = (await res.json()) as { data?: { csrfToken?: string } };
        const token = json?.data?.csrfToken ?? "";
        if (token) setCsrfToken(token);
        return token;
      } catch {
        return "";
      }
    })().finally(() => {
      csrfRequest = null;
    });
  }
  return csrfRequest;
}

/** Recolhe o token quando o corpo da resposta o traz (login/registo/refresh). */
function captureCsrfToken(body: unknown): void {
  const root = body as { csrfToken?: unknown; data?: { csrfToken?: unknown } } | null;
  const token = root?.data?.csrfToken ?? root?.csrfToken;
  if (typeof token === "string" && token) setCsrfToken(token);
}

/**
 * Junta o header `Authorization: Bearer` da sessão Supabase atual, quando
 * exista. Respeita um `Authorization` já passado pelo chamador (ex.: proxy
 * same-origin). Import dinâmico: o SDK só é carregado no browser com Supabase
 * configurado, mantendo o modo legado/testes sem essa dependência em runtime.
 */
async function withSupabaseAuthHeaders(
  headers?: Record<string, string>,
): Promise<Record<string, string> | undefined> {
  if (typeof window === "undefined" || !isSupabaseAuthEnabled()) return headers;
  if (headers && Object.keys(headers).some((key) => key.toLowerCase() === "authorization")) {
    return headers;
  }
  try {
    const { getSupabaseAccessToken } = await import("@/lib/supabase/client");
    const token = await getSupabaseAccessToken();
    if (!token) return headers;
    return { ...(headers ?? {}), Authorization: `Bearer ${token}` };
  } catch {
    return headers;
  }
}

interface CacheEntry {
  value: unknown;
  expires: number;
}

const memoryCache = new Map<string, CacheEntry>();
let apiDownUntil = 0;

/**
 * Estado de disponibilidade da API, observável pelo UI.
 *
 * Antes, o fallback para os dados locais (repo.ts) era totalmente silencioso:
 * com a API em baixo ou lenta, a loja renderizava produtos/preços/stock do seed
 * que não correspondiam ao servidor — parecia viva, mas o checkout falhava sem
 * explicação. O banner de modo degradado (ApiDegradedBanner) consome este estado
 * para avisar o cliente (e o operador, via aparência óbvia) sem derrubar a página.
 */
const apiHealthListeners = new Set<(down: boolean) => void>();
let apiDownState = false;

/**
 * Marca a API como indisponível: abre a janela de espera e liga o aviso de modo
 * degradado (o mesmo caminho que faz o catálogo cair nos dados locais).
 *
 * Aplica-se a falhas de rede <em>e</em> a 5xx: nos dois casos o fallback local é
 * acionado a jusante, e sem o aviso a loja mostra produtos/preços do seed como se
 * fossem do servidor.
 */
function markApiDown(): void {
  apiDownUntil = Date.now() + DOWN_WINDOW_MS;
  setApiDown(true);
}

function setApiDown(down: boolean): void {
  if (apiDownState === down) return;
  apiDownState = down;
  for (const listener of apiHealthListeners) {
    try {
      listener(down);
    } catch {
      /* listener com erro nunca derruba a página */
    }
  }
}

/** true se a última falha de rede marcou a API como indisponível (janela ativa). */
export function isApiDown(): boolean {
  return typeof window !== "undefined" && apiDownState;
}

/** Subscreve mudanças de disponibilidade da API (usado pelo banner de degradação). */
export function onApiHealthChange(listener: (down: boolean) => void): () => void {
  apiHealthListeners.add(listener);
  return () => apiHealthListeners.delete(listener);
}

/**
 * fetch com timeout e, no servidor, fallback entre bases da API.
 *
 * Em produção o SSR pode ter `API_INTERNAL_BASE_URL` a apontar para um backend
 * que já não existe (ex.: deploy antigo). Nesse caso a página de produto
 * devolvia `notFound()` e o ISR congelava um 404 — enquanto o proxy público
 * (`/api`) continuava a funcionar. O fallback tenta, por ordem, a base interna,
 * o alvo do proxy e a base pública; em Docker, se a interna funciona, nada muda.
 */
type NextFetchInit = RequestInit & { next?: { revalidate?: number } };

async function fetchApi(
  path: string,
  init: Omit<NextFetchInit, "signal">,
  allowFallback = false,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const attempt = async (base: string): Promise<Response> => {
    const controller = new AbortController();
    // Histórico de pedidos pode trazer vários pedidos com itens — dá mais
    // margem do que os 4 s das chamadas de catálogo para não falhar em redes
    // móveis lentas e mostrar um erro falso de «não foi possível carregar».
    const timeoutMs = path === "/api/orders" ? Math.max(REQUEST_TIMEOUT_MS, 12_000) : REQUEST_TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
    try {
      return await fetch(`${base}${path}`, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    }
  };

  const bases = allowFallback ? apiBases() : [apiBaseUrl()];
  for (let i = 0; i < bases.length; i += 1) {
    const isLast = i === bases.length - 1;
    // No build, um timeout pontual da API não deve falhar o deploy inteiro:
    // tenta mais uma vez antes de passar à base seguinte/desistir.
    const maxAttempts = IS_BUILD ? 2 : 1;
    for (let attemptNo = 1; attemptNo <= maxAttempts; attemptNo += 1) {
    try {
      const res = await attempt(bases[i]);
      // 404/5xx de uma base não-final pode ser um host morto a responder com o
      // envelope de um proxy/edge (ex.: "Application not found", HTTP 404) e não
      // o backend. Só a última base responde de forma autoritária; antes disso
      // tenta-se a seguinte (o produto pode existir no backend vivo).
        if (!isLast && (res.status === 404 || res.status >= 500)) break;
        return res;
      } catch (err) {
        // Falha de rede/timeout: nova tentativa no build; na última tentativa/base, propaga.
        if (isLast && attemptNo === maxAttempts) throw err;
      }
    }
  }
  throw new Error("API indisponível");
}

/** Erro com resposta HTTP do backend (ex.: 400 validação) — NÃO é falha de rede. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Limpa a cache em memória (dados temporários) e repõe a janela de indisponibilidade. */
export function clearApiCache(): void {
  memoryCache.clear();
  apiDownUntil = 0;
  setApiDown(false);
}

/**
 * GET JSON com timeout, cache em memória e janela de indisponibilidade.
 * `bypassCache` desativa leitura/escrita na cache — para dados autenticados
 * (ex.: lista admin de pedidos), que nunca devem ser servidos de cache.
 */
export async function apiGet<T>(
  path: string,
  ttlMs = CACHE_TTL_MS,
  bypassCache = false,
  headers?: Record<string, string>,
): Promise<T> {
  if (!bypassCache) {
    const hit = memoryCache.get(path);
    if (hit && hit.expires > Date.now()) return hit.value as T;
  }

  if (!IS_BUILD && Date.now() < apiDownUntil && !isDownWindowExempt(path)) {
    throw new Error("API indisponível (janela de espera)");
  }

  // No servidor, dados públicos usam o Data Cache do Next com o TTL pedido:
  // `cache: "no-store"` marcava a rota como dinâmica e, quando a API falhava,
  // o erro era convertido em 503 e o build pré-renderizava 404s permanentes.
  // Pedidos autenticados (cookies/Bearer) e `bypassCache` continuam sem cache.
  const requestHeaders = await withSupabaseAuthHeaders(headers);
  const hasAuth = Boolean(
    requestHeaders?.authorization ||
      requestHeaders?.Authorization ||
      requestHeaders?.cookie ||
      requestHeaders?.Cookie,
  );
  const init: Omit<NextFetchInit, "signal"> = {
    headers: requestHeaders,
    credentials: "include", // Essencial para cookies HttpOnly
  };
  // Em desenvolvimento não se usa o Data Cache do Next: uma resposta antiga
  // da API (ex.: catálogo de 108 produtos antes de um novo seed) ficava
  // persistida e continuava a ser servida mesmo com a API em baixo, escondendo
  // o catálogo local atualizado. Produção mantém o cache com revalidação.
  if (
    typeof window === "undefined" &&
    process.env.NODE_ENV === "production" &&
    !bypassCache &&
    !hasAuth
  ) {
    init.next = { revalidate: Math.max(1, Math.round(ttlMs / 1000)) };
  } else {
    init.cache = "no-store";
  }

  let httpStatus: number | null = null;
  try {
    const res = await fetchApi(path, init, true);
    httpStatus = res.status;
    if (!res.ok) {
      throw new ApiError(res.status, await safeErrorText(res));
    }
    const json = (await res.json()) as T;
    captureCsrfToken(json);
    if (!bypassCache) {
      const effectiveTtl = IS_BUILD ? Math.max(ttlMs, BUILD_CACHE_TTL_MS) : ttlMs;
      memoryCache.set(path, { value: json, expires: Date.now() + effectiveTtl });
    }
    return json;
  } catch (err) {
    // Sem resposta HTTP → rede/timeout: o backend nunca viu o pedido. Um 404
    // legítimo (produto inexistente) NÃO desliga a API; um 5xx desliga, porque
    // também provoca o fallback local silencioso. Durante o build não se ativa a
    // janela de indisponibilidade: uma falha pontual não deve congelar as
    // páginas seguintes (e o build deve falhar de forma clara se a API estiver em baixo).
    if (httpStatus === null) {
      if (!IS_BUILD) markApiDown();
      throw new ApiError(503, API_UNREACHABLE_MESSAGE);
    }
    if (httpStatus >= 500 && !IS_BUILD) markApiDown();
    throw err;
  }
}

/** POST JSON (sem cache) — mesma política de timeout e janela de indisponibilidade. */
export async function apiPost<T>(
  path: string,
  body: unknown,
  headers?: Record<string, string>,
): Promise<T> {
  return apiSend<T>("POST", path, body, headers);
}

/** PUT JSON (sem cache) — ex.: favoritos (substituição completa) e foto de perfil. */
export async function apiPut<T>(
  path: string,
  body: unknown,
  headers?: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  return apiSend<T>("PUT", path, body, headers, signal);
}

/** PATCH JSON (sem cache) — ex.: transição de estado do pedido (admin). */
export async function apiPatch<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
  return apiSend<T>("PATCH", path, body, headers);
}

/** DELETE (sem corpo) — ex.: remoção de produto (admin). */
export async function apiDelete<T>(path: string, headers?: Record<string, string>): Promise<T> {
  return apiSend<T>("DELETE", path, undefined, headers);
}

/**
 * POST multipart/form-data (upload de imagens admin) com o mesmo pipeline de
 * autenticação do resto do cliente: Bearer Supabase quando configurado,
 * cookies HttpOnly no modo legado e CSRF double-submit.
 */
export async function apiPostForm<T>(
  path: string,
  formData: FormData,
  headers?: Record<string, string>,
): Promise<T> {
  if (Date.now() < apiDownUntil && !isDownWindowExempt(path)) {
    throw new Error("API indisponível (janela de espera)");
  }
  const withDefaults: Record<string, string> = { ...headers };
  if (typeof document !== "undefined" && !CSRF_FREE_PATHS.has(path)) {
    const csrf = await ensureCsrfToken();
    if (csrf) withDefaults["X-CSRF-Token"] = csrf;
  }
  const requestHeaders = (await withSupabaseAuthHeaders(withDefaults)) ?? withDefaults;
  let httpStatus: number | null = null;
  try {
    const res = await fetchApi(path, {
      method: "POST",
      headers: requestHeaders,
      body: formData,
      credentials: "include",
    });
    httpStatus = res.status;
    if (!res.ok) throw new ApiError(res.status, await safeErrorText(res));
    const json = (await res.json()) as T;
    captureCsrfToken(json);
    apiDownUntil = 0;
    setApiDown(false);
    return json;
  } catch (err) {
    if (httpStatus === null) {
      markApiDown();
      throw new ApiError(503, API_UNREACHABLE_MESSAGE);
    }
    if (httpStatus >= 500) markApiDown();
    throw err;
  }
}

/**
 * GET binário autenticado (ex.: export CSV do admin). Usa cookies HttpOnly +
 * Bearer Supabase, timeout e tratamento de erro consistentes com apiGet.
 */
export async function apiDownload(path: string, headers?: Record<string, string>): Promise<Blob> {
  if (Date.now() < apiDownUntil && !isDownWindowExempt(path)) {
    throw new Error("API indisponível (janela de espera)");
  }
  const requestHeaders = await withSupabaseAuthHeaders(headers);
  let httpStatus: number | null = null;
  try {
    const res = await fetchApi(path, {
      headers: requestHeaders,
      credentials: "include",
    });
    httpStatus = res.status;
    if (!res.ok) throw new ApiError(res.status, await safeErrorText(res));
    apiDownUntil = 0;
    setApiDown(false);
    return await res.blob();
  } catch (err) {
    if (httpStatus === null) {
      markApiDown();
      throw new ApiError(503, API_UNREACHABLE_MESSAGE);
    }
    if (httpStatus >= 500) markApiDown();
    throw err;
  }
}

async function apiSend<T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  if (Date.now() < apiDownUntil && !isDownWindowExempt(path)) {
    throw new Error("API indisponível (janela de espera)");
  }

  // CSRF (double-submit): o header tem de acompanhar o cookie. O token pode vir
  // do corpo do login/refresh ou do endpoint /api/auth/csrf — nunca depender só
  // de o JS conseguir ler o cookie (com a API num subdomínio não consegue).
  const withDefaults: Record<string, string> = { ...headers };
  if (typeof document !== "undefined" && !CSRF_FREE_PATHS.has(path)) {
    const csrf = await ensureCsrfToken();
    if (csrf) withDefaults["X-CSRF-Token"] = csrf;
  }
  const requestHeaders = (await withSupabaseAuthHeaders(withDefaults)) ?? withDefaults;

  let httpStatus: number | null = null;
  try {
    const res = await fetchApi(
      path,
      {
        method,
        headers: { ...requestHeaders, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "include", // Essencial para cookies HttpOnly + CSRF
      },
      false,
      signal,
    );
    httpStatus = res.status;
    if (!res.ok) {
      throw new ApiError(res.status, await safeErrorText(res));
    }
    const json = (await res.json()) as T;
    captureCsrfToken(json);
    // Sucesso: limpa a janela e o estado de indisponibilidade (recuperação).
    apiDownUntil = 0;
    setApiDown(false);
    // Logout: o backend limpa o cookie — o token guardado deixaria de bater certo.
    if (path === "/api/auth/logout") setCsrfToken(null);
    return json;
  } catch (err) {
    // Mesma política do GET: sem resposta HTTP o backend não viu o pedido; um 5xx
    // é um servidor avariado (e, no checkout, um pedido que pode não ter entrado).
    if (httpStatus === null) {
      markApiDown();
      throw new ApiError(503, API_UNREACHABLE_MESSAGE);
    }
    if (httpStatus >= 500) markApiDown();
    throw err;
  }
}

/**
 * Cabeçalhos de autenticação a repetir num proxy same-origin (route handler)
 * para o backend.
 *
 * Sem isto um pedido autenticado feito de dentro do Next chegava ao backend sem
 * cookies (sessão HttpOnly), sem token Bearer e sem CSRF — ou seja, era sempre
 * tratado como anónimo. Coexistem as duas formas de autenticação: os cookies
 * (fluxo normal da loja) e o Authorization (clientes antigos/API).
 */
export function forwardedAuthHeaders(request: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  const cookie = request.headers.get("cookie");
  if (cookie) headers.cookie = cookie;
  const authorization = request.headers.get("authorization");
  if (authorization) headers.Authorization = authorization;
  const csrf = request.headers.get("x-csrf-token");
  if (csrf) headers["X-CSRF-Token"] = csrf;
  // Cabeçalhos de confiança do proxy same-origin (definidos em src/proxy.ts):
  // sem eles o pedido do route handler chegava ao backend sem X-Proxy-Token e
  // sem o IP real do cliente (rate limit/lockout usavam o IP do Worker).
  const proxyToken = request.headers.get("x-proxy-token");
  if (proxyToken) headers["X-Proxy-Token"] = proxyToken;
  const realIp = request.headers.get("x-real-ip");
  if (realIp) headers["X-Real-IP"] = realIp;
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) headers["X-Forwarded-For"] = forwardedFor;
  return headers;
}

/** Extrai a mensagem de erro do envelope { error } do backend. */
async function safeErrorText(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body?.error ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}