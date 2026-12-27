import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { isSupabaseAuthEnabled, supabaseAnonKey, supabaseUrl } from "@/lib/supabase/env";

/**
 * Cliente Supabase para Route Handlers / Server Components.
 *
 * Lê e escreve a sessão nos cookies do pedido (formato do `@supabase/ssr`). O
 * `setAll` pode falhar em Server Components (cookies só de leitura) — nesse
 * caso ignora-se, como recomenda a documentação do Supabase SSR; nos Route
 * Handlers (ex.: `/auth/callback`) os cookies são gravados na resposta.
 */
export async function createSupabaseServerClient() {
  if (!isSupabaseAuthEnabled()) return null;
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          /* Server Component: a renovação de sessão fica para o route handler/browser */
        }
      },
    },
  });
}
