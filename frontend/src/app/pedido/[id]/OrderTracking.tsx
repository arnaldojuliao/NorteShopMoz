"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MapPin, PackageSearch, RefreshCw, Truck, XCircle } from "lucide-react";
import { cancelOrder, fetchOrderTrackingResult, retryOrderPayment } from "@/lib/orders";
import { ApiError } from "@/lib/api";
import type { Order } from "@/lib/types";
import { formatDate } from "@/lib/format";
import { isProviderPaymentLink } from "@/lib/payments";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useCurrency } from "@/context/CurrencyContext";
import { StatusTimeline } from "@/components/checkout/StatusTimeline";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";

export function OrderTracking({ id, email }: { id: string; email?: string }) {
  const { format } = useCurrency();
  const { user } = useAuth();
  const { notify } = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [tick, setTick] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");
  // Contagem até abrir sozinho o link do provedor quando fica disponível (null = não).
  const [autoOpenSeconds, setAutoOpenSeconds] = useState<number | null>(null);
  const autoOpenTimer = useRef<number | null>(null);
  const autoOpenTick = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    // O `loading` só arranca como true (primeira carga); nas atualizações
    // manuais mantém-se o pedido anterior visível até chegar o novo.
    void fetchOrderTrackingResult(id, email).then((result) => {
      if (!alive) return;
      if (result.kind === "ok") {
        setOrder(result.order);
        setNotFound(false);
        setLoadError("");
      } else if (result.kind === "not-found") {
        setOrder(null);
        setNotFound(true);
        setLoadError("");
      } else {
        setLoadError(result.message);
        if (!order) setNotFound(false);
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
    // `order` não entra nas deps: só serve para decidir se mantém conteúdo antigo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, email, tick]);

  // Enquanto o pedido espera pagamento, atualiza sozinho para refletir a
  // confirmação do gateway e o link do provedor. Pausa com a página oculta e
  // reduz a frequência após os primeiros minutos para não consumir rede/bateria.
  useEffect(() => {
    if (!order || order.status !== "Aguarda pagamento") return;
    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;
    const schedule = () => {
      const delay = attempts < 12 ? 5_000 : attempts < 30 ? 10_000 : 20_000;
      timer = window.setTimeout(() => {
        if (cancelled) return;
        if (document.visibilityState === "visible") {
          attempts += 1;
          setTick((t) => t + 1);
        }
        schedule();
      }, delay);
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [order]);

  // Cancela a contagem/abertura se a página sair antes dos 3 s.
  useEffect(() => {
    return () => {
      if (autoOpenTimer.current) window.clearTimeout(autoOpenTimer.current);
      if (autoOpenTick.current) window.clearInterval(autoOpenTick.current);
    };
  }, []);

  // Aviso (e abertura) quando o link aparece — mas não na primeira carga, em que
  // ele já vinha no pedido. Quando o gateway disponibiliza o link, o cliente
  // espera 3 s e a página de pagamento abre sozinha. Só links do provedor abrem
  // sozinhos.
  const linkSeen = useRef<boolean | null>(null);
  useEffect(() => {
    if (!order) return;
    const hasLink = Boolean(order.checkoutUrl);
    if (linkSeen.current === null) {
      linkSeen.current = hasLink;
      return;
    }
    if (hasLink && !linkSeen.current) {
      linkSeen.current = true;
      notify("O link de pagamento está disponível — já pode pagar");
      const url = order.checkoutUrl;
      if (isProviderPaymentLink(url)) {
        // queueMicrotask: o projeto evita setState síncrono dentro de efeitos
        // (padrão usado no checkout) — re-render em cascata.
        queueMicrotask(() => setAutoOpenSeconds(3));
        autoOpenTick.current = window.setInterval(
          () => setAutoOpenSeconds((s) => (s == null ? null : Math.max(0, s - 1))),
          1000,
        );
        autoOpenTimer.current = window.setTimeout(() => {
          if (autoOpenTick.current) window.clearInterval(autoOpenTick.current);
          window.location.assign(url!);
        }, 3000);
      }
    }
  }, [order, notify]);

  if (loading) {
    return (
      <div className="container-nsm py-16" aria-busy="true" aria-label="A carregar pedido">
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="h-9 w-56 animate-pulse rounded-xl bg-slate-200/80" />
          <div className="h-44 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      </div>
    );
  }

  if (!order && loadError) {
    return (
      <div className="container-nsm max-w-3xl py-16 text-center">
        <h1 className="font-display text-2xl font-extrabold text-slate-900">
          Não foi possível carregar o pedido
        </h1>
        <p role="alert" className="mx-auto mt-2 max-w-md text-sm text-slate-500">
          {loadError}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button
            type="button"
            onClick={() => {
              setLoading(true);
              setLoadError("");
              setTick((t) => t + 1);
            }}
          >
            <RefreshCw className="size-4" aria-hidden /> Tentar novamente
          </Button>
          <Button href="/" variant="outline">
            Ir para a loja
          </Button>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="container-nsm py-16">
        <h1 className="sr-only">Acompanhar pedido</h1>
        <EmptyState
          icon={PackageSearch}
          title={notFound ? "Pedido não encontrado" : "Pedido indisponível"}
          description="Verifique o link ou o número do pedido. Se comprou como convidado, use o link enviado por email."
          actionLabel="Ir para a loja"
          actionHref="/"
        />
        {loadError && (
          <div className="mt-4 text-center">
            <Button type="button" variant="outline" onClick={() => setTick((t) => t + 1)}>
              Tentar novamente
            </Button>
          </div>
        )}
      </div>
    );
  }

  // Só o dono (ou admin) consegue cancelar, mas isso é validado no servidor:
  // aqui basta esconder a ação de convidados e em estados terminais.
  const canCancel = Boolean(user) && order.status !== "Entregue" && order.status !== "Cancelado";

  const handleCancel = async () => {
    if (cancelling) return;
    if (!window.confirm(`Cancelar o pedido ${order.id}? O stock será reposto.`)) return;
    setCancelling(true);
    try {
      setOrder(await cancelOrder(order.id));
    } catch (err) {
      window.alert(
        err instanceof ApiError ? err.message : "Não foi possível cancelar o pedido.",
      );
    } finally {
      setCancelling(false);
    }
  };

  const handleRetryPayment = async () => {
    if (retrying) return;
    setRetrying(true);
    setRetryError("");
    try {
      const updated = await retryOrderPayment(order.id, order.address?.phone);
      setOrder(updated);
      setTick((t) => t + 1);
      notify(
        isProviderPaymentLink(updated.checkoutUrl)
          ? "Link de pagamento atualizado"
          : "Pedido de pagamento reenviado para o telemóvel",
      );
    } catch (err) {
      setRetryError(
        err instanceof ApiError ? err.message : "Não foi possível repetir o pagamento.",
      );
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="container-nsm max-w-3xl py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">{order.id}</h1>
          <p className="text-sm text-slate-500">
            {formatDate(order.date)} · {order.paymentMethod}
          </p>
        </div>
        <button
          onClick={() => setTick((t) => t + 1)}
          className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:border-primary-400 hover:text-primary-700"
        >
          <RefreshCw className="size-4" /> Atualizar estado
        </button>
      </div>

      {loadError && (
        <p role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Não foi possível atualizar o estado agora: {loadError}
        </p>
      )}

      <div className="mt-6 rounded-2xl border border-slate-100 bg-surface p-5">
        <StatusTimeline current={order.status} />
        {/* Link de pagamento: o que o cliente abre é sempre o do PROVEDOR
            (Debito Pay). Sem link (carteiras móveis), o pedido de pagamento segue
            diretamente para o telemóvel do cliente. */}
        {order.status === "Aguarda pagamento" && (
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
            {order.checkoutUrl ? (
              <Button href={order.checkoutUrl} size="sm">
                {isProviderPaymentLink(order.checkoutUrl)
                  ? "Pagar agora"
                  : "Abrir página de pagamento"}
              </Button>
            ) : (
              <span className="text-xs font-semibold text-amber-700">
                A aguardar confirmação do pagamento — se escolheu carteira móvel, confirme
                o pedido no seu telemóvel.
              </span>
            )}
            {user && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={retrying}
                onClick={() => void handleRetryPayment()}
              >
                <RefreshCw className="size-3.5" aria-hidden />
                {order.checkoutUrl ? "Atualizar link" : "Reenviar pagamento"}
              </Button>
            )}
            {retryError && (
              <span role="alert" className="w-full text-xs font-semibold text-red-600">
                {retryError}
              </span>
            )}
            {autoOpenSeconds != null && (
              <span className="text-xs font-semibold text-primary-700">
                A abrir a página de pagamento em {autoOpenSeconds} s…
              </span>
            )}
            {order.checkoutUrl && (
              <span className="text-xs text-slate-500">
                Conclua o pagamento para o pedido avançar. Dúvidas? Fale com o suporte.
              </span>
            )}
          </div>
        )}
        {order.trackingCode && (
          <p className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
            <Truck className="size-4 text-primary-600" aria-hidden />
            <span className="font-semibold text-slate-800">Código de rastreamento:</span>
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-sm font-bold text-slate-800">
              {order.trackingCode}
            </span>
          </p>
        )}
      </div>

      <div className="mt-6 rounded-2xl border border-slate-100 bg-surface p-5">
        <ul className="space-y-3">
          {order.items.map((i) => (
            <li key={i.productId + (i.variant ?? "")} className="flex items-center justify-between gap-3">
              <p className="line-clamp-1 text-sm text-slate-700">
                <Link href={`/produto/${i.slug}`} className="hover:text-primary-700">
                  {i.qty}× {i.name}
                </Link>
                {i.variant && <span className="text-slate-400"> · {i.variant}</span>}
              </p>
              <span className="shrink-0 text-sm font-semibold text-slate-800 tabular-nums">
                {format(i.price * i.qty)}
              </span>
            </li>
          ))}
        </ul>
        <dl className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500">Subtotal</dt>
            <dd className="font-semibold text-slate-800 tabular-nums">{format(order.subtotal)}</dd>
          </div>
          {order.discount > 0 && (
            <div className="flex justify-between text-emerald-700">
              <dt>Desconto</dt>
              <dd className="font-semibold">-{format(order.discount)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-slate-500">Envio</dt>
            <dd className={order.shipping === 0 ? "font-semibold text-emerald-700" : "font-semibold text-slate-800"}>
              {order.shipping === 0 ? "Grátis" : format(order.shipping)}
            </dd>
          </div>
          <div className="flex justify-between border-t border-slate-100 pt-2">
            <dt className="font-bold text-slate-900">TOTAL</dt>
            <dd className="font-display text-lg font-extrabold text-slate-900 tabular-nums">
              {format(order.total)}
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-6 rounded-2xl border border-slate-100 bg-surface p-5 text-sm">
        <p className="flex items-center gap-2 font-bold text-slate-900">
          <MapPin className="size-4 text-primary-600" /> Entrega para
        </p>
        <p className="mt-2 text-slate-700">
          {order.address.fullName} · {order.address.phone}
        </p>
        <p className="text-slate-600">
          {order.address.address}, {order.address.city} — {order.address.province}
        </p>
        {order.address.notes && <p className="mt-1 text-xs text-slate-400">{order.address.notes}</p>}
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button href="/" variant="outline">
          Continuar a comprar
        </Button>
        <Button href="/configuracoes" variant="secondary">
          Ir para as definições
        </Button>
        {canCancel && (
          <Button variant="outline" loading={cancelling} onClick={() => void handleCancel()}>
            <XCircle className="size-4" /> Cancelar pedido
          </Button>
        )}
      </div>
    </div>
  );
}
