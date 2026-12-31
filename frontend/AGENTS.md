<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## NorteShopMoz — guia do agente (frontend)

- **Requisitos:** Node.js `>=22.22.2 <25` (engines em `package.json`), npm. Backend Spring Boot por omissão em `http://localhost:8080`.
- **Portas:** frontend `3000`; API `8080`; preview Cloudflare/OpenNext `8787`.
- **Comandos:**
  - `npm ci` (dependências)
  - `npm run dev` / `npm run build` / `npm run start`
  - `npm run lint` · `npm run test` · `npm run test:coverage`
  - `npm run test:e2e` (requer `npm run build` prévio e backend a correr; specs em `tests/e2e`, 6 ficheiros/30 testes)
  - `npm run cf:build` / `cf:preview` / `cf:deploy` (Cloudflare Workers/OpenNext)
- **Testes:** Vitest colocado em `src/**/*.test.ts(x)` (34 ficheiros/177 testes; ambiente `node` por omissão, `// @vitest-environment jsdom` nos testes de componente). Playwright usa `webServer: npm run start` e `tests/e2e/global-setup.ts` (espera pelo frontend/API e cria contas E2E; por omissão precisa de backend local/CI — não correr contra produção/BD partilhada). CI: `ci.yml` (E2E+contrato), `frontend-ci.yml` (lint/Vitest/coverage/build em `main`).
- **Env (build-time `NEXT_PUBLIC_*` → rebuild obrigatório):** `NEXT_PUBLIC_API_BASE_URL` (dev `http://localhost:8080`; prod same-origin/nginx; Cloudflare `/`), `NEXT_PUBLIC_SITE_URL`/`NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` (ambas ativam Supabase Auth), `NEXT_PUBLIC_GOOGLE_CLIENT_ID`/`NEXT_PUBLIC_FACEBOOK_APP_ID`, `NEXT_PUBLIC_SUPPORT_EMAIL`/`NEXT_PUBLIC_PRIVACY_EMAIL`. Servidor: `API_INTERNAL_BASE_URL=http://api:8080` (Docker), `API_PROXY_TARGET`/`API_PROXY_SECRET` (Cloudflare). **Nunca** colocar segredos/service_role em `NEXT_PUBLIC_*`. Segredos: ver `../SECRET_ROTATION.md`; emails institucionais: `../ZOHO_MAIL_SETUP.md`.
- **Pagamentos:** em `live` (Debito Pay) o cartão usa checkout hospedado (`checkoutUrl`); mobile money usa o telefone do endereço; em `simulated` (dev, não `prod`) o pedido fica “Aguarda pagamento” com referência `SIM-…` sem link. Nunca confirmar pedidos no cliente — a confirmação é do webhook assinado no backend.
- **Definition of Done:** `npm run lint`, `npm run test` e `npm run build` passam; alterações de UI/fluxo cobridas por Vitest e/ou Playwright; sem segredos nem dados de teste hardcoded perigosos; documentação (`README.md`/esta secção) atualizada; contrato REST só validado contra API local/CI efémera (`../backend/scripts/validate-api.mjs` é destrutivo, guard `ALLOW_NON_LOCAL=1`).
