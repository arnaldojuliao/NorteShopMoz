"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight, Zap, Package } from "lucide-react";
import { ProductImage } from "@/components/product/ProductImage";
import { useCategories } from "@/context/CategoriesContext";
import { categoryHref } from "@/lib/categories";
import { cn } from "@/lib/utils";
import type { Category, Product } from "@/lib/types";

interface Tile {
  key: string;
  name: string;
  image: string;
  href: string;
  hasDeals?: boolean;
}

/**
 * Página `/categorias` (dinâmica — árvore de `GET /api/categories/tree`).
 *
 * - Mobile: acordeão expansível por categoria principal (botão Voltar para
 *   fechar) com as subcategorias em grelha a largura total.
 * - Tablet/desktop: lista lateral sticky das categorias principais + grelha
 *   de subcategorias à direita.
 */
export default function CategoriesPageClient({
  initialTree,
  initialProducts,
}: {
  initialCategories?: Category[];
  initialTree: Category[];
  initialProducts: Product[];
}) {
  const { tree: liveTree } = useCategories();
  // Se o HTML pré-renderizado no build tiver caído no fallback sem filhos,
  // usa a árvore fresca carregada no cliente para mostrar as subcategorias.
  const tree = liveTree.some((c) => (c.children?.length ?? 0) > 0) ? liveTree : initialTree;
  const products = initialProducts;
  const [selected, setSelected] = useState<string>("todos");
  const [expanded, setExpanded] = useState<string | null>(null);

  const dealSlugs = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.dealOfDay || (p.oldPrice != null && p.oldPrice > p.price)) set.add(p.category);
    }
    return set;
  }, [products]);

  const activeRoot = selected === "todos" ? null : tree.find((c) => c.slug === selected) ?? null;
  const mobileRoot = expanded ? tree.find((c) => c.slug === expanded) ?? null : null;

  const tilesFor = (root: Category | null): Tile[] => {
    if (!root) {
      return tree.map((d) => ({
        key: d.slug,
        name: d.name,
        image: d.image,
        href: categoryHref(d),
        hasDeals: d.productCount ? d.productCount > 0 && hasDealInTree(d, dealSlugs) : false,
      }));
    }
    const children = root.children ?? [];
    if (children.length === 0) {
      return [
        {
          key: root.slug,
          name: root.name,
          image: root.image,
          href: categoryHref(root),
          hasDeals: hasDealInTree(root, dealSlugs),
        },
      ];
    }
    return children.map((s) => ({
      key: s.slug,
      name: s.name,
      image: s.image || root.image,
      href: categoryHref(s),
      hasDeals: hasDealInTree(s, dealSlugs),
    }));
  };

  const desktopTiles = tilesFor(activeRoot);
  const selectedName = activeRoot?.name ?? "Categorias";

  return (
    <div className="container-nsm py-6 pb-36 sm:pb-28 lg:py-6 lg:pb-4">
      {/* ── Mobile: acordeão expansível ─────────────────────────────────── */}
      <div className="lg:hidden">
        {mobileRoot ? (
          <>
            <button
              type="button"
              onClick={() => setExpanded(null)}
              className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-surface px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              <ArrowLeft className="size-3.5" /> Voltar às categorias
            </button>
            <h1 className="font-display text-xl font-extrabold text-slate-900">{mobileRoot.name}</h1>
            <p className="mb-4 mt-0.5 text-xs text-slate-500">{mobileRoot.description}</p>
            <SubcategoryGrid tiles={tilesFor(mobileRoot)} />
          </>
        ) : (
          <>
            <div className="mb-4">
              <h1 className="font-display text-xl font-extrabold leading-tight text-slate-900">
                Comprar por categoria
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                Toque numa categoria para ver as subcategorias
              </p>
            </div>
            <ul className="space-y-2">
              {tree.map((cat) => (
                <li key={cat.slug}>
                  <button
                    type="button"
                    onClick={() => setExpanded(cat.slug)}
                    className="flex w-full items-center gap-3 rounded-2xl border border-slate-100 bg-surface p-3 text-left transition hover:border-primary-200"
                  >
                    <span className="relative block size-14 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                      <ProductImage
                        src={cat.image}
                        alt=""
                        fill
                        sizes="56px"
                        label={cat.name}
                        imgClassName="object-cover"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                        <span className="truncate">{cat.name}</span>
                      </span>
                      {cat.children && cat.children.length > 0 && (
                        <span className="mt-0.5 line-clamp-1 block text-xs text-slate-500">
                          {cat.children.slice(0, 4).map((c) => c.name).join(" · ")}
                        </span>
                      )}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* ── Desktop/tablet: sidebar + grelha de subcategorias ───────────── */}
      <div className="hidden gap-8 lg:flex">
        <aside className="w-56 shrink-0">
          <nav
            aria-label="Categorias"
            className="sticky top-[calc(var(--scroll-padding-top)+1rem)] max-h-[calc(100dvh_-_var(--scroll-padding-top)_-_2rem)] overflow-y-auto rounded-2xl border border-slate-100 bg-slate-50/70 p-3"
          >
            <button
              type="button"
              onClick={() => setSelected("todos")}
              className={cn(
                "mb-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition",
                selected === "todos"
                  ? "bg-primary-50 text-primary-700 shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
              )}
            >
              Todas as categorias
            </button>
            <ul className="space-y-1">
              {tree.map((cat) => (
                <li key={cat.slug}>
                  <button
                    type="button"
                    onClick={() => setSelected(cat.slug)}
                    aria-current={cat.slug === selected ? "true" : undefined}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition",
                      cat.slug === selected
                        ? "bg-primary-50 text-primary-700 shadow-sm"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                    )}
                  >
                    <span className="min-w-0 truncate">{cat.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          <div className="mb-4">
            <h1 className="font-display text-2xl font-extrabold leading-tight text-slate-900 sm:text-3xl">
              Comprar por categoria
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {selected === "todos"
                ? "Explore todas as categorias da loja"
                : `Subcategorias de ${selectedName}`}
            </p>
          </div>
          <SubcategoryGrid tiles={desktopTiles} />
        </main>
      </div>
    </div>
  );
}

function hasDealInTree(category: Category, dealSlugs: Set<string>): boolean {
  if (dealSlugs.has(category.slug)) return true;
  return (category.children ?? []).some((c) => hasDealInTree(c, dealSlugs));
}

function SubcategoryGrid({ tiles }: { tiles: Tile[] }) {
  if (tiles.length === 0) {
    return (
      <div className="py-12 text-center">
        <Package className="mx-auto mb-3 size-10 text-slate-300" />
        <p className="text-sm text-slate-500">Nenhuma subcategoria disponível.</p>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-4 sm:gap-x-4 sm:gap-y-5 lg:grid-cols-5 xl:grid-cols-6">
      {tiles.map((tile) => (
        <Link
          key={tile.key}
          href={tile.href}
          className="group flex flex-col items-center gap-2 text-center"
        >
          <div className="relative w-full max-w-[7rem]">
            <div className="relative aspect-square overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-100 transition group-hover:ring-primary-200">
              <ProductImage
                src={tile.image}
                alt={tile.name}
                fill
                sizes="(max-width: 640px) 26vw, (max-width: 1024px) 18vw, 14vw"
                label={tile.name}
                imgClassName="object-cover transition-transform duration-300 group-hover:scale-105"
              />
            </div>
            {tile.hasDeals && (
              <span className="absolute left-1/2 top-0 flex -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 whitespace-nowrap rounded-full bg-danger px-1.5 py-0.5 text-xs font-bold text-white shadow-sm">
                <Zap className="size-2.5" aria-hidden />
                Ofertas
              </span>
            )}
          </div>
          <p className="line-clamp-2 px-0.5 text-xs font-medium leading-snug text-slate-700 transition-colors group-hover:text-primary-700 sm:text-xs">
            {tile.name}
          </p>
        </Link>
      ))}
    </div>
  );
}
