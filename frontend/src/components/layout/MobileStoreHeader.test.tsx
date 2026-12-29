// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", fullName: "Cliente", role: "USER" } }),
}));
vi.mock("@/context/FavoritesContext", () => ({ useFavorites: () => ({ count: 0 }) }));
vi.mock("@/context/ToastContext", () => ({ useToast: () => ({ notify: vi.fn() }) }));
vi.mock("@/components/layout/CategoryStrip", () => ({ CategoryStrip: () => null }));
vi.mock("@/components/layout/SearchCombobox", () => ({ SearchCombobox: () => null }));

import { MobileStoreHeader } from "./MobileStoreHeader";
import { pushNotification } from "@/lib/notifications";

describe("MobileStoreHeader — notificações", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("mostra a bolinha quando há notificação por ler e abre a caixa ao clicar", () => {
    render(<MobileStoreHeader />);

    const bell = screen.getByRole("button", { name: "Notificações" });
    expect(screen.queryByTestId("notifications-dot")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Notificações" })).not.toBeInTheDocument();

    act(() => {
      pushNotification("u1", {
        id: "n1",
        title: "Pedido registado",
        message: "O seu pedido 123 foi registado.",
      });
    });

    const unreadBell = screen.getByRole("button", { name: "Notificações (por ler)" });
    expect(unreadBell).toBeInTheDocument();
    expect(screen.getByTestId("notifications-dot")).toHaveClass("bg-danger");

    fireEvent.click(unreadBell);

    const dialog = screen.getByRole("dialog", { name: "Notificações" });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Pedido registado");
    expect(dialog).toHaveTextContent("O seu pedido 123 foi registado.");
    expect(screen.queryByTestId("notifications-dot")).not.toBeInTheDocument();
    expect(bell).toHaveAttribute("aria-expanded", "true");

    expect(dialog).toHaveClass("fixed", "inset-0");
    expect(screen.getByRole("button", { name: "Voltar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Limpar notificações" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.queryByRole("dialog", { name: "Notificações" })).not.toBeInTheDocument();
    expect(bell).toHaveAttribute("aria-expanded", "false");
  });

  it("mostra o estado vazio, desativa o botão de limpar e fecha com Escape", () => {
    render(<MobileStoreHeader />);

    fireEvent.click(screen.getByRole("button", { name: "Notificações" }));
    expect(screen.getByRole("dialog", { name: "Notificações" })).toHaveTextContent(
      "Sem notificações",
    );
    expect(screen.getByRole("button", { name: "Limpar notificações" })).toBeDisabled();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Notificações" })).not.toBeInTheDocument();
  });

  it("o botão de limpar remove todas as notificações", () => {
    act(() => {
      pushNotification("u1", { id: "n1", title: "Pedido registado" });
      pushNotification("u1", { id: "n2", title: "Pedido enviado" });
    });
    render(<MobileStoreHeader />);

    fireEvent.click(screen.getByRole("button", { name: "Notificações (por ler)" }));
    const dialog = screen.getByRole("dialog", { name: "Notificações" });
    expect(dialog).toHaveTextContent("Pedido registado");
    expect(dialog).toHaveTextContent("Pedido enviado");

    fireEvent.click(screen.getByRole("button", { name: "Limpar notificações" }));
    expect(dialog).not.toHaveTextContent("Pedido registado");
    expect(dialog).toHaveTextContent("Sem notificações");
    expect(screen.getByRole("button", { name: "Limpar notificações" })).toBeDisabled();
  });
});
