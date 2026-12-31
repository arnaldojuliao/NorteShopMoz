"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, SlidersHorizontal, X } from "lucide-react";
import { ProductListing } from "@/components/product/ProductListing";
import { ProductImage } from "@/components/product/ProductImage";
import { Button } from "@/components/ui/Button";
import { apiGet } from "@/lib/api";
import { categoryHref } from "@/lib/categories";
import type { Category, CategoryProductsPage } from "@/lib/types";

interface Props {
  initialCategory: Category;
  initialProducts: CategoryProductsPage;
}

export default function CategoryPageClient({ initialCategory, initialProducts }: Props) {
  const category = initialCategory;
  const [productsPage, setProductsPage] = useState(initialProducts);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [brand, setBrand] = useState("");
  const [q, setQ] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const path = category.path && category.path.length > 0
    ? category.path
    : [{ slug: category.slug, name: category.name }];

  const children = useMemo(() => category.children ?? [], [category.children]);

  async function load(page = 0, overrides?: Partial<{ sort: string; minPrice: string; maxPrice: string; brand: string; q: string }>) {
    setLoading(true);
    setError(null);
    const nextSort = overrides?.sort ?? sort;
    const nextMin = overrides?.minPrice ?? minPrice;
    const nextMax = overrides?.maxPrice ?? maxPrice;
    const nextBrand = overrides?.brand ?? brand;
    const nextQ = overrides?.q ?? q;
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("size", String(productsPage.size || 24));
    if (nextSort) params.set("sort", nextSort);
    if (nextMin) params.set("minPrice", nextMin);
    if (nextMax) params.set("maxPrice", nextMax);
    if (nextBrand) params.set("brand", nextBrand);
    if (nextQ) params.set("q", nextQ);
    try {
      const { data } = await apiGet<{ data: CategoryProductsPage }>(
        `/api/categories/${encodeURIComponent(category.slug)}/products?${params.toString()}`,
        0,
        true,
      );
      setProductsPage(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar os produtos.");
    } finally {
      setLoading(false);
    }
  }

  function applyFilters(event?: React.FormEvent) {
    event?.preventDefault();
    void load(0);
    setFiltersOpen(false);
  }

  function clearFilters() {
    setSort("");
    setMinPrice("");
    setMaxPrice("");
    setBrand("");
    setQ("");
    void load(0, { sort: "", minPrice: "", maxPrice: "", brand: "", q: "" });
  }

  return (
    <div className="container-nsm py-5">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1 text-xs text-slate-500">
        <Link href="/" className="hover:text-primary-700">Início</Link>
        {path.map((step, index) => (
          <span key={`${step.slug}-${index}`} className="flex items-center gap-1">
            <ChevronRight className="size-3 text-slate-300" aria-hidden />
            {index === path.length - 1 ? (
              <span className="font-semibold text-slate-700">{step.name}</span>
            ) : (
              <Link href={categoryHref({ slug: step.slug, path: path.slice(0, index + 1) })} className="hover:text-primary-700">
                {step.name}
              </Link>
            )}
          </span>
        ))}
      </nav>

      {/* Banner */}
      <div className="relative mb-6 overflow-hidden rounded-2xl">
        <div className="relative aspect-[3/1] min-h-36 sm:aspect-[4/1]">
          <ProductImage
            src={category.image}
            alt={category.name}
            fill
            priority
            sizes="100vw"
            label={category.name}
            imgClassName="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-navy-950/85 via-navy-950/50 to-transparent" />
        </div>
        <div className="absolute inset-0 flex items-center">
          <div className="container-nsm">
            <h1 className="mt-1 font-display text-2xl font-extrabold text-white sm:text-3xl">
              {category.name}
            </h1>
            <p className="mt-1 max-w-md text-sm text-white/80">{category.description}</p>
          </div>
        </div>
      </div>

      {/* Subcategorias (filhos) */}
      {children.length > 0 && (
        <section aria-label="Subcategorias" className="mb-6">
          <h2 className="mb-3 font-display text-lg font-bold text-slate-900">
            Subcategorias de {category.name}
          </h2>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-4 sm:gap-4 lg:grid-cols-6">
            {children.map((child) => (
              <Link
                key={child.slug}
                href={categoryHref(child)}
                className="group flex w-28 shrink-0 flex-col items-center gap-2 text-center sm:w-auto"
              >
                <span className="relative block size-24 overflow-hidden rounded-full border border-slate-100 bg-slate-100 sm:size-full sm:aspect-square">
                  <ProductImage
                    src={child.image}
                    alt={child.name}
                    fill
                    sizes="120px"
                    label={child.name}
                    imgClassName="object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </span>
                <span className="line-clamp-2 text-xs font-semibold leading-tight text-slate-700 group-hover:text-primary-700">
                  {child.name}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Filtros + ordenação */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-600">
          {productsPage.totalItems}{" "}
          {productsPage.totalItems === 1 ? "produto" : "produtos"}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              void load(0, { sort: e.target.value });
            }}
            aria-label="Ordenar produtos"
            className="h-12 rounded-xl border border-border-control bg-surface px-3 text-base font-medium text-slate-800 focus:border-primary-600 focus:outline-none focus:ring-4 focus:ring-primary-500/25 sm:h-11 sm:text-sm"
          >
            <option value="">Relevância</option>
            <option value="price-asc">Preço: menor primeiro</option>
            <option value="price-desc">Preço: maior primeiro</option>
            <option value="rating">Melhor avaliação</option>
            <option value="sold">Mais vendidos</option>
          </select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
          >
            <SlidersHorizontal className="size-3.5" /> Filtros
          </Button>
        </div>
      </div>

      {filtersOpen && (
        <form
          onSubmit={applyFilters}
          className="mb-5 grid gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <label className="text-[13px] font-semibold text-slate-700">
            Pesquisar
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nome do produto…"
              className="mt-1 h-12 w-full rounded-xl border border-border-control bg-surface px-3 text-base font-normal text-slate-900 placeholder:text-slate-500 focus:border-primary-600 focus:outline-none focus:ring-4 focus:ring-primary-500/25 sm:h-11 sm:text-sm"
            />
          </label>
          <label className="text-[13px] font-semibold text-slate-700">
            Preço mínimo (MT)
            <input
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              type="number"
              inputMode="numeric"
              min="0"
              className="mt-1 h-12 w-full rounded-xl border border-border-control bg-surface px-3 text-base font-normal text-slate-900 placeholder:text-slate-500 focus:border-primary-600 focus:outline-none focus:ring-4 focus:ring-primary-500/25 sm:h-11 sm:text-sm"
            />
          </label>
          <label className="text-[13px] font-semibold text-slate-700">
            Preço máximo (MT)
            <input
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              type="number"
              inputMode="numeric"
              min="0"
              className="mt-1 h-12 w-full rounded-xl border border-border-control bg-surface px-3 text-base font-normal text-slate-900 placeholder:text-slate-500 focus:border-primary-600 focus:outline-none focus:ring-4 focus:ring-primary-500/25 sm:h-11 sm:text-sm"
            />
          </label>
          <label className="text-[13px] font-semibold text-slate-700">
            Marca
            <input
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="Ex.: NSM"
              className="mt-1 h-12 w-full rounded-xl border border-border-control bg-surface px-3 text-base font-normal text-slate-900 placeholder:text-slate-500 focus:border-primary-600 focus:outline-none focus:ring-4 focus:ring-primary-500/25 sm:h-11 sm:text-sm"
            />
          </label>
          <div className="flex items-end gap-2">
            <Button type="submit" size="sm" loading={loading}>Aplicar</Button>
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              <X className="size-3.5" /> Limpar
            </Button>
          </div>
        </form>
      )}

      {error && (
        <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 gap-1.5 max-sm:-mx-1 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-busy="true" aria-label="A carregar produtos">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-2xl border border-border bg-surface">
              <div className="aspect-square animate-pulse bg-slate-100" />
              <div className="space-y-2 p-2 sm:p-2.5">
                <div className="h-3.5 w-4/5 animate-pulse rounded bg-slate-100" />
                <div className="h-3 w-3/5 animate-pulse rounded bg-slate-100" />
                <div className="h-5 w-2/5 animate-pulse rounded bg-slate-100" />
                <div className="h-10 w-full animate-pulse rounded-xl bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : productsPage.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 px-6 py-12 text-center">
          <p className="font-medium text-slate-700">Nenhum produto nesta categoria.</p>
          <Button href="/explore" variant="outline" size="sm" className="mt-4">
            Explorar todo o catálogo
          </Button>
        </div>
      ) : (
        <ProductListing products={productsPage.items} />
      )}

      {productsPage.totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={productsPage.page <= 0 || loading}
            onClick={() => void load(productsPage.page - 1)}
          >
            Anterior
          </Button>
          <span className="px-2 text-xs text-slate-500">
            Página {productsPage.page + 1} de {productsPage.totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!productsPage.hasNext || loading}
            onClick={() => void load(productsPage.page + 1)}
          >
            Seguinte
          </Button>
        </div>
      )}
    </div>
  );
}
