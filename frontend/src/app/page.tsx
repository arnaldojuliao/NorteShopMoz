import type { Metadata } from "next";
import { Truck } from "lucide-react";
import { repo } from "@/lib/repo";
import { FlashDeals } from "@/components/home/FlashDeals";
import { CategoryTiles } from "@/components/home/CategoryTiles";
import { ProductGrid } from "@/components/product/ProductGrid";
import { Reveal } from "@/components/ui/Reveal";
import { StoreBenefitsBanner } from "@/components/home/StoreBenefitsBanner";
import { MobileFeaturedCarousel } from "@/components/home/MobileFeaturedCarousel";
import { selectFlashDeals } from "@/lib/deals";
import { selectFeaturedSlides } from "@/lib/featuredSlides";

/** Quantos produtos as ofertas relâmpago mostram (7 = uma linha no desktop). */
const FLASH_DEALS_SIZE = 7;
/** Destaques do carrossel mobile (3 banners × 2 fotos verticais). */
const FEATURED_SLIDES_SIZE = 6;

// A home busca o catálogo à API em cada pedido: no deploy Cloudflare o cache
// de páginas pré-geradas não é revalidado em runtime e uma home gerada no build
// com a API indisponível (ou vazia) ficava com «Sem produtos» — sem imagens de
// produtos — até ao deploy seguinte.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const [catalog, categoryTree] = await Promise.all([
    repo.getProducts(),
    repo.getCategoryTree(),
  ]);

  // As ofertas relâmpago saem do catálogo já carregado — sem pedidos extra e
  // sem produtos inventados.
  const flashDeals = selectFlashDeals(catalog, FLASH_DEALS_SIZE);
  const featuredSlides = selectFeaturedSlides(catalog, FEATURED_SLIDES_SIZE);

  // A secção do catálogo leva o catálogo inteiro: a grelha revela-o em lotes de
  // 8 à medida que se desliza (IntersectionObserver em ProductGrid), até ao
  // último produto. /explore continua a ser o sítio para filtrar e ordenar.

  return (
    <>
      {/* Título único da página: o conteúdo mais proeminente são agora os
          produtos, mas o h1 continua a dar contexto a leitores de ecrã e SEO. */}
      <h1 className="sr-only">
        NorteShopMoz — compras simples, seguras e acessíveis em Moçambique
      </h1>

      {/* Desktop: faixa de benefícios animada. Mobile: carrossel de destaques
          (o apoio ao cliente passa para o botão flutuante). */}
      <div className="hidden md:block">
        <StoreBenefitsBanner />
      </div>
      <MobileFeaturedCarousel products={featuredSlides} />

      {/* Faixa de confiança mobile: o banner animado grande fica só no desktop. */}
      <div className="container-nsm mt-3 md:hidden">
        <p className="flex items-center justify-center gap-2 rounded-xl border border-primary-100 bg-primary-50 px-3 py-2 text-center text-xs font-semibold text-primary-800">
          <Truck className="size-4 shrink-0" aria-hidden />
          Entrega em todo Moçambique · Envio grátis acima de 5.000 MT
        </p>
      </div>

      {/* Vitrine de marketplace: ofertas e depois o catálogo. Secções compactas
          (`space-y`) para haver mais produtos visíveis sem perder legibilidade. */}
      <div className="mt-4 space-y-6 pb-2 sm:mt-7 sm:space-y-10">
        <FlashDeals products={flashDeals} />

        {/* Carril visual de categorias — a navegação por categorias na home;
            enquanto esta secção está no ecrã, a faixa do cabeçalho fica oculta. */}
        <Reveal>
          <CategoryTiles categories={categoryTree} />
        </Reveal>

        {/* Do nosso catálogo */}
        <Reveal className="container-nsm">
          <ProductGrid products={catalog} heading="Catálogo" />
        </Reveal>
      </div>
    </>
  );
}
