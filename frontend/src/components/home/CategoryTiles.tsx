"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ProductImage } from "@/components/product/ProductImage";
import { useCategories } from "@/context/CategoriesContext";
import { categoryHref } from "@/lib/categories";
import type { Category } from "@/lib/types";

/**
 * Carril visual de categorias da homepage — círculos («stories») com as
 * categorias principais, cada um ligado à respetiva página de categoria.
 */
export function CategoryTiles({ categories }: { categories: Category[] }) {
  const { tree: liveTree } = useCategories();
  const list = useMemo(() => {
    const hasChildren = (nodes: Category[]) => nodes.some((c) => (c.children?.length ?? 0) > 0);
    return hasChildren(liveTree) ? liveTree : categories;
  }, [liveTree, categories]);

  if (list.length === 0) return null;

  return (
    <section id="categorias-home" aria-label="Categorias" className="container-nsm">
      <h2 className="mb-2 font-display text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">
        Categorias
      </h2>
      <ul className="no-scrollbar flex gap-3 overflow-x-auto pb-1 sm:gap-4">
        {list.map((cat) => (
          <li key={cat.slug} className="shrink-0">
            <Link
              href={categoryHref(cat)}
              className="group flex w-[4.5rem] flex-col items-center gap-1.5 sm:w-24"
              title={cat.name}
            >
              <span className="relative block size-[4.5rem] overflow-hidden rounded-full border border-slate-200/70 bg-surface shadow-card transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-card-hover sm:size-24">
                <ProductImage
                  src={cat.image}
                  alt=""
                  fill
                  sizes="96px"
                  label={cat.name}
                  imgClassName="object-cover transition-transform duration-300 group-hover:scale-105"
                />
              </span>
              <span className="line-clamp-2 w-full text-center text-xs font-semibold leading-tight text-slate-700 transition-colors group-hover:text-primary-700">
                {cat.name}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
