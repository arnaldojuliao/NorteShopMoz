"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, BellOff, BellRing, BrushCleaning, ChevronLeft, Settings2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { cn } from "@/lib/utils";
import { getPushStatus, subscribeToPush } from "@/lib/push";
import {
  clearNotifications,
  markNotificationsRead,
  useHasUnreadNotifications,
  useNotifications,
  type AppNotification,
} from "@/lib/notifications";

function formatWhen(createdAt: number): string {
  const diffMs = Math.max(0, Date.now() - createdAt);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "Agora mesmo";
  if (minutes < 60) return `Há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `Há ${days} ${days === 1 ? "dia" : "dias"}`;
  return new Intl.DateTimeFormat("pt-MZ", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(createdAt));
}

function NotificationItem({ notification }: { notification: AppNotification }) {
  return (
    <li
      className={cn(
        "flex gap-3 px-4 py-3 transition",
        !notification.read && "bg-brand/5",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "mt-1.5 size-2 shrink-0 rounded-full",
          notification.read ? "bg-slate-300" : "bg-brand",
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900">{notification.title}</p>
        {notification.message && (
          <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600">
            {notification.message}
          </p>
        )}
        <p className="mt-1 text-[11px] font-medium text-slate-400">
          {formatWhen(notification.createdAt)}
        </p>
      </div>
    </li>
  );
}

/**
 * Sino de notificações. Ao clicar abre um ecrã inteiro (por cima do
 * cabeçalho, via portal para o `body`) com:
 *  - seta de voltar à esquerda (fecha);
 *  - ícone de limpeza à direita (`BrushCleaning` — limpa todas as notificações);
 *  - lista das notificações do utilizador atual.
 *
 * Ao abrir, marca as notificações como lidas (a bolinha vermelha apaga-se).
 * Fecha com a seta de voltar ou com Escape.
 */
export function NotificationMenu({ transparent = false }: { transparent?: boolean }) {
  const { user } = useAuth();
  const { notify } = useToast();
  const userId = user?.id ?? null;
  const hasUnread = useHasUnreadNotifications(userId);
  const notifications = useNotifications(userId);
  const [open, setOpen] = useState(false);
  const [canActivatePush, setCanActivatePush] = useState(false);
  const [activatingPush, setActivatingPush] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    backRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const openPanel = () => {
    markNotificationsRead(userId);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void getPushStatus().then((status) => {
      if (!alive) return;
      setCanActivatePush(
        status.supported &&
          status.serverEnabled &&
          status.permission !== "denied" &&
          !(status.subscribed && status.permission === "granted"),
      );
    });
    return () => {
      alive = false;
    };
  }, [open]);

  const activatePush = async () => {
    if (activatingPush) return;
    setActivatingPush(true);
    const result = await subscribeToPush();
    setActivatingPush(false);
    if (result === "subscribed") {
      setCanActivatePush(false);
      notify("Notificações do telemóvel ativadas");
    } else if (result === "denied") {
      setCanActivatePush(false);
      notify("Permissão de notificações recusada pelo navegador.", "error");
    } else if (result === "error") {
      notify("Não foi possível ativar as notificações neste dispositivo.", "error");
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openPanel}
        aria-label={hasUnread ? "Notificações (por ler)" : "Notificações"}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Notificações"
        className={cn(
          "relative flex size-10 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-95",
          transparent && "drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]",
        )}
      >
        <Bell className="size-6" />
        {hasUnread && (
          <span
            aria-hidden="true"
            data-testid="notifications-dot"
            className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-danger ring-2 ring-white"
          />
        )}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="fixed inset-0 z-[100] flex flex-col bg-slate-50 text-left text-slate-900"
          >
            <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-slate-200 bg-white px-3 py-2.5">
              <div className="flex justify-start">
                <button
                  ref={backRef}
                  type="button"
                  onClick={close}
                  aria-label="Voltar"
                  title="Voltar"
                  className="flex size-10 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 active:scale-95"
                >
                  <ChevronLeft className="size-6" strokeWidth={2.5} aria-hidden />
                </button>
              </div>

              <h2 id={titleId} className="text-base font-bold text-slate-900">
                Notificações
              </h2>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => clearNotifications(userId)}
                  disabled={notifications.length === 0}
                  aria-label="Limpar notificações"
                  title="Limpar notificações"
                  className="flex size-10 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
                >
                  <BrushCleaning className="size-5" aria-hidden />
                </button>
              </div>
            </div>

            {canActivatePush && (
              <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 bg-brand/5 px-4 py-3">
                <BellRing className="size-5 shrink-0 text-brand" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900">Ativar notificações</p>
                  <p className="text-xs text-slate-500">
                    Receba avisos no telemóvel mesmo com a app fechada.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void activatePush()}
                  disabled={activatingPush}
                  className="shrink-0 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white transition hover:bg-brand-strong active:scale-95 disabled:opacity-60"
                >
                  {activatingPush ? "A ativar…" : "Ativar"}
                </button>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto">
              {notifications.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                  <BellOff className="size-10 text-slate-300" aria-hidden />
                  <p className="text-sm font-semibold text-slate-700">Sem notificações</p>
                  <p className="text-xs text-slate-500">
                    As atualizações dos seus pedidos vão aparecer aqui.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-200 bg-white">
                  {notifications.map((notification) => (
                    <NotificationItem key={notification.id} notification={notification} />
                  ))}
                </ul>
              )}
            </div>

            <Link
              href="/configuracoes#notificacoes"
              onClick={() => setOpen(false)}
              className="flex shrink-0 items-center justify-center gap-2 border-t border-slate-200 bg-white px-4 py-3 text-xs font-semibold text-header-strong transition hover:bg-slate-50"
            >
              <Settings2 className="size-4" aria-hidden />
              Preferências de notificações
            </Link>
          </div>,
          document.body,
        )}
    </>
  );
}
