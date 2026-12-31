"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { LogoMark } from "@/components/ui/Logo";

/** Evento beforeinstallprompt (Chromium/Android) — não faz parte do TS DOM. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const STORAGE_KEY = "nsm:install-prompt-dismissed";

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    // iOS Safari antigo
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Já instalado como app ou o utilizador dispensou antes.
    if (isStandalone() || localStorage.getItem(STORAGE_KEY)) return;

    // Regista o service worker (em dev também, para o prompt nativo funcionar).
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      localStorage.setItem(STORAGE_KEY, "1");
      setVisible(false);
    };

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // Só mostra a notificação quando a instalação direta está disponível
  // (prompt nativo do navegador), logo que o site abre.
  useEffect(() => {
    if (!deferred || visible) return;
    // A dispensa é autoritativa: sem este check, o efeito re-agenda o banner
    // 1,2 s depois de o utilizador fechar (voltava sempre, em loop).
    if (localStorage.getItem(STORAGE_KEY)) return;
    const t = window.setTimeout(() => setVisible(true), 1200);
    return () => window.clearTimeout(t);
  }, [deferred, visible]);

  const dismiss = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, "1");
    // Limpa também o prompt pendente: com `deferred` não nulo, o efeito de
    // exibição volta a agendar o banner e ele reaparece em loop.
    setDeferred(null);
    setVisible(false);
  }, []);

  const install = useCallback(async () => {
    if (!deferred) return;
    // Abre o prompt nativo de instalação — instala diretamente no dispositivo.
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome === "accepted") localStorage.setItem(STORAGE_KEY, "1");
    setDeferred(null);
    setVisible(false);
  }, [deferred]);

  if (!visible) return null;

  return (
    <div
      /* Não é um dialog: nada fica bloqueado e o foco não é capturado. Um
         `role="dialog"` fazia os leitores de ecrã entrarem em modo modal. */
      role="region"
      aria-label="Instalar o app NorteShopMoz"
      className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[70] mx-auto max-w-sm sm:inset-x-auto sm:right-6 sm:bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-6"
    >
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-surface shadow-card-hover">
        <div className="flex items-start gap-3 p-4 pb-3">
          <LogoMark className="mt-0.5 size-11 shrink-0 rounded-xl text-sm" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900">Instalar o app NorteShopMoz</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              Acesso rápido, ícone no ecrã inicial e compras mais rápidas.
            </p>
          </div>
          <button
            onClick={dismiss}
            aria-label="Dispensar notificação de instalação"
            className="-mr-1 -mt-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="px-4 pb-4">
          <button
            onClick={install}
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-brand px-3 py-2.5 text-sm font-semibold text-white shadow-sm shadow-brand/25 transition hover:bg-brand-strong active:scale-[0.98]"
          >
            <Download className="size-4" aria-hidden /> Instalar app
          </button>
        </div>
      </div>
    </div>
  );
}
