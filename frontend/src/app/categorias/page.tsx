import type { Metadata } from "next";
import { repo } from "@/lib/repo";
import CategoriesPageClient from "./CategoriesPageClient";
import { serializeJsonLd } from "@/lib/utils";
import { site } from "@/config/site";
import { envOr } from "@/lib/env";
import { categoryHref, flattenCategoryTree } from "@/lib/categories";

const SITE_URL = envOr(process.env.NEXT_PUBLIC_SITE_URL, site.url);

export const metadata: Metadata = {
  title: "Categorias — Comprar por categoria em Moçambique",
  description:
    "Explore todas as categorias da NorteShopMoz: roupas femininas e masculinas, sapatos, casa e decoração, beleza, eletrônicos, celulares, brinquedos, automotivo e mais.",
};

export default async function CategoriesPage() {
  const [categories, tree, products] = await Promise.all([
    repo.getCategories(),
    repo.getCategoryTree(),
    repo.getProducts(),
  ]);

  const itemListJsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Categorias — NorteShopMoz",
    url: `${SITE_URL}/categorias`,
    mainEntity: {
      "@type": "ItemList",
      itemListElement: flattenCategoryTree(tree)
        .filter((c) => !c.children || c.children.length === 0)
        .slice(0, 100)
        .map((c, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: c.name,
          url: `${SITE_URL}${categoryHref(c)}`,
        })),
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemListJsonLd) }}
      />
      <CategoriesPageClient
        initialCategories={categories}
        initialTree={tree}
        initialProducts={products}
      />
    </>
  );
}
