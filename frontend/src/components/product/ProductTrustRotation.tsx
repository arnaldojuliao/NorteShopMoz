"use client";

import { useEffect, useRef, useState } from "react";
import { CreditCard, Lock, RotateCcw, ShieldCheck, Truck } from "lucide-react";

/**
 * Mensagens de confiança apresentadas por baixo da descrição do produto. Cada
 * uma corresponde a uma garantia documentada nas páginas da loja (`/entregas`,
 * `/devolucoes`, `/pagamentos`, `/privacidade`).
 *
 * Implementação leve: animação CSS (sem framer-motion), rotação pausada quando
 * o cartão está fora do viewport/separador oculto e desligada com
 * prefers-reduced-motion.
 */
const TRUST_MESSAGES = [
  { icon: Truck, label: "Entrega em segurança" },
  { icon: ShieldCheck, label: "Garantia de reembolso" },
  { icon: RotateCcw, label: "Devolução em 7 dias" },
  { icon: CreditCard, label: "Pagamento seguro" },
  { icon: Lock, label: "Privacidade protegida" },
] as const;

/** Tempo de permanência de cada mensagem (2,5 s, como pedido). */
const ROTATE_INTERVAL_MS = 2500;

export function ProductTrustRotation({
  intervalMs = ROTATE_INTERVAL_MS,
}: {
  intervalMs?: number;
}) {
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pageHidden, setPageHidden] = useState(false);
  const [inView, setInView] = useState(() => typeof IntersectionObserver === "undefined");
  const [reduceMotion, setReduceMotion] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const paused = hovered || focused || pageHidden;

  useEffect(() => {
    const syncVisibility = () => setPageHidden(document.visibilityState === "hidden");
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduceMotion(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      // Ambientes sem IntersectionObserver (testes/SSR): considera visível.
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(Boolean(entry?.isIntersecting)),
      { rootMargin: "120px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reduceMotion || paused || !inView || TRUST_MESSAGES.length < 2) return;
    const id = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % TRUST_MESSAGES.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, paused, reduceMotion, inView]);

  const message = TRUST_MESSAGES[index] ?? TRUST_MESSAGES[0];
  const Icon = message.icon;

  return (
    <div
      ref={rootRef}
      // Altura fixa de uma linha para o cartão não saltar nas trocas.
      role="note"
      className="relative h-3.5 overflow-hidden text-xs leading-tight text-slate-500 sm:h-4"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      <span className="sr-only">
        Entrega em segurança. Garantia de reembolso. Devolução em 7 dias.
        Pagamento seguro. Privacidade protegida.
      </span>
      <div aria-hidden="true" className="absolute inset-0">
        <div
          key={message.label}
          className="animate-fade-in absolute inset-0 flex items-center gap-1"
        >
          <Icon className="size-2.5 shrink-0 text-primary-600 sm:size-3" aria-hidden />
          <span className="min-w-0 truncate font-medium text-slate-600">{message.label}</span>
        </div>
      </div>
    </div>
  );
}
