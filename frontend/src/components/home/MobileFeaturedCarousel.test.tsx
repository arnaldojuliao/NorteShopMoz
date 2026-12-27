// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Product } from "@/lib/types";

vi.mock("@/context/CurrencyContext", () => ({
  useCurrency: () => ({ format: (value: number) => `${value} MT` }),
}));
vi.mock("@/components/product/ProductImage", () => ({ ProductImage: () => null }));

import { MobileFeaturedCarousel } from "./MobileFeaturedCarousel";

const products: Product[] = [
  {
    id: "p1",
    slug: "produto-1",
    name: "Produto em destaque",
    category: "eletronicos",
    price: 1500,
    oldPrice: 2000,
    rating: 4.5,
    ratingCount: 20,
    sold: 10,
    stock: 5,
    images: ["https://images.unsplash.com/photo-1505740420928-5e560c06d30e"],
    shortDescription: "",
    description: [],
    specs: [],
    badges: ["OFERTA"],
    dealOfDay: true,
    deliveryDays: [1, 2],
    tags: [],
  },
  {
    id: "p2",
    slug: "produto-2",
    name: "Segundo destaque",
    category: "eletronicos",
    price: 900,
    rating: 4,
    ratingCount: 5,
    sold: 3,
    stock: 5,
    images: ["https://images.unsplash.com/photo-1505740420928-5e560c06d30e"],
    shortDescription: "",
    description: [],
    specs: [],
    badges: [],
    deliveryDays: [1, 2],
    tags: [],
  },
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

  it("mostra imagens limpas, sem etiquetas/botão e sem ligação Ver todas", () => {
    render(<MobileFeaturedCarousel products={products} />);

    const section = screen.getByRole("region", { name: "Destaques" });
    expect(section).toHaveClass("-mt-[61px]", "md:hidden");
    const slides = section.querySelectorAll("article");
    expect(slides[1]).toHaveClass("h-[200px]", "w-full");
    expect(screen.getAllByRole("link", { name: "Produto em destaque" })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Segundo destaque" })).toHaveLength(1);
    expect(screen.queryByText("Comprar agora")).not.toBeInTheDocument();
    expect(screen.queryByText("Oferta limitada")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ver todas" })).not.toBeInTheDocument();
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
