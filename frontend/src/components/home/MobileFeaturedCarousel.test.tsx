// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Product } from "@/lib/types";

vi.mock("@/context/CurrencyContext", () => ({
  useCurrency: () => ({ format: (value: number) => `${value} MT` }),
}));
vi.mock("@/components/product/ProductImage", () => ({ ProductImage: () => null }));

import { MobileFeaturedCarousel } from "./MobileFeaturedCarousel";

function makeProduct(index: number, overrides: Partial<Product> = {}): Product {
  return {
    id: `p${index}`,
    slug: `produto-${index}`,
    name: `Produto ${index}`,
    category: "eletronicos",
    price: 1000 + index * 100,
    rating: 4.5,
    ratingCount: 20,
    sold: 10,
    stock: 5,
    images: ["https://images.unsplash.com/photo-1505740420928-5e560c06d30e"],
    shortDescription: "",
    description: [],
    specs: [],
    badges: [],
    deliveryDays: [1, 2],
    tags: [],
    ...overrides,
  };
}

const products: Product[] = [
  makeProduct(1, { name: "Produto um", price: 1500, oldPrice: 2000 }),
  makeProduct(2, { name: "Produto dois", price: 900, trending: true }),
  makeProduct(3, { name: "Produto tres", price: 1750, oldPrice: 3500 }),
  makeProduct(4, { name: "Produto quatro", price: 500, bestseller: true }),
  makeProduct(5, { name: "Produto cinco", price: 420, dealOfDay: true }),
  makeProduct(6, { name: "Produto seis", price: 250 }),
];

describe("MobileFeaturedCarousel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("mostra 3 banners com texto promocional grande e duas fotos verticais com preço", () => {
    render(<MobileFeaturedCarousel products={products} />);

    const section = screen.getByRole("region", { name: "Destaques" });
    expect(section).toHaveClass("-mt-[61px]", "md:hidden");
    const slides = section.querySelectorAll("article");
    expect(slides[1]).toHaveClass("h-[260px]", "w-full");
    expect(screen.getAllByRole("button", { name: /^Ir para destaque/ })).toHaveLength(3);

    const realSlides = section.querySelectorAll<HTMLElement>(
      'article:not([aria-hidden="true"])',
    );
    expect(realSlides).toHaveLength(3);
    expect(realSlides[0]).toHaveTextContent("Até 50% de desconto");
    expect(realSlides[1]).toHaveTextContent("Tendências em alta");
    expect(realSlides[2]).toHaveTextContent("Ofertas imperdíveis");

    // Os nomes dos produtos não aparecem como texto visível nos banners.
    for (const slide of realSlides) {
      expect(slide.textContent).not.toMatch(/Produto (um|dois|tres|quatro|cinco|seis)/);
    }
    expect(screen.queryByText("Produto um")).not.toBeInTheDocument();

    // Duas fotos verticais por banner, cada uma com etiqueta de preço pequena.
    const firstPhoto = within(realSlides[0]).getByRole("link", {
      name: "Produto tres: 1750 MT",
    });
    expect(firstPhoto).toHaveClass(
      "h-[108px]",
      "w-[74px]",
      "border-[3px]",
      "border-solid",
      "border-white",
    );
    expect(within(firstPhoto).getByText("1750 MT")).toBeInTheDocument();
    expect(
      within(realSlides[0]).getByRole("link", { name: "Produto um: 1500 MT" }),
    ).toBeInTheDocument();
    expect(
      within(realSlides[1]).getByRole("link", { name: "Produto dois: 900 MT" }),
    ).toBeInTheDocument();
    expect(
      within(realSlides[1]).getByRole("link", { name: "Produto quatro: 500 MT" }),
    ).toBeInTheDocument();
    expect(
      within(realSlides[2]).getByRole("link", { name: "Produto cinco: 420 MT" }),
    ).toBeInTheDocument();
    expect(
      within(realSlides[2]).getByRole("link", { name: "Produto seis: 250 MT" }),
    ).toBeInTheDocument();
    expect(
      within(realSlides[0]).getByRole("link", { name: "Ver ofertas" }),
    ).toHaveAttribute("href", "/explore");

    // Os clones são só visuais: não têm ligações focáveis.
    const clones = section.querySelectorAll('article[aria-hidden="true"]');
    expect(clones.length).toBeGreaterThan(0);
    expect(clones[0].querySelectorAll("a")).toHaveLength(0);
    expect(screen.queryByText("Comprar agora")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ver todas" })).not.toBeInTheDocument();
  });

  it("mostra no máximo 3 banners (6 fotos)", () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      makeProduct(i + 1, { id: `extra-${i}`, slug: `extra-${i}` }),
    );
    render(<MobileFeaturedCarousel products={many} />);

    expect(screen.getAllByRole("button", { name: /^Ir para destaque/ })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Ir para destaque 4" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^Produto \d+: / })).toHaveLength(6);
  });

  it("avança para o destaque seguinte após 6 segundos", () => {
    render(<MobileFeaturedCarousel products={products} />);

    expect(screen.getByRole("button", { name: "Ir para destaque 1" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole("button", { name: "Ir para destaque 2" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("faz loop infinito: depois do último volta ao primeiro sem retroceder", () => {
    render(<MobileFeaturedCarousel products={products} />);

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole("button", { name: "Ir para destaque 2" })).toHaveAttribute(
      "aria-current",
      "true",
    );

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole("button", { name: "Ir para destaque 3" })).toHaveAttribute(
      "aria-current",
      "true",
    );

    // Passa para o clone do primeiro (visualmente o primeiro), normaliza e
    // continua para o segundo sem mostrar o percurso de volta.
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole("button", { name: "Ir para destaque 1" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.getByRole("button", { name: "Ir para destaque 1" })).toHaveAttribute(
      "aria-current",
      "true",
    );

    act(() => {
      vi.advanceTimersByTime(5400);
    });
    expect(screen.getByRole("button", { name: "Ir para destaque 2" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("pausa a rotação enquanto o utilizador toca", () => {
    render(<MobileFeaturedCarousel products={products} />);
    const track = screen.getByRole("region", { name: "Destaques" }).firstElementChild!;

    fireEvent.pointerDown(track);
    act(() => {
      vi.advanceTimersByTime(12000);
    });
    expect(screen.getByRole("button", { name: "Ir para destaque 1" })).toHaveAttribute(
      "aria-current",
      "true",
    );

    fireEvent.pointerUp(track);
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole("button", { name: "Ir para destaque 2" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });
});
