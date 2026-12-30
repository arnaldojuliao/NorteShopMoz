// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Product } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  addItem: vi.fn(),
  notify: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ addItem: mocks.addItem }) }));
vi.mock("@/context/CurrencyContext", () => ({
  useCurrency: () => ({ format: (value: number) => `${value} MT` }),
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => ({ notify: mocks.notify }) }));
vi.mock("@/components/product/WishlistButton", () => ({ WishlistButton: () => null }));

import { BuyBox } from "./BuyBox";

const product: Product = {
  id: "p1",
  slug: "produto-teste",
  name: "Produto de teste",
  category: "casa-e-decoracao",
  price: 999,
  rating: 4.5,
  ratingCount: 120,
  sold: 50,
  stock: 5,
  images: [],
  shortDescription: "Descrição curta.",
  description: [],
  specs: [],
  badges: [],
  variants: [
    { type: "Tamanho", options: [{ name: "S" }, { name: "M" }] },
    { type: "Metros", options: [{ name: "1 m" }, { name: "2 m" }] },
    {
      type: "Cor",
      options: [
        { name: "Preto", hex: "#111827" },
        { name: "Transparente" },
        { name: "Dourado" },
        { name: "Rosa", hex: "#ec4899" },
      ],
    },
  ],
  deliveryDays: [1, 3],
  tags: [],
};

describe("BuyBox variantes", () => {
  beforeEach(() => {
    mocks.addItem.mockClear();
    mocks.notify.mockClear();
    mocks.push.mockClear();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("mostra as cores disponíveis apenas como círculos, sem nomes visíveis", () => {
    render(<BuyBox product={product} />);

    expect(screen.getByText("Cor")).toBeInTheDocument();
    // Nomes das cores não aparecem como texto visível (só em aria-label).
    expect(screen.queryByText(/Preto|Transparente|Dourado|Rosa/)).not.toBeInTheDocument();

    const preto = screen.getByRole("button", { name: "Cor Preto" });
    expect(preto).toHaveAttribute("aria-pressed", "true");
    expect(preto).toHaveTextContent("");
    expect(preto).toHaveClass("size-11", "rounded-full");
    const pretoSwatch = preto.querySelector("span");
    expect(pretoSwatch).toHaveClass("size-8", "rounded-full");
    expect(pretoSwatch).toHaveStyle({ backgroundColor: "#111827" });

    const transparente = screen.getByRole("button", { name: "Cor Transparente" });
    expect(transparente.querySelector("span")?.style.backgroundImage).toContain(
      "linear-gradient",
    );

    const dourado = screen.getByRole("button", { name: "Cor Dourado" });
    expect(dourado.querySelector("span")).toHaveStyle({ backgroundColor: "#d4af37" });

    fireEvent.click(dourado);
    expect(dourado).toHaveAttribute("aria-pressed", "true");
    expect(preto).toHaveAttribute("aria-pressed", "false");
  });

  it("mostra tamanho e metros e envia todas as escolhas para o carrinho", () => {
    render(<BuyBox product={product} />);

    // Grupos não-cor continuam com as opções visíveis.
    expect(screen.getByText(/Tamanho/)).toBeInTheDocument();
    expect(screen.getByText(/Metros/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "M" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2 m" })).toBeInTheDocument();

    const addButton = screen.getByRole("button", {
      name: "Adicionar Produto de teste ao carrinho",
    });
    // Um único conjunto de CTAs no DOM (mobile e desktop partilham o mesmo
    // botão; não há cópias escondidas por breakpoint).
    expect(
      screen.getAllByRole("button", { name: "Adicionar Produto de teste ao carrinho" }),
    ).toHaveLength(1);
    expect(
      screen.getAllByRole("button", { name: /Comprar agora/ }),
    ).toHaveLength(1);

    // Sem escolher tamanho/metros, não adiciona e explica o que falta.
    fireEvent.click(addButton);
    expect(mocks.addItem).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledWith(
      "Escolha uma opção de tamanho antes de adicionar ao carrinho.",
      "info",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Escolha uma opção de tamanho para continuar.",
    );

    fireEvent.click(screen.getByRole("button", { name: "M" }));
    fireEvent.click(screen.getByRole("button", { name: "Cor Dourado" }));
    fireEvent.click(screen.getByRole("button", { name: "2 m" }));
    fireEvent.click(addButton);

    expect(mocks.addItem).toHaveBeenCalledWith(product, 1, "Dourado · M · 2 m");
  });

  it("mostra o desconto e a poupança uma única vez", () => {
    render(
      <BuyBox
        product={{
          ...product,
          price: 999,
          oldPrice: 1200,
          badges: ["OFERTA"],
        }}
      />,
    );

    // O selo de desconto vive junto ao preço; não é repetido na fila de badges.
    expect(screen.getAllByText("-17%")).toHaveLength(1);
    expect(screen.getByText("OFERTA")).toBeInTheDocument();
    expect(screen.getByText("Poupa 201 MT")).toBeInTheDocument();
  });
});
