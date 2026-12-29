"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { useCategories } from "@/context/CategoriesContext";
import { categoryHref } from "@/lib/categories";
import { cn } from "@/lib/utils";

/**
 * Faixa/menu principal de categorias (dinâmico: `GET /api/categories/tree`).
 *
 * Desktop (`lg+`): cada categoria raiz abre um mega menu em colunas com as
 * subcategorias (nível 2) e respetivos netos (nível 3); fecha ao sair/clicar
 * fora ou Escape.
 * Mobile: faixa horizontal com scroll; no toque navega para a página da
 * categoria (que lista as subcategorias) e `/categorias` tem navegação
 * expansível própria.
 */
export function CategoryStrip({ hiddenOn }: { hiddenOn?: string[] }) {
  const pathname = usePathname();
  const { tree } = useCategories();
  const [pastTiles, setPastTiles] = useState(false);
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const isHome = pathname === "/";

  useEffect(() => {
    if (!isHome) return;
    const tiles = document.getElementById("categorias-home");
    if (!tiles) return;
    const check = () => setPastTiles(tiles.getBoundingClientRect().bottom < 0);
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [isHome]);

  useEffect(() => {
    const onPointer = (event: MouseEvent | TouchEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenSlug(null);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenSlug(null);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("touchstart", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("touchstart", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  if (hiddenOn?.some((route) => pathname === route || pathname.startsWith(route + "/"))) {
    return null;
  }

  const hidden = isHome && !pastTiles;
  const openCategory = tree.find((c) => c.slug === openSlug) ?? null;

  return (
    <nav
      ref={navRef}
      aria-label="Categorias"
      className={cn("relative border-t border-white/20", hidden && "border-transparent")}
      onMouseLeave={() => setOpenSlug(null)}
    >
      <div
        className={cn(
          "overflow-hidden transition-all duration-300 ease-out",
          hidden ? "invisible max-h-0 opacity-0" : "visible max-h-14 opacity-100",
        )}
      >
        <div className="container-nsm relative">
          {/* Indício de que a faixa continua para a direita (só mobile). */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-black/25 to-transparent sm:hidden"
          />
          <ul className="no-scrollbar flex gap-1 overflow-x-auto px-2 py-1.5">
            <li className="shrink-0">
              <Link
                href="/categorias"
                className={cn(
                  "flex items-center whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[13px] font-semibold transition sm:px-3 sm:text-sm",
                  pathname === "/categorias"
                    ? "bg-white/20 text-white"
                    : "text-white/95 hover:bg-white/15 hover:text-white",
                )}
              >
                Categorias
              </Link>
            </li>
            {tree.map((cat) => {
              const hasChildren = Boolean(cat.children && cat.children.length > 0);
              return (
                <li key={cat.slug} className="shrink-0">
                  <Link
                    href={categoryHref(cat)}
                    onMouseEnter={() => {
                      if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
                        setOpenSlug(hasChildren ? cat.slug : null);
                      }
                    }}
                    onFocus={() => setOpenSlug(hasChildren ? cat.slug : null)}
                    aria-expanded={hasChildren ? openSlug === cat.slug : undefined}
                    className="flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-white/90 transition hover:bg-white/15 hover:text-white sm:px-3 sm:text-sm"
                  >
                    {cat.name}
                    {hasChildren && (
                      <ChevronDown
                        className={cn(
                          "hidden size-3 opacity-70 transition-transform lg:block",
                          openSlug === cat.slug && "rotate-180",
                        )}
                        aria-hidden
                      />
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Mega menu (apenas desktop) */}
      {openCategory && (openCategory.children?.length ?? 0) > 0 && !hidden && (
        <div
          className="absolute inset-x-0 top-full z-50 hidden border-t border-slate-200 bg-surface shadow-xl lg:block"
          onMouseEnter={() => setOpenSlug(openCategory.slug)}
        >
          <div className="container-nsm grid max-h-[72vh] grid-cols-[230px_minmax(0,1fr)] gap-6 overflow-y-auto py-6">
            <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
              <div className="relative mb-3 aspect-[4/3] overflow-hidden rounded-xl bg-slate-100">
                {openCategory.image ? (
                  <Image
                    src={openCategory.image}
                    alt={openCategory.name}
                    fill
                    sizes="220px"
                    className="object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm font-bold text-slate-400">
                    {openCategory.name}
                  </div>
                )}
              </div>
              <p className="font-display text-base font-extrabold text-slate-900">{openCategory.name}</p>
              <p className="mt-1 line-clamp-2 text-xs text-slate-500">{openCategory.description}</p>
              <Link
                href={categoryHref(openCategory)}
                className="mt-3 inline-flex text-xs font-bold text-primary-700 hover:underline"
              >
                Ver tudo em {openCategory.name} →
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 xl:grid-cols-4">
              {(openCategory.children ?? []).map((sub) => (
                <div key={sub.slug} className="min-w-0">
                  <Link
                    href={categoryHref(sub)}
                    className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 hover:text-primary-700"
                  >
                    <span className="truncate">{sub.name}</span>
                  </Link>
                  {sub.children && sub.children.length > 0 && (
                    <ul className="mt-1.5 space-y-1 border-l border-slate-100 pl-3">
                      {sub.children.slice(0, 8).map((third) => (
                        <li key={third.slug}>
                          <Link
                            href={categoryHref(third)}
                            className="block truncate text-xs text-slate-600 hover:text-primary-700"
                          >
                            {third.name}
                          </Link>
                        </li>
                      ))}
                      {sub.children.length > 8 && (
                        <li>
                          <Link
                            href={categoryHref(sub)}
                            className="text-xs font-semibold text-primary-700 hover:underline"
                          >
                            +{sub.children.length - 8} mais
                          </Link>
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
