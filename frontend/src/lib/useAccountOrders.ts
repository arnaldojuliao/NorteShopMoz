"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { useAuth } from "@/context/AuthContext";
import { useLocalStorageState } from "@/lib/hooks";
import {
  cancelOrder,
  fetchMyOrdersStrict,
  fetchOrderStatus,
  getOrdersKey,
  ORDERS_KEY,
} from "@/lib/orders";
import type { Order } from "@/lib/types";
import { pushNotification } from "@/lib/notifications";

export type OrdersPhase = "loading" | "ready" | "error";

/**
 * Pedidos da conta — a mesma lógica da página de configurações, extraída para
 * poder ser reutilizada por qualquer ecrã de conta sem a duplicar:
 *
 *  1. pedidos locais (histórico de dispositivos anteriores) + pedidos do servidor, unidos por id;
 *  2. o estado REAL de cada pedido no backend (lookup público por id), para o
 *     cartão não mostrar um estado desatualizado do que ficou guardado;
 *  3. cancelamento (o servidor valida a propriedade, repõe o stock e envia email).
 *
 * Distingue «não tenho pedidos» de «não consegui carregar»: `phase === "error"`
 * só acontece quando a listagem do servidor falha por algo que não seja 401
 * (sessão terminada → tratado como ausência, o local ainda é mostrado).
 */
export function useAccountOrders() {
  const { user, initializing, sessionExpired } = useAuth();
  const { notify } = useToast();

  const ordersKey = user ? getOrdersKey(user.id) : ORDERS_KEY;
  const [localOrders] = useLocalStorageState<Order[]>(ordersKey, []);
  const [orders, setOrders] = useState<Order[]>([]);
  const ordersRef = useRef<Order[]>([]);
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);
  const [live, setLive] = useState<Record<string, Order>>({});
  const [phase, setPhase] = useState<OrdersPhase>("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  /** true = a mostrar pedidos guardados localmente porque o servidor falhou. */
  const [syncWarning, setSyncWarning] = useState(false);

  // Lista de pedidos (servidor + locais).
  useEffect(() => {
    // A sessão ainda está a ser verificada: não é «sem pedidos», é «à espera».
    if (initializing) return;

    let alive = true;

    const load = async () => {
      // Sem sessão não existem pedidos no servidor: um GET /api/orders anónimo
      // responde sempre 401 (pedido desperdiçado + ruído na consola).
      if (!user?.id) {
        setOrders(localOrders);
        setPhase("ready");
        setSyncWarning(false);
        return;
      }

      try {
        const server = await fetchMyOrdersStrict();
        if (!alive) return;
        const byId = new Map(server.map((o) => [o.id, o]));
        for (const o of localOrders) if (!byId.has(o.id)) byId.set(o.id, o);
        setOrders([...byId.values()]);
        setPhase("ready");
        setSyncWarning(false);
      } catch (err) {
        if (!alive) return;
        const status = err instanceof ApiError ? err.status : 0;
        if (status === 401) {
          // Sessão terminada: cai para os pedidos locais, não é uma avaria.
          setOrders(localOrders);
          setPhase("ready");
          setSyncWarning(localOrders.length > 0);
        } else if (localOrders.length > 0 || ordersRef.current.length > 0) {
          // Já existem pedidos em cache/local: não esconder a lista com um
          // ecrã de erro total — mostrar os dados guardados + aviso discreto.
          setOrders((prev) => (prev.length > 0 ? prev : localOrders));
          setPhase("ready");
          setSyncWarning(true);
        } else {
          setOrders([]);
          setPhase("error");
          setSyncWarning(false);
        }
      }
    };

    void load();
    return () => {
      alive = false;
    };
  }, [localOrders, user?.id, initializing, sessionExpired, reloadKey]);

  // Estado real de cada pedido (lookup público por id), com concorrência
  // limitada: com muitos pedidos, disparar 200 GETs ao mesmo tempo podia
  // congestionar a ligação e parecer que a página falhou.
  useEffect(() => {
    // Sem pedidos não há nada para consultar (e não se limpa `live` com um
    // `setState` síncrono dentro do efeito: entradas órfãs nunca são lidas).
    if (orders.length === 0) return;
    let alive = true;
    const queue = [...orders];
    const results: (Order | null)[] = [];
    const worker = async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        if (!next) break;
        results.push(await fetchOrderStatus(next.id));
      }
    };
    Promise.all(
      Array.from({ length: Math.min(6, orders.length) }, () => worker()),
    ).then(() => {
      if (!alive) return;
      const merged: Record<string, Order> = {};
      const previousById = new Map(orders.map((o) => [o.id, o.status]));
      for (const order of results) {
        if (!order) continue;
        merged[order.id] = order;
        const previous = previousById.get(order.id);
        if (previous && previous !== order.status) {
          pushNotification(user?.id ?? null, {
            id: `order-status:${order.id}:${order.status}`,
            title: "Atualização do pedido",
            message: `O pedido ${order.id} está agora: ${order.status}.`,
          });
        }
      }
      setLive(merged);
    });
    return () => {
      alive = false;
    };
  }, [orders, user?.id]);

  /** Estado a mostrar: o real (backend) quando disponível, senão o guardado. */
  const statusOf = useCallback((o: Order) => live[o.id]?.status ?? o.status, [live]);

  /** Valor a mostrar (o servidor recalcula os totais) — o local é o fallback. */
  const orderOf = useCallback((o: Order) => live[o.id] ?? o, [live]);

  /** Recarrega a lista — o estado «a carregar» é marcado aqui (evento), não no efeito. */
  const reload = useCallback(() => {
    setPhase("loading");
    setReloadKey((k) => k + 1);
  }, []);

  /** Aplica uma versão atualizada de um pedido (ex.: retry de pagamento). */
  const applyOrder = useCallback((updated: Order) => {
    setLive((prev) => ({ ...prev, [updated.id]: updated }));
    setOrders((prev) =>
      prev.map((x) => (x.id === updated.id ? { ...x, status: updated.status } : x)),
    );
  }, []);

  /** Cancela um pedido — o servidor valida a propriedade e repõe o stock. */
  const cancel = useCallback(
    async (o: Order) => {
      if (cancellingId) return;
      setCancellingId(o.id);
      try {
        const updated = await cancelOrder(o.id);
        setLive((prev) => ({ ...prev, [updated.id]: updated }));
        setOrders((prev) =>
          prev.map((x) => (x.id === updated.id ? { ...x, status: updated.status } : x)),
        );
        notify("Pedido cancelado.");
      } catch (err) {
        notify(
          err instanceof ApiError ? err.message : "Não foi possível cancelar o pedido.",
          "error",
        );
      } finally {
        setCancellingId(null);
      }
    },
    [cancellingId, notify],
  );

  return {
    orders,
    phase,
    reloadKey,
    reload,
    statusOf,
    orderOf,
    applyOrder,
    cancel,
    cancellingId,
    syncWarning,
    isAuthenticated: Boolean(user),
  };
}