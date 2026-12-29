import { discountPct } from "@/lib/format";
import { isTrendingProduct } from "@/lib/productLabel";
import type { Product } from "@/lib/types";

/**
 * Seleciona os produtos dos banners de destaques da homepage mobile:
 * alterna entre destaques (`featured`), tendências, ofertas do dia, mais
 * vendidos, maiores descontos e, por fim, o restante catálogo. Assim os
 * banners (2 produtos cada) mostram variedade (desconto, tendência, mais
 * vendido) em vez de só uma categoria. Nunca repete o mesmo produto e só usa
 * produtos com imagem.
 */
export function selectFeaturedSlides(products: Product[], limit = 6): Product[] {
  const withImage = products.filter((p) => (p.images?.length ?? 0) > 0);
  const byDiscount = [...withImage].sort((a, b) => {
    const da = a.oldPrice && a.oldPrice > a.price ? discountPct(a.oldPrice, a.price) : 0;
    const db = b.oldPrice && b.oldPrice > b.price ? discountPct(b.oldPrice, b.price) : 0;
    return db - da || b.sold - a.sold || a.id.localeCompare(b.id);
  });
  const groups = [
    withImage.filter((p) => p.featured),
    withImage.filter((p) => isTrendingProduct(p)),
    withImage.filter((p) => p.dealOfDay),
    withImage.filter((p) => p.bestseller),
    byDiscount,
    withImage,
  ];

  const out: Product[] = [];
  const seen = new Set<string>();
  let addedInRound = true;
  for (let round = 0; addedInRound && out.length < limit; round++) {
    addedInRound = false;
    for (const group of groups) {
      const product = group[round];
      if (!product) continue;
      if (out.length >= limit) return out;
      if (seen.has(product.id)) continue;
      seen.add(product.id);
      out.push(product);
      addedInRound = true;
    }
  }
  return out;
}
