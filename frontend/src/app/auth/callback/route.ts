import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveInternalRedirect } from "@/lib/supabase/auth";

/**
 * Callback único do Supabase Auth.
 *
 * Recebe o `code` (fluxo PKCE) dos links de confirmação de email, recuperação
 * de palavra-passe e OAuth (Google/Facebook), troca-o por sessão (cookies
 * geridos pelo `@supabase/ssr`) e redireciona para o destino interno `next`.
 * Também aceita `token_hash` + `type` (templates de email personalizados).
 *
 * Nunca redireciona para URLs externas: `next` é sanitizado.
 */
export async function GET(request: NextRequest) {
  const { nextUrl } = request;
  const origin = nextUrl.origin;
  const rawNext = nextUrl.searchParams.get("next");
  // Revalida sempre com origem explícita: mesmo que sanitizeNextPath regrida,
  // o callback nunca redireciona para fora da loja.
  const internalTarget = () => resolveInternalRedirect(origin, rawNext);

  const redirectWithError = (message: string) => {
    const target = internalTarget();
    target.searchParams.set("auth_error", message);
    return NextResponse.redirect(target);
  };

  const providerError =
    nextUrl.searchParams.get("error_description") || nextUrl.searchParams.get("error");
  if (providerError) {
    return redirectWithError(providerError);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(internalTarget());
  }

  const code = nextUrl.searchParams.get("code");
  const tokenHash = nextUrl.searchParams.get("token_hash");
  const type = nextUrl.searchParams.get("type");

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return redirectWithError(error.message || "Não foi possível confirmar a ligação de autenticação.");
    }
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type as Parameters<typeof supabase.auth.verifyOtp>[0]["type"],
    });
    if (error) {
      return redirectWithError(error.message || "O link de confirmação é inválido ou expirou.");
    }
  } else {
    return redirectWithError("Ligação de autenticação inválida ou incompleta.");
  }

  const target = internalTarget();
  // Após a confirmação do email o ecrã /verificar-email mostra o estado de
  // sucesso sem ter de esperar pelo /me (que pode ter de provisionar a linha).
  if (target.pathname === "/verificar-email") {
    target.searchParams.set("verified", "1");
  }
  return NextResponse.redirect(target);
}
