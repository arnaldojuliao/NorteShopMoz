import { describe, expect, it } from "vitest";
import { homeCategories } from "./home-categories";

describe("homeCategories", () => {
  it("mantém a lista e a ordem das 23 categorias da loja", () => {
    expect(homeCategories.map((c) => c.name)).toEqual([
      "Só para você",
      "Novidades",
      "Em promoção",
      "Roupas femininas",
      "Crianças",
      "Curva",
      "Roupas masculinas",
      "Roupa íntima e pijamas",
      "Sapatos",
      "Casa e decoração",
      "Joias e acessórios",
      "Beleza e saúde",
      "Bebê e maternidade",
      "Esportes e atividades ao ar livre",
      "Bolsas e malas",
      "Artigos têxteis para o lar",
      "Celulares e acessórios",
      "Eletrônicos",
      "Brinquedos e jogos",
      "Ferramentas e artigos para casa",
      "Eletrodomésticos",
      "Artigos para escritório e escola",
      "Automotivo",
    ]);
  });

  it("usa slugs únicos e destinos internos seguros", () => {
    const slugs = homeCategories.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(homeCategories.length);
    for (const category of homeCategories) {
      expect(category.href).toBe(`/category/${category.slug}`);
      expect(category.image).toMatch(/^https:\/\/images\.unsplash\.com\/photo-/);
    }
  });
});
