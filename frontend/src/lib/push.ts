"use client";

import { apiGet, apiPost } from "@/lib/api";

/**
 * Web Push — notificações do sistema no telemóvel/computador, mesmo com a
 * aplicação fechada.
 *
 * O browser gera uma subscrição (endpoint + chaves P-256) que é registada no
 * backend (`POST /api/push/subscriptions`). Quando há novidades de um pedido,
 * o backend envia um push encriptado que o Service Worker (`/sw.js`) mostra
 * como notificação do sistema.
 */

interface PushConfig {
  enabled: boolean;
  publicKey: string;
}

export type PushSubscribeResult =
  | "subscribed"
  | "denied"
  | "default"
  | "disabled"
  | "unsupported"
  | "error";

const SW_PATH = "/sw.js";

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function notificationPermission(): NotificationPermission | "unsupported" {
  if (!isPushSupported()) return "unsupported";
  return Notification.permission;
}

async function getPushConfig(): Promise<PushConfig> {
  try {
    const json = await apiGet<{ data: PushConfig }>("/api/push/public-key", 0, true);
    return json.data ?? { enabled: false, publicKey: "" };
  } catch {
    return { enabled: false, publicKey: "" };
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

function bufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array<ArrayBuffer>): boolean {
  if (!a) return false;
  const bytes = new Uint8Array(a);
  if (bytes.length !== b.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] !== b[i]) return false;
  }
  return true;
}

async function ensureServiceWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(SW_PATH);
  await navigator.serviceWorker.ready;
  return registration;
}

async function sendSubscriptionToServer(subscription: PushSubscription): Promise<void> {
  const p256dh = bufferToBase64Url(subscription.getKey("p256dh"));
  const auth = bufferToBase64Url(subscription.getKey("auth"));
  await apiPost("/api/push/subscriptions", {
    endpoint: subscription.endpoint,
    keys: { p256dh, auth },
  });
}

/**
 * Ativa as notificações push neste dispositivo. Pede permissão ao utilizador
 * (tem de ser chamado a partir de um clique/toque) e regista a subscrição no
 * backend para a sessão atual.
 */
export async function subscribeToPush(): Promise<PushSubscribeResult> {
  if (!isPushSupported()) return "unsupported";
  const config = await getPushConfig();
  if (!config.enabled || !config.publicKey) return "disabled";

  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") {
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return permission === "denied" ? "denied" : "default";
    } catch {
      return "error";
    }
  }

  try {
    const registration = await ensureServiceWorker();
    const applicationServerKey = urlBase64ToUint8Array(config.publicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }
    await sendSubscriptionToServer(subscription);
    return "subscribed";
  } catch {
    return "error";
  }
}

/**
 * Regista/atualiza no backend a subscrição já existente — não pede permissão.
 * Chamado quando o utilizador muda de conta ou regressa com permissão dada.
 */
export async function syncPushSubscription(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== "granted") return false;
  const config = await getPushConfig();
  if (!config.enabled || !config.publicKey) return false;
  try {
    const registration = await ensureServiceWorker();
    const applicationServerKey = urlBase64ToUint8Array(config.publicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }
    await sendSubscriptionToServer(subscription);
    return true;
  } catch {
    return false;
  }
}

/** Desativa as notificações push neste dispositivo (remove também no backend). */
export async function unsubscribeFromPush(notifyServer = true): Promise<boolean> {
  if (!isPushSupported()) return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration(SW_PATH);
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return true;
    if (notifyServer) {
      try {
        await apiPost("/api/push/unsubscribe", { endpoint: subscription.endpoint });
      } catch {
        /* sem sessão/API em baixo: remove localmente na mesma */
      }
    }
    await subscription.unsubscribe();
    return true;
  } catch {
    return false;
  }
}

/** Estado atual: suportado, configurado no servidor e com subscrição ativa. */
export async function getPushStatus(): Promise<{
  supported: boolean;
  serverEnabled: boolean;
  permission: NotificationPermission | "unsupported";
  subscribed: boolean;
}> {
  if (!isPushSupported()) {
    return { supported: false, serverEnabled: false, permission: "unsupported", subscribed: false };
  }
  const config = await getPushConfig();
  let subscribed = false;
  try {
    const registration = await navigator.serviceWorker.getRegistration(SW_PATH);
    const subscription = await registration?.pushManager.getSubscription();
    subscribed = Boolean(subscription);
  } catch {
    subscribed = false;
  }
  return {
    supported: true,
    serverEnabled: config.enabled && Boolean(config.publicKey),
    permission: Notification.permission,
    subscribed,
  };
}

/**
 * Mostra uma notificação do sistema localmente (eventos detetados com a app
 * aberta). Só quando a app está em segundo plano e a permissão já foi dada —
 * em primeiro plano a campainha no cabeçalho já avisa.
 */
export async function showLocalNotification(payload: {
  title: string;
  body?: string;
  url?: string;
  tag?: string;
}): Promise<void> {
  if (
    !isPushSupported() ||
    Notification.permission !== "granted" ||
    (typeof document !== "undefined" && document.visibilityState === "visible")
  ) {
    return;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const options: NotificationOptions & { renotify?: boolean } = {
      body: payload.body ?? "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: payload.url ?? "/" },
    };
    if (payload.tag) {
      options.tag = payload.tag;
      options.renotify = true;
    }
    await registration.showNotification(payload.title, options);
  } catch {
    /* notificações indisponíveis — ignora */
  }
}
