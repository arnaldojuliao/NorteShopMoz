import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";
import { envOr } from "./src/lib/env";

// `envOr` porque um build arg ausente chega como string vazia (não undefined).
// Em produção o fallback é same-origin; em dev, o backend local.
const API_BASE = envOr(
  process.env.NEXT_PUBLIC_API_BASE_URL,
  process.env.NODE_ENV === "production" ? "/" : "http://localhost:8080",
);

// Workers Builds (Git) define WORKERS_CI=1 e o `cf:build` local define
// CF_WORKERS_BUILD=1. Mesmo que o comando de build seja `npm run build` em vez
// de `npm run cf:build` (ou faltem build vars), o proxy same-origin tem de
// apontar para a API pública e não ficar vazio.
const IS_CF_WORKERS_BUILD =
  process.env.CF_WORKERS_BUILD === "1" ||
  process.env.WORKERS_CI === "1" ||
  process.env.CF_PAGES === "1";

// Destino do proxy same-origin (/api e /uploads), quando configurado.
// No deploy em VPS o browser fala com a mesma origem (nginx) e define-se
// NEXT_PUBLIC_API_BASE_URL; isto continua disponível para proxies/CDN externos.
const API_PROXY_TARGET = envOr(
  process.env.API_PROXY_TARGET,
  IS_CF_WORKERS_BUILD ? "https://norteshopmoz-api.duckdns.org" : "",
).replace(/\/+$/, "");

const remotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [
  { protocol: "https", hostname: "images.unsplash.com" },
  { protocol: "https", hostname: "picsum.photos" },
  // Imagens de produto enviadas para a Cloudinary.
  { protocol: "https", hostname: "res.cloudinary.com" },
];

// Imagens enviadas pelos administradores são servidas pelo backend. Com o proxy
// same-origin, a URL pública do browser é a da loja, mas o uploads devolve uma
// URL absoluta no domínio da API — ambos os hosts entram nos padrões para o
// next/image as poder otimizar.
for (const base of [API_BASE, API_PROXY_TARGET]) {
  try {
    const u = new URL(base);
    remotePatterns.push({
      protocol: u.protocol.replace(":", "") as "http" | "https",
      hostname: u.hostname,
      ...(u.port ? { port: u.port } : {}),
    });
  } catch {
    // URL vazia/inválida — mantém apenas os padrões fixos.
  }
}

const nextConfig: NextConfig = {
  // `output: standalone` é o alvo do Docker (deploy em VPS).
  output: 'standalone',
  // Não anunciar o framework/framework version a quem faz pedidos.
  poweredByHeader: false,
  // /procurar foi unificado em /explore (mesmos parâmetros: q, deal, new,
  // bestseller). 308 preserva a query string e é cacheado como permanente —
  // os URLs antigos (sitemap, SearchAction) continuam a funcionar.
  async redirects() {
    return [{ source: '/procurar', destination: '/explore', permanent: true }];
  },
  // Alvo opcional do proxy same-origin (ex.: API servida noutra origem).
  // Sem a variável não há rewrite: o browser chama NEXT_PUBLIC_API_BASE_URL.
  async rewrites() {
    if (!API_PROXY_TARGET) return [];
    return [
      { source: '/api/:path*', destination: `${API_PROXY_TARGET}/api/:path*` },
      { source: '/uploads/:path*', destination: `${API_PROXY_TARGET}/uploads/:path*` },
    ];
  },
  images: {
    remotePatterns,
    formats: ["image/avif", "image/webp"],
    deviceSizes: [480, 640, 768, 1024, 1280, 1600],
    // Na Cloudflare Workers a otimização `/_next/image` (binding IMAGES) não
    // envia Cache-Control quando a origem não responde `immutable`: cada imagem
    // voltava a ser transformada (1–2 s, sem cache no edge) e consumia as
    // 5 000 transformações/mês grátis — com dezenas de imagens por página
    // pareciam não carregar. As origens (Unsplash/Cloudinary) já servem
    // imagens redimensionadas e otimizadas (`auto=format&w=…`), por isso no
    // Worker servem-se diretamente. No VPS/Docker mantém-se a otimização.
    unoptimized: IS_CF_WORKERS_BUILD,
  },
};

export default nextConfig;

// Necessário para `next dev` integrar com os bindings locais do Cloudflare
// (Wrangler). Só em desenvolvimento: noutros comandos (`next build`,
// `next typegen`, `next info`) não é preciso e chegou a deixar processos
// pendurados em versões anteriores do OpenNext.
if (process.env.NODE_ENV === "development") {
  initOpenNextCloudflareForDev();
}
