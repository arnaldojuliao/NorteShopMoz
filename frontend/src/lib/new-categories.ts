import type { Category } from "@/lib/types";

/**
 * Taxonomia da loja — **espelho do catálogo do backend** (23 categorias).
 *
 * A lista vem de `GET /api/categories`. Manter os slugs iguais aos do backend
 * não é cosmético: a página `/categoria/<slug>` procura a categoria no
 * repositório e devolve 404 quando não a encontra. Ao adicionar categorias no
 * backend, acrescentar aqui a mesma slug (e o mesmo nome).
 */
export const newCategories: Category[] = [
  {
    slug: "so-para-voce",
    name: "Só para você",
    emoji: "",
    image: "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?auto=format&fit=crop&w=800&q=70",
    description: "Seleção especial de produtos para você.",
  },
  {
    slug: "novidades",
    name: "Novidades",
    emoji: "",
    image: "https://images.unsplash.com/photo-1607083206968-13611e3d76db?auto=format&fit=crop&w=800&q=70",
    description: "Produtos que acabaram de chegar à loja.",
  },
  {
    slug: "em-promocao",
    name: "Em promoção",
    emoji: "",
    image: "https://images.unsplash.com/photo-1607082349566-187342175e2f?auto=format&fit=crop&w=800&q=70",
    description: "Descontos imperdíveis por tempo limitado.",
  },
  {
    slug: "roupas-femininas",
    name: "Roupas femininas",
    emoji: "",
    image: "https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=800&q=70",
    description: "Vestidos, blusas, saias e roupa feminina.",
  },
  {
    slug: "criancas",
    name: "Crianças",
    emoji: "",
    image: "https://images.unsplash.com/photo-1503454537195-1dcabb73ffb9?auto=format&fit=crop&w=800&q=70",
    description: "Roupa, calçado e acessórios para crianças.",
  },
  {
    slug: "curva",
    name: "Curva",
    emoji: "",
    image: "https://images.unsplash.com/photo-1539008835657-9e8e9680c956?auto=format&fit=crop&w=800&q=70",
    description: "Moda plus size e looks para todos os corpos.",
  },
  {
    slug: "roupas-masculinas",
    name: "Roupas masculinas",
    emoji: "",
    image: "https://images.unsplash.com/photo-1556909114-f6e7ad7d3136?auto=format&fit=crop&w=800&q=70",
    description: "Camisas, t-shirts, calças e roupa masculina.",
  },
  {
    slug: "roupa-intima-e-pijamas",
    name: "Roupa íntima e pijamas",
    emoji: "",
    image: "https://images.unsplash.com/photo-1595777457583-95e059d581b8?auto=format&fit=crop&w=800&q=70",
    description: "Roupa íntima, pijamas e meias.",
  },
  {
    slug: "sapatos",
    name: "Sapatos",
    emoji: "",
    image: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=800&q=70",
    description: "Ténis, sandálias, sapatos sociais e chinelos.",
  },
  {
    slug: "casa-e-decoracao",
    name: "Casa e decoração",
    emoji: "",
    image: "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=800&q=70",
    description: "Decoração, mobiliário, cozinha e artigos para casa.",
  },
  {
    slug: "joias-e-acessorios",
    name: "Joias e acessórios",
    emoji: "",
    image: "https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?auto=format&fit=crop&w=800&q=70",
    description: "Joias, relógios, óculos e acessórios.",
  },
  {
    slug: "beleza-e-saude",
    name: "Beleza e saúde",
    emoji: "",
    image: "https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=800&q=70",
    description: "Perfumes, cuidados de pele, cabelo e maquilhagem.",
  },
  {
    slug: "bebe-e-maternidade",
    name: "Bebê e maternidade",
    emoji: "",
    image: "https://images.unsplash.com/photo-1519238263530-99bdd11df2ea?auto=format&fit=crop&w=800&q=70",
    description: "Roupa e artigos para bebê e mamã.",
  },
  {
    slug: "esportes-e-atividades-ao-ar-livre",
    name: "Esportes e atividades ao ar livre",
    emoji: "",
    image: "https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=800&q=70",
    description: "Roupa e equipamento para desporto e ar livre.",
  },
  {
    slug: "bolsas-e-malas",
    name: "Bolsas e malas",
    emoji: "",
    image: "https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=800&q=70",
    description: "Bolsas, mochilas, malas e carteiras.",
  },
  {
    slug: "artigos-texteis-para-o-lar",
    name: "Artigos têxteis para o lar",
    emoji: "",
    image: "https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=800&q=70",
    description: "Roupa de cama, cortinas, mantas e têxteis.",
  },
  {
    slug: "celulares-e-acessorios",
    name: "Celulares e acessórios",
    emoji: "",
    image: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=70",
    description: "Smartphones, capas, cabos e acessórios.",
  },
  {
    slug: "eletronicos",
    name: "Eletrônicos",
    emoji: "",
    image: "https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=800&q=70",
    description: "TV, áudio, informática e eletrónica.",
  },
  {
    slug: "brinquedos-e-jogos",
    name: "Brinquedos e jogos",
    emoji: "",
    image: "https://images.unsplash.com/photo-1503454537195-1dcabb73ffb9?auto=format&fit=crop&w=800&q=70",
    description: "Brinquedos educativos, jogos e diversão.",
  },
  {
    slug: "ferramentas-e-artigos-para-casa",
    name: "Ferramentas e artigos para casa",
    emoji: "",
    image: "https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=800&q=70",
    description: "Ferramentas, bricolage e utensílios para casa.",
  },
  {
    slug: "eletrodomesticos",
    name: "Eletrodomésticos",
    emoji: "",
    image: "https://images.unsplash.com/photo-1574269909862-7e1d70bb8078?auto=format&fit=crop&w=800&q=70",
    description: "Pequenos e grandes eletrodomésticos.",
  },
  {
    slug: "artigos-para-escritorio-e-escola",
    name: "Artigos para escritório e escola",
    emoji: "",
    image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=800&q=70",
    description: "Material escolar, escritório e papelaria.",
  },
  {
    slug: "automotivo",
    name: "Automotivo",
    emoji: "",
    image: "https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=800&q=70",
    description: "Acessórios e produtos para o automóvel.",
  },
];

export function getNewCategory(slug: string): Category | undefined {
  return newCategories.find((c) => c.slug === slug);
}

export function newCategoryEmoji(slug: string): string {
  return newCategories.find((c) => c.slug === slug)?.emoji ?? "";
}
