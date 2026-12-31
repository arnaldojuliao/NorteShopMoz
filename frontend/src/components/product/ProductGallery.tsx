"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Expand, X } from "lucide-react";
import { ProductImage } from "@/components/product/ProductImage";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useDialog } from "@/lib/useDialog";

/**
 * Galeria do produto: imagem principal com setas, contador, pontos, swipe
 * (telemóvel), navegação por teclado e ampliação em modal.
 *
 * No telemóvel é full-bleed e usa uma proporção 4:3 para o título, preço e CTA
 * ficarem mais perto do primeiro ecrã; no desktop fica sticky.
 */
export function ProductGallery({ product }: { product: Product }) {
  const [active, setActive] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const zoomRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);
  const images = useMemo(() => product.images.filter(Boolean), [product.images]);
  const total = images.length || 1;
  const safeActive = Math.min(active, total - 1);

  const goTo = (index: number) => setActive(((index % total) + total) % total);
  const next = () => goTo(safeActive + 1);
  const prev = () => goTo(safeActive - 1);

  // Pré-carrega as imagens vizinhas para as setas/swipe não mostrarem vazio.
  useEffect(() => {
    if (images.length < 2) return;
    const neighbours = [images[(safeActive + 1) % images.length], images[(safeActive - 1 + images.length) % images.length]];
    for (const src of neighbours) {
      if (!src || typeof window === "undefined") continue;
      const img = new window.Image();
      img.src = src;
    }
  }, [images, safeActive]);

  // Modal de ampliação: trap/restauro/Escape/scroll ficam a cargo do useDialog.
  useDialog(zoomOpen, zoomRef, { onClose: () => setZoomOpen(false) });

  // Setas esquerda/direita mudam de imagem durante a ampliação.
  useEffect(() => {
    if (!zoomOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setActive((i) => (i + 1) % total);
      if (e.key === "ArrowLeft") setActive((i) => (i - 1 + total) % total);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [zoomOpen, total]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (images.length < 2) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      next();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      prev();
    } else if (e.key === "Home") {
      e.preventDefault();
      goTo(0);
    } else if (e.key === "End") {
      e.preventDefault();
      goTo(total - 1);
    }
  };

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartX.current;
    touchStartX.current = null;
    if (start == null || images.length < 2) return;
    const dx = (e.changedTouches[0]?.clientX ?? start) - start;
    if (Math.abs(dx) >= 40) {
      if (dx < 0) next();
      else prev();
    }
  };

  return (
    <div className="max-sm:-mx-3 lg:sticky lg:top-28">
      <div
        className="relative overflow-hidden rounded-2xl border border-slate-100 bg-slate-50 outline-none max-sm:rounded-none max-sm:border-0 focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
        role="region"
        aria-roledescription="carrossel"
        aria-label={`Galeria de imagens de ${product.name}`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <button
          type="button"
          onClick={() => setZoomOpen(true)}
          className="group relative block aspect-[4/3] w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-primary-600 sm:aspect-square"
          aria-label={`Ampliar imagem ${safeActive + 1} de ${total}`}
        >
          <ProductImage
            src={images[safeActive]}
            alt={`${product.name} — imagem ${safeActive + 1} de ${total}`}
            fill
            priority
            sizes="(max-width: 1024px) 100vw, 45vw"
            label={product.name}
            imgClassName="object-contain transition duration-300 group-hover:scale-[1.02]"
          />
          <span className="pointer-events-none absolute bottom-3 left-3 flex size-9 items-center justify-center rounded-full bg-surface/90 text-slate-700 opacity-90 shadow-card transition group-hover:opacity-100 group-focus-visible:ring-2 group-focus-visible:ring-primary-600">
            <Expand className="size-4" aria-hidden />
          </span>
        </button>

        {images.length > 1 && (
          <>
            {/* No telemóvel as setas saem: o swipe, os pontos e o contador
                chegam e o ecrã fica mais limpo. O teclado continua a navegar
                pela região (setas/Home/End). */}
            <button
              type="button"
              onClick={prev}
              className="absolute left-3 top-1/2 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-slate-700 shadow-card transition hover:text-primary-700 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 sm:flex"
              aria-label="Imagem anterior"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={next}
              className="absolute right-3 top-1/2 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-slate-700 shadow-card transition hover:text-primary-700 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 sm:flex"
              aria-label="Próxima imagem"
            >
              <ChevronRight className="size-5" />
            </button>
            <span className="absolute bottom-3 right-3 rounded-full bg-navy-950/70 px-2.5 py-1 text-xs font-semibold text-white">
              {safeActive + 1} / {images.length}
            </span>
            <div
              className="absolute bottom-1 left-1/2 flex -translate-x-1/2 items-center gap-0.5"
              role="group"
              aria-label="Escolher imagem"
            >
              {images.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => goTo(i)}
                  aria-label={`Ir para a imagem ${i + 1}`}
                  aria-current={i === safeActive ? "true" : undefined}
                  className="group flex size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-white"
                >
                  <span
                    className={cn(
                      "block h-2 rounded-full transition-all",
                      i === safeActive
                        ? "w-5 bg-white shadow-sm"
                        : "w-2 bg-white/80 group-hover:bg-white",
                    )}
                  />
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {zoomOpen && (
        <div
          ref={zoomRef}
          tabIndex={-1}
          className="fixed inset-0 z-[100] flex flex-col bg-navy-950/95 outline-none"
          role="dialog"
          aria-modal="true"
          aria-label={`${product.name} — imagem ampliada ${safeActive + 1} de ${total}`}
          onClick={() => setZoomOpen(false)}
        >
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
            <span className="text-sm font-semibold">
              {product.name} {images.length > 1 ? `· ${safeActive + 1} / ${images.length}` : ""}
            </span>
            <button
              type="button"
              autoFocus
              onClick={() => setZoomOpen(false)}
              className="flex size-11 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              aria-label="Fechar ampliação"
            >
              <X className="size-5" />
            </button>
          </div>
          <div
            className="relative mx-auto flex min-h-0 w-full max-w-5xl flex-1 items-center justify-center px-4 pb-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative h-full w-full">
              <ProductImage
                src={images[safeActive]}
                alt={`${product.name} — imagem ampliada ${safeActive + 1} de ${total}`}
                fill
                priority
                sizes="100vw"
                label={product.name}
                imgClassName="object-contain"
              />
            </div>
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={prev}
                  className="absolute left-3 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label="Imagem anterior"
                >
                  <ChevronLeft className="size-6" />
                </button>
                <button
                  type="button"
                  onClick={next}
                  className="absolute right-3 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label="Próxima imagem"
                >
                  <ChevronRight className="size-6" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
