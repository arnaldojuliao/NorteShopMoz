"use client";

import type { Product } from "@/lib/types";
import { Modal } from "@/components/ui/Modal";
import { CheckoutFlow } from "@/components/checkout/CheckoutFlow";

interface ExpressCheckoutSheetProps {
  open: boolean;
  onClose: () => void;
  product: Product;
  qty: number;
  variant?: string;
}

/**
 * Checkout expresso do botão «Comprar agora».
 *
 * Envolve o fluxo único (`CheckoutFlow`) num modal/bottom sheet, sem passar
 * pelo carrinho. O botão «Adicionar ao carrinho» continua a usar /checkout,
 * que partilha exatamente o mesmo fluxo.
 */
export function ExpressCheckoutSheet({
  open,
  onClose,
  product,
  qty,
  variant,
}: ExpressCheckoutSheetProps) {
  const items = [
    {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      image: product.images[0],
      price: product.price,
      qty,
      variant,
    },
  ];

  return (
    <Modal open={open} onClose={onClose} title="Compra rápida" size="lg">
      <CheckoutFlow
        key={`${product.id}-${variant ?? ""}-${qty}`}
        items={items}
        mode="sheet"
        onClose={onClose}
      />
    </Modal>
  );
}
