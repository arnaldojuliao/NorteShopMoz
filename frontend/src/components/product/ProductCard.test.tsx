// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Product } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ addItem: vi.fn() }) }));
vi.mock("@/context/CurrencyContext", () => ({
  useCurrency: () => ({ format: (value: number) => `${value} MT` }),
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => ({ notify: vi.fn() }) }));
vi.mock("@/components/product/ProductImage", () => ({ ProductImage: () => null }));
vi.mock("@/components/product/WishlistButton", () => ({ WishlistButton: () => null }));

import { ProductCard } from "./ProductCard";

const baseProduct: Product = {
  id: "p1",
  slug: "produto-teste",
  name: "Produto de teste",
  category: "casa-e-decoracao",
  price: 999,
  oldPrice: 1299,
  rating: 4.5,
  ratingCount: 120,
  sold: 50,
  stock: 5,
  images: [],
  shortDescription: "Descrição curta.",
  description: [],
  specs: [],
  badges: [],
  deliveryDays: [1, 3],
  tags: [],
};

describe("ProductCard", () => {
  it("mantém a descrição visível numa linha e mostra a animação por baixo", () => {
    const longDescription =
      "Descrição mais longa do produto que originalmente ocuparia duas linhas no cartão.";
    render(<ProductCard product={{ ...baseProduct, shortDescription: longDescription }} />);

    const description = screen.getByText(longDescription);
    expect(description).toHaveClass("line-clamp-1", "text-xs");

    const trust = screen.getByRole("note");
    expect(trust).toHaveClass("h-3.5", "sm:h-4");
    expect(description.compareDocumentPosition(trust) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Espaçamentos compactos no bloco de informação (mais compactos no mobile).
    expect(description.parentElement).toHaveClass("gap-1", "p-2", "sm:gap-1.5", "sm:p-2.5");
  });

  it("mostra a etiqueta de desconto na linha das estrelas e não na imagem", () => {
    render(<ProductCard product={baseProduct} />);

    // 1299 → 999 = -23%, uma única vez (na linha das estrelas).
    expect(screen.getAllByText("-23%")).toHaveLength(1);
    expect(screen.getByText("1299 MT")).toHaveClass("line-through");
  });

  it("Mais vendido com desconto mantém o preço antigo riscado", () => {
    render(<ProductCard product={{ ...baseProduct, bestseller: true }} />);

    expect(screen.getByText("Mais vendido")).toBeInTheDocument();
    expect(screen.queryByText("-23%")).not.toBeInTheDocument();
    expect(screen.getByText("1299 MT")).toHaveClass("line-through");
  });

  it("sem etiqueta aplicável deixa a linha só com as estrelas", () => {
    const { container } = render(
      <ProductCard
        product={{ ...baseProduct, oldPrice: undefined, badges: [], tags: [] }}
      />,
    );

    expect(screen.queryByText(/Mais vendido|Oferta|Novidade|Tendência|%/)).not.toBeInTheDocument();
    expect(container.querySelector("[aria-label='4.5 de 5 estrelas']")).toBeInTheDocument();
  });

  it("não esconde a descrição curta", () => {
    render(<ProductCard product={baseProduct} />);

    expect(screen.getByText("Descrição curta.")).toHaveClass("line-clamp-1");
    expect(screen.getByRole("note")).toBeInTheDocument();
  });

  it("no modo compacto das ofertas não mostra descrição, animação nem botão de carrinho", () => {
    const { container } = render(<ProductCard product={baseProduct} compact />);

    expect(screen.queryByText("Descrição curta.")).not.toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /adicionar .* ao carrinho/i })).not.toBeInTheDocument();
    expect(container.querySelector(".aspect-\\[4\\/3\\]")).toBeInTheDocument();
    expect(screen.getByText("Produto de teste")).toBeInTheDocument();
    expect(screen.getByText("999 MT")).toBeInTheDocument();
  });
});
