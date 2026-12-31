import { describe, expect, it } from "vitest";
import { buildApiProxyHeaders } from "./proxy";

describe("buildApiProxyHeaders — limites de confiança do proxy", () => {
  it("remove headers de IP/token forjados pelo browser e define o token do proxy", () => {
    const incoming = new Headers({
      origin: "https://shop.mz",
      "x-proxy-token": "forjado",
      "x-real-ip": "203.0.113.9",
      "x-forwarded-for": "203.0.113.9",
      "cf-connecting-ip": "203.0.113.9",
      cookie: "nsm_at=abc",
    });
    const out = buildApiProxyHeaders(incoming, {
      API_PROXY_SECRET: "segredo",
      TRUST_CF_CONNECTING_IP: "false",
    });
    expect(out.get("origin")).toBeNull();
    expect(out.get("x-proxy-token")).toBe("segredo");
    expect(out.get("x-real-ip")).toBeNull();
    expect(out.get("x-forwarded-for")).toBeNull();
    expect(out.get("cf-connecting-ip")).toBeNull();
    expect(out.get("cookie")).toBe("nsm_at=abc");
  });

  it("só confia no CF-Connecting-IP quando TRUST_CF_CONNECTING_IP=true", () => {
    const incoming = new Headers({
      "cf-connecting-ip": "198.51.100.7",
      "x-real-ip": "203.0.113.9",
    });
    const out = buildApiProxyHeaders(incoming, {
      API_PROXY_SECRET: "segredo",
      TRUST_CF_CONNECTING_IP: "true",
    });
    expect(out.get("x-real-ip")).toBe("198.51.100.7");
    expect(out.get("x-forwarded-for")).toBe("198.51.100.7");
    expect(out.get("cf-connecting-ip")).toBeNull();
    expect(out.get("x-proxy-token")).toBe("segredo");
  });

  it("sem segredo nunca preserva token/header de confiança do cliente", () => {
    const out = buildApiProxyHeaders(
      new Headers({ "x-proxy-token": "x", "x-real-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9" }),
      { TRUST_CF_CONNECTING_IP: "false" },
    );
    expect(out.get("x-proxy-token")).toBeNull();
    expect(out.get("x-real-ip")).toBeNull();
    expect(out.get("x-forwarded-for")).toBeNull();
  });
});
