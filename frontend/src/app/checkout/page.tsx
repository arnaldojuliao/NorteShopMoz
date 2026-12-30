"use client";

import { useCart } from "@/context/CartContext";
import { CheckoutFlow } from "@/components/checkout/CheckoutFlow";

/**
 * Página /checkout — usa o mesmo fluxo único do Express Checkout
 * (`CheckoutFlow`), agora com todos os itens do carrinho. Não existe um
 * segundo checkout "antigo": endereço, cupão, pagamento, polling e repetição
 * de pagamento são os mesmos em ambos os caminhos.
 */
export default function CheckoutPage() {
  const { items } = useCart();

  return (
    <div className="container-nsm pb-28 pt-2 sm:pt-4">
      <CheckoutFlow
        items={items.map((i) => ({
          productId: i.productId,
          slug: i.slug,
          name: i.name,
          image: i.image,
          price: i.price,
          qty: i.qty,
          variant: i.variant,
        }))}
        mode="page"
        clearCartOnSuccess
      />
    </div>
  );
}
