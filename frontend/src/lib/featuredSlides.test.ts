import { describe, expect, it } from "vitest";
import type { Product } from "@/lib/types";
import { selectFeaturedSlides } from "./featuredSlides";

function product(id: string, overrides: Partial<Product> = {}): Product {
  return {
    id,
    slug: id,
    name: id,
    category: "eletronicos",
    price: 100,
    rating: 4,
    ratingCount: 1,
    sold: 1,
    stock: 5,
    images: ["https://images.unsplash.com/photo-1505740420928-5e560c06d30e"],
    shortDescription: "",
    description: [],
    specs: [],
    badges: [],
    deliveryDays: [1, 2],
    tags: [],
    ...overrides,
  };
}

describe("selectFeaturedSlides", () => {
  it("prioriza destaques, depois ofertas do dia, mais vendidos e desconto", () => {
    const list = [
      product("normal"),
      product("desconto", { oldPrice: 200, price: 100 }),
      product("bestseller", { bestseller: true }),
      product("deal", { dealOfDay: true }),
      product("featured", { featured: true }),
    ];
    expect(selectFeaturedSlides(list, 3).map((p) => p.id)).toEqual([
      "featured",
      "deal",
      "bestseller",
    ]);
  });

  it("alterna entre destaque, tendência, oferta do dia e mais vendido", () => {
    const list = [
      product("normal"),
      product("desconto", { oldPrice: 200, price: 100 }),
      product("tendencia", { trending: true }),
      product("bestseller", { bestseller: true }),
      product("deal", { dealOfDay: true }),
      product("featured", { featured: true }),
    ];
    expect(selectFeaturedSlides(list, 3).map((p) => p.id)).toEqual([
      "featured",
      "tendencia",
      "deal",
    ]);
  });

  it("não repete produtos nem inclui produtos sem imagem", () => {
    const list = [
      product("a", { featured: true, bestseller: true }),
      product("sem-imagem", { featured: true, images: [] }),
      product("b"),
    ];
    expect(selectFeaturedSlides(list, 5).map((p) => p.id)).toEqual(["a", "b"]);
  });
});
