"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Truck,
} from "lucide-react";
import type { Product } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { QuantityPicker } from "@/components/ui/QuantityPicker";
import { Price } from "@/components/ui/Price";
import { Rating } from "@/components/ui/Rating";
import { Badge, badgeTone } from "@/components/ui/Badge";
import { WishlistButton } from "@/components/product/WishlistButton";
import { ExpressCheckoutSheet } from "@/components/checkout/ExpressCheckoutSheet";
import { useCart } from "@/context/CartContext";
import { useCurrency } from "@/context/CurrencyContext";
import { useToast } from "@/context/ToastContext";
import { isColorVariantType, swatchStyle } from "@/lib/variantSwatch";
import { cn } from "@/lib/utils";

interface BuyBoxProps {
  product: Product;
  categoryName?: string;
  categoryUrl?: string;
}

export function BuyBox({ product, categoryName, categoryUrl }: BuyBoxProps) {
  const { addItem } = useCart();
  const { notify } = useToast();
  const { format } = useCurrency();
  const [qty, setQty] = useState(1);
  const [expressOpen, setExpressOpen] = useState(false);
  const [selectedColor, setSelectedColor] = useState<string | undefined>(undefined);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [variantErrors, setVariantErrors] = useState<Record<string, boolean>>({});
  const variantRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [ratingOverride, setRatingOverride] = useState<{
    productId: string;
    value: number;
    count: number;
  } | null>(null);
  const ratingSummary =
    ratingOverride && ratingOverride.productId === product.id
      ? ratingOverride
      : { value: product.rating, count: product.ratingCount };

  useEffect(() => {
    const onReviews = (e: Event) => {
      const detail = (e as CustomEvent<{ value: number; count: number }>).detail;
      if (detail && typeof detail.value === "number" && typeof detail.count === "number") {
        setRatingOverride({ productId: product.id, value: detail.value, count: detail.count });
      }
    };
    window.addEventListener("nsm:product-reviews-updated", onReviews);
    return () => window.removeEventListener("nsm:product-reviews-updated", onReviews);
  }, [product.id]);

  const out = product.stock <= 0;
  const lowStock = !out && product.stock <= 5;
  const saving = product.oldPrice && product.oldPrice > product.price
    ? product.oldPrice - product.price
    : 0;
  // Variantes com opções (ignora grupos vazios — publicação com erro nunca crasha).
  const variantGroups = (product.variants ?? [])
    .filter((v) => (v.options?.length ?? 0) > 0)
    .map((v) => ({
      type: v.type,
      options: v.options,
      isColor: isColorVariantType(v.type),
    }));
  const colorGroup = variantGroups.find((g) => g.isColor);
  const colorOptions = colorGroup?.options ?? [];
  const defaultColor = colorOptions[0]?.name;
  const hasColor = colorOptions.length > 0;
  // Grupos não-cor (Tamanho, Metros, …) exigem escolha antes de comprar.
  const choiceGroups = variantGroups.filter((g) => !g.isColor);
  // A variante enviada ao carrinho tem de conter TODAS as escolhas (cor e
  // restantes grupos: tamanho, metros, …). Antes só a cor seguia: o cliente
  // escolhia M e comprava sem tamanho, e o carrinho/stock não distinguiam as
  // variantes.
  const chosenVariant =
    [
      hasColor ? selectedColor ?? defaultColor : undefined,
      ...choiceGroups.map((group) => selectedOptions[group.type]),
    ]
      .filter(Boolean)
      .join(" · ") || undefined;

  const openReviews = () => {
    window.dispatchEvent(new CustomEvent("nsm:open-product-tab", { detail: "avaliacoes" }));
    document.getElementById("produto-info")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Adicionar ao carrinho **não** exige conta: o carrinho de convidado existe
  // (identidade `X-Guest-Id` no backend e `localStorage` sem ligação). Exigir
  // login no primeiro clique punha um muro à frente do CTA principal da loja.
  const handleAdd = (buyNow = false) => {
    if (out) return;
    const missing = choiceGroups.find((group) => !selectedOptions[group.type]);
    if (missing) {
      setVariantErrors((prev) => ({ ...prev, [missing.type]: true }));
      notify(
        `Escolha uma opção de ${missing.type.toLowerCase()} antes de adicionar ao carrinho.`,
        "info",
      );
      const target = variantRefs.current[missing.type];
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
      target?.focus({ preventScroll: true });
      return;
    }
    if (buyNow) {
      // Compra expressa: não passa pelo carrinho; abre o checkout rápido aqui.
      setExpressOpen(true);
      return;
    }
    addItem(product, qty, chosenVariant);
    notify("Adicionado ao carrinho");
  };

  return (
    <>
      <div>
        {/* Grupo em fluxo (preço, variantes e quantidade). A barra de compra
            fica FORA do `space-y-5`: um `margin-bottom` do `space-y` num
            elemento `fixed bottom-0` levantava a barra 20px do fundo e deixava
            o conteúdo aparecer por baixo. */}
        <div className="space-y-5">
          {/* Preço e disponibilidade */}
          <div>
          {product.badges.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {product.badges.map((b) => (
                <Badge key={b} tone={badgeTone[b]}>
                  {b}
                </Badge>
              ))}
            </div>
          )}

          <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {product.brand ?? "NorteShopMoz"}
            {categoryName && (
              <>
                <span aria-hidden> · </span>
                <Link
                  href={categoryUrl ?? "/explore"}
                  className="normal-case tracking-normal text-primary-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
                >
                  {categoryName}
                </Link>
              </>
            )}
          </p>

          <h1 className="mt-1.5 font-display text-2xl font-extrabold leading-tight text-slate-900 sm:text-3xl">
            {product.name}
          </h1>

          {product.shortDescription && (
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {product.shortDescription}
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={openReviews}
              className="inline-flex min-h-11 items-center rounded-lg text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
              aria-label="Ver avaliações do produto"
            >
              {ratingSummary.count > 0 ? (
                <Rating
                  value={ratingSummary.value}
                  count={ratingSummary.count}
                  size="sm"
                  showValue
                />
              ) : (
                <span className="text-xs font-semibold text-primary-700">Ainda sem avaliações</span>
              )}
            </button>
            <span className="text-sm text-slate-500" aria-hidden>·</span>
            <span className="text-sm font-medium text-slate-600">
              {product.sold.toLocaleString("pt-MZ")} vendidos
            </span>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <Price price={product.price} oldPrice={product.oldPrice} size="lg" showDiscount />
              {saving > 0 && (
                <p className="mt-1 text-xs font-semibold text-emerald-700">
                  Poupa {format(saving)}
                </p>
              )}
            </div>
            <WishlistButton product={product} label="Guardar" className="shrink-0" />
          </div>

          <p className="mt-3 flex items-center gap-1.5 text-sm">
            {out ? (
              <span className="font-semibold text-red-600">Esgotado</span>
            ) : (
              <>
                <span className="inline-flex size-2.5 rounded-full bg-emerald-500" aria-hidden />
                <span className="font-semibold text-emerald-700">Em stock</span>
                <span className="text-slate-500">
                  {lowStock ? `· Últimas ${product.stock} unidades` : "· Disponível para entrega"}
                </span>
              </>
            )}
          </p>
        </div>

        {/* Variantes */}
        {variantGroups.map((group, groupIndex) => {
          if (group.isColor) {
            return (
              <div key={`${group.type}-${groupIndex}`}>
                <p className="mb-1.5 text-sm font-semibold text-slate-700">{group.type}</p>
                <div className="flex flex-wrap items-center gap-0.5">
                  {group.options.map((o) => {
                    const selected =
                      selectedColor === o.name ||
                      (!selectedColor && o.name === defaultColor);
                    return (
                      <button
                        key={o.name}
                        type="button"
                        onClick={() => setSelectedColor(o.name)}
                        aria-label={`Cor ${o.name}`}
                        aria-pressed={selected}
                        className="group flex size-11 items-center justify-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "block size-8 rounded-full border border-black/15 shadow-sm transition group-hover:scale-105",
                            selected &&
                              "ring-2 ring-primary-600 ring-offset-2 ring-offset-surface",
                          )}
                          style={swatchStyle(o)}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          }

          const selected = selectedOptions[group.type];
          const error = Boolean(variantErrors[group.type]);
          const errorId = `variant-error-${groupIndex}`;
          const label = group.type.toLowerCase();
          return (
            <div
              key={`${group.type}-${groupIndex}`}
              ref={(el) => {
                variantRefs.current[group.type] = el;
              }}
              tabIndex={-1}
              aria-invalid={error || undefined}
              aria-describedby={error ? errorId : undefined}
              className="rounded-lg focus:outline-2 focus:outline-offset-4 focus:outline-primary-600"
            >
              <p className="mb-2 text-sm font-semibold text-slate-700">
                {group.type}{" "}
                <span className="font-normal text-slate-400">(obrigatório)</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {group.options.map((o) => (
                  <button
                    key={o.name}
                    type="button"
                    onClick={() => {
                      setSelectedOptions((prev) => ({ ...prev, [group.type]: o.name }));
                      setVariantErrors((prev) => ({ ...prev, [group.type]: false }));
                    }}
                    aria-pressed={selected === o.name}
                    className={cn(
                      "h-11 min-w-11 rounded-xl border-2 px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
                      selected === o.name
                        ? "border-primary-600 bg-primary-50 text-primary-700"
                        : error
                          ? "border-red-300 text-slate-600 hover:border-red-400"
                          : "border-slate-200 text-slate-600 hover:border-slate-300",
                    )}
                  >
                    {o.name}
                  </button>
                ))}
              </div>
              {error && (
                <p id={errorId} role="alert" className="mt-1.5 text-xs font-semibold text-red-600">
                  Escolha uma opção de {label} para continuar.
                </p>
              )}
            </div>
          );
        })}

          {!out && (
            <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 pt-4 lg:hidden">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800">Quantidade</p>
                <p className="mt-0.5 text-xs text-slate-500" aria-live="polite">
                  {qty > 1
                    ? `${qty} unidades · ${format(product.price * qty)}`
                    : lowStock
                      ? `Últimas ${product.stock} unidades`
                      : "1 unidade"}
                </p>
              </div>
              <QuantityPicker
                size="md"
                value={qty}
                onChange={setQty}
                max={Math.max(product.stock, 1)}
                className="shrink-0"
              />
            </div>
          )}
        </div>

        {/* Conjunto único de ações de compra: barra fixa no telemóvel/tablet
            (encostada ao fundo) e ações inline no desktop. Um só botão de cada
            tipo no DOM — sem duplicar CTAs escondidos entre breakpoints. */}
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-surface/95 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-8px_24px_rgba(15,23,42,0.10)] backdrop-blur-xl lg:static lg:z-auto lg:mt-5 lg:border-0 lg:bg-transparent lg:px-0 lg:pb-0 lg:pt-0 lg:shadow-none lg:backdrop-blur-none">
          <div className="mx-auto max-w-xl lg:max-w-none">
            {out ? (
              <Button size="lg" fullWidth disabled className="h-12 lg:h-14">
                Produto esgotado
              </Button>
            ) : (
              <div className="grid grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)] items-stretch gap-2 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-3">
                <div className="hidden lg:block">
                  <QuantityPicker
                    size="lg"
                    value={qty}
                    onChange={setQty}
                    max={Math.max(product.stock, 1)}
                    className="shrink-0"
                  />
                </div>
                <Button
                  onClick={() => handleAdd(false)}
                  variant="outline"
                  size="lg"
                  aria-label={`Adicionar ${product.name} ao carrinho`}
                  className="col-start-1 row-start-1 h-12 min-w-0 gap-1.5! rounded-xl px-2! text-sm lg:col-start-2 lg:h-14 lg:gap-2! lg:px-5! lg:text-base"
                >
                  <ShoppingCart className="size-4 shrink-0 lg:size-5" aria-hidden />
                  <span className="truncate lg:hidden">Adicionar</span>
                  <span className="hidden truncate lg:inline">Adicionar ao carrinho</span>
                </Button>
                <Button
                  onClick={() => handleAdd(true)}
                  size="lg"
                  aria-label={`Comprar agora por ${format(product.price * qty)}`}
                  className="col-start-2 row-start-1 h-12 min-w-0 gap-2 rounded-xl px-2! text-sm lg:col-span-2 lg:col-start-1 lg:row-start-2 lg:h-14 lg:px-6! lg:text-base"
                >
                  <ShoppingBag className="hidden size-5 shrink-0 lg:block" aria-hidden />
                  <span className="flex min-w-0 flex-col items-center leading-tight lg:flex-row lg:items-center lg:gap-2">
                    <span className="whitespace-nowrap">Comprar agora</span>
                    <span className="whitespace-nowrap text-xs font-semibold text-white lg:hidden">
                      {format(product.price * qty)}
                    </span>
                  </span>
                </Button>
                {qty > 1 && (
                  <p
                    className="col-span-full hidden text-right text-sm text-slate-500 lg:block"
                    aria-live="polite"
                  >
                    Total: {format(product.price * qty)} · {qty} unidades
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Informação de entrega */}
        <div className="mt-5 space-y-2.5 rounded-2xl bg-slate-50 p-4 text-sm">
          <p className="flex items-start gap-2.5 text-slate-700">
            <Truck className="mt-0.5 size-4.5 shrink-0 text-primary-600" aria-hidden />
            <span>
              Entrega estimada em{" "}
              <strong>
                {product.deliveryDays[0]}–{product.deliveryDays[1]} dias úteis
              </strong>{" "}
              em todo Moçambique
              {product.freeShipping && (
                <span className="ml-1 font-bold text-emerald-700">· Envio grátis</span>
              )}
              .{" "}
              <Link
                href="/entregas"
                className="font-semibold text-primary-700 underline underline-offset-2 hover:text-primary-800"
              >
                Ver prazos
              </Link>
            </span>
          </p>
          <p className="flex items-start gap-2.5 text-slate-700">
            <ShieldCheck className="mt-0.5 size-4.5 shrink-0 text-primary-600" aria-hidden />
            <span>
              Garantia de 6 meses · Devolução em 7 dias.{" "}
              <Link
                href="/devolucoes"
                className="font-semibold text-primary-700 underline underline-offset-2 hover:text-primary-800"
              >
                Política de devoluções
              </Link>
            </span>
          </p>
          <p className="flex items-start gap-2.5 text-slate-700">
            <PackageCheck className="mt-0.5 size-4.5 shrink-0 text-primary-600" aria-hidden />
            <span>
              Pague com M-Pesa, e-Mola, mKesh ou cartão Visa/Mastercard.{" "}
              <Link
                href="/pagamentos"
                className="font-semibold text-primary-700 underline underline-offset-2 hover:text-primary-800"
              >
                Métodos de pagamento
              </Link>
            </span>
          </p>
        </div>
      </div>

      {expressOpen && (
        <ExpressCheckoutSheet
          open={expressOpen}
          onClose={() => setExpressOpen(false)}
          product={product}
          qty={qty}
          variant={chosenVariant}
        />
      )}
    </>
  );
}
