#!/usr/bin/env node
/**
 * Build do frontend para Cloudflare Workers com @opennextjs/cloudflare.
 *
 * Define defaults de produção quando as variáveis não vêm do ambiente (ex.:
 * Workers Builds / shell) — evita que um `.env.local` de desenvolvimento
 * (NEXT_PUBLIC_API_BASE_URL=http://localhost:8080) contamine o build da
 * Cloudflare:
 *
 *  - NEXT_PUBLIC_API_BASE_URL=/  → browser fala same-origin com /api e /uploads;
 *    o Worker faz proxy para a API (rewrites do next.config.ts), preservando
 *    cookies HttpOnly + CSRF;
 *  - API_PROXY_TARGET → backend público usado pelo proxy e pelo SSR/SSG;
 *  - NEXT_PUBLIC_SITE_URL → URL canónica (SEO/sitemap/Supabase redirects).
 *
 * Os argumentos extra são encaminhados para `opennextjs-cloudflare build`
 * (ex.: `node scripts/cloudflare-build.mjs --skipNextBuild`).
 */
import { spawnSync } from "node:child_process";

const defaults = {
  NEXT_PUBLIC_API_BASE_URL: "/",
  NEXT_PUBLIC_SITE_URL: "https://norteshopmoz.com",
  API_PROXY_TARGET: "https://norteshopmoz-api.duckdns.org",
  // next.config.ts usa isto para desativar `/_next/image` (ver comentário lá).
  CF_WORKERS_BUILD: "1",
};

for (const [key, value] of Object.entries(defaults)) {
  if (!process.env[key]?.trim()) process.env[key] = value;
}
process.env.NEXT_TELEMETRY_DISABLED ||= "1";
// Redes que obrigam a proxy de saída (HTTP(S)_PROXY): o fetch do Node só
// respeita essas variáveis com NODE_USE_ENV_PROXY=1 (tal como `npm run dev`).
// Sem isto, a pré-geração das páginas tenta ligações diretas que expiram e o
// build falha por timeout da API (ex.: /api/products).
if (!process.env.NODE_USE_ENV_PROXY) process.env.NODE_USE_ENV_PROXY = "1";

console.log(
  `[cloudflare-build] NEXT_PUBLIC_SITE_URL=${process.env.NEXT_PUBLIC_SITE_URL} ` +
    `NEXT_PUBLIC_API_BASE_URL=${process.env.NEXT_PUBLIC_API_BASE_URL} ` +
    `API_PROXY_TARGET=${process.env.API_PROXY_TARGET}`,
);

const result = spawnSync(
  "opennextjs-cloudflare",
  ["build", ...process.argv.slice(2)],
  {
    stdio: "inherit",
    env: process.env,
    shell: process.platform === "win32",
  },
);

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
