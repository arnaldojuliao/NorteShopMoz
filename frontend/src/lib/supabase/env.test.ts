import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Ativação do Supabase Auth consoante as variáveis públicas de build.
 *
 * Sem URL + anon key o frontend tem de continuar no fluxo legado (cookies
 * HttpOnly); com ambas preenchidas ativa o SDK e o envio de Bearer.
 */
describe("ambiente Supabase Auth", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("fica desligado com as variáveis vazias ou ausentes", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.resetModules();

    const { isSupabaseAuthEnabled, supabaseUrl, supabaseAnonKey } = await import(
      "@/lib/supabase/env"
    );

    expect(isSupabaseAuthEnabled()).toBe(false);
    expect(supabaseUrl()).toBe("");
    expect(supabaseAnonKey()).toBe("");
  });

  it("exige URL e anon key em simultâneo", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "   ");
    vi.resetModules();

    const { isSupabaseAuthEnabled } = await import("@/lib/supabase/env");
    expect(isSupabaseAuthEnabled()).toBe(false);
  });

  it("ativa e remove barras finais da URL quando ambas estão definidas", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co/");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    vi.resetModules();

    const { isSupabaseAuthEnabled, supabaseUrl, supabaseAnonKey } = await import(
      "@/lib/supabase/env"
    );

    expect(isSupabaseAuthEnabled()).toBe(true);
    expect(supabaseUrl()).toBe("https://abc.supabase.co");
    expect(supabaseAnonKey()).toBe("anon-key");
  });
});
