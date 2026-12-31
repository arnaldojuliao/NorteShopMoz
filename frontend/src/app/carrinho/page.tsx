"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, PackageOpen, Trash2, Truck } from "lucide-react";
import { useCart } from "@/context/CartContext";
import { Button } from "@/components/ui/Button";
import { QuantityPicker } from "@/components/ui/QuantityPicker";
import { ProductImage } from "@/components/product/ProductImage";
import { discountPct } from "@/lib/format";
import { useCurrency } from "@/context/CurrencyContext";
import { useAsyncData } from "@/lib/hooks";
import { getShippingConfig, LOCAL_FREE_SHIPPING_THRESHOLD } from "@/lib/shipping";
import { cn } from "@/lib/utils";

export default function CartPage() {
  const { format } = useCurrency();
  const { items, subtotal, updateQty, removeItem, clear } = useCart();
  const router = useRouter();
  const [removing, setRemoving] = useState<string | null>(null);
  // Limite de entrega grátis do servidor (fallback local enquanto não carrega).
  const { data: shipping } = useAsyncData(getShippingConfig, []);
  const FREE_SHIPPING_THRESHOLD = shipping?.freeShippingThreshold ?? LOCAL_FREE_SHIPPING_THRESHOLD;

  // A taxa de entrega depende da província escolhida no checkout. Não mostrar
  // a taxa da primeira província como se fosse a final (enganava quem está em
  // Nampula, Cabo Delgado, Niassa, etc.). Aqui só se sabe se é grátis.
  const isEmpty = items.length === 0;
  const freeShipping = subtotal >= FREE_SHIPPING_THRESHOLD;
  const shippingCost = freeShipping ? 0 : null;
  const total = subtotal + (shippingCost ?? 0);

  const handleRemove = (productId: string, variant?: string) => {
    setRemoving(productId + (variant ?? ""));
    window.setTimeout(() => {
      removeItem(productId, variant);
      setRemoving(null);
    }, 200);
  };

  // O checkout exige conta (o backend só cria pedido autenticado). Chegar à
  // página é livre: quem não tem sessão abre o login aí, no passo final.
  const handleCheckout = () => {
    router.push("/checkout");
  };

  // Carrinho vazio: um resumo com «Subtotal 0 MT / TOTAL 0 MT» e um botão
  // «Esvaziar carrinho» não dava nada a ninguém. Mostra-se uma saída para a loja.
  if (isEmpty) {
    return (
      <div className="container-nsm py-16 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary-50 text-primary-700">
          <PackageOpen className="size-6" aria-hidden />
        </span>
        <h1 className="mt-4 font-display text-2xl font-extrabold text-slate-900">
          O seu carrinho está vazio
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
          Adicione produtos para continuar. O carrinho fica guardado neste
          dispositivo enquanto procura.
        </p>
        <Button href="/" size="lg" className="mt-6">
          Ver produtos
        </Button>
      </div>
    );
  }

  return (
    <div className="container-nsm py-6">
      <h1 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl">
        Carrinho de compras
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        {items.length} {items.length === 1 ? "produto" : "produtos"} no carrinho
      </p>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Itens */}
        <div className="space-y-3">
          {items.map((item, itemIdx) => {
            const pct = item.oldPrice ? discountPct(item.oldPrice, item.price) : 0;
            // Key com índice: o carrinho (ou o servidor) pode conter duas linhas
            // com o mesmo produto+variante — sem o índice, React acusava keys
            // duplicadas e podia omitir/duplicar filhos.
            const removingKey = `${item.productId}|${item.variant ?? ""}|${itemIdx}`;
            return (
              <div
                key={removingKey}
                className={cn(
                  "flex gap-4 rounded-2xl border border-slate-100 bg-surface p-3.5 transition-all duration-300 sm:p-4",
                  removing === removingKey && "scale-[0.98] opacity-40",
                )}
              >
                <Link
                  href={`/produto/${item.slug}`}
                  className="relative size-24 shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:size-28"
                >
                  <ProductImage
                    src={item.image}
                    alt={item.name}
                    fill
                    sizes="112px"
                    label={item.name}
                    imgClassName="object-cover"
                  />
                </Link>

                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/produto/${item.slug}`}
                        className="line-clamp-2 text-sm font-semibold text-slate-800 hover:text-primary-700 sm:text-sm"
                      >
                        {item.name}
                      </Link>
                      {item.variant && (
                        <p className="mt-0.5 text-xs text-slate-400">Variante: {item.variant}</p>
                      )}
                      {pct > 0 && (
                        <p className="mt-0.5 text-xs font-semibold text-red-600">
                          Poupa {format((item.oldPrice! - item.price) * item.qty)}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemove(item.productId, item.variant)}
                      className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-red-50 hover:text-red-700"
                      aria-label={`Remover ${item.name}`}
                    >
                      <Trash2 className="size-5" />
                    </button>
                  </div>

                  <div className="mt-auto flex flex-col gap-3 pt-2 sm:flex-row sm:items-end sm:justify-between">
                      <QuantityPicker
                        size="md"
                        value={item.qty}
                        onChange={(q) => updateQty(item.productId, q, item.variant)}
                      />
                      <div className="text-right sm:text-right w-full sm:w-auto">
                        <p className="font-display text-base font-bold text-slate-900 tabular-nums">
                          {format(item.price * item.qty)}
                        </p>
                        {item.oldPrice && (
                          <p className="text-xs text-slate-400 line-through">
                            {format(item.oldPrice * item.qty)}
                          </p>
                        )}
                      </div>
                    </div>
                </div>
              </div>
            );
          })}

          {!isEmpty && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Esvaziar o carrinho? Esta ação remove todos os artigos.")) {
                  clear();
                }
              }}
              className="mt-1 inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-slate-500 underline-offset-2 transition hover:text-red-700 hover:underline"
            >
              Esvaziar carrinho
            </button>
          )}
        </div>

        {/* Resumo */}
        <aside className="h-fit rounded-2xl border border-slate-100 bg-surface p-5 lg:sticky lg:top-32">
          <h2 className="font-display text-lg font-bold text-slate-900">Resumo do pedido</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Subtotal</dt>
              <dd className="font-semibold text-slate-800 tabular-nums">{format(subtotal)}</dd>
            </div>
            {!isEmpty && (
              <div className="flex justify-between">
                <dt className="flex items-center gap-1.5 text-slate-500">
                  <Truck className="size-4 text-primary-600" /> Entrega
                </dt>
                <dd className={cn("font-semibold", shippingCost === 0 ? "text-emerald-700" : "text-slate-700")}>
                  {shippingCost === 0 ? "Grátis" : "A calcular"}
                </dd>
              </div>
            )}
            {!isEmpty && shippingCost === null && (
              <p className="text-xs leading-relaxed text-slate-500">
                A entrega é calculada no checkout conforme a província.
                {subtotal < FREE_SHIPPING_THRESHOLD && (
                  <> Faltam {format(FREE_SHIPPING_THRESHOLD - subtotal)} para envio grátis.</>
                )}
              </p>
            )}
            {!isEmpty && shippingCost === 0 && (
              <p className="text-xs leading-relaxed text-emerald-700">
                Este pedido tem entrega grátis.
              </p>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-3">
              <dt className="font-bold text-slate-900">
                TOTAL
                {shippingCost === null && (
                  <span className="block text-xs font-normal text-slate-500">antes da entrega</span>
                )}
              </dt>
              <dd className="font-display text-xl font-extrabold text-slate-900 tabular-nums">
                {format(total)}
              </dd>
            </div>
          </dl>

          <Button
            onClick={handleCheckout}
            size="lg"
            fullWidth
            className="mt-5"
            disabled={isEmpty}
          >
            Finalizar compra <ArrowRight className="size-4" aria-hidden />
          </Button>
          <p className="mt-3 text-center text-xs leading-relaxed text-slate-500">
            Pague com M-Pesa, e-Mola, mKesh ou cartão em todo Moçambique. Para
            pagar, entre ou crie a sua conta no checkout.
          </p>
        </aside>
      </div>
    </div>
  );
}
