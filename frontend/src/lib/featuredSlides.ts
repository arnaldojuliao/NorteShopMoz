import { discountPct } from "@/lib/format";
import type { Product } from "@/lib/types";

/**
 * Seleciona os produtos do carrossel de destaques da homepage mobile:
 * primeiro os marcados como destaque (`featured`), depois ofertas do dia,
 * mais vendidos, maiores descontos e, por fim, o restante catálogo. Nunca
 * repete o mesmo produto e só usa produtos com imagem.
 */
export function selectFeaturedSlides(products: Product[], limit = 5): Product[] {
  const withImage = products.filter((p) => (p.images?.length ?? 0) > 0);
  const byDiscount = [...withImage].sort((a, b) => {
    const da = a.oldPrice && a.oldPrice > a.price ? discountPct(a.oldPrice, a.price) : 0;
    const db = b.oldPrice && b.oldPrice > b.price ? discountPct(b.oldPrice, b.price) : 0;
    return db - da || b.sold - a.sold || a.id.localeCompare(b.id);
  });
  const groups = [
    withImage.filter((p) => p.featured),
    withImage.filter((p) => p.dealOfDay),
    withImage.filter((p) => p.bestseller),
    byDiscount,
    withImage,
  ];

  const out: Product[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const product of group) {
      if (out.length >= limit) return out;
      if (seen.has(product.id)) continue;
      seen.add(product.id);
      out.push(product);
    }
  }
  return out;
}
