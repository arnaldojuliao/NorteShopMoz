import { describe, expect, it } from "vitest";
import type { Product } from "@/lib/types";
import { getProductLabel } from "./productLabel";
import { products as localProducts } from "@/lib/data/products";

const NOW = Date.parse("2026-12-27T12:00:00Z");

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: "p1",
    slug: "produto",
    name: "Produto",
    category: "casa-e-decoracao",
    price: 100,
    rating: 4.5,
    ratingCount: 10,
    sold: 5,
    stock: 5,
    images: [],
    shortDescription: "Descrição",
    description: [],
    specs: [],
    badges: [],
    deliveryDays: [1, 3],
    tags: [],
    ...overrides,
  };
}

describe("getProductLabel", () => {
  it("dá prioridade a Mais vendido mesmo com desconto e oferta limitada", () => {
    const label = getProductLabel(
      product({ bestseller: true, dealOfDay: true, oldPrice: 200, price: 100 }),
      NOW,
    );
    expect(label).toEqual({ kind: "bestseller", text: "Mais vendido" });
  });

  it("mostra Oferta limitada para oferta do dia sem bestseller", () => {
    const label = getProductLabel(product({ dealOfDay: true, oldPrice: 200, price: 100 }), NOW);
    expect(label).toEqual({ kind: "limited", text: "Oferta limitada" });
  });

  it("mostra a percentagem quando existe preço antigo", () => {
    const label = getProductLabel(product({ oldPrice: 1299, price: 999 }), NOW);
    expect(label).toEqual({ kind: "discount", text: "-23%" });
  });

  it("mostra Oferta especial para campanha sem preço antigo", () => {
    const label = getProductLabel(product({ badges: ["OFERTA"] }), NOW);
    expect(label).toEqual({ kind: "special", text: "Oferta especial" });
  });

  it("mostra Novidade por flag, selo ou data recente (30 dias)", () => {
    expect(getProductLabel(product({ isNew: true }), NOW)?.text).toBe("Novidade");
    expect(getProductLabel(product({ badges: ["NOVO"] }), NOW)?.text).toBe("Novidade");
    expect(
      getProductLabel(product({ createdAt: "2026-12-01T00:00:00Z" }), NOW)?.text,
    ).toBe("Novidade");
    expect(
      getProductLabel(product({ createdAt: "2026-10-01T00:00:00Z" }), NOW),
    ).toBeNull();
  });

  it("mostra Tendência por flag, selo ou tag", () => {
    expect(getProductLabel(product({ trending: true }), NOW)?.text).toBe("Tendência");
    expect(getProductLabel(product({ badges: ["TENDÊNCIA"] }), NOW)?.text).toBe("Tendência");
    expect(getProductLabel(product({ tags: ["tendência"] }), NOW)?.text).toBe("Tendência");
  });

  it("respeita a ordem das prioridades", () => {
    // Desconto ganha a selo OFERTA e Novidade.
    expect(
      getProductLabel(
        product({ badges: ["OFERTA", "NOVO"], oldPrice: 200, price: 150, isNew: true }),
        NOW,
      )?.text,
    ).toBe("-25%");
    // Novidade ganha a Tendência.
    expect(
      getProductLabel(product({ isNew: true, badges: ["TENDÊNCIA"] }), NOW)?.text,
    ).toBe("Novidade");
  });

  it("devolve null quando nenhuma etiqueta se aplica", () => {
    expect(getProductLabel(product(), NOW)).toBeNull();
  });
});

describe("catálogo de demonstração", () => {
  it("tem exemplos de todas as etiquetas e descontos variados", () => {
    const labels = localProducts.map((p) => getProductLabel(p)?.kind ?? "none");
    expect(new Set(labels)).toEqual(
      new Set(["bestseller", "limited", "discount", "special", "new", "trending", "none"]),
    );

    const discounts = localProducts
      .map((p) => getProductLabel(p))
      .filter((l) => l?.kind === "discount")
      .map((l) => l!.text);
    expect(new Set(discounts).size).toBeGreaterThanOrEqual(4);
    expect(new Set(discounts)).not.toEqual(new Set(["-13%"]));
  });
});
