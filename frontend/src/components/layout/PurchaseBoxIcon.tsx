"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  FILL_COMPLETE_DELAY_MS,
  getPurchaseBoxProgress,
  PURCHASE_BOX_EVENT,
  PURCHASE_BOX_STORAGE_KEY,
  SHIPPING_ANIMATION_MS,
  type PurchaseBoxDetail,
} from "@/lib/purchaseBox";
import { cn } from "@/lib/utils";

/**
 * Ícone de encomendas do cabeçalho: caixa com bordas laterais e fundo que
 * enche tipo água a cada compra. Quando chega ao topo, o ícone cresce e faz a
 * animação de envio; depois esvazia para começar o ciclo seguinte.
 */
export function PurchaseBoxIcon({ className }: { className?: string }) {
  const [progress, setProgress] = useState(0);
  const [shipping, setShipping] = useState(false);
  const timers = useRef<number[]>([]);
  const rawId = useId();
  const clipId = `purchase-box-clip-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useEffect(() => {
    let alive = true;

    const clearTimers = () => {
      for (const timer of timers.current) window.clearTimeout(timer);
      timers.current = [];
    };

    const syncProgress = () => {
      if (alive) setProgress(getPurchaseBoxProgress());
    };

    // Leitura após montar (localStorage não existe no servidor) para não
    // provocar diferenças de hidratação.
    queueMicrotask(syncProgress);

    const onPurchase = (event: Event) => {
      const detail = (event as CustomEvent<PurchaseBoxDetail>).detail;
      if (!detail) return;
      clearTimers();
      setShipping(false);
      setProgress(detail.progress);

      if (detail.shipping) {
        // Espera o líquido chegar ao topo antes de crescer e "enviar".
        timers.current.push(
          window.setTimeout(() => {
            setShipping(true);
            timers.current.push(
              window.setTimeout(() => {
                setShipping(false);
                setProgress(getPurchaseBoxProgress());
              }, SHIPPING_ANIMATION_MS),
            );
          }, FILL_COMPLETE_DELAY_MS),
        );
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === PURCHASE_BOX_STORAGE_KEY) syncProgress();
    };

    window.addEventListener(PURCHASE_BOX_EVENT, onPurchase);
    window.addEventListener("storage", onStorage);
    return () => {
      alive = false;
      clearTimers();
      window.removeEventListener(PURCHASE_BOX_EVENT, onPurchase);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  // O líquido ocupa a altura interior da caixa (16 unidades no viewBox);
  // translateY 16 = vazia, 0 = cheia até ao topo.
  const liquidOffset = (1 - progress) * 16;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-testid="purchase-box-icon"
      data-progress={progress.toFixed(2)}
      data-shipping={shipping ? "true" : "false"}
      className={cn(
        "size-6 origin-center overflow-visible",
        shipping && "animate-box-ship",
        className,
      )}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="4.9" y="5" width="14.2" height="14" rx="1.4" />
        </clipPath>
      </defs>

      {/* Água dentro da caixa */}
      <g clipPath={`url(#${clipId})`}>
        <g
          className="transition-transform duration-700 ease-out motion-reduce:transition-none"
          style={{ transform: `translateY(${liquidOffset}px)` }}
        >
          <rect x="3" y="4" width="18" height="16" className="fill-sky-300" />
          <path
            d="M1 4.4 Q3 3 5 4.4 T9 4.4 T13 4.4 T17 4.4 T21 4.4 T25 4.4 V6 H1 Z"
            className="animate-box-wave fill-sky-300 motion-reduce:animate-none"
          />
        </g>
      </g>

      {/* Contorno da caixa — bordas laterais, topo e fundo */}
      <rect
        x="4"
        y="4"
        width="16"
        height="16"
        rx="2.2"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      {/* Dobra da tampa e fita central */}
      <path
        d="M4.8 8.5h14.4M12 4.2V8.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* Linhas de velocidade durante a animação de envio */}
      {shipping && (
        <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path
            d="M1.5 8h2M1 12h2.5M1.5 16h2"
            className="animate-box-speed motion-reduce:animate-none"
          />
          <path
            d="M20.5 8h2M20.5 12h2.5M20.5 16h2"
            className="animate-box-speed [animation-delay:120ms] motion-reduce:animate-none"
          />
        </g>
      )}
    </svg>
  );
}
