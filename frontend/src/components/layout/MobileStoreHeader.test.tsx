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

  it("mostra a bolinha vermelha quando há notificação por ler e limpa ao clicar", () => {
    render(<MobileStoreHeader />);

    const bell = screen.getByRole("link", { name: "Notificações" });
    expect(screen.queryByTestId("notifications-dot")).not.toBeInTheDocument();

    act(() => {
      pushNotification("u1", { id: "n1", title: "Pedido registado" });
    });

    const unreadBell = screen.getByRole("link", { name: "Notificações (por ler)" });
    expect(unreadBell).toBeInTheDocument();
    expect(screen.getByTestId("notifications-dot")).toHaveClass("bg-danger");

    fireEvent.click(unreadBell);
    expect(screen.queryByTestId("notifications-dot")).not.toBeInTheDocument();
    expect(bell).toBeInTheDocument();
  });
});
