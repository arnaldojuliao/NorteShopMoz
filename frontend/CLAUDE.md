@AGENTS.md

## Resumo rápido (NorteShopMoz frontend)

- Node `>=22.22.2 <25`; frontend `http://localhost:3000`, backend `http://localhost:8080`, preview Cloudflare `8787`.
- Comandos: `npm run dev`, `npm run lint`, `npm test`, `npm run test:coverage`, `npm run build`, `npm run test:e2e` (build prévio + backend), `npm run cf:build|cf:preview|cf:deploy`.
- Testes: Vitest em `src/**/*.test.ts(x)` (34 ficheiros/177 testes); Playwright em `tests/e2e` (6 specs/30 testes; setup cria contas de teste — só local/CI efémero).
- Env: `NEXT_PUBLIC_API_BASE_URL` (dev 8080; Cloudflare `/`), `NEXT_PUBLIC_SITE_URL`/`APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`/`ANON_KEY`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`/`FACEBOOK_APP_ID`, `NEXT_PUBLIC_SUPPORT_EMAIL`/`PRIVACY_EMAIL`; rebuild ao mudar `NEXT_PUBLIC_*`; nunca segredos/service_role em `NEXT_PUBLIC_*`.
- DoD: lint + testes + build verdes, cobertura de testes para UI/fluxos alterados, docs atualizadas; `backend/scripts/validate-api.mjs` é destrutivo (só local/CI; guard `ALLOW_NON_LOCAL=1`).
