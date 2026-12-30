"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  MapPin,
  MoreVertical,
  RefreshCw,
  RotateCcw,
  Truck,
  XCircle,
} from "lucide-react";
import { ProductImage } from "@/components/product/ProductImage";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/Input";
import { WhatsAppIcon } from "@/components/ui/SocialIcons";
import { useCurrency } from "@/context/CurrencyContext";
import { useToast } from "@/context/ToastContext";
import { formatDate } from "@/lib/format";
import { canCancelOrder, canRequestReturn, STATUS_TONE } from "@/lib/orderStatus";
import { retryOrderPayment } from "@/lib/orders";
import { requestReturn, type ReturnRequestItem, type ReturnStatus } from "@/lib/admin";
import type { Order } from "@/lib/types";
import { cn } from "@/lib/utils";
import { whatsappHref } from "@/config/site";

/** Tons do estado da devolução (o card mostra o estado real do pedido). */
const RETURN_TONE: Record<ReturnStatus, string> = {
  PEDIDO: "bg-amber-50 text-amber-700",
  APROVADA: "bg-sky-50 text-sky-700",
  REJEITADA: "bg-red-50 text-red-600",
  REEMBOLSADA: "bg-emerald-50 text-emerald-700",
};

const RETURN_LABEL: Record<ReturnStatus, string> = {
  PEDIDO: "Devolução solicitada",
  APROVADA: "Devolução aprovada",
  REJEITADA: "Devolução recusada",
  REEMBOLSADA: "Reembolsada",
};

const PROGRESS_STEPS = ["Pago", "Preparado", "Enviado", "Entregue"];

function progressStage(status: Order["status"]): number {
  switch (status) {
    case "Pedido recebido":
    case "Pagamento confirmado":
      return 0;
    case "Em preparação":
      return 1;
    case "Enviado":
    case "Em trânsito":
      return 2;
    case "Entregue":
      return 3;
    default:
      return -1;
  }
}

/**
 * Cartão de uma encomenda na lista de pedidos.
 *
 * Mostra apenas dados REAIS do pedido (número, data, estado, artigos, total,
 * pagamento e morada). As ações aparecem só quando o sistema as aceita: uma
 * ação principal contextual + menu secundário, em vez de uma fila de botões.
 */
export function OrderCard({
  order,
  cancelling,
  onCancel,
  onReorder,
  onOrderUpdated,
  returnStatus,
  onReturnUpdated,
}: {
  order: Order;
  cancelling: boolean;
  onCancel: () => void;
  /** Devolve true se pelo menos um artigo foi adicionado ao carrinho. */
  onReorder: () => boolean;
  onOrderUpdated?: (order: Order) => void;
  /** Estado da devolução já registada para este pedido (null = nenhuma). */
  returnStatus?: ReturnStatus | null;
  /** Chamado quando o pedido de devolução é aceite pelo servidor. */
  onReturnUpdated?: (item: ReturnRequestItem) => void;
}) {
  const { format } = useCurrency();
  const { notify } = useToast();
  const totalItems = order.items.reduce((n, i) => n + i.qty, 0);
  const cancellable = canCancelOrder(order.status);
  const returnable = canRequestReturn(order);
  const hasReturn = Boolean(returnStatus);
  const detailsHref = `/pedido/${encodeURIComponent(order.id)}`;
  const isAwaitingPayment = order.status === "Aguarda pagamento";
  const isShipped = order.status === "Enviado" || order.status === "Em trânsito";
  const isDelivered = order.status === "Entregue";
  const stage = progressStage(order.status);

  // Fluxo de devolução (inline no cartão): motivo → POST /api/returns/{orderId}.
  const [returnOpen, setReturnOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);

  // Menu de ações secundárias.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (event: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("touchstart", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("touchstart", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Artigos: mostrar 2 e expandir se houver mais.
  const [showAllItems, setShowAllItems] = useState(false);
  const previewItems = showAllItems ? order.items : order.items.slice(0, 2);
  const hiddenItems = order.items.length - previewItems.length;

  // Cancelamento com modal próprio.
  const [cancelOpen, setCancelOpen] = useState(false);

  // Repetição de pagamento (mobile money / link de cartão).
  const [retryingPayment, setRetryingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState("");

  // Feedback depois de recomprar.
  const [reordered, setReordered] = useState(false);

  const handleRetryPayment = async () => {
    if (retryingPayment) return;
    setRetryingPayment(true);
    setPaymentError("");
    try {
      const updated = await retryOrderPayment(order.id, order.address?.phone);
      onOrderUpdated?.(updated);
      notify(
        updated.checkoutUrl
          ? "Link de pagamento atualizado"
          : "Pedido de pagamento reenviado para o telemóvel",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Não foi possível repetir o pagamento.";
      setPaymentError(msg);
      notify(msg, "error");
    } finally {
      setRetryingPayment(false);
    }
  };

  const submitReturn = async () => {
    if (!reason.trim()) {
      setReturnError("Indique o motivo da devolução");
      return;
    }
    setSubmittingReturn(true);
    setReturnError(null);
    try {
      const item = await requestReturn(order.id, reason.trim());
      onReturnUpdated?.(item);
      setReturnOpen(false);
      setReason("");
    } catch (err) {
      setReturnError(err instanceof Error ? err.message : "Não foi possível pedir a devolução");
    } finally {
      setSubmittingReturn(false);
    }
  };

  const handleReorderClick = () => {
    const added = onReorder();
    if (added) setReordered(true);
  };

  const primaryAction = isAwaitingPayment ? (
    order.checkoutUrl ? (
      <Button href={order.checkoutUrl} size="sm">
        Pagar agora
        <ArrowRight className="size-3.5" aria-hidden />
      </Button>
    ) : (
      <Button
        size="sm"
        loading={retryingPayment}
        onClick={() => void handleRetryPayment()}
      >
        <RefreshCw className="size-3.5" aria-hidden />
        Reenviar pagamento
      </Button>
    )
  ) : isDelivered ? (
    <Button size="sm" onClick={handleReorderClick}>
      <RefreshCw className="size-3.5" aria-hidden />
      Comprar novamente
    </Button>
  ) : (
    <Button href={detailsHref} size="sm" variant={isShipped ? "primary" : "outline"}>
      {isShipped ? "Acompanhar" : "Ver detalhes"}
      <ArrowRight className="size-3.5" aria-hidden />
    </Button>
  );

  const showDetailsInMenu =
    isAwaitingPayment || isDelivered || order.status === "Cancelado";

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-100 bg-surface shadow-card transition-shadow hover:shadow-card-hover">
      {/* Cabeçalho: número, data e estado */}
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-sm font-extrabold text-slate-900">{order.id}</span>
            <span className="text-xs text-slate-400">{formatDate(order.date)}</span>
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {totalItems} {totalItems === 1 ? "artigo" : "artigos"}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {returnStatus && (
            <span className={cn("rounded-full px-3 py-1 text-xs font-bold", RETURN_TONE[returnStatus])}>
              {RETURN_LABEL[returnStatus]}
            </span>
          )}
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold",
              STATUS_TONE[order.status] ?? "bg-slate-100 text-slate-600",
            )}
          >
            {order.status}
          </span>
        </div>
      </header>

      {/* Progresso compacto (estados pagos/em curso/entregues) */}
      {stage >= 0 && (
        <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
          <ol className="flex items-center gap-1" aria-label="Progresso do pedido">
            {PROGRESS_STEPS.map((label, idx) => {
              const reached = idx <= stage;
              return (
                <li key={label} className="flex min-w-0 flex-1 items-center gap-1">
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                      reached ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-400",
                    )}
                    aria-hidden
                  >
                    {reached ? <Check className="size-3" /> : idx + 1}
                  </span>
                  <span
                    className={cn(
                      "truncate text-[10px] font-semibold sm:text-[11px]",
                      reached ? "text-slate-700" : "text-slate-400",
                    )}
                  >
                    {label}
                  </span>
                  {idx < PROGRESS_STEPS.length - 1 && (
                    <span
                      className={cn(
                        "mx-0.5 hidden h-0.5 flex-1 rounded sm:block",
                        idx < stage ? "bg-emerald-500" : "bg-slate-200",
                      )}
                      aria-hidden
                    />
                  )}
                </li>
              );
            })}
          </ol>
          {order.trackingCode && (
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
              <Truck className="size-3.5 text-primary-600" aria-hidden />
              <span className="font-semibold text-slate-800">Tracking:</span>
              <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800">
                {order.trackingCode}
              </span>
            </p>
          )}
        </div>
      )}

      {isAwaitingPayment && (
        <div className="border-b border-amber-100 bg-amber-50/60 px-4 py-2.5 text-xs text-amber-900 sm:px-5">
          {order.checkoutUrl
            ? "Conclua o pagamento na página segura da Debito Pay para o pedido avançar."
            : "O pedido de pagamento foi enviado para o seu telemóvel. Confirme para continuar."}
          {paymentError && (
            <span role="alert" className="mt-1 block font-semibold text-red-600">
              {paymentError}
            </span>
          )}
        </div>
      )}

      {/* Artigos (colapsados quando há muitos) */}
      <ul className="divide-y divide-slate-100">
        {previewItems.map((item) => (
          <li key={item.productId + (item.variant ?? "")} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <Link
              href={`/produto/${item.slug}`}
              className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-slate-50 to-slate-100"
            >
              <ProductImage src={item.image} alt={item.name} fill sizes="56px" />
            </Link>
            <div className="min-w-0 flex-1">
              <Link
                href={`/produto/${item.slug}`}
                className="line-clamp-2 text-sm font-medium text-slate-700 transition hover:text-primary-700"
              >
                {item.name}
              </Link>
              <p className="mt-0.5 text-xs text-slate-400">
                {item.qty}× {format(item.price)}
                {item.variant ? ` · ${item.variant}` : ""}
              </p>
            </div>
            <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-800">
              {format(item.price * item.qty)}
            </span>
          </li>
        ))}
      </ul>
      {order.items.length > 2 && (
        <div className="border-t border-slate-100 px-4 py-2 sm:px-5">
          <button
            type="button"
            onClick={() => setShowAllItems((v) => !v)}
            className="text-xs font-semibold text-primary-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
          >
            {showAllItems ? "Mostrar menos" : `+ ${hiddenItems} mais artigo${hiddenItems === 1 ? "" : "s"}`}
          </button>
        </div>
      )}

      {/* Resumo: pagamento, entrega e total */}
      <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3 sm:px-5">
        <dl className="grid gap-2 text-xs sm:grid-cols-2">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Truck className="size-3.5 shrink-0 text-primary-600" aria-hidden />
            <dt className="sr-only">Pagamento</dt>
            <dd>{order.paymentMethod}</dd>
          </div>
          <div className="flex items-center gap-1.5 text-slate-500 sm:justify-end">
            <MapPin className="size-3.5 shrink-0 text-primary-600" aria-hidden />
            <dt className="sr-only">Entrega</dt>
            <dd className="truncate">
              {order.address.city}, {order.address.province}
            </dd>
          </div>
        </dl>

        <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-slate-200/70 pt-2.5">
          <span className="text-sm text-slate-500">Total</span>
          <span className="font-display text-base font-extrabold tabular-nums text-slate-900">
            {format(order.total)}
          </span>
        </div>
      </div>

      {/* Formulário de devolução (inline) */}
      {returnOpen && (
        <div className="border-t border-primary-100 bg-primary-50/40 px-4 py-4 sm:px-5">
          <p className="text-sm font-bold text-slate-900">Pedir devolução do pedido {order.id}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            Diz-nos o que aconteceu — a loja responde com a aprovação ou a recusa, e o reembolso
            (quando aplicável) volta pelo mesmo método de pagamento.
          </p>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ex.: o produto chegou danificado / não é o que encomendei…"
            rows={3}
            maxLength={2000}
            className="mt-2"
          />
          {returnError && <p className="mt-1.5 text-xs font-semibold text-red-600">{returnError}</p>}
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => void submitReturn()} loading={submittingReturn} disabled={!reason.trim()}>
              Enviar pedido
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setReturnOpen(false);
                setReturnError(null);
              }}
              disabled={submittingReturn}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {/* Confirmação de devolução pedida */}
      {hasReturn && !returnOpen && (
        <div className="border-t border-slate-100 px-4 py-3 sm:px-5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <CheckCircle2 className="size-3.5 text-primary-600" aria-hidden />
            Devolução registada — acompanha o estado aqui e no teu email.
          </p>
        </div>
      )}

      {/* Ações: CTA contextual + menu secundário */}
      <footer className="relative flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {primaryAction}
          <Button
            href={whatsappHref(`Olá! Preciso de ajuda com o pedido ${order.id}.`)}
            target="_blank"
            size="sm"
            variant="outline"
            className="border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
          >
            <WhatsAppIcon className="size-3.5" aria-hidden />
            Conversar agora
          </Button>
          {reordered && (
            <Link
              href="/carrinho"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              Adicionado ao carrinho · Ver carrinho
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          )}
        </div>

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={`Mais ações para o pedido ${order.id}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="flex size-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:border-slate-300 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
          >
            <MoreVertical className="size-4" aria-hidden />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute bottom-full right-0 z-30 mb-2 w-60 rounded-xl border border-slate-200 bg-surface p-1.5 shadow-xl"
            >
              {showDetailsInMenu && (
                <Link
                  href={detailsHref}
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-primary-600"
                >
                  <ArrowRight className="size-3.5 text-slate-400" aria-hidden />
                  Ver detalhes
                </Link>
              )}
              {!isDelivered && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    handleReorderClick();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-primary-600"
                >
                  <RefreshCw className="size-3.5 text-slate-400" aria-hidden />
                  Comprar novamente
                </button>
              )}
              {cancellable && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setCancelOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-600"
                >
                  <XCircle className="size-3.5" aria-hidden />
                  Cancelar pedido
                </button>
              )}
              {returnable && !returnStatus && !returnOpen && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setReturnOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-primary-700 transition hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-primary-600"
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  Solicitar devolução
                </button>
              )}
            </div>
          )}
        </div>
      </footer>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancelar pedido"
        size="sm"
      >
        <p className="text-sm leading-relaxed text-slate-600">
          Vais cancelar o pedido <strong className="text-slate-900">{order.id}</strong>. O stock
          será reposto e não será feita qualquer cobrança.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setCancelOpen(false)}>
            Manter pedido
          </Button>
          <Button
            variant="danger"
            size="sm"
            loading={cancelling}
            onClick={() => {
              setCancelOpen(false);
              onCancel();
            }}
          >
            Cancelar pedido
          </Button>
        </div>
      </Modal>
    </article>
  );
}

/** Esqueleto do cartão, durante o carregamento. */
export function OrderCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-100 bg-surface">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
        <div className="space-y-1.5">
          <div className="h-3.5 w-28 animate-pulse rounded bg-slate-200/80" />
          <div className="h-3 w-16 animate-pulse rounded bg-slate-200/80" />
        </div>
        <div className="h-6 w-24 animate-pulse rounded-full bg-slate-200/80" />
      </div>
      <div className="space-y-3 px-5 py-4">
        {[0, 1].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="size-14 animate-pulse rounded-xl bg-slate-200/80" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-4/5 animate-pulse rounded bg-slate-200/80" />
              <div className="h-3 w-24 animate-pulse rounded bg-slate-200/80" />
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-100 px-5 py-3">
        <div className="h-4 w-32 animate-pulse rounded bg-slate-200/80" />
      </div>
    </div>
  );
}
