"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { CartItem, Product } from "@/lib/types";
import { apiGet, apiPut } from "@/lib/api";
import { getGuestId } from "@/lib/orders";
import { useEncryptedStorageState } from "@/lib/encryptedStorage";
import { useAuth } from "@/context/AuthContext";

interface CartContextValue {
  items: CartItem[];
  count: number;
  subtotal: number;
  addItem: (product: Product, qty?: number, variant?: string) => void;
  removeItem: (productId: string, variant?: string) => void;
  updateQty: (productId: string, qty: number, variant?: string) => void;
  clear: () => void;
  /** Limpa apenas a cópia local (sem PUT para o servidor). */
  clearLocalOnly: () => void;
  bump: number; // dispara a animação do carrinho
}

const CartContext = createContext<CartContextValue | null>(null);

const CART_KEY = "nsm:cart";

/** Espera antes de enviar cada alteração ao servidor (evita spam de PUT). */
const SYNC_DEBOUNCE_MS = 600;

/** Converte os itens locais no payload do PUT /api/cart (o servidor recalcula o resto). */
function toServerPayload(items: CartItem[]) {
  return items.map((i) => ({
    productId: i.productId,
    qty: i.qty,
    variant: i.variant ?? null,
  }));
}

/**
 * Deduplica itens por produto+variante somando as quantidades. O carrinho do
 * servidor pode conter linhas repetidas (cartinhos antigos criados antes do
 * dedupe do cliente); sem isto, o checkout renderizava duas filhos com a MESMA
 * React key (`productId + variant`) — o warning "two children with the same
 * key" e o risco de duplicação visual.
 */
function dedupeCart(items: CartItem[]): CartItem[] {
  const merged = new Map<string, CartItem>();
  for (const item of items) {
    const key = `${item.productId}|${item.variant ?? ""}`;
    const existing = merged.get(key);
    if (existing) {
      merged.set(key, { ...existing, qty: existing.qty + item.qty });
    } else {
      merged.set(key, item);
    }
  }
  return [...merged.values()];
}

export function CartProvider({ children }: { children: ReactNode }) {
  // `user` identifica a sessão — quando muda (login/logout), os efeitos abaixo
  // re-executam para buscar/sincronizar o carrinho certo (token vs X-Guest-Id).
  const { user } = useAuth();
  const sessionId = user?.id ?? "guest";
  // Identidade de convidado (UUID persistente) — carrinho no servidor sem conta.
  const [guestId] = useState(() => getGuestId());
  // Usa armazenamento encriptado para o carrinho (dados sensíveis: preços, itens)
  const [items, setItems, clearItems, hydrated] = useEncryptedStorageState<CartItem[]>(CART_KEY, []);
  const [bump, setBump] = useState(0);
  const [bootRetry, setBootRetry] = useState(0);
  // Evita que uma limpeza explicitamente local dispare PUT vazio ao servidor.
  const suppressNextSync = useRef(false);

  // Itens atuais acessíveis fora do render (efeitos de sincronização).
  const itemsRef = useRef<CartItem[]>(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Evita reenviar ao servidor itens que acabaram de vir dele.
  const skipSync = useRef(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bloqueia o sync até o carrinho do servidor ser carregado no arranque (senão
  // um carrinho local vazio sobrescreveria o do servidor antes do GET terminar).
  const booted = useRef(false);
  // Sessão cujo carrinho do servidor já foi carregado. O sync só corre depois
  // de o GET da sessão ATUAL terminar — sem isto, ao entrar na conta o carrinho
  // de convidado era enviado para a conta antes de se ler o carrinho dela.
  const bootedSession = useRef<string | null>(null);
  // Sessão anterior: distingue login (guest→conta: fundir carrinhos) de logout
  // (conta→guest: limpar o carrinho local, que é do utilizador que saiu).
  const previousSession = useRef(sessionId);
  const skipGuestLoad = useRef(false);

  const addItem = useCallback(
    (product: Product, qty = 1, variant?: string) => {
      setItems((prev) => {
        const existing = prev.find(
          (i) => i.productId === product.id && (i.variant ?? "") === (variant ?? ""),
        );
        if (existing) {
          const maxStock = Math.max(0, product.stock);
          const nextQty = Math.min(existing.qty + qty, maxStock);
          if (nextQty <= 0) {
            return prev.filter((i) => i !== existing);
          }
          return prev.map((i) =>
            i === existing ? { ...i, qty: nextQty } : i,
          );
        }
        // Produto esgotado nunca entra no carrinho com qty 0.
        if (product.stock <= 0) return prev;
        return [
          ...prev,
          {
            productId: product.id,
            slug: product.slug,
            name: product.name,
            image: product.images[0],
            price: product.price,
            oldPrice: product.oldPrice,
            qty: Math.max(1, Math.min(qty, product.stock)),
            variant,
            freeShipping: product.freeShipping,
            stock: product.stock,
          },
        ];
      });
      setBump((b) => b + 1);
    },
    [setItems],
  );

  const removeItem = useCallback(
    (productId: string, variant?: string) => {
      setItems((prev) =>
        prev.filter((i) => !(i.productId === productId && (i.variant ?? "") === (variant ?? ""))),
      );
    },
    [setItems],
  );

  const updateQty = useCallback(
    (productId: string, qty: number, variant?: string) => {
      setItems((prev) =>
        prev
          .map((i) => {
            if (i.productId !== productId || (i.variant ?? "") !== (variant ?? "")) {
              return i;
            }
            // Nunca acima do stock conhecido do produto: o servidor volta a
            // validar no checkout, mas o carrinho não pode prometer unidades
            // que já não existem.
            const max = i.stock != null && i.stock > 0 ? i.stock : qty;
            return { ...i, qty: Math.max(1, Math.min(qty, max)) };
          })
          .filter((i) => i.qty > 0),
      );
    },
    [setItems],
  );

  const clear = useCallback(() => {
    clearItems();
    setBump((b) => b + 1);
  }, [clearItems]);

  const clearLocalOnly = useCallback(() => {
    if (syncTimer.current) {
      clearTimeout(syncTimer.current);
      syncTimer.current = null;
    }
    suppressNextSync.current = true;
    clearItems();
    setBump((b) => b + 1);
  }, [clearItems]);

  /**
   * Headers de identidade do carrinho: com sessão ativa o backend identifica o
   * utilizador pelo cookie HttpOnly (prioridade sobre X-Guest-Id); sem sessão,
   * usa o UUID de convidado do dispositivo.
   */
  const cartHeaders = useCallback((): Record<string, string> | null => {
    // Com sessão o backend identifica o utilizador pelo cookie HttpOnly; enviar
    // X-Guest-Id ao mesmo tempo misturava os dois carrinhos no servidor.
    if (user) return {};
    if (guestId) return { "X-Guest-Id": guestId };
    return {};
  }, [guestId, user]);

  /**
   * Envia o carrinho atual ao servidor. O servidor recalcula preços do catálogo
   * e devolve os itens — os preços/nomes locais são atualizados com a resposta
   * (merge por produto/variante: a qty local que mudou durante o voo é preservada,
   * itens adicionados entretanto não são sobrescritos).
   */
  const syncToServer = useCallback(() => {
    const headers = cartHeaders();
    if (!headers) return;
    apiPut<{ data: CartItem[] }>("/api/cart", toServerPayload(itemsRef.current), headers)
      .then(({ data }) => {
        if (!data || data.length === 0) return;
        // Merge de preços/nomes do catálogo. Se algo mudar, o efeito de sync volta
        // a correr e envia (idempotente — o servidor devolve o mesmo e para aí).
        setItems((prev) => {
          // Só atualiza itens que ainda existem localmente (não reintroduz removidos).
          const serverMap = new Map(data.map((s) => [s.productId + "|" + (s.variant ?? ""), s]));
          let changed = false;
          const next = prev.map((i) => {
            const fresh = serverMap.get(i.productId + "|" + (i.variant ?? ""));
            if (!fresh || (fresh.price === i.price && fresh.name === i.name && fresh.slug === i.slug)) {
              return i;
            }
            changed = true;
            return { ...i, price: fresh.price, oldPrice: fresh.oldPrice, name: fresh.name, slug: fresh.slug, image: fresh.image };
          });
          return changed ? next : prev;
        });
      })
      .catch(() => {
        // Offline/indisponível — o carrinho local continua; será sincronizado depois.
      });
  }, [cartHeaders, setItems]);

  // Envia alterações do carrinho ao servidor (debounced), depois do arranque.
  useEffect(() => {
    if (!cartHeaders() || !booted.current || bootedSession.current !== sessionId || !hydrated) return;
    if (suppressNextSync.current) {
      suppressNextSync.current = false;
      return;
    }
    if (skipSync.current) {
      skipSync.current = false;
      return;
    }
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(syncToServer, SYNC_DEBOUNCE_MS);
    return () => {
      if (syncTimer.current) clearTimeout(syncTimer.current);
    };
  }, [items, cartHeaders, syncToServer, sessionId, hydrated]);

  // Retry do boot quando a rede volta (se o GET inicial falhou, o sync fica
  // bloqueado para nunca sobrescrever o carrinho do servidor com dados locais).
  useEffect(() => {
    const onOnline = () => setBootRetry((k) => k + 1);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  // Login/arranque com sessão ou convidado: busca o carrinho do servidor (fonte
  // da verdade com preços atuais do catálogo). Se o servidor estiver vazio mas
  // houver carrinho local, envia-o para lá.
  useEffect(() => {
    const headers = cartHeaders();
    if (!headers) return;
    const wasGuest = previousSession.current === "guest";
    const isGuest = sessionId === "guest";
    previousSession.current = sessionId;

    // Logout: o carrinho local pertence à conta que saiu. Limpa-o e não o
    // reidrata a partir do carrinho de convidado do servidor.
    if (!wasGuest && isGuest) {
      clearItems();
      skipGuestLoad.current = true;
      booted.current = true;
      bootedSession.current = sessionId;
      return;
    }
    if (isGuest && skipGuestLoad.current) {
      skipGuestLoad.current = false;
      bootedSession.current = sessionId;
      return;
    }

    let alive = true;
    // Nova sessão (login/arranque/convidado): recomeça a fase de boot para o
    // carrinho do servidor ser carregado antes de qualquer sync (não misturar).
    booted.current = false;
    bootedSession.current = null;
    (async () => {
      let loaded = false;
      try {
        const { data } = await apiGet<{ data: CartItem[] }>("/api/cart", 0, true, headers);
        if (!alive) return;
        loaded = true;
        if (data && data.length > 0) {
          if (wasGuest && !isGuest && itemsRef.current.length > 0) {
            // Login com carrinho de convidado: funde-o com o da conta em vez
            // de o descartar. O sync seguinte grava a lista combinada.
            setItems(dedupeCart([...data, ...itemsRef.current]));
          } else {
            skipSync.current = true;
            setItems(dedupeCart(data));
          }
        } else if (itemsRef.current.length > 0) {
          // Servidor vazio mas carrinho local com itens → envia para o servidor.
          syncToServer();
        }
      } catch {
        // Offline — mantém o carrinho local e NÃO habilita o sync destrutivo.
        loaded = false;
      } finally {
        if (alive) {
          if (loaded) {
            booted.current = true;
            bootedSession.current = sessionId;
          } else {
            booted.current = false;
            bootedSession.current = null;
          }
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [cartHeaders, clearItems, setItems, syncToServer, sessionId, bootRetry]);

  const { count, subtotal } = useMemo(() => {
    return {
      count: items.reduce((acc, i) => acc + i.qty, 0),
      subtotal: items.reduce((acc, i) => acc + i.qty * i.price, 0),
    };
  }, [items]);

  const value = useMemo(
    () => ({ items, count, subtotal, addItem, removeItem, updateQty, clear, clearLocalOnly, bump }),
    [items, count, subtotal, addItem, removeItem, updateQty, clear, clearLocalOnly, bump],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart deve ser usado dentro de <CartProvider>");
  return ctx;
}