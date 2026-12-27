"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { apiGet } from "@/lib/api";
import { flattenCategoryTree } from "@/lib/categories";
import type { Category } from "@/lib/types";
import { newCategories as localCategories } from "@/lib/new-categories";

interface CategoriesContextValue {
  tree: Category[];
  flat: Category[];
  loading: boolean;
  refresh: () => Promise<void>;
}

const CategoriesContext = createContext<CategoriesContextValue | null>(null);

/**
 * Árvore de categorias carregada uma vez da API (`GET /api/categories/tree`)
 * e partilhada por todos os menus/sugestões. A cache de `apiGet` evita
 * chamadas repetidas entre navegações.
 */
export function CategoriesProvider({ children }: { children: ReactNode }) {
  const [tree, setTree] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const { data } = await apiGet<{ data: Category[] }>("/api/categories/tree", 5 * 60_000);
      setTree(Array.isArray(data) && data.length > 0 ? data : localCategories);
    } catch {
      setTree(localCategories);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const flat = useMemo(() => flattenCategoryTree(tree), [tree]);

  const value = useMemo(
    () => ({ tree, flat, loading, refresh: load }),
    [tree, flat, loading, load],
  );

  return <CategoriesContext.Provider value={value}>{children}</CategoriesContext.Provider>;
}

export function useCategories(): CategoriesContextValue {
  const ctx = useContext(CategoriesContext);
  if (!ctx) {
    return { tree: [], flat: [], loading: false, refresh: async () => {} };
  }
  return ctx;
}
