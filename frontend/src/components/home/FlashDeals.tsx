import { DealSection } from "@/components/home/DealSection";
import type { Product } from "@/lib/types";

/**
 * Produtos com oferta ativa do catálogo real (o mesmo que a loja mostra), já
 * ordenados por `selectFlashDeals` — sem título visível na homepage.
 */
export function FlashDeals({ products }: { products: Product[] }) {
  return (
    <DealSection
      id="ofertas-relampago"
      products={products}
      eager
    />
  );
}
