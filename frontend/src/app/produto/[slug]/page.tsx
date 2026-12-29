import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { repo } from "@/lib/repo";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { Reveal } from "@/components/ui/Reveal";
import { ProductGallery } from "@/components/product/ProductGallery";
import { BuyBox } from "@/components/product/BuyBox";
import { ProductTabs } from "@/components/product/ProductTabs";
import { ProductGrid } from "@/components/product/ProductGrid";
import { isValidImageSrc, serializeJsonLd } from "@/lib/utils";
import { site } from "@/config/site";
import { envOr } from "@/lib/env";
import { categoryHref, categoryPathHref } from "@/lib/categories";

const SITE_URL = envOr(process.env.NEXT_PUBLIC_SITE_URL, site.url);

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const products = await repo.getProducts();
  return products.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await repo.getProduct(slug);
  if (!product) return { title: "Produto não encontrado" };

  // Só emite openGraph.images com uma imagem válida (URLs relativas rebentam
  // a resolução de metadados do Next).
  const ogImage = product.images.find(isValidImageSrc);
  return {
    title: product.name,
    description: product.shortDescription,
    alternates: { canonical: `/produto/${product.slug}` },
    openGraph: {
      title: `${product.name} — NorteShopMoz`,
      description: product.shortDescription,
      type: "website",
      ...(ogImage
        ? { images: [{ url: ogImage, width: 800, height: 800, alt: product.name }] }
        : {}),
    },
  };
}

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;
  const product = await repo.getProduct(slug);
  if (!product) notFound();

  const related = await repo.getRelated(product);
  const category = await repo.getCategory(product.category);

  const validImages = product.images.filter(isValidImageSrc);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.shortDescription,
    ...(validImages.length ? { image: validImages } : {}),
    brand: { "@type": "Brand", name: product.brand ?? "NorteShopMoz" },
    sku: product.id,
    offers: {
      "@type": "Offer",
      url: `${SITE_URL}/produto/${product.slug}`,
      priceCurrency: "MZN",
      price: product.price,
      availability: product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: "NorteShopMoz" },
    },
    // Sem avaliações reais não se emite aggregateRating: dados inventados no
    // JSON-LD violam as diretrizes do Google e podem gerar penalização.
    ...(product.ratingCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: product.rating,
            reviewCount: product.ratingCount,
          },
        }
      : {}),
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Início", item: SITE_URL },
      ...(category
        ? [
            {
              "@type": "ListItem",
              position: 2,
              name: category.name,
              item: `${SITE_URL}${categoryHref(category)}`,
            },
          ]
        : [
            {
              "@type": "ListItem",
              position: 2,
              name: "Produtos",
              item: `${SITE_URL}/explore`,
            },
          ]),
      {
        "@type": "ListItem",
        position: category ? 3 : 2,
        name: product.name,
        item: `${SITE_URL}/produto/${product.slug}`,
      },
    ],
  };

  const categoryTrail = category?.path?.length
    ? category.path
    : category
      ? [{ slug: category.slug, name: category.name }]
      : [];
  const categoryUrl = category ? categoryHref(category) : undefined;

  return (
    <div className="container-nsm pb-5 pt-0 max-lg:pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pt-5">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <nav
        aria-label="Trilho de navegação"
        className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500 sm:mt-5 sm:text-sm"
      >
        <Link
          href="/"
          className="rounded font-medium text-slate-600 transition hover:text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
        >
          Início
        </Link>
        {categoryTrail.map((c, i) => (
          <span key={c.slug} className="flex items-center gap-1.5">
            <ChevronRight className="size-3.5 text-slate-400" aria-hidden />
            <Link
              href={categoryPathHref(categoryTrail.slice(0, i + 1))}
              className={
                i === categoryTrail.length - 1
                  ? "font-semibold text-slate-700 transition hover:text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
                  : "rounded font-medium text-slate-600 transition hover:text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
              }
            >
              {c.name}
            </Link>
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <ChevronRight className="size-3.5 text-slate-400" aria-hidden />
          <span aria-current="page" className="line-clamp-1 max-w-[55vw] font-semibold text-slate-700">
            {product.name}
          </span>
        </span>
      </nav>

      <div className="mt-4 grid gap-8 sm:mt-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] lg:gap-12">
        <ProductGallery product={product} />
        <BuyBox product={product} categoryName={category?.name} categoryUrl={categoryUrl} />
      </div>

      <ProductTabs product={product} />

      <Reveal className="mt-14">
        <SectionHeader
          title="Você também pode gostar"
          subtitle="Produtos relacionados com a sua escolha"
        />
        <ProductGrid products={related} />
      </Reveal>
    </div>
  );
}