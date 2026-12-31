# NSM — NorteShopMoz API (Backend)

API REST do e-commerce **NorteShopMoz (NSM)** — plataforma de dropshipping para Moçambique.

Este backend implementa, em **Java 21 + Spring Boot**, o contrato REST `/api/*` que o
frontend Next.js já consome (`frontend/src/lib/repo.ts` é o ponto único de ligação).
Todos os preços são em **Metical (MT)** e o conteúdo é 100% em português.

---

## Stack

| Camada      | Tecnologia                                            |
|-------------|-------------------------------------------------------|
| Framework   | Spring Boot 4.1.0 (Spring Framework 7 / MVC)          |
| Linguagem   | Java 21                                               |
| Base dados  | PostgreSQL 16 gerido no Supabase (JPA / Hibernate, JSONB) |
| Cache       | Redis 7 gerido no Upstash (Spring Cache, TTL 15 min, TLS) |
| Segurança   | Spring Security + JWT local (jjwt 0.12, BCrypt) / validação de access tokens Supabase Auth via JWKS |
| Build       | Maven 3.9+ (`mvnw` incluído)                          |
| Infra       | Docker Compose (só API; Supabase + Upstash externos)  |

> Nota: o Boot 4 usa **Jackson 3** (`tools.jackson`) para o HTTP e o serializer do
> cache Redis usa **Jackson 2** (`com.fasterxml.jackson`) com `JavaTimeModule` —
> ambos já configurados em `RedisCacheConfig` e `pom.xml`.

---

## Arquitetura

```
backend/src/main/java/mz/norteshopmoz/api/
├── NorteShopMozApiApplication.java   # main class
├── bootstrap/
│   └── DataSeeder.java               # seed do catálogo (catalog.json) + conta admin
├── config/
│   ├── AppProperties.java            # app.jwt.* / app.cors.* / app.mail.* (env vars)
│   ├── RedisCacheConfig.java         # cache Redis + serializer Jackson (jsr310)
│   ├── SecurityConfig.java           # JWT stateless + CORS + rotas públicas/admin
│   ├── ShippingConfig.java           # tabela de províncias (taxa/prazo, envio grátis)
│   └── WebConfig.java                # serve os uploads locais (/uploads/**)
├── domain/                           # entidades JPA
│   ├── Category, Product, ProductSpec, ProductVariant, VariantOption
│   ├── Review, UserAccount, NewsletterSubscriber, AddressBookEntry
│   ├── Favorite, CartItem, UserCart
│   └── Order, OrderItem, OrderAddress, OrderStatus
├── exception/
│   ├── ApiException.java             # erro de negócio (400/401/403/404/409…)
│   └── GlobalExceptionHandler.java   # envelope {"error": "..."} + validação
├── repository/                       # Spring Data JPA
│   ├── Product, Category, Review, User, Order, Address
│   └── Cart, Favorite, Newsletter
├── security/
│   ├── JwtService.java               # gera/valida tokens
│   ├── JwtAuthenticationFilter.java  # lê Authorization: Bearer
│   ├── UserPrincipal.java            # principal autenticado (id, email, fullName, role)
│   └── SessionRevocationService.java # blacklist de sessões no Redis (logout)
├── service/
│   ├── CatalogService.java           # catálogo @Cacheable (Redis), createProduct, reviews
│   ├── CategoryService.java          # árvore de categorias (3 níveis), DTOs, produtos/filtros
│   ├── AdminCategoryService.java     # CRUD admin, validação de ciclos/níveis, reordenação
│   ├── CategoryHierarchyResolver.java# subárvores/paths (evita N+1 e ciclos)
│   ├── CollectionCatalog / CollectionService.java # coleções dinâmicas (Só para você/Novidades/Em promoção)
│   ├── ProductQuery / ProductSpecifications.java  # filtros/ordenação/pesquisa
│   ├── OrderService.java             # criação de pedidos (recalcula totais)
│   ├── OrderLifecycleService.java    # cancelamento, timeline e expiração
│   ├── OrderQueryService.java        # leituras, paginação, estatísticas e export CSV
│   ├── OrderIdempotencyService.java  # anti duplo-submit (Idempotency-Key)
│   ├── PaymentService.java           # registo/validação dos métodos de pagamento
│   ├── PaymentGateway.java           # contrato de cobrança (interface extensível)
│   ├── DebitoPayPaymentGateway.java  # adaptador da Debito Pay (PAYMENTS_MODE=live)
│   ├── PaymentWebhookService.java    # confirmação assíncrona (X-DebitoPay-Signature)
│   ├── SimulatedPaymentGateway.java  # gateway simulado (PAYMENTS_MODE=simulated)
│   ├── AuthService.java              # registo/login (BCrypt) + verificação/reset
│   ├── CartService / FavoriteService / AddressService / NewsletterService
│   ├── EmailService.java             # Resend (verificação, reset, pedidos, newsletter)
│   └── CloudinaryService.java        # upload de imagens (fallback local em dev)
└── web/
    ├── CatalogController.java        # GET /api/products…, reviews (GET+POST)
    ├── CategoryController.java       # /api/categories (árvore, slug/id, filhos, produtos, pesquisa)
    ├── AdminCategoryController.java  # /api/admin/categories (CRUD, status, reorder)
    ├── OrderController.java          # /api/orders (checkout autenticado) + admin
    ├── OrderCancelController.java    # DELETE /api/orders/{id} (dono ou admin)
    ├── AuthController.java           # /api/auth/register, /login, /me, verify/reset…
    ├── CartController.java           # /api/cart (token ou X-Guest-Id)
    ├── FavoritesController.java      # /api/favorites
    ├── AddressController.java        # /api/addresses
    ├── NewsletterController.java     # /api/newsletter/subscribe + subscribers
    ├── UploadController.java         # /api/upload (admin; Cloudinary ou local)
    └── dto/                          # ApiResponse, OrderRequest, ProductRequest, …
```

---

## Como correr

### Opção 1 — Docker Compose (recomendado)

```bash
cp .env.example .env            # DB_URL do Supabase + REDIS_* do Upstash
docker compose up -d --build    # sobe só a API; BD/Redis são externos
```

A base de dados é PostgreSQL gerido no **Supabase** (`DB_URL`, Session Pooler
`:5432`) e o Redis é **Upstash** (`REDIS_HOST/PORT/USERNAME/PASSWORD`, TLS
obrigatório). Não há contentores locais `db`/`redis` no `docker-compose.yml`.
A API fica em `http://localhost:8080`.
Na primeira subida o `DataSeeder` semeia **489 categorias (23 principais + 284 subcategorias + 182 de 3.º nível), 126 produtos e 252 avaliações** (produtos p-109..p-126 com etiquetas variadas: Mais vendido, Oferta limitada, descontos de 20% a 50%, Oferta especial, Novidade, Tendência e sem etiqueta)
a partir de `backend/src/main/resources/seed/catalog.json` (gerado do catálogo real do frontend).

### Opção 2 — Desenvolvimento local

```bash
# 1) Defina DB_URL (Supabase) e REDIS_* (Upstash) no ambiente — ver .env.example

# 2) API (Spring Boot)
cd backend
./mvnw spring-boot:run          # ou: mvn spring-boot:run
```

A API fica em `http://localhost:8080` (defina `PORT` para mudar).
Health check: `curl http://localhost:8080/actuator/health`

### Build do jar

```bash
cd backend && mvn -B -DskipTests package
# → target/norteshopmoz-api-0.0.1-SNAPSHOT.jar
```

---

## Configuração (variáveis de ambiente)

| Variável                | Padrão                                         | Descrição                             |
|-------------------------|------------------------------------------------|---------------------------------------|
| `PORT`                  | `8080`                                          | Porta HTTP                            |
| `DB_URL`                | `jdbc:postgresql://localhost:5432/norteshopmoz` | URL PostgreSQL (em produção: URI `postgresql://` do Supabase Session Pooler `:5432`; convertida para JDBC) |
| `DB_USER` / `DB_PASSWORD` | `postgres` / `postgres`                      | Credenciais da base (opcionais se `DB_URL` incluir user:password) |
| `REDIS_HOST` / `REDIS_PORT` | `localhost` / `6379`                       | Ligação Redis (Upstash: host e porta do painel) |
| `REDIS_USERNAME` / `REDIS_PASSWORD` | —                                   | Credenciais Redis (Upstash: `default` + password) |
| `REDIS_SSL`             | `false` (perfil `prod`: `true`)                 | TLS nas ligações ao Redis (Upstash exige `true`) |
| `CACHE_REDIS_HOST/PORT/USERNAME/PASSWORD/DATABASE/SSL` | vazio               | Cache opcional numa 2ª base Upstash (vazio = ligação principal; database `0`, TLS) |
| `JWT_SECRET`            | valor de dev (⚠️ trocar em produção, ≥32 chars)| Chave de assinatura HS256              |
| `JWT_EXPIRATION`        | `3600` (1 hora)                                 | Validade do access token em segundos; a sessão longa é suportada pelo refresh token (`JWT_REFRESH_EXPIRATION`, 30 dias). Os tokens viajam apenas em cookies HttpOnly |
| `SUPABASE_URL`          | vazio                                           | **Opcional**: URL do projeto Supabase Auth (`https://<ref>.supabase.co`). Vazio = validação de tokens Supabase desligada (modo legado de cookies/JWT local). Ativa a validação via JWKS |
| `SUPABASE_JWKS_URL`     | `<SUPABASE_URL>/auth/v1/.well-known/jwks.json`  | **Opcional**: endpoint JWKS das chaves públicas de assinatura do Supabase |
| `SUPABASE_ISSUER`       | `<SUPABASE_URL>/auth/v1`                        | **Opcional**: valor esperado no claim `iss` dos access tokens Supabase |
| `SUPABASE_JWT_AUDIENCE` | `authenticated`                                 | **Opcional**: valor esperado no claim `aud` dos access tokens Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | vazio                                       | **Reservada** para operações administrativas futuras no backend. Secreta; nunca no frontend |
| `CORS_ALLOWED_ORIGINS`  | `http://localhost:3000`                        | Origens permitidas (vírgula separa)    |
| `PAYMENTS_MODE`         | `simulated`                                    | Gateway de pagamentos (`simulated`/`live`). `simulated` só é registado fora do perfil `prod` (em `prod` fica sem gateway e os métodos respondem 503) |
| `PAYMENTS_API_KEY`      | —                                              | Chave da Debito Pay (`sk_live_…`/`sk_sandbox_…`, obrigatória com `live`) |
| `PAYMENTS_MERCHANT_ID` / `PAYMENTS_WALLET_CODE` | —                                    | UUID do merchant e código da carteira (obrigatórios com `live`) |
| `PAYMENTS_BASE_URL`     | `https://api.debitopay.com/functions/v1`       | Raiz da API da Debito Pay (sandbox usa a mesma URL com chave `sk_sandbox_…`) |
| `PAYMENTS_WEBHOOK_SECRET` | —                                            | Assina as notificações (`X-DebitoPay-Signature` + `X-DebitoPay-Timestamp`) |
| `PAYMENTS_WEBHOOK_URL` / `PAYMENTS_RETURN_URL` | —                       | URLs públicos enviados em cada pagamento |
| `PAYMENTS_TIMEOUT_MS` / `PAYMENTS_MAX_CONCURRENT` / `PAYMENTS_CHARGE_SLOT_TIMEOUT` | `15000` / `8` / `10` | Timeout HTTP, teto de cobranças simultâneas e espera por vaga (bulkhead) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@norteshopmoz.com` / `Admin@2026` (dev) | Conta ADMIN semeada; em `prod` a password de desenvolvimento é recusada e exige-se ≥12 caracteres |
| `TRUSTED_PROXIES` / `CLIENT_IP_HEADER` / `PROXY_TOKEN` | vazio | Proxy inverso fidedigno (IPs/CIDR), cabeçalho de IP do cliente e segredo `X-Proxy-Token` (rate limit/lockout pelo cliente real) |
| `RATE_LIMIT_AUTH_MAX` / `RATE_LIMIT_API_MAX` / `RATE_LIMIT_ANON_MAX` / `RATE_LIMIT_SAFE_MAX` / `RATE_LIMIT_DEFAULT_MAX` | `30` / `100` / `600` / `2000` / `60` | Tetos por minuto dos baldes de rate limit |
| `LOGIN_MAX_ATTEMPTS_PAIR` / `LOGIN_MAX_ATTEMPTS_EMAIL` / `LOGIN_MAX_ATTEMPTS_IP` / `LOGIN_WINDOW_MINUTES` / `LOGIN_LOCKOUT_MINUTES` | `5` / `15` / `200` / `15` / `5` | Política de lockout de login |
| `MAIL_THROTTLE_ENABLED` / `MAIL_MAX_PER_ADDRESS` / `MAIL_ADDRESS_WINDOW_MINUTES` / `MAIL_MAX_GLOBAL_PER_HOUR` | `true` / `3` / `60` / `500` | Travão de emails públicos (registo/recuperação/reenvio) |
| `ORDERS_THROTTLE_ENABLED` / `ORDERS_MAX_PER_CONTACT` / `ORDERS_CONTACT_WINDOW_MINUTES` / `ORDERS_MAX_GLOBAL_PER_HOUR` / `ORDERS_RETENTION_DAYS` | `true` / `3` / `60` / `1000` / `730` | Travão do checkout e retenção de pedidos terminais |
| `GUEST_CART_RETENTION_DAYS` / `GUEST_CART_CLEANUP_ENABLED` / `GUEST_CART_MAX_COUNT` | `30` / `true` / `50000` | Expurgo de carrinhos de convidado inativos |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | — / — / `mailto:suporte@norteshopmoz.com` | Web Push (gerar com `node scripts/generate-vapid-keys.mjs`) |
| `UPLOAD_DIR` / `SPRINGDOC_ENABLED` / `SCHEDULER_POOL_SIZE` | `./uploads` / `true` (`false` em `prod`) / `3` | Uploads locais, Swagger/OpenAPI e pool dos agendadores |
| `PAYMENT_EXPIRY_MINUTES` | `15840` (11 dias)                             | Pedidos em "Aguarda pagamento" mais antigos são cancelados e o stock reposto (`0` desliga) |
| `PAYMENT_REMINDER_FIRST_DAYS` / `PAYMENT_REMINDER_SECOND_DAYS` | `5` / `10` | Lembretes por email de pagamento pendente (1.º ao 5.º dia, 2.º 5 dias depois — máximo 2 por pedido; depois o sistema para) |
| `WHATSAPP_PROVIDER`     | `generic`                                       | Canal WhatsApp: `generic` (POST `{to, message}`) ou `cloud` (WhatsApp Cloud API oficial da Meta) |
| `WHATSAPP_API_URL` / `WHATSAPP_API_TOKEN` | —                             | Em `generic`: endpoint e Bearer opcional. Em `cloud`: `WHATSAPP_API_TOKEN` é o token da Meta; `WHATSAPP_API_URL` é opcional (substitui `https://graph.facebook.com`) |
| `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_API_VERSION` | — / `v21.0`           | Modo `cloud`: ID do número (Meta → WhatsApp → API Setup) e versão do Graph API |
| `WHATSAPP_TEMPLATE_NAME` / `WHATSAPP_TEMPLATE_LANGUAGE` | — / `pt_PT`         | Modo `cloud`: template aprovado com `{{1}}` (mensagens fora da janela de 24h); vazio = texto livre |

---

## Contrato da API

Envelope de resposta (igual ao frontend `ApiResponse`):

```json
{ "data": ... }                        // objeto único
{ "data": [...], "meta": { "total": n } }  // listas
{ "error": "mensagem" }                // erros (400/401/404/409/500)
```

### Categorias e coleções — público

**`GET /api/categories`** → raízes ativas (contrato legado com `productCount` agregado da subárvore).
**`GET /api/categories/tree`** → árvore completa (níveis 1–3) + coleções dinâmicas.
**`GET /api/categories/slug/{slug}`** e **`GET /api/categories/{id|slug}`** → categoria (UUID público ou slug; inclui `path`/breadcrumb e filhos).
**`GET /api/categories/{id}/children`** → subcategorias/filhos diretos.
**`GET /api/categories/{id}/products?page=&size=&sort=&q=&minPrice=&maxPrice=&brand=`** → produtos paginados da categoria (inclui toda a subárvore ativa) ou da coleção.
**`GET /api/categories/search?q=`** → sugestões de categorias por nome.

Coleções dinâmicas (não são categorias tradicionais; `collection: true` na árvore): `so-para-voce`, `novidades`, `em-promocao` e respetivas subcoleções — resolvidas por regras (`CollectionCatalog`/`CollectionService`) sobre os produtos (novos nos últimos `CATALOG_NEW_DAYS`, promoções/percentagem de desconto, stock baixo, ordenação por vendas/avaliação).

### Categorias — administração (role ADMIN)

- `GET /api/admin/categories` — lista plana (inclui inativas e coleções dinâmicas).
- `POST /api/admin/categories` — cria (valida `parentSlug`, nível máximo 3, slug único).
- `PUT /api/admin/categories/{id}` — edita; move de pai (bloqueia ciclos e profundidade > 3).
- `PATCH /api/admin/categories/{id}/status` — ativa/desativa (`{ "active": false }`).
- `PATCH /api/admin/categories/reorder` — reordena (`{ "items": [{ "slug": "...", "displayOrder": 0 }] }`).
- `DELETE /api/admin/categories/{id}` — apaga só se não tiver filhos nem produtos (use `status` para desativar).

A migração **V17** adiciona `public_id`, `parent_slug`, `level`, `display_order`, `active`, `featured`, `collection`, `created_at`, `updated_at` e integridade referencial. O seed `seed/category-tree.json` (20 raízes reais + 284 subcategorias + 182 de 3.º nível; mais as 3 coleções dinâmicas) é idempotente e nunca sobrescreve alterações do admin.

### Catálogo — público


**`GET /api/products`** — lista com filtros e ordenação. `meta.total` é sempre o **nº total de correspondências** (mesmo com `limit`).

| Parâmetro   | Tipo      | Descrição                                  |
|-------------|-----------|--------------------------------------------|
| `category`  | string    | slug da categoria (ex.: `telemoveis`)      |
| `q`         | string    | pesquisa por nome/descrição/coleções       |
| `sort`      | string    | `price-asc`, `price-desc`, `rating`, `sold`|
| `featured` / `bestseller` / `isNew` / `deal` | flag | filtros de destaque           |
| `minPrice` / `maxPrice` | decimal | intervalo de preço (MT)          |
| `limit`     | int       | limita o nº de resultados                   |

```bash
curl "http://localhost:8080/api/products?category=telemoveis&sort=price-asc&limit=3"
```

```json
{
  "data": [ { "id": "p-001", "slug": "capa-para-iphone", "name": "Capa para iPhone",
              "price": 15900.00, "oldPrice": 18500.00, "rating": 4.7, "isNew": true,
              "deliveryDays": [3, 7], "badges": ["OFERTA"], "images": [...], "specs": [...], ... } ],
  "meta": { "total": 100 }
}
```

Com `limit=3` a lista devolve 3 itens mas `meta.total` continua 44.

**`GET /api/products/{slug}`** — detalhe completo de um produto → `{ "data": {...} }` (404 se não existir).

**`GET /api/products/{slug}/reviews`** — avaliações → `{ "data": [ { id, author, rating, date, title, comment, verified } ] }`.

**`GET /api/categories`** — categorias com contagem → `{ "data": [ { slug, name, emoji, image, description, productCount } ] }`.
O `productCount` vem de uma única query `GROUP BY` e o resultado completo (com contagens) fica em cache Redis.

### Autenticação — JWT

**`POST /api/auth/register`** (público) → 201

```json
{ "fullName": "Maria João", "email": "maria@exemplo.co.mz", "password": "segredo123", "phone": "+258 84 000 0000" }
```

**`POST /api/auth/login`** (público) → 200

```json
{ "email": "maria@exemplo.co.mz", "password": "segredo123" }
```

Resposta de ambos: `{ "data": { "user": { "id", "email", "fullName", "phone", "emailVerified" } } }`.
Os tokens JWT **não** vão no corpo: o access token viaja no cookie HttpOnly `nsm_at` e o
refresh no `nsm_rt` (rotação a cada refresh; ver `security/JwtCookieService`). O browser
não consegue ler os cookies; o cliente HTTP envia-os automaticamente com
`credentials: 'include'`.
(409 se o email já estiver registado; 401 com password errada.)

**`GET /api/auth/me`** (autenticado) → perfil `{ "data": { "id", "email", "fullName", "phone" } }`.

> O cookie HttpOnly é enviado automaticamente pelo browser. Em chamadas fora do
> browser (curl/Postman), use `--cookie-jar`/`-b` ou o header `Authorization: Bearer <jwt>`
> (aceite como alternativa). Sem sessão → `401 {"error":"Não autenticado…"}`.

#### Supabase Auth (opcional)

Com `SUPABASE_URL` (ou `SUPABASE_JWKS_URL`) definido, o backend aceita também
access tokens emitidos pelo **Supabase Auth** no header
`Authorization: Bearer <access_token>`:

- **Validação**: `SupabaseJwtService` obtém as chaves públicas do JWKS do
  projeto e valida assinatura, `exp`, `iss` (`<SUPABASE_URL>/auth/v1` por
  omissão) e `aud` (`authenticated` por omissão). São usadas chaves
  assimétricas (RS256/ES256) do Supabase; o segredo simétrico legado (HS256) não
  é aceite neste caminho. Falhas de rede/JWKS tratam o pedido como anónimo
  (`401`) sem derrubar a API.
- **Resolução para `public.users`**: `SupabaseUserService` procura primeiro a
  linha local com `id = sub` (conta provisionada/trigger) e, em fallback, por
  email (contas legadas, ex.: admin semeado). Se não existir, provisiona uma
  conta `CUSTOMER` com `id = sub` e `password_hash = NULL`. O estado local é
  lido com cache curta (30 s); `AdminUserService` invalida-a ao mudar role ou
  bloquear.
- **Regras locais**: a `role` e o `banned` vêm sempre de `public.users`, não do
  token. Uma conta bloqueada recebe
  `403 {"error":"Esta conta está bloqueada. Contacte o suporte."}`. A conta
  local mantém as FKs de pedidos/favoritos/moradas existentes.
- **CSRF e precedência**: um Bearer Supabase sem sessão de cookie legacy válida
  fica isento de CSRF (não há credenciais ambientes de cookie); se existir
  cookie `nsm_at`/`nsm_rt` válido, o cookie continua a ter precedência e o CSRF
  é exigido. Um Bearer JWT local legado mantém o contrato de exigir CSRF nas
  escritas. O rate limit usa o `sub` do token Supabase como identidade (em
  fallback para IP).
- **Migração V15** (`V15__supabase_auth_sync.sql`): torna `password_hash`
  anulável, instala triggers `AFTER INSERT/UPDATE` em `auth.users` (quando o
  schema existe) para espelhar o perfil em `public.users` e faz backfill das
  contas já existentes. Contas locais com o mesmo email mantêm o `id` local,
  `role`, `banned`, preferências e password; o trigger nunca bloqueia o
  registo no Supabase (erros ficam em WARNING e o backend provisiona no primeiro
  pedido autenticado). O login local legado recusa contas com
  `password_hash IS NULL`.
- `SUPABASE_SERVICE_ROLE_KEY` está reservada para operações administrativas
  futuras; não é usada no fluxo de autenticação atual nem deve ser exposta ao
  frontend.

### Pedidos

**`POST /api/orders`** → 201 — **autenticado**: o checkout exige conta de cliente
(cookie HttpOnly ou `Authorization: Bearer`), e o pedido fica associado ao
utilizador autenticado. Com sessão de cookie, a escrita exige CSRF
(`X-CSRF-Token`); clientes com Bearer ficam isentos (não são suscetíveis a CSRF).

**Métodos de pagamento aceites**: M-Pesa, e-Mola, mKesh e cartão Visa/Mastercard
(rótulos ou aliases em inglês). Todos são **pagos online** e passam pelo gateway:

- `PAYMENTS_MODE=simulated` (omissão, dev/testes; **não registado em `prod`**) —
  o servidor gera uma referência local `SIM-…` sem cobrar, **sem link de
  pagamento**, e o pedido entra em **"Aguarda pagamento"** (ex.:
  `SIM-4F3K9Q2X7Z`), à espera de confirmação (webhook assinado/admin). Com
  `PAYMENTS_MODE=simulated` em `prod` não há gateway: os métodos ficam
  indisponíveis (503) e o checkout oculta-os.
- `PAYMENTS_MODE=live` — o adaptador da **Debito Pay** cria o pagamento
  (`POST {base-url}/payment-orchestrator`, `{action: "process"}`) e devolve
  `payment_id` e, para cartão, `checkout_url`: o checkout redireciona o cliente
  para a página do provedor e o pedido nasce em **"Aguarda pagamento"** com
  `paymentReference` (o `payment_id` na Debito Pay). Cartão usa checkout
  hospedado; mobile money (M-Pesa/e-Mola/mKesh) envia o telefone de contacto do
  endereço para a Debito Pay despoletar o pedido de pagamento no telemóvel. Só
  quando chega o webhook assinado (`payment.completed`) é que o pedido passa a
  "Pagamento confirmado".

**`POST /api/payments/webhook`** → 200 — **público**: recebe as notificações da
Debito Pay e valida-as com HMAC-SHA256 de `timestamp.corpo` nos cabeçalhos
`X-DebitoPay-Signature` e `X-DebitoPay-Timestamp`
(`PAYMENTS_WEBHOOK_SECRET`). Sem segredo configurado responde 503 e nenhum
pagamento é confirmado por essa via; uma notificação repetida é inofensiva
(idempotente).

**Ordem das operações** (importante em incidentes): validar o pedido e recalcular
os totais (só leituras) → **cobrar no gateway** → transação curta de escrita
(reservar stock, consumir o cupão e gravar o pedido). A cobrança é uma chamada
externa e corre **fora** da transação de escrita: dentro dela, cada checkout online
segurava uma ligação do pool JDBC e o *lock* da linha do cupão
(`findByCodeForUpdate`) durante toda a latência do gateway — com um gateway lento
isso esgota o pool e derruba a API inteira, não só o checkout. Se a transação
falhar (última unidade levada por outro checkout, cupão que atingiu o limite,
falha ao gravar ou no commit), tudo é revertido e a cobrança é **estornada** — o
cliente nunca fica cobrado sem pedido. Os casos óbvios (produto já esgotado,
cupão inválido, província inválida) são rejeitados **antes** da cobrança.

Os totais são **sempre recalculados no servidor a partir do catálogo** — os valores do cliente são ignorados:

- `subtotal` = Σ preço real × quantidade;
- `discount` = Σ (oldPrice − preço) × quantidade (para itens com desconto);
- `shipping` = **0** se subtotal ≥ 5.000 MT (entrega grátis), senão a taxa da província
  (tabela espelhada de `frontend/src/lib/data/provinces.ts`);
- `total` = subtotal − desconto + envio.

Um item com id/slug fora do catálogo → `400`. O ID do pedido é aleatório de alta entropia
(`NSM-` + 12 caracteres) — hoje o frontend guarda os pedidos em `localStorage`; na API,
pedidos sem conta (legado) só são consultáveis por ID + prova de contacto (email/telefone).

```json
{
  "items": [ { "productId": "p-001", "slug": "capa-para-iphone", "name": "Capa para iPhone",
               "image": "https://…", "price": 15900.00, "qty": 1, "variant": "128 GB" } ],
  "subtotal": 15900, "shipping": 0, "discount": 1000, "total": 14900,
  "paymentMethod": "M-Pesa",
  "paymentInfo": { "phone": "+258 84 123 4567" },   // ou { "cardLast4": "1234" } para cartão
  "address": { "fullName": "Maria João", "phone": "+258 84 000 0000", "email": "maria@exemplo.co.mz",
               "address": "Av. Julius Nyerere 1234", "city": "Maputo",
               "province": "Maputo Cidade", "notes": "Ligar antes de entregar" },
  "couponCode": "NSM10"   // opcional — revalidado no servidor
}

Resposta: `{ "data": { ..., "status": "Pagamento confirmado", "paymentReference": "MP-4F3K9Q2X7Z" } }`
(M-Pesa/e-Mola exigem `paymentInfo.phone` válido e cartão `paymentInfo.cardLast4` — senão 400.)
```

**`GET /api/orders`** → pedidos do utilizador → `{ "data": [...] }` (autenticado)
**`GET /api/orders/{id}`** → um pedido — **público por ID** (IDs de alta entropia
`NSM-…`): pedidos ligados a um utilizador exigem ser o dono (ou admin); pedidos
sem conta (legado) exigem prova de contacto (`?email=` ou telefone).
Pedidos ligados a um utilizador exigem ser o dono (senão 401).

Os pedidos pagos online nascem em **"Aguarda pagamento"** e só passam a
"Pagamento confirmado" quando o webhook assinado o confirma. A timeline é
`Aguarda pagamento → Pedido recebido → Pagamento confirmado → Em preparação →
Enviado → Em trânsito → Entregue` (mais `Cancelado`, terminal).

Enquanto o pedido está em **"Aguarda pagamento"**, o cliente recebe no máximo
**dois lembretes por email** com o botão "Concluir pagamento": o 1.º ao **5.º
dia** após o pedido e o 2.º (último) **5 dias depois** (ao 10.º dia). Depois do
segundo lembrete o sistema para de notificar. O prazo de expiração automática
por omissão é **11 dias** (`PAYMENT_EXPIRY_MINUTES=15840`: 10 dias para pagar +
1 dia de margem para o último lembrete sair antes do cancelamento e reposição
de stock).

**`PATCH /api/orders/{id}/status`** → transição de estado (**admin apenas**) → `{ "data": { "id", "status", … } }`

```json
{ "status": "Enviado" }
```

- Só avança na ordem da timeline (`Pedido recebido → … → Entregue`); **recuar → 400**.
- Estado fora do enum → 400; pedido inexistente → 404.
- Requer **`Authorization: Bearer <token de admin>`** (role `ADMIN`): cliente → 403, sem token → 401.

**`GET /api/orders/admin/all`** → **página** de pedidos (**admin apenas**), do mais
recente ao mais antigo →
`{ "data": { "items": [...], "page", "size", "totalItems", "totalPages", "hasNext", "statusCounts" } }`.

- `?status=Enviado` (opcional; estado inválido → 400), `?page=0` e `?size=20`
  (teto 100 — acima disso é clampado).
- Filtro, ordenação e limite são resolvidos **no SQL** (a resposta antiga trazia
  o histórico completo, com os itens de cada pedido). O desempate é por `id`
  descendente, para dois pedidos com a mesma data não trocarem de página.
- `statusCounts` traz o total por estado (uma query `group by`) para os filtros
  do painel mostrarem números reais, e não os da página atual.
- Requer token de admin (cliente → 403, sem token → 401).

**`GET /api/orders/admin/stats`** → estatísticas de vendas (**admin apenas**), com
**toda a agregação feita no SQL** →
`{ "data": { "totalOrders", "deliveredOrders", "cancelledOrders", "inProgressOrders",
"revenue", "shippingCollected", "discountsGiven", "cancelledValue", "avgOrderValue",
"topProducts": [{ "productId", "revenue" }], "days": [{ "date", "orders", "revenue" }] } }`.

- `revenue`, `shippingCollected` e `discountsGiven` somam apenas estados com
  pagamento confirmado (`Pagamento confirmado` → `Entregue`); cancelados ficam em
  `cancelledValue`.
- `topProducts` exclui pedidos cancelados (máx. 5); `days` traz os 30 dias mais
  recentes com pedidos.
- Agregação via `COUNT`/`SUM`/`GROUP BY` (sem carregar pedidos para memória) —
  suportada pelos índices da migração `V3`.
- Requer token de admin (cliente → 403, sem token → 401).

**`DELETE /api/orders/{id}`** → cancela o pedido (**dono ou admin**) → `{ "data": { …, "status": "Cancelado" } }`

- Pede **autenticação** (`Authorization: Bearer` ou cookie): pedidos sem conta
  (legado) só são canceláveis por um admin (sem conta não há dono a validar).
- Um pedido já **entregue** ou **cancelado** → 400; pedido inexistente → 404;
  outro cliente → 403.
- Repõe o **stock** e ajusta o contador `sold` de cada item, e envia o email de
  cancelamento. `Cancelado` é um estado **terminal** — não volta à timeline.

### Cupões

Os cupões aplicam desconto ao subtotal e são **sempre revalidados no servidor**
na criação do pedido (o valor enviado pelo cliente é ignorado).

**`POST /api/orders/validate-coupon`** → valida sem aplicar (**público**) →
`{ "data": { "code", "discountType", "discountValue", "discount", "minimumSubtotal" } }`,
onde `discount` já é o valor em MT para o subtotal enviado.

```json
{ "code": "NSM10", "subtotal": 15900 }
```

- Código inexistente/inativo/expirado, limite de utilizações atingido ou
  subtotal abaixo do mínimo → **400** com a razão na mensagem.
- No checkout, o pedido leva `"couponCode": "NSM10"`; o desconto do cupão
  acumula com o desconto de preços riscados e entra em `order.discount`/
  `order.total`, e o código fica gravado em `order.couponCode`.

Gestão (todas **admin apenas** — role `ADMIN`, caso contrário 403/401):

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/admin/coupons` | lista os cupões (mais recentes primeiro) |
| `POST` | `/api/admin/coupons` | cria → 201 (código duplicado → 409) |
| `PUT` | `/api/admin/coupons/{id}` | atualiza |
| `DELETE` | `/api/admin/coupons/{id}` | remove |

```json
{ "code": "NSM10", "discountType": "PERCENT", "discountValue": 10,
  "minimumSubtotal": 5000, "expiresAt": "2026-12-31T00:00:00Z",
  "active": true, "usageLimit": 100 }
```

- `discountType` é `PERCENT` (%) ou `FIXED` (MT); outro valor → 400.
- `usageLimit` `0` = sem limite; `usedCount` é incrementado a cada pedido que
  usa o cupão.
- O `DataSeeder` cria dois cupões de demonstração (idempotente) para testar o
  checkout sem passar pelo painel: `BEMVINDO10` (10%, mínimo 1.000 MT) e
  `ENTREGA500` (500 MT, mínimo 5.000 MT).

### Avaliações (autenticado)

**`POST /api/products/{slug}/reviews`** → 201 — qualquer cliente com token.

```json
{ "rating": 5, "title": "Excelente!", "comment": "Chegou rápido e funciona perfeitamente." }
```

- `rating` 1–5 (obrigatório), `comment` obrigatório (máx. 600), `title` opcional (máx. 120);
  inválidos → 400.
- O selo **"Compra verificada"** (`verified: true`) é atribuído automaticamente
  se o utilizador já comprou o produto (query sobre os pedidos do utilizador).
- A média/`ratingCount` do produto é atualizada e o cache Redis de reviews/produto é invalidado.
- Sem token → 401. O GET público continua a devolver todas as avaliações (seed + submetidas).

#### Moderação (admin apenas)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/admin/reviews?page=0&size=20` | página de todas as avaliações (mais recentes primeiro), com `productId`/`productName`/`productSlug` |
| `DELETE` | `/api/admin/reviews/{id}` | remove uma avaliação e recalcula a média do produto |

```json
{ "data": { "items": [ { "id": 1, "productId": "p-001", "productName": "Capa para iPhone",
  "productSlug": "capa-para-iphone", "author": "Carlos M.", "rating": 4,
  "date": "2026-09-30T10:00:00Z", "title": "Excelente qualidade!",
  "comment": "…", "verified": true } ],
  "page": 0, "size": 20, "totalItems": 88, "totalPages": 5 } }
```

- Role `ADMIN` obrigatório (caso contrário 403; sem token → 401). `size` tem teto de 100.
- O `DELETE` devolve `{"data":{"deleted":true}}` e recalcula `rating`/`ratingCount`
  do produto; avaliação inexistente → 404. Remove também do cache Redis (reviews/produto).

### Newsletter

**`POST /api/newsletter/subscribe`** → 200 — **público**, idempotente por email
(reações ativam subscrições inativas). Email inválido → 400. Envia boas-vindas
via Resend (ignorado em dev sem `RESEND_API_KEY`).

```json
{ "email": "cliente@exemplo.co.mz", "name": "Maria" }
```

**`GET /api/newsletter/subscribers`** → lista de subscritores (recentes primeiro) — **admin apenas** (403/401).

### Endereços (autenticado)

**`GET /api/addresses`** → endereços do utilizador → `{ "data": [...] }`
**`PUT /api/addresses`** → substituição completa (mesmo padrão do carrinho) → `{ "data": [...] }`

```json
[ { "label": "Casa", "fullName": "Maria João", "phone": "+258 84 000 0000",
    "address": "Av. Julius Nyerere 1234", "city": "Maputo", "province": "Maputo Cidade",
    "isDefault": true, "lat": -25.9653, "lng": 32.5892 } ]
```

- Província fora da tabela → 400; normaliza para no máximo um endereço padrão.
- Sem token → 401; a lista é sempre por utilizador (isolamento).

### Favoritos (autenticado)

**`GET /api/favorites`** → lista de IDs de produtos favoritos → `{ "data": ["p-001", …] }`
**`PUT /api/favorites`** → substituição completa → `{ "data": ["p-001", …] }`

```json
{ "productIds": ["p-001", "p-006"] }
```

- IDs repetidos são colapsados; um ID fora do catálogo → **400**.
- Requer **`Authorization: Bearer <token>`** (sem token → 401).
- O frontend resolve os detalhes dos produtos a partir do catálogo (só os IDs são guardados).

### Carrinho (autenticado)

**`GET /api/cart`** → itens do carrinho → `{ "data": [{ productId, slug, name, image, price, oldPrice, qty, variant, freeShipping }] }`
**`PUT /api/cart`** → substituição completa → `{ "data": [...] }`

```json
[{ "productId": "p-001", "qty": 2, "variant": "128 GB" }]
```

- O servidor **recalcula** nome, imagem, preço e `freeShipping` a partir do catálogo
  (como nos pedidos); itens do mesmo produto/variante são colapsados e a
  quantidade é limitada a **99** (e ao stock disponível).
- Produto fora do catálogo → **400**; sem token → **401**.
- Sem sessão, o frontend mantém o carrinho em `localStorage`; ao entrar,
  sincroniza com o servidor (merge e persistência em cada alteração).

### Credenciais de administrador (seed)

Em desenvolvimento:

```
Email:    admin@norteshopmoz.com
Password: Admin@2026
```

O `DataSeeder` garante a existência da conta (corre sempre, mesmo com catálogo já semeado).

**Em produção (`prod`) não há password por omissão:** o arranque falha se
`ADMIN_PASSWORD` não estiver definida, se tiver menos de 12 caracteres, ou se a
conta já existir na base de dados com a password de desenvolvimento (pública no
repositório). Nesse último caso, elimine a conta antiga e volte a arrancar:

```sql
DELETE FROM users WHERE email = 'admin@norteshopmoz.com';
```

---

## Cache Redis

- Cache ativado via `@Cacheable` em `CatalogService` (produtos, produto, categorias, reviews).
- TTL: **15 minutos**; `disableCachingNullValues()`.
- Chaves: `nsm:<hash>:products::<ProductQuery>`, `nsm:<hash>:product::<slug>`,
  `nsm:<hash>:categories::all`, `nsm:<hash>:reviews::<productId>` (o `<hash>`
  identifica a base de dados; evita que dev/testes partilhem entradas).
- O serializer usa `DefaultTyping.EVERYTHING` + `As.PROPERTY` (hint `@class`) e regista o
  `JavaTimeModule` — necessário para campos `Instant` (ex.: `Review.date`).
- **Falha aberta**: a cache tem um `CacheErrorHandler` próprio — com o Redis em baixo,
  ou perante uma entrada que já não desserialize (ex.: campo novo numa entidade), a
  falha é tratada como *cache miss* (a query vai à base de dados e o resultado volta a
  ser guardado). Sem isto, o `SimpleCacheErrorHandler` do Spring relançava a exceção e
  **todo o catálogo respondia 500**, com o contentor saudável (o healthcheck usa o
  liveness, que não vê o Redis).
- ⚠️ Após atualizar o modelo de dados, limpe a cache no **console do Upstash**
  (Data Browser, chaves com prefixo `nsm:*`) ou com `redis-cli --tls`. Evite
  `FLUSHDB` na instância de estado: apagaria também refresh tokens,
  idempotência e rate limit.

### Redis em baixo: o que continua a funcionar

Todo o estado auxiliar no Redis falha aberto, com aviso em log — uma dependência em
baixo não pode expulsar utilizadores nem derrubar a loja:

| Estado no Redis | Comportamento com o Redis indisponível |
|---|---|
| Cache do catálogo | *cache miss* (vai à BD) |
| Rate limit | pedido passa (sem limite) |
| Idempotência do checkout | pedido é criado normalmente |
| Bloqueio por brute-force | login não é bloqueado |
| Refresh tokens | token assinado válido é aceite (não se revoga em massa) |
| Inatividade de sessão | sessão permitida |
| Revogação de sessões | pedido permitido |

O **login e o checkout continuam a funcionar** neste cenário (coberto por
`LoginWithRedisDownTest` e `OrderCheckoutFlowTest`). O que se perde é a proteção
extra: sem rate limit, sem lockout e sem revogação — o idle timeout volta a falhar
aberto. Daí o access token de 1 hora e o `/actuator/health/readiness` (que inclui o
Redis) para alertar a operação.

---

## Seed de dados

- Fonte: `backend/src/main/resources/seed/catalog.json` — gerado a partir do catálogo
  TypeScript do frontend (`frontend/src/lib/data/products.ts`), garantindo que os slugs
  batem com as páginas estáticas.
- O `DataSeeder` só semeia se a tabela `products` estiver vazia (idempotente).
- Gerar de novo após alterar o catálogo:

```bash
cd frontend
node --input-type=module -e "import { products } from './src/lib/data/products.ts'; import { categories } from './src/lib/data/categories.ts'; import fs from 'node:fs'; fs.writeFileSync('../backend/src/main/resources/seed/catalog.json', JSON.stringify({ categories, products }, null, 1)); console.log('ok:', products.length, 'produtos');"
```

---

## Modelo de dados (resumo)

- **Category** — `slug` (id), `name`, `emoji`, `image`, `description`
- **Product** — `id`, `slug`, `name`, `brand`, `category`, `price`, `oldPrice`, `rating`,
  `ratingCount`, `sold`, `stock`, `images[]`, `shortDescription`, `description[]`,
  `specs[]` (JSONB), `badges[]`, `featured`, `bestseller`, `isNew`, `dealOfDay`,
  `variants[]` (JSONB), `deliveryDays[]` (JSONB), `freeShipping`, `tags[]`
- **Review** — `product` (FK), `author`, `rating`, `date` (Instant), `title`, `comment`, `verified`
- **UserAccount** — `id` (UUID; gerado localmente ou igual ao `sub` do Supabase Auth), `email` (único), `password_hash` (BCrypt, **nullable** para contas só Supabase), `fullName`, `phone`, `avatar`, `emailVerified`, `authProvider`, `role` (`CUSTOMER` | `ADMIN`), `banned`, preferências de notificação. A linha local é a fonte de verdade de role/bloqueio e mantém as FKs de pedidos/favoritos/moradas
- **Order / OrderItem / OrderAddress** — itens com snapshot de preço/nome/imagem,
  endereço, `paymentMethod`, `status`, `date` (Instant), `paymentReference`
  (referência da cobrança online — null se o gateway não a devolveu),
  `couponCode` (código aplicado — null sem cupão)
- **Coupon** — `code` (único), `discountType` (`PERCENT`/`FIXED`),
  `discountValue`, `minimumSubtotal`, `expiresAt` (Instant), `active`,
  `usageLimit` (0 = sem limite), `usedCount`
- **NewsletterSubscriber** — `email` (único), `name`, `subscribedAt`, `active`
- **AddressBookEntry** — `userId`, `label`, `fullName`, `phone`, `address`, `city`,
  `province`, `isDefault`, `lat`/`lng` (opcionais), `createdAt`

---

## Integração com o frontend

- `frontend/src/lib/repo.ts` isola todo o acesso a dados: trocar o `repo` local por
  chamadas `fetch` aos endpoints acima é o único passo de ligação.
- As rotas `frontend/src/app/api/*` são contratos REST de referência com o mesmo envelope.
- Exemplo mínimo:

```ts
const res = await fetch(`${API_BASE}/api/products?deal=1`);
const { data } = await res.json();
```

- CORS já configurado para `http://localhost:3000` (alterável via `CORS_ALLOWED_ORIGINS`).

---

## Testes

```bash
# JUnit/Spring: H2 em memória + Redis local em localhost:6379 (rate limit,
# cache e idempotência); FlywayMigrationTest usa Testcontainers/Docker e é
# ignorado se o Docker não estiver disponível.
cd backend
mvn test
mvn -B jacoco:report   # relatório em target/site/jacoco (após mvn test)

# Validação do contrato REST contra uma API a correr (DESTRUTIVO: cria/remove
# utilizadores, pedidos, cupões, reviews, favoritos, carrinhos e endereços e
# cancela pedidos — usar apenas contra BD local ou efémera de CI):
API_BASE=http://localhost:8080 node scripts/validate-api.mjs
```

A partir da raiz do repositório, o comando equivalente é:

```bash
API_BASE=http://localhost:8080 node backend/scripts/validate-api.mjs
```

> O script usa por omissão `API_BASE=http://localhost:8080` (porta da API em
> `application.yaml`), valida **115 verificações** de ponta a ponta e sai com
> código ≠ 0 se alguma falhar: catálogo (filtros, pesquisa, ordenação, limit),
> categorias, reviews (GET + submissão + moderação admin), auth JWT (registo,
> login, me, cookies/CSRF), favoritos, carrinho, pedidos (totais recalculados,
> checkout autenticado, isolamento por utilizador, paginação/filtros admin),
> **pagamentos online** (M-Pesa/e-Mola/cartão — `SIM-…`, estado inicial,
> validações e métodos removidos), transições admin da timeline/estatísticas,
> **newsletter**, **endereços**, **cupões** (validação pública + CRUD admin) e
> **cancelamento** (dono/admin/estado terminal).
>
> **Credenciais e segurança:** em local usa por omissão a conta seed
> `admin@norteshopmoz.com` / `Admin@2026` (perfil dev); defina
> `ADMIN_EMAIL`/`ADMIN_PASSWORD` para outra conta. O script recusa hosts não
> locais a menos que `ALLOW_NON_LOCAL=1` seja definido explicitamente — e nesse
> caso exige `ADMIN_EMAIL` e `ADMIN_PASSWORD` (sem fallback de desenvolvimento).
> Corra-o **duas vezes seguidas** contra a mesma API local para exercitar a
> leitura do cache Redis na 2ª execução.
>
> ⚠️ Ao alterar o modelo de dados: limpe a cache Redis (Upstash → Data Browser,
> chaves `nsm:*`) e faça `mvn -B -DskipTests package` para o jar incluir as
> alterações antes de o correr.

Documentação relacionada: [`README.md` principal](../README.md) (arquitetura, CI/CD e produção), [`SECRET_ROTATION.md`](../SECRET_ROTATION.md) (rotação de segredos) e [`ZOHO_MAIL_SETUP.md`](../ZOHO_MAIL_SETUP.md) (caixas de email humanas).
