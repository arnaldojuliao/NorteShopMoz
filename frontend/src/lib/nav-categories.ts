import { newCategories } from "@/lib/new-categories";
import { getSubcategoriesByParent } from "@/lib/subcategories";

/**
 * Taxonomia de navegação de `/categorias` — derivada de `newCategories` (as 23
 * categorias do catálogo). Cada categoria aponta para a sua página real
 * (`/categoria/<slug>`); as subcategorias, quando existem, filtram por `?sub=`.
 */
export interface NavSubcategory {
  slug: string;
  name: string;
  image: string;
  href: string;
}

export interface NavCategory {
  slug: string;
  name: string;
  emoji: string;
  image: string;
  /** href quando a categoria aparece como tile na visão «Todos». */
  primaryHref: string;
  /** Slug real do catálogo. */
  catalog?: string;
  subcategories: NavSubcategory[];
}

export const navCategories: NavCategory[] = newCategories.map((c) => ({
  slug: c.slug,
  name: c.name,
  emoji: c.emoji,
  image: c.image,
  primaryHref: `/categoria/${c.slug}`,
  catalog: c.slug,
  subcategories: getSubcategoriesByParent(c.slug).map((s) => ({
    slug: s.slug,
    name: s.name,
    image: s.image,
    href: `/categoria/${c.slug}?sub=${s.slug}`,
  })),
}));

/** Nenhuma categoria é "especial" nesta taxonomia; mantido por compatibilidade. */
export const NAV_SPECIAL_SLUGS = new Set<string>();

export function getNavCategory(slug: string): NavCategory | undefined {
  return navCategories.find((c) => c.slug === slug);
}
