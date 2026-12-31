"use client";

import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, Lock } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { MobileStoreHeader } from "@/components/layout/MobileStoreHeader";
import { Logo } from "@/components/ui/Logo";

/**
 * Rotas sem o cabeçalho completo.
 *
 * `/categorias` **não** está aqui: é página de navegação da loja (catálogo) e
 * sem o cabeçalho ficava sem pesquisa, sem categorias, sem carrinho e sem forma
 * de voltar a um produto — só o rodapé, no fim de uma página longa. O que fica
 * de fora é a área de conta, o painel de administração, o carrinho, as páginas
 * legais/de ajuda e a recuperação de password, que têm navegação própria
 * (atalhos/bottom nav) e onde o cabeçalho da loja é ruído.
 */
const SINGLE_HEADER_ROUTES = [
  "/configuracoes",
  "/admin",
  // Páginas focadas: legais e recuperação de password têm navegação própria
  // («Voltar para o início de sessão», bottom nav) e o cabeçalho da loja seria
  // ruído.
  "/privacidade",
  "/termos",
  "/recuperar-password",
  "/verificar-email",
  "/entrar",
  "/suporte",
  // Carrinho: foco total na tarefa (a navegação fica no bottom nav mobile e
  // no rodapé do desktop). /pedidos tem o próprio header mobile.
  "/carrinho",
];


/**
 * Cabeçalho do checkout: fixo, com seta de recuo (volta à página anterior) e o
 * título «Finalizar a compra» — foco total na compra, sem navegação nem
 * categorias que convidem a sair a meio. O sinal «Compra segura» vive na
 * própria secção de pagamento do checkout.
 */
function CheckoutHeader() {
  const router = useRouter();
  return (
    <>
      {/* Telemóvel: seta de recuo + título */}
      <header className="sticky top-0 z-50 bg-gradient-to-r from-header to-header-strong text-white shadow-md shadow-header/20 md:hidden">
        <div className="container-nsm flex h-14 items-center gap-1.5">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="Voltar"
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-95"
          >
            <ChevronLeft className="size-7" strokeWidth={3} aria-hidden />
          </button>
          <span className="truncate font-display text-lg font-extrabold">Finalizar a compra</span>
        </div>
      </header>

      {/* Desktop: cabeçalho minimalista, focado na compra */}
      <header className="sticky top-0 z-50 hidden border-b border-slate-200 bg-surface/95 shadow-sm backdrop-blur md:block">
        <div className="container-nsm flex h-16 items-center justify-between gap-4">
          <Link href="/" aria-label="NorteShopMoz — página inicial" className="shrink-0">
            <Logo />
          </Link>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <Lock className="size-4" aria-hidden />
            Pagamento seguro · Debito Pay
          </p>
          <button
            type="button"
            onClick={() => router.back()}
            className="min-h-11 rounded-xl border border-border-control px-3.5 text-sm font-semibold text-slate-700 transition hover:border-primary-600 hover:text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
          >
            Voltar
          </button>
        </div>
      </header>
    </>
  );
}

/**
 * Cabeçalho do carrinho — só no telemóvel: seta de recuo + título. No
 * computador a página não tem cabeçalho (navegação no rodapé).
 */
function CartHeader() {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-50 bg-gradient-to-r from-header to-header-strong text-white shadow-md shadow-header/20 md:hidden">
      <div className="container-nsm flex h-14 items-center gap-1.5">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Voltar"
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-95"
        >
          <ChevronLeft className="size-7" strokeWidth={3} aria-hidden />
        </button>
        <span className="truncate font-display text-lg font-extrabold">Carrinho de compras</span>
      </div>
    </header>
  );
}

/**
 * Cabeçalho dos pedidos — só no telemóvel, fixo: seta de recuo + título. No
 * computador a página não tem cabeçalho (navegação no rodapé).
 */
function PedidosHeader() {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-50 bg-gradient-to-r from-header to-header-strong text-white shadow-md shadow-header/20 md:hidden">
      <div className="container-nsm flex h-14 items-center gap-1.5">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Voltar"
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-95"
        >
          <ChevronLeft className="size-7" strokeWidth={3} aria-hidden />
        </button>
        <span className="truncate font-display text-lg font-extrabold">Meus pedidos</span>
      </div>
    </header>
  );
}

/**
 * Cabeçalho do detalhe do pedido (/pedido/[id]) — só no telemóvel, igual ao
 * dos pedidos: seta de recuo (volta à secção anterior — «Meus pedidos») +
 * título. No computador mantém o cabeçalho normal da loja.
 */
function PedidoDetalheHeader() {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-50 bg-gradient-to-r from-header to-header-strong text-white shadow-md shadow-header/20 md:hidden">
      <div className="container-nsm flex h-14 items-center gap-1.5">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Voltar"
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-95"
        >
          <ChevronLeft className="size-7" strokeWidth={3} aria-hidden />
        </button>
        <span className="truncate font-display text-lg font-extrabold">Detalhes do pedido</span>
      </div>
    </header>
  );
}

export function ConditionalHeader() {
  const pathname = usePathname();

  if (pathname === "/checkout" || pathname.startsWith("/checkout/")) {
    return <CheckoutHeader />;
  }

  if (pathname === "/carrinho" || pathname.startsWith("/carrinho/")) {
    return <CartHeader />;
  }

  if (pathname === "/pedidos" || pathname.startsWith("/pedidos/")) {
    return <PedidosHeader />;
  }

  // Detalhe do pedido: no telemóvel usa o cabeçalho dos pedidos (seta para
  // voltar à secção anterior); no computador mantém o cabeçalho da loja.
  if (pathname.startsWith("/pedido/")) {
    return (
      <>
        <PedidoDetalheHeader />
        <Header className="hidden md:block" />
      </>
    );
  }

  const isSingleHeader = SINGLE_HEADER_ROUTES.some((route) =>
    pathname === route || pathname.startsWith(route + "/")
  );

  if (isSingleHeader) return null;

  // Abaixo de `md` o cabeçalho é sempre o `MobileStoreHeader` — não há duas
  // experiências mobile a coexistir (o `Header` de sempre é agora só o
  // cabeçalho do desktop, daí o `hidden md:block`). Acima de `md` tudo fica
  // exatamente como estava. O `Header` mantém a compactação ao rolar (`scrolled`,
  // que fora removida por regressão e já está novamente aplicável).
  return (
    <>
      <MobileStoreHeader />
      <Header className="hidden md:block" />
    </>
  );
}
