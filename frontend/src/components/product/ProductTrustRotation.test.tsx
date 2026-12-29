// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProductTrustRotation } from "./ProductTrustRotation";

describe("ProductTrustRotation", () => {
  it("mostra as garantias reais da loja com altura fixa de uma linha", () => {
    render(<ProductTrustRotation />);

    const note = screen.getByRole("note");
    expect(note).toHaveClass("h-3.5", "sm:h-4", "overflow-hidden");
    expect(screen.getByText("Entrega em segurança")).toBeInTheDocument();
    expect(note).toHaveTextContent("Garantia de reembolso");
    expect(note).toHaveTextContent("Devolução em 7 dias");
    expect(note).toHaveTextContent("Pagamento seguro");
    expect(note).toHaveTextContent("Privacidade protegida");
  });

  it("alterna para a mensagem seguinte após o intervalo", async () => {
    render(<ProductTrustRotation intervalMs={20} />);

    expect(screen.getByText("Entrega em segurança")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.getByText("Garantia de reembolso")).toBeInTheDocument(),
      { timeout: 1500 },
    );
  });

  it("limpa o temporizador ao desmontar", () => {
    const clearSpy = vi.spyOn(window, "clearInterval");
    const { unmount } = render(<ProductTrustRotation intervalMs={1000} />);
    unmount();
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });
});
