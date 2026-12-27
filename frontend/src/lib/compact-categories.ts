import { newCategories } from "@/lib/new-categories";

/**
 * Faixa de categorias do cabeçalho — as 23 categorias da loja.
 *
 * Os `href` apontam para slugs REAIS do catálogo do backend
 * (`/categoria/<slug>`); a lista vem de `new-categories.ts` para não duplicar
 * a taxonomia.
 */
export interface CompactCategory {
  id: string;
  label: string;
  href: string;
}

export const compactCategories: CompactCategory[] = newCategories.map((c) => ({
  id: c.slug,
  label: c.name,
  href: `/categoria/${c.slug}`,
}));
