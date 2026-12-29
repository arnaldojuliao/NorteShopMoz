"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CreditCard, Lock, RotateCcw, ShieldCheck, Truck } from "lucide-react";

/**
 * Mensagens de confiança apresentadas por baixo da descrição do produto. Cada
 * uma corresponde a uma garantia documentada nas páginas da loja (`/entregas`,
 * `/devolucoes`, `/pagamentos`, `/privacidade`).
 *
 * Sem emojis: os ícones são Lucide e seguem a identidade visual existente.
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
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (reduceMotion || TRUST_MESSAGES.length < 2) return;
    const id = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % TRUST_MESSAGES.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, reduceMotion]);

  const message = TRUST_MESSAGES[index] ?? TRUST_MESSAGES[0];
  const Icon = message.icon;

  return (
    // Altura fixa de uma linha para o cartão não saltar nas trocas.
    <div role="note" className="relative h-3.5 overflow-hidden text-[11px] leading-tight text-slate-500 sm:h-4 sm:text-xs">
      <span className="sr-only">
        Entrega em segurança. Garantia de reembolso. Devolução em 7 dias.
        Pagamento seguro. Privacidade protegida.
      </span>
      <div aria-hidden="true" className="absolute inset-0">
        <AnimatePresence initial={false}>
          <motion.div
            key={message.label}
            initial={reduceMotion ? false : { y: "100%", opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { y: "-100%", opacity: 0 }}
            transition={{
              duration: reduceMotion ? 0 : 0.35,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="absolute inset-0 flex items-center gap-1"
          >
            <Icon className="size-2.5 shrink-0 text-primary-600 sm:size-3" aria-hidden />
            <span className="min-w-0 truncate font-medium text-slate-600">{message.label}</span>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
