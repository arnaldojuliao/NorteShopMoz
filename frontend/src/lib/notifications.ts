"use client";

import { useCallback, useSyncExternalStore } from "react";

export interface AppNotification {
  id: string;
  title: string;
  message?: string;
  createdAt: number;
  read?: boolean;
}

const EVENT_NAME = "nsm:notifications";
const MAX_NOTIFICATIONS = 50;

/** Chave por utilizador; convidados usam a chave global. */
export function notificationsKey(userId?: string | null): string {
  return userId ? `nsm:notifications:${userId}` : "nsm:notifications";
}

export function readNotifications(userId?: string | null): AppNotification[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(notificationsKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (n): n is AppNotification =>
        typeof n === "object" &&
        n !== null &&
        typeof (n as AppNotification).id === "string" &&
        typeof (n as AppNotification).title === "string" &&
        typeof (n as AppNotification).createdAt === "number",
    );
  } catch {
    return [];
  }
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

export function unreadNotificationsCount(userId?: string | null): number {
  return readNotifications(userId).filter((n) => !n.read).length;
}

function subscribe(userId: string | null | undefined, onStoreChange: () => void): () => void {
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
