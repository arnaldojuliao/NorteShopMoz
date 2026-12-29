import type { Category } from "@/lib/types";
import categoryTreeData from "@/lib/data/category-tree.json";

/**
 * Árvore de categorias de demonstração (fallback quando a API está
 * indisponível em desenvolvimento). Espelha a árvore semeada no backend
 * (`seed/category-tree.json` + coleções dinâmicas) para que a experiência
 * local — mobile e desktop — seja igual à de produção.
 */
export const localCategoryTree = categoryTreeData as Category[];
