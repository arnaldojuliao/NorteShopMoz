"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Product } from "@/lib/types";
import { ProductCard } from "@/components/product/ProductCard";
import { cn } from "@/lib/utils";

const INITIAL_COUNT = 12;
const LOAD_MORE_COUNT = 12;

/**
 * Grelha uniforme de produtos (2 colunas no telemóvel, 3 no tablet, 4–5 no
 * computador) com carregamento progressivo: mostra `INITIAL_COUNT` cartões e
 * revela mais `LOAD_MORE_COUNT` sempre que o fundo chega ao ecrã
 * (IntersectionObserver), até ao último produto. Lotes pequenos evitam
 * renderizar (e descarregar imagens de) 100 produtos de uma só vez.
 */
export function ProductGrid({
  products,
  className,
  heading,
}: {
  products: Product[];
  className?: string;
  /** Título visível da secção (ex.: home). Sem isto fica um h2 só para leitores de ecrã. */
  heading?: string;
}) {
  const [count, setCount] = useState(() => Math.min(INITIAL_COUNT, products.length));
  const loadMoreRef = useRef<HTMLDivElement>(null);

  // Lista nova (outra categoria, outros filtros, favoritos alterados) → volta ao
  // primeiro lote, em vez de manter o índice antigo sobre dados diferentes.
  useEffect(() => {
    const first = Math.min(INITIAL_COUNT, products.length);
    // queueMicrotask: não disparar setState de forma síncrona dentro do efeito
    // (mesma convenção de useLocalStorageState/useAsyncData).
    queueMicrotask(() => setCount(first));
  }, [products.length]);

  const hasMore = count < products.length;

  // Updater funcional: dois disparos seguidos (deslize rápido, observador
  // recriado) avançam o índice a partir do valor atual.
  const loadMore = useCallback(() => {
    setCount((c) => Math.min(c + LOAD_MORE_COUNT, products.length));
  }, [products.length]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      // 240px de avanço: o lote seguinte já cá está quando o utilizador chega
      // ao fim, sem esperar por um novo gesto de deslize.
      { threshold: 0.1, rootMargin: "0px 0px 240px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
    // `count`: recria o observador após cada lote, para continuar a carregar
    // enquanto o fundo se mantiver dentro da margem.
  }, [hasMore, loadMore, count]);

  const visible = products.slice(0, count);

  return (
    <section>
      {/* Os cartões usam h3; sem um h2 de secção a hierarquia saltava de h1
          para h3 nas páginas que só têm a grelha (procurar, favoritos,
          categoria). Fica fora do ecrã para não competir com o título da
          secção nas páginas que já têm um (a home). */}
      {heading ? (
        <h2 className="mb-3 font-display text-lg font-extrabold tracking-tight text-slate-900 sm:mb-4 sm:text-xl">
          {heading}
        </h2>
      ) : (
        <h2 className="sr-only">Produtos</h2>
      )}

      <div
        className={cn(
          // No telemóvel o container tem px-3 (12px); -mx-1 (4px) deixa 8px
          // de margem lateral em cada lado da grelha.
          "grid grid-cols-2 gap-1.5 max-sm:-mx-1 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5",
          className,
        )}
      >
        {visible.map((p, i) => (
          <ProductCard key={p.id} product={p} eager={i < 4} />
        ))}
      </div>

      {/* Sentinela do carregamento progressivo (invisível; o lote seguinte é
          pré-carregado automaticamente ao aproximar-se do fim). */}
      {hasMore && <div ref={loadMoreRef} className="h-1" />}
    </section>
  );
}
