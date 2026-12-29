"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Package, ShoppingCart } from "lucide-react";
import type { Product } from "@/lib/types";
import { useCurrency } from "@/context/CurrencyContext";
import { ProductImage } from "@/components/product/ProductImage";
import { ProductTrustRotation } from "@/components/product/ProductTrustRotation";
import { WishlistButton } from "@/components/product/WishlistButton";
import { Rating } from "@/components/ui/Rating";
import { useCart } from "@/context/CartContext";
import { useToast } from "@/context/ToastContext";
import { cn } from "@/lib/utils";
import { getProductLabel, type ProductLabelKind } from "@/lib/productLabel";

const LABEL_TONES: Record<ProductLabelKind, string> = {
  bestseller: "bg-amber-50 text-red-600 italic tracking-wide",
  limited: "bg-red-50 text-red-600",
  discount: "bg-red-50 text-red-600",
  special: "bg-red-50 text-red-600",
  new: "bg-emerald-50 text-emerald-700",
  trending: "bg-violet-50 text-violet-700",
};

/**
 * Cartão de produto normal:
 * imagem limpa (só o favorito no canto superior esquerdo, visível ao passar
 * o rato), seguido de título, descrição numa linha + rotação das garantias
 * da loja, avaliação + uma única etiqueta por prioridade, preços (com preço
 * antigo riscado quando existe poupança) e botão de adicionar ao carrinho.
 * Tipografia e espaçamentos compactos para o cartão não crescer.
 */
export function ProductCard({
  product,
  className,
  eager,
  compact,
}: {
  product: Product;
  className?: string;
  /** Carrega a imagem com prioridade (primeiros cartões da grelha). */
  eager?: boolean;
  /** Cartão compacto das ofertas promocionais: sem descrição nem animação. */
  compact?: boolean;
}) {
  const { addItem } = useCart();
  const { notify } = useToast();
  const router = useRouter();
  const { format } = useCurrency();

  const out = product.stock <= 0;
  const oldPrice =
    product.oldPrice && product.oldPrice > product.price ? product.oldPrice : null;
  const label = getProductLabel(product);

  const handleAddToCart = () => {
    if (out) return;
    // Com variantes (cor/tamanho) a escolha é obrigatória: o cartão leva ao
    // produto em vez de adicionar a variante errada.
    if (product.variants?.some((v) => (v.options?.length ?? 0) > 0)) {
      router.push(`/produto/${product.slug}`);
      return;
    }
    addItem(product);
    notify("Adicionado ao carrinho");
  };

  return (
    <article
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-surface transition-all duration-300 hover:-translate-y-1 hover:border-slate-300 hover:shadow-card-hover",
        className,
      )}
    >
      {/* Imagem */}
      <div
        className={cn(
          "relative overflow-hidden border-b border-slate-100 bg-gradient-to-br from-slate-50 to-slate-100",
          compact ? "aspect-[4/3]" : "aspect-square",
        )}
      >
        <ProductImage
          src={product.images[0]}
          alt={product.name}
          fill
          sizes="(max-width: 640px) 50vw, (max-width: 1280px) 25vw, 20vw"
          priority={eager}
          label={product.name}
          imgClassName="object-cover transition-transform duration-500 ease-out group-hover:scale-105"
        />

        {/* Link da imagem — overlay acessível */}
        <Link
          href={`/produto/${product.slug}`}
          aria-label={product.name}
          className="absolute inset-0 z-[1]"
        />

        {/* Favoritos (canto superior esquerdo, revelado no hover) */}
        <div className="absolute left-2 top-2 z-[3] opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100 no-hover:opacity-100">
          <WishlistButton product={product} size="sm" />
        </div>
      </div>

      {/* Informação */}
      <div
        className={cn(
          "flex flex-1 flex-col",
          compact
            ? "gap-1 p-2"
            : "gap-1 p-2 sm:gap-1.5 sm:p-2.5",
        )}
        style={{ containerType: "inline-size" }}
      >
        <Link href={`/produto/${product.slug}`} className="group/title">
          <h3
            className={cn(
              "line-clamp-2 font-semibold text-slate-900 transition-colors group-hover/title:text-primary-700",
              compact
                ? "text-xs leading-tight"
                : "text-xs leading-tight sm:text-[13px] sm:leading-snug",
            )}
          >
            {product.name}
          </h3>
        </Link>

        {!compact && (
          <>
            <p className="line-clamp-1 text-xs leading-tight text-slate-500">
              {product.shortDescription}
            </p>

            <ProductTrustRotation />
          </>
        )}

        {/* Avaliação + etiqueta única (por prioridade): sempre na mesma linha;
            o texto diminui com a largura do cartão (container query). */}
        <div
          className={cn(
            "flex min-w-0 items-center gap-1",
            compact
              ? "flex-wrap gap-y-0.5"
              : "flex-nowrap overflow-hidden whitespace-nowrap",
          )}
          style={{ fontSize: "clamp(11px, 6.2cqw, 12px)" }}
        >
          <Rating value={product.rating} count={product.ratingCount} size="xxs" className="shrink-0" />
          {label && (
            <span
              className={cn(
                "rounded-md px-1 py-0.5 font-bold leading-none",
                compact ? "whitespace-nowrap" : "min-w-0 truncate",
                LABEL_TONES[label.kind],
              )}
            >
              {label.text}
            </span>
          )}
        </div>

        <div className="mt-auto space-y-1 pt-0 sm:space-y-1.5 sm:pt-0.5">
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="font-display text-sm font-bold leading-tight text-slate-900 tabular-nums">
              {format(product.price)}
            </span>
            {oldPrice && (
              <span className="text-xs font-medium leading-tight text-slate-400 line-through tabular-nums">
                {format(oldPrice)}
              </span>
            )}
          </div>

          {!compact && (
            <button
              type="button"
              onClick={handleAddToCart}
              disabled={out}
              aria-label={
                out ? "Produto esgotado" : `Adicionar ${product.name} ao carrinho`
              }
              className={cn(
                "relative inline-flex h-10 w-full items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2 text-xs font-semibold transition-all duration-200 after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-[''] sm:h-9",
                "bg-gradient-to-b from-brand to-brand-strong text-white shadow-sm hover:from-brand-strong hover:to-brand-deep active:scale-[0.98]",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
                "disabled:cursor-not-allowed disabled:opacity-60",
              )}
            >
              {out ? (
                <>
                  <Package className="size-3 shrink-0 sm:size-3.5" aria-hidden />
                  Esgotado
                </>
              ) : (
                <>
                  <ShoppingCart className="size-3 shrink-0 sm:size-3.5" aria-hidden />
                  <span className="sm:hidden">Adicionar</span>
                  <span className="hidden sm:inline">Adicionar ao carrinho</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
