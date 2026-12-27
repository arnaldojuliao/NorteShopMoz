"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseAuthEnabled, supabaseAnonKey, supabaseUrl } from "@/lib/supabase/env";

/**
 * Cliente Supabase do browser (singleton).
 *
 * Usa `createBrowserClient` do `@supabase/ssr` para guardar a sessão em cookies
 * que também são legíveis pelos route handlers do Next (`/auth/callback`), com
 * fluxo PKCE. Devolve `null` quando o Supabase não está configurado (modo
 * legado) ou durante o SSR.
 */
let cachedClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === "undefined" || !isSupabaseAuthEnabled()) return null;
  if (!cachedClient) {
    cachedClient = createBrowserClient(supabaseUrl(), supabaseAnonKey());
  }
  return cachedClient;
}

/**
 * Access token Supabase atual (para o header `Authorization: Bearer` enviado ao
 * backend Spring Boot).
 *
 * `getSession()` do supabase-js já renova automaticamente o token quando este
 * está perto de expirar (margem interna), pelo que basta ler a sessão atual.
 */
export async function getSupabaseAccessToken(): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}
