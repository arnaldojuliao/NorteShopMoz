"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { ArrowRight, Pause, Play, TrendingUp } from "lucide-react";
import { ProductImage } from "@/components/product/ProductImage";
import { useCurrency } from "@/context/CurrencyContext";
import { discountPct } from "@/lib/format";
import { isTrendingProduct } from "@/lib/productLabel";
import { cn } from "@/lib/utils";
import type { Product } from "@/lib/types";

const AUTO_SLIDE_MS = 6000;
/** Número máximo de banners no carrossel. */
const MAX_SLIDES = 3;
/** Fotos verticais de produto à direita de cada banner. */
const PRODUCTS_PER_SLIDE = 2;
/** Duração aproximada do deslize suave programático (para normalizar clones). */
const SMOOTH_SETTLE_MS = 520;

/** Quantas miniaturas de produto compõem o fundo fotográfico do banner. */
const BACKGROUND_TILES = 8;

interface PromoBanner {
  id: string;
  products: Product[];
}

interface SlideItem {
  banner: PromoBanner;
  clone: boolean;
  key: string;
  realIndex: number;
}

interface PromoCopy {
  title: ReactNode;
  /** Versão em texto simples do título, para aria-label. */
  label: string;
  subtitle: string;
  trendIcon?: boolean;
}

function promoCopy(index: number, maxDiscount: number): PromoCopy {
  if (index === 0) {
    if (maxDiscount > 0) {
      return {
        title: (
          <>
            Até <span className="text-amber-300">{maxDiscount}%</span> de desconto
          </>
        ),
        label: `Até ${maxDiscount}% de desconto`,
        subtitle: "Em produtos selecionados",
      };
    }
    return {
      title: "Descontos especiais",
      label: "Descontos especiais",
      subtitle: "Em produtos selecionados",
    };
  }
  if (index === 1) {
    return {
      title: "Tendências em alta",
      label: "Tendências em alta",
      subtitle: "O que todos estão a comprar",
      trendIcon: true,
    };
  }
  return {
    title: "Ofertas imperdíveis",
    label: "Ofertas imperdíveis",
    subtitle: "Stock limitado. Aproveita já",
  };
}

/**
 * Agrupa os produtos em banners temáticos (2 fotos cada):
 * 1. Descontos — os dois maiores descontos percentuais;
 * 2. Tendências — produtos marcados como tendência e depois os restantes;
 * 3. Ofertas — os produtos que sobrarem.
 */
function buildBanners(products: Product[]): PromoBanner[] {
  const pctOf = (product: Product) =>
    product.oldPrice && product.oldPrice > product.price
      ? discountPct(product.oldPrice, product.price)
      : 0;

  const pool = [...products];
  const banners: PromoBanner[] = [];

  function pickWithFill(preferred: Product[]): Product[] {
    const picks = preferred.slice(0, PRODUCTS_PER_SLIDE);
    for (const product of pool) {
      if (picks.length >= PRODUCTS_PER_SLIDE) break;
      if (!picks.includes(product)) picks.push(product);
    }
    for (const product of picks) {
      const idx = pool.indexOf(product);
      if (idx >= 0) pool.splice(idx, 1);
    }
    return picks;
  }

  function pushBanner(picks: Product[]) {
    if (picks.length === 0) return;
    banners.push({ id: picks.map((p) => p.id).join("-"), products: picks });
  }

  // 1. Descontos: maiores percentagens primeiro.
  if (pool.length > 0) {
    const byDiscount = [...pool]
      .filter((product) => pctOf(product) > 0)
      .sort((a, b) => pctOf(b) - pctOf(a));
    pushBanner(pickWithFill(byDiscount));
  }

  // 2. Tendências.
  if (pool.length > 0 && banners.length < MAX_SLIDES) {
    pushBanner(pickWithFill(pool.filter((product) => isTrendingProduct(product))));
  }

  // 3. Ofertas: restantes.
  if (pool.length > 0 && banners.length < MAX_SLIDES) {
    pushBanner(pickWithFill([]));
  }

  return banners;
}

/**
 * Carrossel de destaques da homepage — apenas mobile (`md:hidden`).
 *
 * Cada slide é um banner promocional (não mostra nomes nem preços grandes):
 * fundo em mosaico de fotos de produtos (sem cores lisas), texto grande à
 * esquerda com informação de desconto, tendências ou ofertas e, à direita,
 * duas fotos verticais de produto com borda branca de 3px e preço em etiqueta
 * pequena. Máximo de 3 banners (2 produtos cada). Avança sozinho a cada 6
 * segundos com deslize suave; pausa enquanto o utilizador toca/arrasta e
 * permite navegação pelos pontinhos, sobrepostos na base.
 *
 * Loop infinito sem salto visível: existe um clone do último slide antes do
 * primeiro e um clone do primeiro depois do último. Ao chegar a um clone, o
 * carrossel salta instantaneamente para o slide real equivalente, por isso não
 * se vê o «voltar para trás».
 */
export function MobileFeaturedCarousel({ products }: { products: Product[] }) {
  const { format } = useCurrency();

  const slides = buildBanners(products);
  const count = slides.length;
  // Fotos de produtos para o fundo (mosaico fotográfico em vez de cores lisas).
  const backgroundPhotos = Array.from(
    new Set(products.flatMap((product) => product.images ?? []).filter(Boolean)),
  );

  const maxDiscount = (slides[0]?.products ?? []).reduce((max, product) => {
    const pct =
      product.oldPrice && product.oldPrice > product.price
        ? discountPct(product.oldPrice, product.price)
        : 0;
    return Math.max(max, pct);
  }, 0);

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
  /** Pausa explícita do utilizador (WCAG 2.2.2), separada do toque. */
  const [userPaused, setUserPaused] = useState(false);

  const items: SlideItem[] =
    count < 2 || !mounted
      ? slides.map((banner, i) => ({
          banner,
          clone: false,
          key: banner.id,
          realIndex: i,
        }))
      : [
          {
            banner: slides[count - 1],
            clone: true,
            key: `clone-prev-${slides[count - 1].id}`,
            realIndex: count - 1,
          },
          ...slides.map((banner, i) => ({
            banner,
            clone: false,
            key: banner.id,
            realIndex: i,
          })),
          {
            banner: slides[0],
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
    if (count < 2 || paused || userPaused || !mounted) return;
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
  }, [count, mounted, paused, userPaused, scrollToVirtual]);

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
      className="relative -mt-[61px] w-full pt-0 md:hidden"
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
          const banner = item.banner;
          const copy = promoCopy(item.realIndex % 3, maxDiscount);
          const backgroundTiles =
            backgroundPhotos.length > 0
              ? Array.from(
                  { length: BACKGROUND_TILES },
                  (_, k) => backgroundPhotos[(k + item.realIndex * 3) % backgroundPhotos.length],
                )
              : [];
          return (
            <article
              key={item.key}
              aria-hidden={item.clone || undefined}
              aria-roledescription={item.clone ? undefined : "slide"}
              aria-label={item.clone ? undefined : `${item.realIndex + 1} de ${count}: ${copy.label}`}
              className="relative h-[260px] w-full shrink-0 snap-start overflow-hidden bg-black"
            >
              {/* Fundo fotográfico: mosaico de fotos de produtos, escurecido
                  para manter o texto e as fotos da direita legíveis. */}
              {backgroundTiles.length > 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 grid grid-cols-4 grid-rows-2"
                >
                  {backgroundTiles.map((src, k) => (
                    <div
                      key={`${item.key}-bg-${k}`}
                      className="bg-cover bg-center"
                      style={{ backgroundImage: `url("${src}")` }}
                    />
                  ))}
                </div>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-black/60"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/90 via-black/60 to-black/25"
              />

              <div className="relative z-10 flex h-full items-center gap-2.5 pb-11 pl-4 pr-3 pt-14">
                {/* Texto promocional grande, sem nomes nem preços grandes. */}
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <p className="font-display text-[24px] font-extrabold leading-[1.05] tracking-tight text-white drop-shadow-sm min-[380px]:text-[27px]">
                    {copy.title}
                  </p>
                  <p className="text-[13px] font-medium leading-snug text-white/85">
                    {copy.subtitle}
                  </p>
                  {item.clone ? (
                    <span className="mt-0.5 inline-flex min-h-11 w-fit items-center gap-1 rounded-full bg-white px-4 text-xs font-extrabold text-navy-950 shadow-sm">
                      {copy.trendIcon ? (
                        <TrendingUp className="size-3.5" aria-hidden />
                      ) : null}
                      Ver ofertas
                      <ArrowRight className="size-3.5" aria-hidden />
                    </span>
                  ) : (
                    <Link
                      href="/explore"
                      className="mt-0.5 inline-flex min-h-11 w-fit items-center gap-1 rounded-full bg-white px-4 text-xs font-extrabold text-navy-950 shadow-sm transition active:scale-95"
                    >
                      {copy.trendIcon ? (
                        <TrendingUp className="size-3.5" aria-hidden />
                      ) : null}
                      Ver ofertas
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  )}
                </div>

                {/* Duas fotos verticais de produto, cada uma com preço pequeno. */}
                <div className="flex shrink-0 items-center gap-1.5">
                  {banner.products.map((product) => {
                    const cardClass =
                      "relative block h-[108px] w-[74px] shrink-0 overflow-hidden rounded-xl border-[3px] border-solid border-white bg-white/10 shadow-lg min-[380px]:h-[118px] min-[380px]:w-[82px]";
                    const inner = (
                      <>
                        <ProductImage
                          src={product.images[0]}
                          alt={item.clone ? "" : product.name}
                          fill
                          sizes="(max-width: 768px) 68px, 80px"
                          priority={i === (mounted && count > 1 ? 1 : 0)}
                          label=""
                          imgClassName="object-cover"
                        />
                        <span className="absolute inset-x-1 bottom-1 truncate rounded-md bg-white/95 px-1 py-1 text-center text-xs font-extrabold leading-none text-navy-950 shadow-sm tabular-nums">
                          {format(product.price)}
                        </span>
                      </>
                    );
                    return item.clone ? (
                      <div key={product.id} className={cardClass}>
                        {inner}
                      </div>
                    ) : (
                      <Link
                        key={product.id}
                        href={`/produto/${product.slug}`}
                        aria-label={`${product.name}: ${format(product.price)}`}
                        className={cn(cardClass, "transition active:scale-[0.97]")}
                      >
                        {inner}
                      </Link>
                    );
                  })}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {count > 1 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
          {/* Gradiente na base para os pontinhos manterem contraste. */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/55 to-transparent"
          />
          <div
            className="relative flex items-center justify-center"
            aria-label="Diapositivos de destaque"
          >
            {slides.map((banner, i) => (
              <button
                key={banner.id}
                type="button"
                onClick={() => scrollToVirtual(i + 1)}
                aria-label={`Ir para destaque ${i + 1}`}
                aria-current={i === index ? "true" : undefined}
                className="pointer-events-auto flex h-11 w-11 items-center justify-center"
              >
                <span
                  className={cn(
                    "block h-1.5 rounded-full shadow-sm transition-all duration-200",
                    i === index ? "w-4 bg-white" : "w-1.5 bg-white/55",
                  )}
                />
              </button>
            ))}
            <button
              type="button"
              onClick={() => setUserPaused((value) => !value)}
              aria-label={userPaused ? "Retomar destaques" : "Pausar destaques"}
              aria-pressed={userPaused}
              className="pointer-events-auto absolute right-2 flex size-11 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur transition hover:bg-black/55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {userPaused ? (
                <Play className="size-4" aria-hidden />
              ) : (
                <Pause className="size-4" aria-hidden />
              )}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
