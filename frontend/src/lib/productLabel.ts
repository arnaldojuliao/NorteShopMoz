import { discountPct } from "@/lib/format";
import type { Product } from "@/lib/types";

/**
 * Etiqueta única do cartão de produto, escolhida por prioridade:
 * 1. Mais vendido
 * 2. Oferta limitada (oferta do dia com contagem decrescente)
 * 3. -X% (tem preço antigo)
 * 4. Oferta especial (campanha/selo OFERTA sem preço antigo)
 * 5. Novidade (flag/selo NOVO ou criado nos últimos 30 dias)
 * 6. Tendência (flag/selo/tag de tendência)
 *
 * Devolve `null` quando nenhuma se aplica — a linha fica só com as estrelas.
 */
export type ProductLabelKind =
  | "bestseller"
  | "limited"
  | "discount"
  | "special"
  | "new"
  | "trending";

export interface ProductLabel {
  kind: ProductLabelKind;
  text: string;
}

/** Alinhado com `app.catalog.new-days` do backend (30 dias). */
const RECENT_PRODUCT_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

type LabelSource = Pick<
  Product,
  | "badges"
  | "bestseller"
  | "dealOfDay"
  | "oldPrice"
  | "price"
  | "isNew"
  | "createdAt"
  | "tags"
  | "trending"
>;

function isRecentProduct(createdAt: string | undefined, now: number): boolean {
  if (!createdAt) return false;
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return false;
  return now - created <= RECENT_PRODUCT_DAYS * DAY_MS;
}

export function isTrendingProduct(product: LabelSource): boolean {
  if (product.trending) return true;
  const badgeNames = (product.badges ?? []).map((b) => String(b).toUpperCase());
  if (badgeNames.some((b) => b === "TENDÊNCIA" || b === "TENDENCIA")) return true;
  return (product.tags ?? []).some((tag) => {
    const normalized = tag.trim().toLowerCase();
    return normalized === "tendencia" || normalized === "tendência" || normalized === "trending";
  });
}

export function getProductLabel(product: LabelSource, now: number = Date.now()): ProductLabel | null {
  const badges = product.badges ?? [];

  if (product.bestseller || badges.includes("MAIS VENDIDO")) {
    return { kind: "bestseller", text: "Mais vendido" };
  }

  if (product.dealOfDay) {
    return { kind: "limited", text: "Oferta limitada" };
  }

  const hasOldPrice = product.oldPrice != null && product.oldPrice > product.price;
  const pct = hasOldPrice ? discountPct(product.oldPrice!, product.price) : 0;
  if (hasOldPrice && pct > 0) {
    return { kind: "discount", text: `-${pct}%` };
  }

  if (badges.includes("OFERTA")) {
    return { kind: "special", text: "Oferta especial" };
  }

  if (product.isNew || badges.includes("NOVO") || isRecentProduct(product.createdAt, now)) {
    return { kind: "new", text: "Novidade" };
  }

  if (isTrendingProduct(product)) {
    return { kind: "trending", text: "Tendência" };
  }

  return null;
}
