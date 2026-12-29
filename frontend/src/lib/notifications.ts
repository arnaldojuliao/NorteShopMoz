"use client";

import { useCallback, useSyncExternalStore } from "react";
import { showLocalNotification } from "@/lib/push";

export interface AppNotification {
  id: string;
  title: string;
  message?: string;
  createdAt: number;
  read?: boolean;
}

const EVENT_NAME = "nsm:notifications";
const MAX_NOTIFICATIONS = 50;
const EMPTY: AppNotification[] = [];

/**
 * Última leitura guardada. `useSyncExternalStore` exige que o snapshot seja
 * referencialmente estável enquanto o armazenamento não muda — sem isto,
 * `readNotifications` devolveria um array novo em cada render e o React
 * entraria em ciclo.
 */
let cache: { key: string; raw: string; list: AppNotification[] } | null = null;

/** Chave por utilizador; convidados usam a chave global. */
export function notificationsKey(userId?: string | null): string {
  return userId ? `nsm:notifications:${userId}` : "nsm:notifications";
}

function parseNotifications(raw: string | null): AppNotification[] {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY;
    return parsed.filter(
      (n): n is AppNotification =>
        typeof n === "object" &&
        n !== null &&
        typeof (n as AppNotification).id === "string" &&
        typeof (n as AppNotification).title === "string" &&
        typeof (n as AppNotification).createdAt === "number",
    );
  } catch {
    return EMPTY;
  }
}

export function readNotifications(userId?: string | null): AppNotification[] {
  if (typeof window === "undefined") return EMPTY;
  const key = notificationsKey(userId);
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return EMPTY;
  }
  if (cache && cache.key === key && cache.raw === (raw ?? "")) return cache.list;
  const list = parseNotifications(raw);
  cache = { key, raw: raw ?? "", list };
  return list;
}

function writeNotifications(userId: string | null | undefined, list: AppNotification[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(notificationsKey(userId), JSON.stringify(list));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENT_NAME));
}

/**
 * Acrescenta uma notificação (idempotente pelo id). Devolve true se foi
 * realmente adicionada; notificações repetidas não voltam a acender a bolinha.
 */
export function pushNotification(
  userId: string | null | undefined,
  notification: Omit<AppNotification, "createdAt" | "read"> & { createdAt?: number },
): boolean {
  if (typeof window === "undefined") return false;
  const current = readNotifications(userId);
  if (current.some((n) => n.id === notification.id)) return false;
  const next: AppNotification[] = [
    {
      ...notification,
      createdAt: notification.createdAt ?? Date.now(),
      read: false,
    },
    ...current,
  ].slice(0, MAX_NOTIFICATIONS);
  writeNotifications(userId, next);
  // Notificação do sistema (telemóvel/desktop) quando a app está em segundo
  // plano; em primeiro plano basta a bolinha no cabeçalho. O backend envia
  // também por Web Push quando a app está fechada.
  const orderId = /^order-(?:created|status):([^:]+)/.exec(notification.id)?.[1];
  void showLocalNotification({
    title: notification.title,
    body: notification.message,
    url: orderId ? `/pedido/${orderId}` : "/",
    tag: notification.id,
  });
  return true;
}

export function markNotificationsRead(userId?: string | null): void {
  const current = readNotifications(userId);
  if (!current.some((n) => !n.read)) return;
  writeNotifications(
    userId,
    current.map((n) => ({ ...n, read: true })),
  );
}

/** Remove todas as notificações do utilizador. */
export function clearNotifications(userId?: string | null): void {
  if (typeof window === "undefined") return;
  if (readNotifications(userId).length === 0) return;
  writeNotifications(userId, []);
}

export function unreadNotificationsCount(userId?: string | null): number {
  return readNotifications(userId).filter((n) => !n.read).length;
}

export function subscribe(userId: string | null | undefined, onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const key = notificationsKey(userId);
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === key) onStoreChange();
  };
  window.addEventListener(EVENT_NAME, onStoreChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT_NAME, onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Devolve true quando existe pelo menos uma notificação por ler. */
export function useHasUnreadNotifications(userId?: string | null): boolean {
  const subscribeForUser = useCallback(
    (onStoreChange: () => void) => subscribe(userId, onStoreChange),
    [userId],
  );
  const getSnapshot = useCallback(() => unreadNotificationsCount(userId) > 0, [userId]);
  return useSyncExternalStore(subscribeForUser, getSnapshot, () => false);
}

/** Lista reativa das notificações do utilizador (mais recentes primeiro). */
export function useNotifications(userId?: string | null): AppNotification[] {
  const subscribeForUser = useCallback(
    (onStoreChange: () => void) => subscribe(userId, onStoreChange),
    [userId],
  );
  const getSnapshot = useCallback(() => readNotifications(userId), [userId]);
  return useSyncExternalStore(subscribeForUser, getSnapshot, () => EMPTY);
}
