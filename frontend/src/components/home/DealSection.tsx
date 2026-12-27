import { DealsRail } from "@/components/home/DealsRail";
import type { Product } from "@/lib/types";

/**
 * Bloco promocional da homepage (ofertas relâmpago).
 *
 * Cabeçalho compacto — título/subtítulo opcionais — seguido da faixa de
 * produtos (`DealsRail`): horizontal e com deslize automático para a esquerda
 * no telemóvel/tablet, grelha de 7 colunas no computador.
 *
 * Os cartões são o `ProductCard` normal da loja: imagem com percentagem de
 * desconto, favorito no hover, título, descrição, avaliação, preços e botão de
 * adicionar ao carrinho.
 */
export function DealSection({
  id,
  title,
  subtitle,
  products,
  eager,
}: {
  id: string;
  title?: string;
  subtitle?: string;
  products: Product[];
  eager?: boolean;
}) {
  return (
    <section
      aria-labelledby={title ? id : undefined}
      aria-label={title ? undefined : "Ofertas"}
      className="container-nsm"
    >
      {(title || subtitle) && (
        <div className="mb-3 flex items-end justify-between gap-3 sm:mb-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="min-w-0">
              {title && (
                <h2
                  id={id}
                  className="font-display text-base font-extrabold uppercase tracking-tight text-slate-900 sm:text-lg"
                >
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="truncate text-xs text-slate-500 sm:text-xs">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {products.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
          Sem produtos nesta seleção de momento.
        </p>
      ) : (
        <DealsRail products={products} eager={eager} />
      )}
    </section>
  );
}
