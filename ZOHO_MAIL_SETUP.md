# Zoho Mail — caixas humanas (conviver com o Resend)

Objectivo: usar o **Zoho Mail** para as caixas humanas da loja
(`apoio@norteshop.com`, `privacidade@norteshop.com`, …) e manter o **Resend**
para o email transacional automático (verificação de conta, pedidos, avisos).
Os dois convivem no mesmo domínio desde que os registos DNS não entrem em
conflito (ver secção “Coexistência com o Resend”).

> O domínio público de produção em `.env.prod` é `https://norteshop.com`
> (`APP_BASE_URL`, `NEXT_PUBLIC_APP_URL`, `CORS_ALLOWED_ORIGINS` inclui também
> `https://www.norteshop.com`) e as caixas humanas são `@norteshop.com`
> (`NEXT_PUBLIC_SUPPORT_EMAIL=apoio@norteshop.com`,
> `NEXT_PUBLIC_PRIVACY_EMAIL=privacidade@norteshop.com`). Se o domínio real for
> outro, substitui em todo o lado.
>
> **Domínios a não confundir:** o fallback de código em
> `frontend/src/config/site.ts` usa `https://norteshopmoz.com` (canonical) e
> `NEXT_PUBLIC_SITE_URL`; o `VAPID_SUBJECT` por omissão usa
> `mailto:suporte@norteshopmoz.com`; a conta ADMIN semeada é
> `admin@norteshopmoz.com` (domínio diferente das caixas Zoho `@norteshop.com`)
> — ver a nota final sobre `ADMIN_EMAIL`. O host `norteshopmoz-api.duckdns.org`
> é apenas o alvo de proxy/API de exemplo, não uma caixa de correio.

## 1. Criar conta e adicionar o domínio no Zoho

1. Cria conta em <https://www.zoho.com/mail/> (ou escolhe o datacenter EU/IN se
   preferires; os servidores MX mudam — usa sempre os que o painel mostrar).
2. Zoho Mail Admin → **Domínios** → **Adicionar domínio** → `norteshop.com`.
3. O painel mostra um **TXT de verificação** (`zoho-verification=...`). Adiciona-o
   no teu fornecedor de DNS (Cloudflare, registrador, etc.) e clica **Verificar**.

## 2. Registos DNS a adicionar

Usa os valores que o painel Zoho apresentar; os típicos são:

| Tipo | Nome/Host | Valor | Prioridade |
|---|---|---|---|
| TXT | `@` | `zoho-verification=...` (valor do painel) | — |
| MX | `@` | `mx.zoho.com` | 10 |
| MX | `@` | `mx2.zoho.com` | 20 |
| MX | `@` | `mx3.zoho.com` | 50 |
| TXT | `@` | `v=spf1 include:zoho.com ~all` | — |
| TXT | selector indicado pelo Zoho (ex.: `zoho._domainkey` ou `zmail._domainkey`) | chave DKIM do painel | — |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:apoio@norteshop.com` | — |

Notas:

- Em datacenters EU/IN, os MX podem ser `mx.zoho.eu` / `mx.zoho.in` e o SPF
  `include:zoho.eu` / `include:zoho.in`. Copia os valores exatos do painel.
- **Nunca** tenhas dois registos SPF `v=spf1` no mesmo host (`@`): se já existir
  um, junta os `include:` num único TXT.
- O `_dmarc` pode começar em `p=none` para monitorizar; mais tarde passa a
  `p=quarantine`.

## 3. Coexistência com o Resend (importante)

- O Resend normalmente valida o domínio com registos num **subdomínio**
  (`send.norteshop.com`: MX + SPF `include:amazonses.com`) e um DKIM
  (`resend._domainkey.norteshop.com`). **Não apagues nem alteres esses registos.**
- O MX do domínio principal (`@`) é para **receber** email — fica a apontar para
  o Zoho. Se o Resend tiver MX no `@` (só acontece se usares inbound deles),
  não podes ter dois MX no mesmo host: mantém o inbound do Resend no subdomínio.
- O `RESEND_FROM=loja@norteshop.com` continua a funcionar: o Resend envia em
  nome do domínio verificado e não precisa de caixa Zoho para esse endereço.
- DKIM: os selectors são diferentes (`resend._domainkey` vs o do Zoho), por isso
  não há conflito.
- Depois do deploy, confirma a autenticação nos cabeçalhos de um email enviado
  pelo Resend (`spf=pass`, `dkim=pass`) para garantir que nada foi quebrado.

## 4. Criar as caixas no Zoho

Em Zoho Mail Admin → **Utilizadores**:

- `apoio@norteshop.com` — suporte/contactos do site
- `privacidade@norteshop.com` — pedidos de privacidade/RGPD
- Opcional: `admin@norteshop.com`, `encomendas@norteshop.com`

Activa **2FA** e, para clientes de email (Outlook/Thunderbird/telemóvel), cria
**app passwords** em vez de usar a password principal.

## 5. Configuração no projeto (já aplicada)

O frontend recebe os emails de contacto no build a partir do `.env.prod`
(`NEXT_PUBLIC_SUPPORT_EMAIL=apoio@norteshop.com` e
`NEXT_PUBLIC_PRIVACY_EMAIL=privacidade@norteshop.com`, domínio `norteshop.com`):

- `frontend/Dockerfile` — ARG/ENV para `NEXT_PUBLIC_SUPPORT_EMAIL` e
  `NEXT_PUBLIC_PRIVACY_EMAIL`.
- `docker-compose.prod.yml` — passa as duas variáveis ao build e ao contentor.
- `frontend/src/config/site.ts` — fallbacks `apoio@norteshop.com` e
  `privacidade@norteshop.com`.
- `.env.prod` — define:
  ```env
  NEXT_PUBLIC_SUPPORT_EMAIL=apoio@norteshop.com
  NEXT_PUBLIC_PRIVACY_EMAIL=privacidade@norteshop.com
  ```

Para gerir/rotacionar segredos do projeto (Resend, Cloudinary, Supabase,
Upstash, etc.) segue [`SECRET_ROTATION.md`](SECRET_ROTATION.md) e mantém
`.env.prod` fora do Git com permissões `600`.

Como são `NEXT_PUBLIC_*` (inlined no bundle), é preciso **reconstruir o
frontend**:

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml build frontend
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d frontend
```

## 6. Verificação

```bash
dig MX norteshop.com
dig TXT norteshop.com
dig TXT _dmarc.norteshop.com
dig TXT <selector-zoho>._domainkey.norteshop.com
```

- Envia um email de um Gmail para `apoio@norteshop.com` e responde pelo Zoho.
- Confirma nos cabeçalhos que SPF/DKIM/DMARC passam.
- Cria um pedido de teste na loja e confirma que o email transacional do Resend
  continua a chegar (o canal automático não passa pelo Zoho).

## Nota sobre `ADMIN_EMAIL`

`.env.prod` tem `ADMIN_EMAIL=admin@norteshopmoz.com` (domínio diferente de
`norteshop.com`). Se quiseres que o aviso de admin chegue a uma caixa Zoho,
cria `admin@norteshop.com` no Zoho e alinha o `ADMIN_EMAIL` (e o email do
utilizador admin na base de dados) para esse endereço.
