# NSM · NorteShopMoz 🛍️🇲🇿

Plataforma de **e-commerce / dropshipping** moderna, totalmente responsiva e
otimizada para conversão, feita para clientes de **Moçambique**.

> Compras simples, seguras e acessíveis.

## Stack

| Camada        | Tecnologia                                         |
| ------------- | -------------------------------------------------- |
| Frontend      | Next.js 16 (App Router) · React 19 · TypeScript    |
| Estilos       | Tailwind CSS v4 · Design System NSM próprio        |
| Autenticação  | Supabase Auth (opcional, quando configurado) · fallback JWT local em cookies HttpOnly |
| Dados (fase 1)| Dados mock em `src/lib/data` (fallback quando a API não responde) |
| API (fase 2)  | Java · Spring Boot · REST (ver secção abaixo)      |
| BD / Cache    | PostgreSQL · Redis (na API; o frontend fala só com o REST) |

## Começar

Pré-requisitos: **Node.js `>=22.22.2 <25`** (ver `engines` em `package.json`) e npm. O backend Spring Boot tem de estar em `http://localhost:8080` (ou definir `NEXT_PUBLIC_API_BASE_URL`).

```bash
npm ci
npm run dev        # http://localhost:3000
npm run build      # build de produção (SSG para produtos/categorias)
npm run start      # servidor de produção
npm run lint       # ESLint
npm test           # Vitest (testes colocados em src/**/*.test.ts(x))
npm run test:coverage
npm run test:e2e   # Playwright (precisa de build prévio + backend a correr — ver "Testes")

# Cloudflare Workers (OpenNext) — ver secção própria abaixo
npm run cf:build   # build para Workers (.open-next/)
npm run cf:preview # build + pré-visualização local no workerd (http://localhost:8787)
npm run cf:deploy  # build + deploy para a Cloudflare
```

## O que está implementado

- **Home page em formato marketplace**: barra de confiança (compra segura,
  privacidade, pagamentos, entrega), *Ofertas relâmpago*, faixa de métodos de
  pagamento e o catálogo completo com carregamento progressivo — sem hero, sem
  contadores e sem carrosséis pesados (CSS/Tailwind e os cartões já existentes).
- **Páginas internas**: produto (galeria, variantes, tabs com avaliações
  submetidas por clientes, JSON-LD), categoria (filtros + ordenação), pesquisa,
  carrinho, checkout com os métodos de pagamento online moçambicanos (M-Pesa,
  e-Mola, mKesh e cartão Visa/Mastercard; em `live` o cartão usa o checkout
  hospedado da Debito Pay e mobile money confirma no telemóvel/webhook; em
  `simulated` de dev cria referência `SIM-…` sem link, pedido fica em "Aguarda
  pagamento"),
  área de conta (perfil, pedidos, favoritos, endereços sincronizados, estado dos
  pedidos) e autenticação real (Supabase Auth ou JWT local em modo legado).
- **Design system**: `Button`, `Input`, `Badge`, `Rating`, `Price`,
  `ProductCard`, `Carousel`, `Modal`, `Dropdown`, `Skeleton`, `Breadcrumbs`,
  etc. — todos em `src/components`.
- **Preloader de entrada (não ativo de momento)**: existem
  `src/components/ui/DeliveryLoader.tsx` e `/public/preloader-init.js` (camião
  SVG/CSS, modos `full`/`short`, sentinela `nsm:preloader`, `skip` em
  `prefers-reduced-motion`/testes E2E, `<DeliveryLoader enabled={false} />` e
  `NEXT_PUBLIC_PRELOADER_MS`), mas **não estão montados no `layout.tsx`/página
  atual** — o site não mostra preloader hoje. Ao ligar o componente/script,
  atualizar esta documentação e os testes E2E.
- **Performance**: SSG, `next/image` (AVIF/WebP, responsive), lazy loading,
  skeleton loading, zero bibliotecas pesadas, animações CSS leves.
- **SEO**: metadata dinâmica, Open Graph, sitemap, robots, manifest,
  dados estruturados (schema.org) nos produtos.

## Categorias hierárquicas

- Menu principal dinâmico (`GET /api/categories/tree`): mega menu no desktop com colunas de subcategorias/3.º nível; faixa horizontal no mobile e página `/categorias` com acordeão expansível.
- URLs canónicas `/category/<raiz>/<sub>/<terceiro>` (a antiga `/categoria/<slug>` redireciona), com breadcrumb, metadata, Open Graph e JSON-LD.
- Página de categoria com subcategorias, contagem de produtos, pesquisa, filtros de preço/marca, ordenação e paginação (via `/api/categories/{slug}/products`).
- Formulário de produto do admin com seleção em cascata (categoria principal → subcategoria → categoria específica), carregada dinamicamente da API.
- Gestão de categorias no `/admin` (secção Categorias): dashboard, árvore expansível, criar/editar, ativar/desativar, reordenar e apagar com confirmação.

## Ligação ao backend Spring Boot

A camada de dados está isolada em **`src/lib/repo.ts`** — o **único** ponto
de acesso. Desde a fase 2, cada método do `repo` é **async e API-first**:

- Tenta primeiro a API REST do backend (`GET /api/products`, `/api/categories`,
  `/api/products/{slug}`, etc., envelope `{ data, meta }`);
- **Fallback automático** para os dados locais (`src/lib/data`) se a API
  estiver indisponível (rede, timeout ou HTTP ≥ 400) — a loja nunca quebra;
- Cliente HTTP em `src/lib/api.ts`: timeout 4s, cache em memória (TTL 60s)
  e janela de indisponibilidade de 30s para não acumular timeouts em cascata.

**Configuração:**

```bash
# .env.local (padrão: http://localhost:8080 — porta da API)
NEXT_PUBLIC_API_BASE_URL=http://localhost:8080
# Origem pública usada nos redirectTo do Supabase (sem valor usa a origem do browser)
NEXT_PUBLIC_SITE_URL=http://localhost:3000

# Supabase Auth (opcional — build time). Ambas preenchidas ativam o SDK; vazias
# mantêm o fluxo legado de cookies HttpOnly + JWT local. Use apenas a anon key.
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

No servidor (SSR/route handlers) o cliente usa `API_INTERNAL_BASE_URL=http://api:8080` quando definido no Docker; na Cloudflare Workers usa `API_PROXY_TARGET`/same-origin. Segredos e rotação: ver [`../SECRET_ROTATION.md`](../SECRET_ROTATION.md); caixas de email institucionais: [`../ZOHO_MAIL_SETUP.md`](../ZOHO_MAIL_SETUP.md).

> A configuração completa do Supabase Auth (URL Configuration, templates de
> email com `{{ .Token }}`, OAuth e JWKS) está no
> [README principal](../README.md#ativar-o-supabase-auth-opcional).

> O CORS do backend já permite `http://localhost:3000` (variável
> `CORS_ALLOWED_ORIGINS` no `docker-compose`). Nas páginas SSG, os dados
> são obtidos da API durante o `next build` (fallback local se estiver em baixo).

**Pedidos** — o checkout exige sessão (conta de cliente) e envia `POST /api/orders`
com cookies HttpOnly + `X-CSRF-Token` (modo legado) ou `Authorization: Bearer`
(modo Supabase); guarda o
pedido devolvido pelo servidor; a página de conta consulta o estado real por ID
(`GET /api/orders/{id}`, público por ID de alta entropia; pedidos sem conta
legados exigem prova de contacto). Rotas proxy same-origin:
`POST /api/orders`, `GET /api/orders/[id]`, `PATCH /api/orders/[id]/status`
(admin — encaminha o `Authorization`; só avança na timeline, 400 ao recuar) e
`GET /api/admin/orders` (lista admin de todos os pedidos, com filtro `?status=`).

**Pagamentos online (M-Pesa, e-Mola, mKesh, cartão)** — ativos no checkout
(quando `GET /api/payments/methods` devolve métodos disponíveis). Com o gateway
real (Debito Pay, `PAYMENTS_MODE=live`), o servidor cria o pagamento pendente;
**só o cartão** usa checkout hospedado e devolve `checkoutUrl` — o checkout
**redireciona** o cliente para a página do provedor, que recolhe os dados do
cartão. Mobile money (M-Pesa/e-Mola/mKesh) usa o telefone de contacto do
endereço para a Debito Pay enviar o pedido de pagamento ao telemóvel (sem
redirecionamento). Em ambos os casos o pedido entra em **“Aguarda pagamento”** e
só passa a “Pagamento confirmado” quando chega o webhook assinado do provedor.
Em modo `simulated` (dev/demo; **não é registado no perfil `prod`**) o servidor
cria uma referência local `SIM-…` sem cobrança e **sem link de pagamento**; o
pedido fica igualmente em “Aguarda pagamento” (não há confirmação imediata).
`GET /api/payments/methods` expõe `methods`, `onlinePaymentsAvailable` e
`hostedCheckout`; em produção com `simulated` não há gateway e os métodos
respondem 503/ficam ocultos.

**Painel de administração** — `frontend/src/app/admin/page.tsx` (`/admin`):
login com conta ADMIN (em modo legado os tokens vivem em cookies HttpOnly — o
browser não os lê; em modo Supabase o access token vai no header Bearer;
utilizadores ADMIN vão diretos ao painel), filtros por estado com contagens,
lista de pedidos (cliente, província, pagamento, totais) e botão **"Avançar
estado"** que chama o `PATCH` — o estado atualiza na lista sem recarregar.

**Autenticação (Supabase Auth ou JWT legado em cookies HttpOnly)** —
`AuthContext` escolhe o modo no build:

- **Modo Supabase** (`NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  preenchidas): login/registo/verificação de email/recuperação de palavra-passe
  e OAuth Google/Facebook usam `@supabase/ssr` + `@supabase/supabase-js` com
  fluxo PKCE em cookies. O `api.ts` anexa o access token Supabase como
  `Authorization: Bearer` (renovado automaticamente pelo SDK) e o backend
  Spring Boot valida-o via JWKS. O perfil e a `role` continuam a vir de
  `GET /api/auth/me` / `public.users`. O route handler `/auth/callback` troca o
  `code` (ou `token_hash` + `type`) por sessão e sanitiza o `next` para impedir
  open redirects. Os cookies legacy são limpos no primeiro uso; banners de
  sessão bloqueada e o `SIGNED_OUT` mantêm o estado local sincronizado.
  - `/verificar-email` aceita o link confirmado e confirma também o código de
    6 dígitos via `verifyOtp({ email, token, type: "signup" })` — o template de
    email do Supabase tem de incluir `{{ .Token }}` (ver README principal).
  - `/recuperar-password` envia o link via `resetPasswordForEmail`, recebe a
    sessão de recuperação no callback e atualiza a palavra-passe com
    `updateUser({ password })`, terminando a sessão no fim.
  - O login social usa `signInWithOAuth({ provider: "google" | "facebook" })`
    quando o Supabase está ativo; os botões aparecem também se existirem as
    variáveis públicas legadas.
- **Modo legado** (variáveis Supabase vazias): `/entrar` faz
  `POST /api/auth/login|register`; o access/refresh token vivem em cookies
  HttpOnly `nsm_at`/`nsm_rt` e o token CSRF é enviado no header
  `X-CSRF-Token`; o perfil é confirmado no arranque via `GET /api/auth/me`.

Com sessão ativa (em qualquer modo): os pedidos ficam ligados à conta, a página
de conta mostra os pedidos reais (`GET /api/orders` com fallback local) e os
favoritos sincronizam com `GET/PUT /api/favorites` (merge no login,
persistência em cada toggle; sem sessão ficam só em `localStorage`). O header
mostra o nome do utilizador; administradores vão diretos ao `/admin`.

**Carrinho sincronizado** — com sessão (token) ou identidade de convidado
(`X-Guest-Id`), o carrinho é guardado no servidor (`GET/PUT /api/cart`) com
merge no arranque; sem ligação fica em `localStorage` e sincroniza depois.

**Newsletter (apenas API)** — a secção de subscrição saiu da loja e a lista de
subscritores saiu do painel admin; o backend mantém `POST
/api/newsletter/subscribe` (idempotente por email, boas-vindas via Resend) e
`GET /api/newsletter/subscribers`, ambos cobertos pelo `validate-api.mjs`.

**Avaliações** — clientes autenticados avaliam produtos (aba “Avaliações” da
página de produto; `POST /api/products/{slug}/reviews`). O selo “Compra
verificada” é atribuído automaticamente se o cliente já comprou o produto.

**Endereços de entrega** — sincronizados com o servidor quando há sessão
(`GET/PUT /api/addresses`); sem sessão ficam apenas em `localStorage`.

**Cupões** — o checkout tem um campo de cupão que valida o código no servidor
(`POST /api/orders/validate-coupon`) antes de o aplicar; o desconto é revalidado
no servidor ao criar o pedido (`couponCode` no payload). A gestão de cupões
(criar/listar/remover) está no painel `/admin`, secção **Cupões**
(`GET/POST/DELETE /api/admin/coupons`).

**Moderação de avaliações** — o painel `/admin` tem a secção **Avaliações**
(`GET /api/admin/reviews`, `DELETE /api/admin/reviews/{id}`): lista todas as
avaliações da loja (autor, estrelas, produto, data) e permite remover as que
violam as regras, recalculando a média do produto.

**Cancelamento de pedidos** — o cliente pode cancelar um pedido em curso na
página de acompanhamento (`/pedido/{id}`) e na área de conta
(`DELETE /api/orders/{id}`); o admin também tem o botão **Cancelar** em cada
pedido. O estado terminal `Cancelado` aparece na timeline com aviso próprio e
já não avança para os passos seguintes.

**Testes** — `npm test` corre Vitest (**34 ficheiros, 177 testes** em
`src/**/*.test.ts(x)`; ambiente `node` por omissão e jsdom explícito nos testes
de componente): format, utils, currency, env, shipping, api, repo, orders,
payments, Supabase Auth, Bearer Supabase no cliente API, componentes,
incluindo o fallback API↔local. `npm run test:coverage` gera o relatório em
`coverage/`. `npm run test:e2e` corre o **Playwright** (**6 specs, 30 testes**
em `tests/e2e`): checkout, cupões, cancelamento, admin, autenticação e pesquisa
(`explore`) — precisa do **backend a correr** (o `global-setup` espera por ele e
cria as contas de teste) e de um `npm run build` prévio (o `webServer` arranca
`npm run start`). Em CI corre no job *Integration – E2E & API contract* do
`.github/workflows/ci.yml`, com PostgreSQL e Redis efémeros; o
`.github/workflows/frontend-ci.yml` corre lint/Vitest/coverage/build (sem E2E)
em pushes/PRs para `main` com alterações em `frontend/**`.

O contrato REST é ainda validado de ponta a ponta pelo
`backend/scripts/validate-api.mjs` (**115 verificações** — catálogo, auth,
pedidos, pagamentos, avaliações/moderação, favoritos, carrinho, cupões,
cancelamento, newsletter, endereços e admin) contra a API a correr em
`http://localhost:8080` (default do script; ver README do backend). **É
destrutivo** (cria utilizadores/pedidos/cupões e cancela pedidos): usar só
contra API/BD local ou efémera; hosts não locais são recusados sem
`ALLOW_NON_LOCAL=1` e, nesse caso, exigem `ADMIN_EMAIL`/`ADMIN_PASSWORD` (em
local o default é a conta seed `admin@norteshopmoz.com` / `Admin@2026`, perfil
dev).

<a id="cloudflare-workers"></a>
## ☁️ Deploy na Cloudflare Workers (OpenNext)

O frontend é convertido num Worker da Cloudflare com `@opennextjs/cloudflare`
(`wrangler.jsonc` + `open-next.config.ts`). O deploy em VPS/Docker
(`output: "standalone"`) mantém-se intacto.

Arquitetura:

- O Worker serve as páginas Next (SSG/SSR), as API routes internas e os
  assets estáticos (`.open-next/assets`).
- O browser usa `NEXT_PUBLIC_API_BASE_URL=/`: `/api/*` e `/uploads/*` são
  reescritos no mesmo domínio para o backend (`API_PROXY_TARGET`, por omissão
  `https://norteshopmoz-api.duckdns.org`). Os cookies HttpOnly
  (`SameSite=Strict`/`Lax`) e o CSRF continuam first-party — **não** aponte
  `NEXT_PUBLIC_API_BASE_URL` diretamente para o domínio do backend.
- SSR/route handlers no servidor chamam `API_PROXY_TARGET` diretamente (não
  dependem do domínio público). A API na VPS, o Supabase e o Upstash não mudam.
- **Configuração atual (sem R2/DO)**: o cache das páginas pré-geradas usa os
  Workers Static Assets (`staticAssetsIncrementalCache`, somente leitura). Não
  é preciso ativar R2 nem criar buckets; as páginas pré-geradas são atualizadas
  a cada novo build/deploy. No build Cloudflare o `next/image` usa
  `unoptimized` (`CF_WORKERS_BUILD=1`/`WORKERS_CI=1`): as imagens vêm
  diretamente das origens (Unsplash/Cloudinary, que já aplicam
  `auto=format&w=…`), evitando o `/_next/image` sem `Cache-Control` (1–2 s por
  imagem e quota de 5 000 transformações/mês do Cloudflare Images). O binding
  `IMAGES` fica disponível como fallback; no VPS/Docker a otimização do
  `next/image` mantém-se. Páginas de produto continuam pré-geradas; home,
  exploração e categorias são dinâmicas (`force-dynamic`). Para ISR/
  revalidação automática em runtime, ver a nota de upgrade opcional no fim
  desta secção.

### Pré-requisitos

- Conta Cloudflare; `npx wrangler login` para deploy local (ou
  `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`).
- **Plano Workers Free funciona**, mas tem o limite de CPU de 10 ms por
  invocação — renderização SSR mais pesada (checkout, admin, catálogo dinâmico)
  pode devolver erro 1102. Para produção fiável recomenda-se **Workers Paid
  (US$5/mês)**; o plano Free serve para testar/páginas em cache.

### Variáveis

**Build time** (Workers Builds → *Build variables and secrets*, ou exportadas na
shell antes de `npm run cf:build`):

| Variável | Valor |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | URL canónica da loja (ex.: `https://loja.exemplo.mz`) — usada em SEO, sitemap, JSON-LD e redirects do Supabase. O default `https://norteshopmoz.com` é só placeholder. |
| `NEXT_PUBLIC_API_BASE_URL` | `/` (same-origin; default do script) |
| `API_PROXY_TARGET` | `https://norteshopmoz-api.duckdns.org` (default do script e do `wrangler.jsonc`) |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Opcional; ambas ativam o Supabase Auth. Vazias = cookies/JWT legado |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_FACEBOOK_APP_ID`, `NEXT_PUBLIC_SUPPORT_*`, etc. | Opcionais (marca/contactos/login social), iguais ao `.env` |

**Runtime** (Worker → Settings → Variables and Secrets): o `wrangler.jsonc`
define `NEXT_PUBLIC_API_BASE_URL=/` e `API_PROXY_TARGET`; `keep_vars: true`
preserva variáveis/segredos adicionados no painel (ex.: `NEXT_PUBLIC_SITE_URL`
em runtime, Supabase). Se mudar `API_PROXY_TARGET`, mantenha também no build
(o rewrite `/api`/`/uploads` é gerado no build a partir dessa variável).

- `API_PROXY_SECRET` (segredo, opcional mas recomendado em produção): tem de
  ser igual a `PROXY_TOKEN` no backend. Com ele o middleware envia
  `X-Proxy-Token` nas chamadas proxy e reencaminha `CF-Connecting-IP` como
  `X-Real-IP`/`X-Forwarded-For` (rate limit/lockout por cliente real). Definir
  com `npx wrangler secret put API_PROXY_SECRET` ou no painel.
- **Backend** (API na VPS): `CORS_ALLOWED_ORIGINS` inclui a origem pública da
  loja (ex.: `https://loja.exemplo.mz`) — o proxy reencaminha o `Origin` do
  browser e o Spring CORS valida-o; `APP_BASE_URL` com o mesmo domínio,
  `APP_COOKIE_SECURE=true`, `APP_COOKIE_DOMAIN` vazio (cookies host-only) e,
  se usar `API_PROXY_SECRET`, `PROXY_TOKEN=<mesmo valor>`.
- **Rate limit no SSR**: as páginas/route handlers no Worker chamam a API
  diretamente a partir dos IPs de saída da Cloudflare (bucket `safe`, por
  omissão 2000/min por IP). Os route handlers do catálogo encaminham o IP real
  do cliente via `CF-Connecting-IP` quando `API_PROXY_SECRET` está definido,
  mas o SSR puro continua a partilhar os IPs de saída do Worker; se o tráfego
  dinâmico for alto, aumente `RATE_LIMIT_SAFE_MAX` na API ou monitorize os 429.
- **Nota Next 16**: o `src/proxy.ts` corre como *Node middleware*, que o
  OpenNext classifica como experimental (funciona na pré-visualização, mas
  acompanhe as notas de versão do `@opennextjs/cloudflare` ao atualizar).

### Desenvolvimento e deploy

```bash
cp .dev.vars.example .dev.vars   # opcional (NEXTJS_ENV, API_PROXY_SECRET local)
npm run cf:preview               # build + workerd/wrangler dev em http://localhost:8787
npm run cf:build                 # apenas gera .open-next/
npm run cf:deploy                # build + deploy (precisa de login/token)
npm run cf:upload                # build + upload de versão (gradual deployment)
```

> A pré-visualização precisa de acesso de rede à API para testar
> login/checkout e o proxy same-origin.

Ver também `.env.cloudflare.example`.

**Workers Builds (Git, recomendado para produção):**

1. Cloudflare Dashboard → *Workers & Pages* → *Create* → importar o repositório
   GitHub. Nome do Worker `norteshopmoz` (igual a `wrangler.jsonc`).
2. *Settings → Build*:
   - **Root directory**: `frontend`
   - **Build command**: `npm run cf:build`
   - **Deploy command**: `npx @opennextjs/cloudflare deploy`
   - **Build variables and secrets**: `NEXT_PUBLIC_SITE_URL` (domínio real) e,
     se aplicável, as restantes `NEXT_PUBLIC_*` (Supabase, login social...).
3. *Settings → Variables and Secrets* (runtime): adicionar `NEXT_PUBLIC_SITE_URL`
   (para Server Components/route handlers que a leiam em runtime) e o segredo
   `API_PROXY_SECRET` (se usar `PROXY_TOKEN` no backend).
4. *Settings → Domains & Routes* → adicionar o domínio personalizado (ex.:
   `loja.exemplo.mz`); a Cloudflare gere DNS/TLS. No Supabase Auth, adicionar
   `https://<domínio>/auth/callback**` às Redirect URLs se o Supabase estiver
   ativo.
5. Confirmar `https://<domínio>/api/...` (proxy same-origin), login/checkout
   (cookies), `/sitemap.xml` e `/opengraph-image`.

**Deploy local (CLI):**

```bash
cd frontend
npx wrangler login
NEXT_PUBLIC_SITE_URL=https://loja.exemplo.mz npm run cf:deploy
```

> **Upgrade opcional — revalidação ISR automática (R2 free tier):** criar o
> bucket `norteshopmoz-next-cache`, adicionar ao `wrangler.jsonc` os bindings
> `r2_buckets` (`NEXT_INC_CACHE_R2_BUCKET`), `durable_objects`
> (`NEXT_CACHE_DO_QUEUE` → `DOQueueHandler`), `migrations` (`new_sqlite_classes`)
> e `services` (`WORKER_SELF_REFERENCE` → `norteshopmoz`), e trocar
> `open-next.config.ts` para `r2IncrementalCache` + `doQueue` (modelo descrito
> na documentação do OpenNext e nos comentários do `wrangler.jsonc`).

Notas:

- O rebuild é obrigatório ao mudar qualquer `NEXT_PUBLIC_*` (são inlined no
  bundle do browser).
- O restante backend (Spring Boot, Supabase, Upstash) mantém-se na VPS; a
  Cloudflare aloja apenas o frontend e faz proxy same-origin para a API.

## Estrutura

```
src/
  app/            # páginas, API routes, metadata, sitemap, robots
  components/
    ui/           # design system
    layout/       # header, footer
    product/      # cards, galeria, buy box, tabs
    home/         # secções da home
    checkout/     # timeline de estado
  context/        # carrinho, favoritos, toasts
  lib/            # tipos, dados, repo (ponto de integração), hooks, format
```
