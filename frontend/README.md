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

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # build de produção (SSG para produtos/categorias)
npm run start      # servidor de produção
npm run lint       # ESLint
npm test           # Vitest (unitários em src/lib/*.test.ts)
npm run test:e2e   # Playwright (precisa do backend a correr — ver "Testes")
```

## O que está implementado

- **Home page em formato marketplace**: barra de confiança (compra segura,
  privacidade, pagamentos, entrega), *Ofertas relâmpago*, faixa de métodos de
  pagamento e o catálogo completo com carregamento progressivo — sem hero, sem
  contadores e sem carrosséis pesados (CSS/Tailwind e os cartões já existentes).
- **Páginas internas**: produto (galeria, variantes, tabs com avaliações
  submetidas por clientes, JSON-LD), categoria (filtros + ordenação), pesquisa,
  carrinho, checkout com os métodos de pagamento online moçambicanos (M-Pesa,
  e-Mola, mKesh e cartão Visa/Mastercard — checkout hospedado da PaySuite;
  `simulated` em dev),
  área de conta (perfil, pedidos, favoritos, endereços sincronizados, estado dos
  pedidos) e autenticação real (Supabase Auth ou JWT local em modo legado).
- **Design system**: `Button`, `Input`, `Badge`, `Rating`, `Price`,
  `ProductCard`, `Carousel`, `Modal`, `Dropdown`, `Skeleton`, `Breadcrumbs`,
  etc. — todos em `src/components`.
- **Preloader de entrada**: `DeliveryLoader` (SVG + CSS, sem vídeo) — um camião
  de contentor atravessa o ecrã a transportar a logomarca (no painel do
  contentor) até ao destino. A estrada **é** a barra de progresso, com o
  contador de percentagem por baixo; ao chegar ao fim, camião e estrada saem de
  cena e entra um círculo grande com o visto e "Entrega concluída!", seguido de
  fade-out para a loja. Duas durações: viagem completa na primeira visita do dia
  e versão curta (~1s) nas seguintes (validade de ~20h em `localStorage`), nunca
  com `prefers-reduced-motion`; pode ser saltado com um clique, desligado com
  `<DeliveryLoader enabled={false} />` e ajustado com `NEXT_PUBLIC_PRELOADER_MS`.
  A decisão é tomada antes da primeira pintura (script `/preloader-init.js`,
  como o `theme-init.js`), pelo que não há flash de conteúdo nem erro de
  hidratação.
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
# .env.local (padrão: http://localhost:8081)
NEXT_PUBLIC_API_BASE_URL=http://localhost:8081
# Origem pública usada nos redirectTo do Supabase (sem valor usa a origem do browser)
NEXT_PUBLIC_SITE_URL=http://localhost:3000

# Supabase Auth (opcional — build time). Ambas preenchidas ativam o SDK; vazias
# mantêm o fluxo legado de cookies HttpOnly + JWT local. Use apenas a anon key.
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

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

**Pagamentos online (M-Pesa, e-Mola, cartão)** — ativos no checkout. Com o
gateway real (PaySuite, `PAYMENTS_MODE=live`) o servidor devolve `checkoutUrl` e o
checkout **redireciona** o cliente para a página de pagamento do provedor, que
recolhe os dados do método; o pedido entra em **“Aguarda pagamento”** e só passa a
“Pagamento confirmado” quando o webhook do provedor chega. Em modo `simulated`
(dev) a cobrança é imediata, com referência gerada localmente, e não há
redirecionamento — `GET /api/payments/methods` expõe `hostedCheckout` para o
checkout escolher entre os dois fluxos.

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

**Testes** — `npm test` corre Vitest (**123 testes** em `src/**/*.test.ts(x)`:
format, utils, currency, env, shipping, api, repo, orders, payments, Supabase
Auth, Bearer Supabase no cliente API, componentes, incluindo o fallback
API↔local). `npm run test:e2e` corre o **Playwright**
(6 specs em `tests/e2e`): checkout, cupões, cancelamento, admin, autenticação e
pesquisa (`explore`) — precisa do **backend a correr** (o `global-setup` espera por ele e
cria as contas de teste) e de um `npm run build` prévio. Em CI corre no job
*Integration – E2E & API contract*, com Postgres e Redis próprios. O contrato
REST é ainda validado de ponta a ponta pelo `backend/scripts/validate-api.mjs`
(**115 verificações** — catálogo, auth, pedidos, pagamentos, avaliações,
moderação, cupões, cancelamento, newsletter e endereços) contra a API a correr
em `http://localhost:8081` (ver README do backend).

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
