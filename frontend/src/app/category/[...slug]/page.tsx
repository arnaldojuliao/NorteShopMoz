import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { repo } from "@/lib/repo";
import CategoryPageClient from "./CategoryPageClient";
import { isValidImageSrc, serializeJsonLd } from "@/lib/utils";
import { site } from "@/config/site";
import { envOr } from "@/lib/env";
import { categoryHref } from "@/lib/categories";
import type { Category } from "@/lib/types";

const SITE_URL = envOr(process.env.NEXT_PUBLIC_SITE_URL, site.url);

interface PageProps {
  params: Promise<{ slug: string[] }>;
}

// Sem pré-geração estática (tal como a home): no modo Cloudflare sem R2 o
// cache de Static Assets é só de leitura e não revalida em runtime — renderizar
// estas páginas em cada pedido evita o erro «Page changed from static to
// dynamic at runtime» (500) e mantém o catálogo atualizado sem novo deploy.
// Com R2/ISR ativo pode voltar a `generateStaticParams` + revalidate.
export const dynamic = "force-dynamic";

async function resolveCategory(slugs: string[]): Promise<Category | null> {
  const last = slugs[slugs.length - 1];
  const category = await repo.getCategoryBySlug(last);
  if (!category) return null;
  const canonical = categoryHref(category);
  const requested = `/category/${slugs.join("/")}`;
  if (canonical !== requested && slugs.length > 1) {
    // caminho antigo/incompleto → redireciona para o canónico
    redirect(canonical);
  }
  return category;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const category = await resolveCategory(slug);
  if (!category) return { title: "Categoria não encontrada" };
  const ogImage = isValidImageSrc(category.image)
    ? [{ url: category.image, width: 800, height: 600 }]
    : undefined;
  const canonical = categoryHref(category);
  return {
    title: `${category.name} — Comprar online em Moçambique`,
    description: `${category.description} Compre ${category.name.toLowerCase()} online na NorteShopMoz com entrega para todo Moçambique.`,
    alternates: { canonical },
    openGraph: {
      title: `${category.name} · NorteShopMoz`,
      description: category.description,
      url: canonical,
      ...(ogImage ? { images: ogImage } : {}),
    },
  };
}

export default async function CategoryPage({ params }: PageProps) {
  const { slug } = await params;
  const category = await resolveCategory(slug);
  if (!category) notFound();

  const productsPage = await repo.getCategoryProducts(category.slug, { page: 0, size: 24 });

  const canonical = categoryHref(category);
  const path = category.path && category.path.length > 0
    ? category.path
    : [{ slug: category.slug, name: category.name }];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: `${category.name} — Comprar online em Moçambique`,
            description: category.description,
            url: `${SITE_URL}${canonical}`,
            mainEntity: {
              "@type": "ItemList",
              itemListElement: productsPage.items.slice(0, 30).map((p, i) => ({
                "@type": "ListItem",
                position: i + 1,
                name: p.name,
                url: `${SITE_URL}/produto/${p.slug}`,
                ...(isValidImageSrc(p.images[0]) ? { image: p.images[0] } : {}),
                offers: { "@type": "Offer", priceCurrency: "MZN", price: p.price },
              })),
            },
          }),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Início", item: SITE_URL },
              ...path.map((step, i) => ({
                "@type": "ListItem",
                position: i + 2,
                name: step.name,
                item: `${SITE_URL}/category/${path.slice(0, i + 1).map((p) => p.slug).join("/")}`,
              })),
            ],
          }),
        }}
      />
      <CategoryPageClient
        initialCategory={category}
        initialProducts={productsPage}
      />
    </>
  );
}
