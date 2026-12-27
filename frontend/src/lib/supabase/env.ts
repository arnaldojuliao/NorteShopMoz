import { envOr } from "@/lib/env";

/**
 * Configuração pública do Supabase Auth (build time).
 *
 * O acesso a `process.env.NEXT_PUBLIC_*` é estático (dentro destas funções) para
 * o Next conseguir inlinar os valores no bundle do browser. Sem URL e chave
 * anónima a autenticação Supabase fica desligada e o fluxo legado (cookies
 * HttpOnly + backend Spring Boot) continua a funcionar — é o modo usado em
 * desenvolvimento/testes sem projeto Supabase configurado.
 */
export function supabaseUrl(): string {
  return envOr(process.env.NEXT_PUBLIC_SUPABASE_URL, "").replace(/\/+$/, "");
}

export function supabaseAnonKey(): string {
  return envOr(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "");
}

/** true quando as duas variáveis públicas do Supabase estão preenchidas. */
export function isSupabaseAuthEnabled(): boolean {
  return Boolean(supabaseUrl() && supabaseAnonKey());
}
