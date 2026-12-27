import type { Category, CategoryRef } from "@/lib/types";

/** URL canónica de uma categoria (com os antepassados no path). */
export function categoryHref(category: Pick<Category, "slug" | "path">): string {
  if (category.path && category.path.length > 0) {
    return `/category/${category.path.map((p) => p.slug).join("/")}`;
  }
  return `/category/${category.slug}`;
}

/** URL canónica a partir de um caminho de refs (ex.: breadcrumb). */
export function categoryPathHref(path: CategoryRef[]): string {
  return `/category/${path.map((p) => p.slug).join("/")}`;
}

/** Achata uma árvore de categorias (DFS, preservando ordem). */
export function flattenCategoryTree(tree: Category[]): Category[] {
  const out: Category[] = [];
  const walk = (nodes: Category[]) => {
    for (const node of nodes) {
      out.push(node);
      if (node.children?.length) walk(node.children);
    }
  };
  walk(tree);
  return out;
}

/** Encontra uma categoria (qualquer nível) na árvore pelo slug. */
export function findCategoryInTree(tree: Category[], slug: string): Category | undefined {
  for (const node of tree) {
    if (node.slug === slug) return node;
    if (node.children?.length) {
      const found = findCategoryInTree(node.children, slug);
      if (found) return found;
    }
  }
  return undefined;
}

/** Navega até à categoria pelo caminho completo (ex.: ["roupas-femininas","vestidos","vestidos-longos"]). */
export function findCategoryBySlugPath(tree: Category[], slugs: string[]): Category | undefined {
  if (slugs.length === 0) return undefined;
  const current: Category | undefined = tree.find((c) => c.slug === slugs[slugs.length - 1]);
  return current;
}

/** Caminho de refs de uma categoria (usa path da API ou reconstrói pela árvore). */
export function categoryRefsPath(tree: Category[], category: Category): CategoryRef[] {
  if (category.path && category.path.length > 0) return category.path;
  const leaf = findCategoryInTree(tree, category.slug);
  if (leaf?.path && leaf.path.length > 0) return leaf.path;
  return [{ slug: category.slug, name: category.name }];
}
