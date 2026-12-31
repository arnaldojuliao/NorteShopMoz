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
import { useAuth } from "@/context/AuthContext";
import { apiGet, apiPut } from "@/lib/api";
import { useEncryptedStorageState } from "@/lib/encryptedStorage";
import type { Product } from "@/lib/types";

interface FavoritesContextValue {
  ids: string[];
  isFavorite: (productId: string) => boolean;
  toggle: (product: Product) => void;
  /** Remove favoritos na conta/servidor (e localmente). */
  clear: () => void;
  /** Remove apenas a cópia local (sem PUT para o servidor). */
  clearLocalOnly: () => void;
  count: number;
}

const FavoritesContext = createContext<FavoritesContextValue | null>(null);

const FAV_KEY = "nsm:favorites";
const PERSIST_DEBOUNCE_MS = 180;
const keyOf = (list: string[]) => list.join("\u0000");

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  // Usa armazenamento ofuscado/encriptado para favoritos (dados pessoais)
  const [ids, setIds, clearIds, hydrated] = useEncryptedStorageState<string[]>(FAV_KEY, []);

  const idsRef = useRef(ids);
  useEffect(() => {
    idsRef.current = ids;
  }, [ids]);

  const userIdRef = useRef<string | null>(userId);

  // Sessão já sincronizada (GET concluído com sucesso) e último utilizador visto.
  const syncedForRef = useRef<string | null>(null);
  const serverReadyRef = useRef<string | null>(null);
  const bootInFlightRef = useRef<string | null>(null);
  const prevUserRef = useRef<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  // Persistência serializada (nunca dois PUTs em voo; AbortController cancela
  // o pedido se a sessão mudar).
  const lastPersistedKeyRef = useRef<string>("");
  const pendingRef = useRef<string[] | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const cancelPendingPersist = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const flushPersist = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      while (pendingRef.current !== null) {
        const expectedUser = userIdRef.current;
        if (!expectedUser) {
          pendingRef.current = null;
          break;
        }
        const list = pendingRef.current;
        pendingRef.current = null;
        const controller = new AbortController();
        abortRef.current = controller;
        try {
          await apiPut("/api/favorites", { productIds: list }, undefined, controller.signal);
        } catch {
          // Falha de rede/sessão: o próximo boot/sessão re-sincroniza. Não
          // repetir em loop nem enviar dados desatualizados.
          break;
        } finally {
          if (abortRef.current === controller) abortRef.current = null;
        }
        if (userIdRef.current !== expectedUser) break;
      }
    } finally {
      busyRef.current = false;
    }
  }, []);

  const queuePersist = useCallback(
    (list: string[]) => {
      if (!userIdRef.current) return;
      pendingRef.current = list;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void flushPersist();
      }, PERSIST_DEBOUNCE_MS);
    },
    [flushPersist],
  );

  // Logout ou troca direta de conta: invalida pedidos em voo e limpa a cópia
  // local para nunca herdar favoritos da conta anterior.
  useEffect(() => {
    const prev = prevUserRef.current;
    prevUserRef.current = userId;
    userIdRef.current = userId;
    if (userId) {
      // Retry automático quando a API volta a estar disponível.
      const onOnline = () => setRetryKey((k) => k + 1);
      window.addEventListener("online", onOnline);
      return () => window.removeEventListener("online", onOnline);
    }
    if (prev) {
      cancelPendingPersist();
      lastPersistedKeyRef.current = "";
      serverReadyRef.current = null;
      syncedForRef.current = null;
      clearIds();
    }
    return;
  }, [userId, clearIds, cancelPendingPersist]);

  // Arranque da sessão (ou retry online): o servidor é a fonte da verdade. Só
  // depois de GET bem-sucedido se habilita a persistência; se a API falhar,
  // mantém-se o modo local e nunca se sobrescreve o servidor às cegas.
  useEffect(() => {
    if (!hydrated) return;
    if (!userId) {
      syncedForRef.current = null;
      serverReadyRef.current = null;
      bootInFlightRef.current = null;
      return;
    }
    if (serverReadyRef.current === userId) return;
    if (bootInFlightRef.current === userId) return;
    let alive = true;
    const uid = userId;
    bootInFlightRef.current = uid;
    const boot = async () => {
      try {
        const { data } = await apiGet<{ data: string[] }>("/api/favorites", 0, true);
        if (!alive || userIdRef.current !== uid) return;
        const server = Array.isArray(data) ? [...new Set(data)] : [];
        if (server.length > 0) {
          cancelPendingPersist();
          lastPersistedKeyRef.current = keyOf(server);
          setIds(server);
        } else {
          // Servidor ainda sem favoritos: preserva os locais (ex.: favoritos
          // de convidado adicionados antes do primeiro login) e persiste-os.
          lastPersistedKeyRef.current = "";
          setIds((prev) => [...new Set(prev)]);
        }
        syncedForRef.current = uid;
        serverReadyRef.current = uid;
      } catch {
        // API indisponível: mantém favoritos locais e bloqueia PUTs até um
        // próximo GET bem-sucedido (retry quando voltar online).
        syncedForRef.current = null;
        serverReadyRef.current = null;
      } finally {
        if (bootInFlightRef.current === uid) bootInFlightRef.current = null;
      }
    };
    void boot();
    return () => {
      alive = false;
    };
  }, [userId, hydrated, retryKey, setIds, cancelPendingPersist]);

  // Persiste no servidor cada alteração, apenas depois de boot OK e de forma
  // serializada/debounced.
  useEffect(() => {
    if (!hydrated || !userId) return;
    if (serverReadyRef.current !== userId) return;
    const key = keyOf(ids);
    if (key === lastPersistedKeyRef.current) return;
    lastPersistedKeyRef.current = key;
    queuePersist([...ids]);
  }, [ids, userId, hydrated, queuePersist]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const isFavorite = useCallback((productId: string) => ids.includes(productId), [ids]);

  const toggle = useCallback(
    (product: Product) => {
      setIds((prev) =>
        prev.includes(product.id) ? prev.filter((id) => id !== product.id) : [...prev, product.id],
      );
    },
    [setIds],
  );

  const clear = useCallback(() => clearIds(), [clearIds]);

  const clearLocalOnly = useCallback(() => {
    cancelPendingPersist();
    lastPersistedKeyRef.current = keyOf([]);
    clearIds();
  }, [cancelPendingPersist, clearIds]);

  const value = useMemo(
    () => ({ ids, isFavorite, toggle, clear, clearLocalOnly, count: ids.length }),
    [ids, isFavorite, toggle, clear, clearLocalOnly],
  );

  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites() {
  const ctx = useContext(FavoritesContext);
  if (!ctx) throw new Error("useFavorites deve ser usado dentro de <FavoritesProvider>");
  return ctx;
}
