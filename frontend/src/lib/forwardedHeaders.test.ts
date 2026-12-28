import { describe, expect, it } from "vitest";

import { forwardedAuthHeaders } from "@/lib/api";

describe("forwardedAuthHeaders", () => {
  it("encaminha sessão, CSRF e cabeçalhos de confiança do proxy", () => {
    const request = new Request("https://loja.example/api/orders", {
      headers: {
        cookie: "nsm_at=abc",
        authorization: "Bearer token",
        "x-csrf-token": "csrf",
        "x-proxy-token": "segredo",
        "x-real-ip": "203.0.113.10",
        "x-forwarded-for": "203.0.113.10",
      },
    });

    expect(forwardedAuthHeaders(request)).toEqual({
      cookie: "nsm_at=abc",
      Authorization: "Bearer token",
      "X-CSRF-Token": "csrf",
      "X-Proxy-Token": "segredo",
      "X-Real-IP": "203.0.113.10",
      "X-Forwarded-For": "203.0.113.10",
    });
  });

  it("não inventa cabeçalhos ausentes", () => {
    const request = new Request("https://loja.example/api/orders");
    expect(forwardedAuthHeaders(request)).toEqual({});
  });
});
