import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authCallbackUrl,
  mapSupabaseAuthError,
  resolveInternalRedirect,
  sanitizeNextPath,
  validateStrongPassword,
} from "@/lib/supabase/auth";

describe("validação de palavra-passe Supabase", () => {
  it("aceita a política forte do registo (8+, maiúscula, minúscula, número, símbolo)", () => {
    expect(validateStrongPassword("Test@123")).toBeNull();
    expect(validateStrongPassword("Aa1!abcd")).toBeNull();
  });

  it("rejeita palavras-passe fracas", () => {
    expect(validateStrongPassword("teste123")).not.toBeNull();
    expect(validateStrongPassword("TESTE@123")).not.toBeNull();
    expect(validateStrongPassword("Teste@abc")).not.toBeNull();
    expect(validateStrongPassword("Te@1")).not.toBeNull();
    expect(validateStrongPassword("Teste#123")).not.toBeNull();
  });
});

describe("sanitização do parâmetro next", () => {
  it("aceita caminhos internos, incluindo query string", () => {
    expect(sanitizeNextPath("/verificar-email")).toBe("/verificar-email");
    expect(sanitizeNextPath("/recuperar-password?recovery=1")).toBe(
      "/recuperar-password?recovery=1",
    );
  });

  it("bloqueia open redirects e valores inválidos", () => {
    expect(sanitizeNextPath("https://malicioso.example")).toBe("/");
    expect(sanitizeNextPath("//malicioso.example")).toBe("/");
    expect(sanitizeNextPath("/\\malicioso.example")).toBe("/");
    expect(sanitizeNextPath("/ok\r\nLocation: https://malicioso.example")).toBe("/");
    expect(sanitizeNextPath("/\t/evil.example")).toBe("/");
    expect(sanitizeNextPath("/\t\\evil.example")).toBe("/");
    expect(sanitizeNextPath("/ok\u0000evil")).toBe("/");
    expect(sanitizeNextPath("/ok\u007fevil")).toBe("/");
    expect(sanitizeNextPath(null)).toBe("/");
    expect(sanitizeNextPath("", "/entrar")).toBe("/entrar");
  });
});

describe("resolução interna do redirect do callback", () => {
  it("mantém caminhos internos na origem da loja", () => {
    const target = resolveInternalRedirect("https://loja.mz", "/pedido/NSM-1?email=a%40b.mz");
    expect(target.origin).toBe("https://loja.mz");
    expect(target.pathname).toBe("/pedido/NSM-1");
  });

  it("nunca resolve para domínio externo mesmo com %09/controlos/barras", () => {
    for (const candidate of ["/\t/evil.example", "/%09/evil.example", "/\t\\evil.example", "//evil.example", "https://evil.example"]) {
      const target = resolveInternalRedirect("https://loja.mz", candidate);
      expect(target.origin).toBe("https://loja.mz");
    }
  });
});

describe("URL de callback", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("usa NEXT_PUBLIC_SITE_URL e codifica o next sanitizado", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://loja.mz/");
    vi.resetModules();
    const { authCallbackUrl: build } = await import("@/lib/supabase/auth");

    expect(build("/recuperar-password?recovery=1")).toBe(
      "https://loja.mz/auth/callback?next=%2Frecuperar-password%3Frecovery%3D1",
    );
  });

  it("cai para a origem do browser quando não há URL configurada", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
    vi.resetModules();
    const { authCallbackUrl: build } = await import("@/lib/supabase/auth");

    expect(build("/verificar-email")).toBe(
      "http://localhost:3000/auth/callback?next=%2Fverificar-email",
    );
  });

  it("não propaga next externo no callback", () => {
    expect(authCallbackUrl("https://malicioso.example")).toBe("/auth/callback?next=%2F");
  });
});

describe("tradução de erros Supabase", () => {
  it("traduz credenciais inválidas", () => {
    expect(mapSupabaseAuthError({ code: "invalid_credentials" })).toMatch(/incorretos/i);
    expect(mapSupabaseAuthError({ message: "Invalid login credentials" })).toMatch(/incorretos/i);
  });

  it("traduz email não confirmado e conta existente", () => {
    expect(mapSupabaseAuthError({ code: "email_not_confirmed" })).toMatch(/Confirme o seu email/i);
    expect(mapSupabaseAuthError({ message: "User already registered" })).toMatch(/Já existe/i);
  });

  it("traduz rate limit, password fraca, OTP expirado/inválido e rede", () => {
    expect(mapSupabaseAuthError({ status: 429 })).toMatch(/Demasiados pedidos/i);
    expect(mapSupabaseAuthError({ code: "weak_password" })).toMatch(/demasiado fraca/i);
    expect(mapSupabaseAuthError({ code: "otp_expired" })).toMatch(/expirou/i);
    expect(mapSupabaseAuthError({ message: "Invalid OTP" })).toMatch(/Código inválido/i);
    expect(mapSupabaseAuthError({ message: "Failed to fetch" })).toMatch(/Não foi possível contactar/i);
  });

  it("usa a mensagem original para erros desconhecidos e o fallback se vazio", () => {
    expect(mapSupabaseAuthError({ message: "Erro específico do projeto" })).toBe(
      "Erro específico do projeto",
    );
    expect(mapSupabaseAuthError({}, "Fallback")).toBe("Fallback");
    expect(mapSupabaseAuthError(null, "Fallback")).toBe("Fallback");
  });
});
