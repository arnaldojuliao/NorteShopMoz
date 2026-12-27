"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ProductImage } from "@/components/product/ProductImage";
import { cn } from "@/lib/utils";
import type { Product } from "@/lib/types";

const AUTO_SLIDE_MS = 6000;
/** Duração aproximada do deslize suave programático (para normalizar clones). */
const SMOOTH_SETTLE_MS = 520;

interface SlideItem {
  product: Product;
  clone: boolean;
  key: string;
  realIndex: number;
}

/**
 * Carrossel de destaques da homepage — apenas mobile (`md:hidden`).
 *
 * Substitui no telemóvel a faixa rotativa de vantagens. É uma faixa de imagens
 * em largura total, encostada às laterais e a subir até ao topo (por trás do
 * cabeçalho transparente da homepage). Cada slide ocupa a largura toda e tem
 * 200px de altura. Avança sozinho a cada 6 segundos com deslize suave; pausa
 * enquanto o utilizador toca/arrasta e permite navegação pelos pontinhos.
 *
 * Loop infinito sem salto visível: existe um clone do último slide antes do
 * primeiro e um clone do primeiro depois do último. Ao chegar a um clone, o
 * carrossel salta instantaneamente para o slide real equivalente (mesma
 * imagem), por isso não se vê o «voltar para trás».
 */
export function MobileFeaturedCarousel({ products }: { products: Product[] }) {
  const slides = products.slice(0, 5);
  const count = slides.length;
  // Os clones só entram depois da hidratação: no HTML inicial/SSR o primeiro
  // slide é logo o primeiro destaque real (sem flash do último slide).
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const trackRef = useRef<HTMLDivElement>(null);
  const virtualIndexRef = useRef(0);
  const pausedRef = useRef(false);
  const programmaticRef = useRef(false);
  const settleTimerRef = useRef<number | undefined>(undefined);
  const smoothTimerRef = useRef<number | undefined>(undefined);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const items: SlideItem[] =
    count < 2 || !mounted
      ? slides.map((product, i) => ({
          product,
          clone: false,
          key: product.id,
          realIndex: i,
        }))
      : [
          {
            product: slides[count - 1],
            clone: true,
            key: `clone-prev-${slides[count - 1].id}`,
            realIndex: count - 1,
          },
          ...slides.map((product, i) => ({
            product,
            clone: false,
            key: product.id,
            realIndex: i,
          })),
          {
            product: slides[0],
            clone: true,
            key: `clone-next-${slides[0].id}`,
            realIndex: 0,
          },
        ];

  const realOfVirtual = useCallback(
    (virtualIndex: number) => {
      if (count < 2) return 0;
      if (!mounted) return Math.max(0, Math.min(count - 1, virtualIndex));
      return ((virtualIndex - 1) % count + count) % count;
    },
    [count, mounted],
  );

  const offsetOf = useCallback((slide: HTMLElement, track: HTMLElement) => {
    return (
      track.scrollLeft +
      slide.getBoundingClientRect().left -
      track.getBoundingClientRect().left
    );
  }, []);

  /** Salta sem animação do clone para o slide real equivalente. */
  const normalizeBoundary = useCallback(() => {
    if (count < 2 || !mounted) return;
    const track = trackRef.current;
    if (!track) return;
    const current = virtualIndexRef.current;
    let target: number | null = null;
    if (current === 0) target = count; // clone do último → último real
    else if (current === count + 1) target = 1; // clone do primeiro → primeiro real
    if (target == null) return;
    const slide = track.children[target] as HTMLElement | undefined;
    if (!slide) return;
    virtualIndexRef.current = target;
    setIndex(realOfVirtual(target));
    const left = Math.max(0, offsetOf(slide, track));
    if (typeof track.scrollTo === "function") {
      track.scrollTo({ left, behavior: "instant" });
    } else {
      track.scrollLeft = left;
    }
  }, [count, mounted, offsetOf, realOfVirtual]);

  const scrollToVirtual = useCallback(
    (virtualIndex: number, behavior: ScrollBehavior = "smooth") => {
      const track = trackRef.current;
      const slide = track?.children[virtualIndex] as HTMLElement | undefined;
      if (!track || !slide) return;
      const left = Math.max(0, offsetOf(slide, track));
      virtualIndexRef.current = virtualIndex;
      setIndex(realOfVirtual(virtualIndex));
      if (behavior === "smooth") {
        programmaticRef.current = true;
        window.clearTimeout(smoothTimerRef.current);
        smoothTimerRef.current = window.setTimeout(() => {
          programmaticRef.current = false;
          if (!pausedRef.current) normalizeBoundary();
        }, SMOOTH_SETTLE_MS);
      }
      if (typeof track.scrollTo === "function") {
        track.scrollTo({ left, behavior });
      } else {
        track.scrollLeft = left;
      }
    },
    [normalizeBoundary, offsetOf, realOfVirtual],
  );

  // Posição inicial: começa no primeiro slide real (índice 1 quando há clones).
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const virtualIndex = mounted && count > 1 ? 1 : 0;
    virtualIndexRef.current = virtualIndex;
    const slide = track.children[virtualIndex] as HTMLElement | undefined;
    if (!slide) return;
    const left = Math.max(0, offsetOf(slide, track));
    if (left > 0) {
      if (typeof track.scrollTo === "function") {
        track.scrollTo({ left, behavior: "instant" });
      } else {
        track.scrollLeft = left;
      }
    }
  }, [count, mounted, offsetOf]);

  // Mantém o slide atual alinhado quando o ecrã roda ou muda de largura.
  useEffect(() => {
    const onResize = () => {
      const track = trackRef.current;
      const slide = track?.children[virtualIndexRef.current] as HTMLElement | undefined;
      if (!track || !slide) return;
      const left = Math.max(0, offsetOf(slide, track));
      if (typeof track.scrollTo === "function") {
        track.scrollTo({ left, behavior: "instant" });
      } else {
        track.scrollLeft = left;
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [offsetOf]);

  useEffect(
    () => () => {
      window.clearTimeout(settleTimerRef.current);
      window.clearTimeout(smoothTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (count < 2 || paused || !mounted) return;
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const id = window.setInterval(() => {
      if (document.hidden || pausedRef.current) return;
      const current = virtualIndexRef.current;
      let next: number;
      if (current === 0) next = 1;
      else if (current === count + 1) next = 2;
      else next = current + 1;
      scrollToVirtual(next, "smooth");
    }, AUTO_SLIDE_MS);
    return () => window.clearInterval(id);
  }, [count, mounted, paused, scrollToVirtual]);

  const handleScroll = () => {
    if (programmaticRef.current) return;
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    let nearest = 0;
    let best = Number.POSITIVE_INFINITY;
    Array.from(track.children).forEach((child, i) => {
      const left = child.getBoundingClientRect().left - rect.left;
      const distance = Math.abs(left);
      if (distance < best) {
        best = distance;
        nearest = i;
      }
    });
    if (best < 48 && nearest !== virtualIndexRef.current) {
      virtualIndexRef.current = nearest;
      setIndex(realOfVirtual(nearest));
    }
    window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      if (!pausedRef.current) normalizeBoundary();
    }, 140);
  };

  const pauseOnTouch = () => {
    pausedRef.current = true;
    programmaticRef.current = false;
    window.clearTimeout(smoothTimerRef.current);
    setPaused(true);
  };

  const resumeAfterTouch = () => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    setPaused(false);
    window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      if (!pausedRef.current) normalizeBoundary();
    }, 180);
  };

  if (count === 0) return null;

  return (
    <section
      aria-label="Destaques"
      className="-mt-[61px] w-full pt-0 md:hidden"
    >
      <div
        ref={trackRef}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
        onScroll={handleScroll}
        onPointerDown={pauseOnTouch}
        onPointerUp={resumeAfterTouch}
        onPointerCancel={resumeAfterTouch}
        onPointerLeave={resumeAfterTouch}
        onTouchStart={pauseOnTouch}
        onTouchEnd={resumeAfterTouch}
        onTouchCancel={resumeAfterTouch}
      >
        {items.map((item, i) => {
          const product = item.product;
          return (
            <article
              key={item.key}
              aria-hidden={item.clone || undefined}
              aria-roledescription={item.clone ? undefined : "slide"}
              aria-label={item.clone ? undefined : `${item.realIndex + 1} de ${count}: ${product.name}`}
              className="relative h-[200px] w-full shrink-0 snap-start overflow-hidden bg-slate-900"
            >
              <ProductImage
                src={product.images[0]}
                alt={item.clone ? "" : product.name}
                fill
                sizes="(max-width: 768px) 100vw, 400px"
                priority={i === (mounted && count > 1 ? 1 : 0)}
                label={product.name}
                imgClassName="object-cover"
              />
              {/* Gradiente discreto no topo para manter o cabeçalho legível. */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/45 to-transparent" />
              {!item.clone && (
                <Link
                  href={`/produto/${product.slug}`}
                  aria-label={product.name}
                  className="absolute inset-0"
                />
              )}
            </article>
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-center px-4">
        {count > 1 && (
          <div className="flex items-center gap-1.5" aria-label="Diapositivos de destaque">
            {slides.map((product, i) => (
              <button
                key={product.id}
                type="button"
                onClick={() => scrollToVirtual(i + 1)}
                aria-label={`Ir para destaque ${i + 1}`}
                aria-current={i === index ? "true" : undefined}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-200",
                  i === index ? "w-4 bg-primary-600" : "w-1.5 bg-slate-300",
                )}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
