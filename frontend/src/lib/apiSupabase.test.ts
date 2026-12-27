import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Ponte de autenticação Supabase → API Spring Boot.
 *
 * Com NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY definidas no
 * build, o cliente HTTP anexa o access token da sessão como `Authorization:
 * Bearer`, para o backend o validar via JWKS. Sem Supabase configurado nada
 * muda (modo legado por cookies HttpOnly + CSRF).
 */

const storage = new Map<string, string>();

function stubBrowser(cookie = "") {
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
  });
  vi.stubGlobal("document", { cookie });
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function authHeaderOf(call: unknown[] | undefined): string | undefined {
  const init = call?.[1] as { headers?: Record<string, string> } | undefined;
  return init?.headers?.Authorization;
}

describe("Bearer Supabase no cliente API", () => {
  const getToken = vi.fn();

  beforeEach(() => {
    storage.clear();
    getToken.mockReset();
    getToken.mockResolvedValue("sb-access-token");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8080");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    vi.resetModules();
    stubBrowser();
    vi.doMock("@/lib/supabase/client", () => ({ getSupabaseAccessToken: getToken }));
  });

  afterEach(() => {
    vi.doUnmock("@/lib/supabase/client");
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("anexa o access token Supabase às chamadas autenticadas", async () => {
    const { apiPost, setCsrfToken } = await import("@/lib/api");
    setCsrfToken("csrf-x");
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: {} }));
    vi.stubGlobal("fetch", fetchMock);

    await apiPost("/api/favorites", { productIds: [] });

    expect(getToken).toHaveBeenCalledTimes(1);
    expect(authHeaderOf(fetchMock.mock.calls[0])).toBe("Bearer sb-access-token");
    expect(
      (fetchMock.mock.calls[0][1] as { headers?: Record<string, string> }).headers?.[
        "X-CSRF-Token"
      ],
    ).toBe("csrf-x");
  });

  it("também anexa o token a GET (ex.: /api/auth/me)", async () => {
    const { apiGet } = await import("@/lib/api");
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: { id: "u-1" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiGet<{ data: { id: string } }>("/api/auth/me", 0, true);

    expect(result.data.id).toBe("u-1");
    expect(authHeaderOf(fetchMock.mock.calls[0])).toBe("Bearer sb-access-token");
  });

  it("não sobrescreve um Authorization passado pelo chamador", async () => {
    const { apiPost, setCsrfToken } = await import("@/lib/api");
    setCsrfToken("csrf-x");
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: {} }));
    vi.stubGlobal("fetch", fetchMock);

    await apiPost(
      "/api/orders",
      {},
      { Authorization: "Bearer token-explicito-do-proxy" },
    );

    expect(getToken).not.toHaveBeenCalled();
    expect(authHeaderOf(fetchMock.mock.calls[0])).toBe("Bearer token-explicito-do-proxy");
  });

  it("mantém as chamadas sem Bearer quando não há sessão Supabase", async () => {
    getToken.mockResolvedValue(null);
    const { apiPost, setCsrfToken } = await import("@/lib/api");
    setCsrfToken("csrf-x");
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: {} }));
    vi.stubGlobal("fetch", fetchMock);

    await apiPost("/api/favorites", { productIds: [] });

    expect(authHeaderOf(fetchMock.mock.calls[0])).toBeUndefined();
  });

  it("não tenta anexar Bearer quando o Supabase não está configurado", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.resetModules();
    const { apiPost, setCsrfToken } = await import("@/lib/api");
    setCsrfToken("csrf-x");
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: {} }));
    vi.stubGlobal("fetch", fetchMock);

    await apiPost("/api/favorites", { productIds: [] });

    expect(getToken).not.toHaveBeenCalled();
    expect(authHeaderOf(fetchMock.mock.calls[0])).toBeUndefined();
  });
});
