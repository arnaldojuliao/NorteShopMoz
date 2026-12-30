import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

/**
 * Moldura única das páginas de autenticação (/verificar-email,
 * /recuperar-password): cabeçalho mínimo com a marca e regresso à loja, sem
 * cabeçalho/categorias/bottom nav da loja. No telemóvel o conteúdo ocupa o
 * ecrã inteiro (a largura toda dá espaço às caixas do código OTP); a partir de
 * `sm` fica um cartão centrado sobre o fundo da página.
 */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-auth-shell
      className="flex min-h-dvh flex-col bg-page sm:py-10"
    >
      <header className="mx-auto flex w-full max-w-md items-center justify-between gap-3 bg-surface px-4 py-3 sm:bg-transparent sm:px-0 sm:py-0">
        <Logo tagline={false} className="min-w-0 shrink" />
        <Link
          href="/"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 sm:px-3"
        >
          <ArrowLeft className="size-4" aria-hidden />
          <span className="hidden min-[380px]:inline">Voltar à loja</span>
          <span className="sr-only min-[380px]:hidden">Voltar à loja</span>
        </Link>
      </header>

      <main className="flex flex-1 justify-center bg-surface sm:items-center sm:bg-transparent sm:px-4">
        <div className="w-full px-4 py-5 sm:max-w-md sm:rounded-2xl sm:border sm:border-slate-100 sm:bg-surface sm:p-8 sm:shadow-card">
          {children}
        </div>
      </main>
    </div>
  );
}

export function AuthLoading({ label = "A carregar…" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-center" aria-busy="true">
      <Loader2 className="size-8 animate-spin text-primary-600" aria-hidden />
      <p className="text-sm text-slate-600">{label}</p>
    </div>
  );
}
