"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ShoppingCart, LayoutGrid, Headphones } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { useAuth, useAvatarSrc } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useLoginModal } from "@/context/LoginModalContext";
import { cn } from "@/lib/utils";

/** Rotas de autenticação: têm moldura própria e não mostram a barra da loja. */
const AUTH_ROUTES = ["/recuperar-password", "/verificar-email", "/entrar"];
function isAuthRoute(pathname: string) {
  return AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(route + "/"));
}

const NAV_ITEM =
  "relative flex min-h-14 flex-col items-center justify-center gap-1 py-2 text-xs font-semibold transition before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:rounded-full before:content-['']";
const NAV_ACTIVE = "text-primary-700 before:bg-primary-600";
const NAV_IDLE = "text-slate-500 before:bg-transparent hover:text-slate-800";

export function BottomNav() {
  const pathname = usePathname();

  // Na página de produto a navegação inferior sai (a pedido): o ecrã fica
  // inteiro para o produto e a saída é a seta do cabeçalho.
  const { user } = useAuth();
  const { count } = useCart();
  const { openLogin } = useLoginModal();
  const avatarSrc = useAvatarSrc();

  const categoryActive = pathname === "/categorias" || pathname.startsWith("/categoria/") || pathname.startsWith("/category/");

  if (
    pathname.startsWith("/produto/") ||
    pathname.startsWith("/checkout") ||
    isAuthRoute(pathname)
  ) {
    return null;
  }

  return (
    <nav
      aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-[60] border-t border-slate-200 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-surface/85 lg:hidden"
    >
      <ul className="mx-auto max-w-lg grid grid-cols-5">
        <li>
          <Link
            href="/"
            aria-current={pathname === "/" ? "page" : undefined}
            className={cn(NAV_ITEM, pathname === "/" ? NAV_ACTIVE : NAV_IDLE)}
          >
            <Home className="size-5" />
            Início
          </Link>
        </li>

        <li>
          <Link
            href="/categorias"
            aria-current={categoryActive ? "page" : undefined}
            className={cn(NAV_ITEM, categoryActive ? NAV_ACTIVE : NAV_IDLE)}
          >
            <LayoutGrid className="size-5" />
            Categorias
          </Link>
        </li>

        <li>
          <Link
            href="/carrinho"
            aria-current={pathname.startsWith("/carrinho") || pathname.startsWith("/checkout") ? "page" : undefined}
            className={cn(
              NAV_ITEM,
              pathname.startsWith("/carrinho") || pathname.startsWith("/checkout")
                ? NAV_ACTIVE
                : NAV_IDLE,
            )}
          >
            <span className="relative">
              <ShoppingCart className="size-5" />
              {count > 0 && (
                <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-xs font-bold text-white">
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </span>
            Carrinho
          </Link>
        </li>

        <li>
          <Link
            href="/suporte"
            aria-current={pathname.startsWith("/suporte") ? "page" : undefined}
            className={cn(NAV_ITEM, pathname.startsWith("/suporte") ? NAV_ACTIVE : NAV_IDLE)}
          >
            <Headphones className="size-5" />
            Suporte
          </Link>
        </li>

        <li>
          {user ? (
            <>
              {user.role === "ADMIN" ? (
                <Link
                  href="/admin"
                  aria-label="Painel de administração"
                  aria-current={pathname.startsWith("/admin") ? "page" : undefined}
                  className={cn(NAV_ITEM, pathname.startsWith("/admin") ? NAV_ACTIVE : NAV_IDLE)}
                >
                  <Avatar src={avatarSrc} name={user.fullName} className={cn("size-5 ring-2 ring-offset-1", pathname.startsWith("/admin") ? "ring-primary-600" : "ring-transparent")} textClassName="text-xs" />
                  Conta
                </Link>
              ) : (
                <Link
                  href="/configuracoes"
                  aria-label="Conta"
                  aria-current={pathname.startsWith("/configuracoes") ? "page" : undefined}
                  className={cn(NAV_ITEM, pathname.startsWith("/configuracoes") ? NAV_ACTIVE : NAV_IDLE)}
                >
                  <Avatar src={avatarSrc} name={user.fullName} className={cn("size-5 ring-2 ring-offset-1", pathname.startsWith("/configuracoes") ? "ring-primary-600" : "ring-transparent")} textClassName="text-xs" />
                  Conta
                </Link>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={openLogin}
              aria-label="Conta — entrar ou criar conta"
              className={cn(NAV_ITEM, NAV_IDLE, "w-full")}
            >
              <Avatar src={avatarSrc} name={undefined} className="size-5 ring-2 ring-offset-1 ring-transparent" textClassName="text-xs" />
              Conta
            </button>
          )}
        </li>
      </ul>
    </nav>
  );
}