import { newCategories } from "@/lib/new-categories";

/**
 * Categorias do carril visual da homepage (`#categorias-home`).
 *
 * Derivada da taxonomia canónica (`new-categories.ts`): a ordem e os nomes são
 * os mesmos do catálogo do backend, e cada tile aponta para `/categoria/<slug>`
 * (página real do catálogo).
 */
export interface HomeCategory {
  slug: string;
  name: string;
  image: string;
  href: string;
}

export const homeCategories: HomeCategory[] = newCategories.map((c) => ({
  slug: c.slug,
  name: c.name,
  image: c.image,
  href: `/category/${c.slug}`,
}));
