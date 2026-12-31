import type { Order, OrderStatus } from "@/lib/types";
import { adminOrdersExportUrl } from "@/lib/admin";
import { apiDelete, apiDownload, apiGet, apiPost, apiPatch, ApiError } from "@/lib/api";

/**
 * Camada de pedidos — liga o checkout e a página de conta ao backend
 * Spring Boot (POST /api/orders autenticado — exige conta; GET /api/orders/{id}
 * público por ID de alta entropia para acompanhar o estado; pedidos sem conta
 * legados exigem prova de contacto por email).
 *
 * Sem fallback fictício: se a API estiver indisponível, a submissão levanta erro
 * e o checkout mostra-o ao cliente. Antes criava-se um pedido local
 * ("NSM-<timestamp>") com o mesmo formato e o cliente via "Pedido registado com
 * sucesso" sem nada ter chegado à loja — a encomenda nunca era preparada e o
 * cliente ficava com um número de rastreio que não existe no servidor.
 *
 * NOTA: Tokens JWT agora estão em cookies HttpOnly (nsm_at, nsm_rt).
 * As chamadas usam credentials: 'include' (via api.ts) — não precisamos
 * ler/escrever tokens no localStorage.
 */

const GUEST_KEY = "nsm:guest-id";
const USER_KEY = "nsm:user";

/**
 * Chave do localStorage para pedidos — inclui userId para isolar por utilizador.
 * Pedidos sem conta (dados legados) usam a chave global antiga para compatibilidade.
 */
export function getOrdersKey(userId?: string): string {
  return userId ? `nsm:orders:${userId}` : "nsm:orders";
}

/**
 * Limpa pedidos locais do utilizador atual (usado no logout).
 */
export function clearUserOrders(userId?: string): void {
  if (typeof window === "undefined") return;
  try {
    if (userId) {
      window.localStorage.removeItem(getOrdersKey(userId));
    } else {
      // Fallback: remove todas as chaves nsm:orders:*
      Object.keys(window.localStorage).forEach(key => {
        if (key.startsWith("nsm:orders:")) window.localStorage.removeItem(key);
      });
      window.localStorage.removeItem("nsm:orders");
    }
  } catch {
    /* ignora */
  }
}

// Deprecated: manter para compatibilidade com código antigo
export const ORDERS_KEY = "nsm:orders";

/**
 * Leitura da marca de sessão local (`nsm:user`) — sem efeitos secundários.
 *
 * Devolve `null` quando a chave não existe OU quando está vazia
 * (`{"email":"","name":""}`): páginas públicas como o checkout gravam o valor
 * por omissão do seu hook de armazenamento e, sem esta distinção, um convidado
 * ficava marcado como "sessão existente" e era expulso para a página inicial no
 * carregamento seguinte (o arranque falha em `/api/auth/me` e assume expiração).
 */
export function getStoredUser(): { email: string; name: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    if (raw == null) return null;
    const parsed = JSON.parse(raw) as { email?: string; name?: string } | null;
    if (!parsed || (!parsed.email && !parsed.name)) return null;
    return { email: parsed.email ?? "", name: parsed.name ?? "" };
  } catch {
    return null;
  }
}

/**
 * Há marca de sessão guardada neste navegador (`nsm:user`)?
 *
 * Serve para distinguir "a sessão expirou" de "visitante anónimo": o arranque
 * termina com 401 nos dois casos, mas só no primeiro se pode expulsar o
 * utilizador da página e limpar o perfil local (que preenche o checkout de
 * convidado).
 */
export function hasStoredUser(): boolean {
  return getStoredUser() != null;
}

/**
 * Guarda dados do utilizador no localStorage (usado pelo AuthContext).
 */
export function setStoredUser(user: { email: string; name: string } | null): void {
  if (typeof window === "undefined") return;
  try {
    if (user) {
      window.localStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(USER_KEY);
    }
  } catch {
    /* ignora */
  }
}

/**
 * Identidade de convidado (UUID persistente no dispositivo) — permite o carrinho
 * de quem não tem conta ser guardado no servidor (header X-Guest-Id). Cria se faltar.
 */
export function getGuestId(): string {
  if (typeof window === "undefined") return "";
  try {
    let id = window.localStorage.getItem(GUEST_KEY);
    if (!id) {
      id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `guest-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      window.localStorage.setItem(GUEST_KEY, id);
    }
    return id;
  } catch {
    return "";
  }
}

export interface OrderPayload {
  items: {
    productId: string;
    slug: string;
    name: string;
    image: string;
    price: number;
    qty: number;
    variant?: string;
  }[];
  subtotal: number;
  shipping: number;
  discount: number;
  total: number;
  paymentMethod: string;
  address: {
    fullName: string;
    phone: string;
    email: string;
    address: string;
    city: string;
    province: string;
    neighborhood?: string;
    reference?: string;
    notes?: string;
  };
  /** Dados de pagamento online (M-Pesa/e-Mola: telefone; cartão: últimos 4 dígitos). */
  paymentInfo?: {
    phone?: string;
    cardLast4?: string;
  };
  /** Código do cupão aplicado no checkout — o servidor revalida e recalcula. */
  couponCode?: string;
}

/**
 * Cria o pedido no backend (checkout autenticado — exige sessão de cliente). A
 * fonte de verdade é sempre o servidor: só há pedido quando a API responde, e
 * os totais são recalculados lá.
 *
 * - Sucesso → pedido real;
 * - Erro de validação do backend (ApiError, ex.: província inválida) → re-lança;
 * - Falha de rede/timeout → re-lança um ApiError 503 explicativo.
 *
 * Nunca inventa um pedido: um "pedido fantasma" dava ao cliente a ilusão de
 * compra (ecrã de sucesso + rastreio) sem nada chegar à loja.
 *
 * `idempotencyKey` (opcional): chave única por tentativa de finalização — se o
 * mesmo pedido for enviado de novo (retry após falha de rede, duplo clique), o
 * servidor devolve o pedido já criado em vez de criar outro.
 */
export async function submitOrder(
  payload: OrderPayload,
  idempotencyKey?: string,
  extraHeaders?: Record<string, string>,
): Promise<Order> {
  const headers: Record<string, string> = { ...extraHeaders };
  // X-Guest-Id para carrinho de convidado
  const guestId = getGuestId();
  if (guestId) headers["X-Guest-Id"] = guestId;
  if (idempotencyKey && !headers["Idempotency-Key"]) headers["Idempotency-Key"] = idempotencyKey;
  try {
    // Credentials: 'include' é adicionado automaticamente por apiPost
    const { data } = await apiPost<{ data: Order }>("/api/orders", payload, headers);
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Falha de rede/timeout: propaga em vez de fabricar um pedido. A mensagem é
    // a mesma do checkout para o cliente saber que pode tentar de novo (a
    // Idempotency-Key evita duplicar se a primeira tentativa chegou a passar).
    throw new ApiError(
      503,
      "Não foi possível registar o pedido — verifique a ligação e tente novamente.",
    );
  }
}

/**
 * Prova de contacto para pedidos de convidado: o backend exige o email (ou
 * telefone) do checkout, além do ID, para não expor dados pessoais a quem só
 * tenha o link. Devolve a query string já pronta (vazia se não houver email).
 */
function contactQuery(email?: string | null): string {
  const trimmed = email?.trim();
  return trimmed ? `?email=${encodeURIComponent(trimmed)}` : "";
}

/** Estado real do pedido (lookup público por ID). null se indisponível/inexistente. */
export async function fetchOrderStatus(id: string, email?: string | null): Promise<Order | null> {
  try {
    // TTL curto (60s) para o estado refletir atualizações do backend com frescor.
    const { data } = await apiGet<{ data: Order }>(
      `/api/orders/${encodeURIComponent(id)}${contactQuery(email)}`,
    );
    return data;
  } catch {
    return null;
  }
}

export type OrderTrackingResult =
  | { kind: "ok"; order: Order }
  | { kind: "not-found" }
  | { kind: "error"; status: number | null; message: string };

/**
 * Pedido para a página pública de acompanhamento (link do email), distinguindo
 * "não existe" (404) de erro de rede/API (que deve mostrar retry).
 * Com sessão ativa (cookie HttpOnly ou Bearer Supabase), o backend associa à
 * conta; sem sessão, o lookup por ID + email cobre pedidos sem conta (legado).
 */
export async function fetchOrderTrackingResult(
  id: string,
  email?: string | null,
): Promise<OrderTrackingResult> {
  try {
    const { data } = await apiGet<{ data: Order }>(
      `/api/orders/${encodeURIComponent(id)}${contactQuery(email)}`,
      0,
      true,
    );
    return { kind: "ok", order: data };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return { kind: "not-found" };
    const status = err instanceof ApiError ? err.status : null;
    return {
      kind: "error",
      status,
      message:
        err instanceof ApiError
          ? err.message
          : "Não foi possível consultar o pedido. Verifique a ligação e tente novamente.",
    };
  }
}

/** Compatibilidade: devolve o pedido ou null (sem distinguir erro de 404). */
export async function fetchOrderTracking(id: string, email?: string | null): Promise<Order | null> {
  const result = await fetchOrderTrackingResult(id, email);
  return result.kind === "ok" ? result.order : null;
}

/**
 * Pedidos do utilizador autenticado (GET /api/orders com cookie HttpOnly).
 * null em falha de rede/sessão — o chamador decide o fallback.
 */
export async function fetchMyOrders(): Promise<Order[] | null> {
  try {
    // Sem cache (dados pessoais) — cookies HttpOnly enviados automaticamente
    const { data } = await apiGet<{ data: Order[] }>("/api/orders", 0, true);
    return data;
  } catch {
    return null;
  }
}

/**
 * Como `fetchMyOrders`, mas LANÇA em vez de devolver `null`.
 *
 * Serve os ecrãs que têm de distinguir «não tenho pedidos» de «não consegui
 * carregar os pedidos»: com o `null` os dois casos davam a mesma lista vazia e
 * uma avaria da API aparecia como uma conta sem encomendas. O 401 fica à parte
 * (sessão terminada) — quem chama decide tratá-lo como ausência, não como erro.
 */
export async function fetchMyOrdersStrict(): Promise<Order[]> {
  const { data } = await apiGet<{ data: Order[] }>("/api/orders", 0, true);
  return data;
}

/**
 * Tamanho da página da listagem de pedidos do painel. Tem de estar alinhado com
 * o teto do servidor (`MAX_PAGE_SIZE` em OrderService): pedir mais devolve o
 * teto, não um erro, mas o pager tem de saber o tamanho efetivo (`size`).
 */
export const ADMIN_ORDERS_PAGE_SIZE = 20;

/** Página de pedidos do painel admin (contrato de GET /api/orders/admin/all). */
export interface AdminOrdersPage {
  items: Order[];
  /** Índice da página (base 0). */
  page: number;
  /** Tamanho da página efetivamente aplicado pelo servidor. */
  size: number;
  totalItems: number;
  totalPages: number;
  hasNext: boolean;
  /** Total de pedidos por estado — os contadores dos filtros, não os da página. */
  statusCounts: Record<string, number>;
}

/**
 * Página de pedidos (admin) via proxy same-origin com cookie HttpOnly.
 *
 * A listagem é paginada no servidor (filtro de estado, ordenação e limite em
 * SQL): antes trazia o histórico completo, com os itens de cada pedido. Lança
 * ApiError (401/403/400) — a página de admin decide como reagir.
 */
export async function listAdminOrders(
  status?: OrderStatus | "",
  page = 0,
  size: number = ADMIN_ORDERS_PAGE_SIZE,
): Promise<AdminOrdersPage> {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  params.set("page", String(page));
  params.set("size", String(size));
  const { data } = await apiGet<{ data: AdminOrdersPage }>(
    `/api/orders/admin/all?${params.toString()}`,
    0,
    true,
  );
  return data;
}

/** Produto mais vendido na lista das estatísticas (receita agregada no servidor). */
export interface SalesStatsTopProduct {
  productId: string;
  /** Nome gravado no item no momento da compra (legível, sem resolver ids). */
  name?: string;
  revenue: number;
}

/** Um dia da série de vendas (data ISO `YYYY-MM-DD`, pedidos e receita do dia). */
export interface SalesStatsDay {
  date: string;
  orders: number;
  revenue: number;
}

/**
 * Estatísticas de vendas do painel admin. Todos os totais são agregados no
 * SERVIDOR (SQL) — o cliente recebe só os números, nunca os pedidos.
 */
export interface SalesStats {
  totalOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  inProgressOrders: number;
  revenue: number;
  shippingCollected: number;
  discountsGiven: number;
  cancelledValue: number;
  avgOrderValue: number;
  topProducts: SalesStatsTopProduct[];
  days: SalesStatsDay[];
}

/**
 * Estatísticas de vendas (admin) via GET /api/orders/admin/stats.
 *
 * Sem cache e sem fallback: dados internos que têm de vir sempre frescos (e
 * nunca inventados). Lança ApiError — a página decide como reagir (401 →
 * terminar sessão, 403 → sem permissões).
 */
export async function fetchSalesStats(): Promise<SalesStats> {
  const { data } = await apiGet<{ data: SalesStats }>("/api/orders/admin/stats", 0, true);
  return data;
}

/**
 * Avança o estado do pedido (admin) via PATCH /api/orders/{id}/status.
 * `trackingCode` é opcional: grava o código de rastreamento do envio no
 * mesmo pedido (aparece na página de acompanhamento do cliente). Re-lança
 * ApiError — a página mostra a mensagem do backend.
 */
export async function advanceOrderStatus(
  id: string,
  nextStatus: OrderStatus,
  trackingCode?: string,
): Promise<Order> {
  const res = await apiPatch<{ data: Order }>(
    `/api/orders/${encodeURIComponent(id)}/status`,
    trackingCode === undefined ? { status: nextStatus } : { status: nextStatus, trackingCode },
  );
  return res.data;
}

/**
 * Grava o código de tracking sem mudar o estado do pedido — PATCH com o
 * estado atual + o código (o backend trata "-" como limpar).
 */
export async function updateOrderTracking(id: string, status: OrderStatus, trackingCode: string): Promise<Order> {
  const res = await apiPatch<{ data: Order }>(
    `/api/orders/${encodeURIComponent(id)}/status`,
    { status, trackingCode: trackingCode.trim() },
  );
  return res.data;
}

/**
 * Cancela um pedido (DELETE /api/orders/{id}) — dono do pedido ou admin.
 * O servidor repõe o stock e envia o email de cancelamento; re-lança ApiError
 * (404 pedido inexistente, 403 sem permissões, 400 já entregue/cancelado).
 */
export async function cancelOrder(id: string): Promise<Order> {
  const res = await apiDelete<{ data: Order }>(`/api/orders/${encodeURIComponent(id)}`);
  return res.data;
}

/**
 * Repete/reinicia o pagamento de um pedido pendente sem criar outro pedido.
 * Para cartão devolve o link existente; para mobile reenvia o pedido ao telefone.
 */
export async function retryOrderPayment(id: string, phone?: string): Promise<Order> {
  const res = await apiPost<{ data: Order }>(
    `/api/orders/${encodeURIComponent(id)}/payment`,
    phone ? { phone } : {},
  );
  return res.data;
}

function getLocalOrders(userId?: string): Order[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(getOrdersKey(userId)) ?? "[]") as Order[];
  } catch {
    return [];
  }
}

/**
 * Guarda um pedido no topo da lista local (dedup por id). Com `userId`,
 * escreve na chave isolada por utilizador (nsm:orders:{userId}); sem,
 * usa a chave global de convidado.
 */
export function saveLocalOrder(order: Order, userId?: string): Order[] {
  if (typeof window === "undefined") return getLocalOrders(userId);
  const existing = getLocalOrders(userId).filter((o) => o.id !== order.id);
  const next = [order, ...existing];
  window.localStorage.setItem(getOrdersKey(userId), JSON.stringify(next));
  return next;
}

/**
 * Descarrega o CSV de pedidos com a sessão atual (Bearer Supabase ou cookies
 * HttpOnly + CSRF no modo legado). Um <a href> simples não envia o Bearer em
 * modo Supabase e recebia 401; por isso o ficheiro é obtido via apiDownload.
 */
export async function downloadAdminOrdersExport(
  from: string,
  to: string,
  status?: OrderStatus | "",
): Promise<void> {
  const blob = await apiDownload(adminOrdersExportUrl(from, to, status));
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = `pedidos_${from}_${to}${status ? `_${status}` : ""}.csv`;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
