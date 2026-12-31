# NorteShopMoz - Secret Rotation Guide

> **Última revisão:** 2026-12-31 (auditoria de segredos/exposição/supply-chain).
> Produção corre no VPS (`docker-compose.prod.yml`) com PostgreSQL gerido no
> **Supabase** e Redis gerido no **Upstash**. O `.env.prod` no VPS (gitignored)
> é a fonte de verdade dos segredos; não há contentores locais `db`/`redis`.
> Não é usado AWS Secrets Manager nem Kubernetes neste deploy.

## ⚠️ Estado atual (2026-12-31) — ação manual obrigatória

- **Nenhuma rotação externa foi executada nesta correção.** A auditoria foi
  somente de leitura sobre os valores; apenas as permissões locais de `.env` e
  `.env.prod` foram alteradas para `600` (`chmod 600`). Os valores não foram
  alterados nem impressos.
- No workspace auditado, `.env` e `.env.prod` estavam com permissão `644`
  (legíveis por outros utilizadores locais), apesar de este documento afirmar
  anteriormente que `.env.prod` estava `600`. Foi corrigido localmente para
  `600`; **confirmar no VPS** com `stat -c '%a %n' .env.prod` (esperado `600`)
  e restringir o proprietário/grupo.
- Os ficheiros locais `.env` e `.env.prod` (ambos gitignored, não versionados)
  contêm valores reais/não-placeholder para Cloudinary, Resend, Google e
  Facebook OAuth, VAPID, JWT, DB, Redis e `ADMIN_PASSWORD` (no `.env.prod`).
  `.env` partilha com `.env.prod` os mesmos valores de Cloudinary, Resend,
  Google, Facebook e VAPID — desenvolvimento e produção não estão separados.
- A afirmação anterior de que `GOOGLE_CLIENT_SECRET` era o placeholder
  `YOUR_GOOGLE_CLIENT_SECRET_HERE` **não corresponde ao ficheiro local**:
  `.env.prod` tem um valor não-placeholder. Validar o valor no VPS e tratar
  como potencialmente comprometido até rotação.
- **Rotação vencida:** JWT_SECRET, password do Supabase e password do Upstash
  foram marcados como rodados em 2026-08-25 e com próxima rotação em
  2026-11-23 — já passou (38 dias em 2026-12-31). O estado "✅ Ativo" anterior
  não é prova de rotação concluída.
- **Chaves externas comprometidas por declaração anterior:** o registo de
  2026-08-25 indicava que os valores atuais de Resend, Cloudinary, Google e
  Facebook ficaram expostos em ficheiros versionados anteriormente e deviam ser
  considerados comprometidos. Não há prova de rotação posterior; continuam
  pendentes de rotação manual imediata.
- O histórico Git acessível e o HEAD não contêm os valores atuais dessas
  chaves (verificado por varrimento de padrões e comparação sem impressão de
  valores), mas isso não elimina o risco histórico/fornecedores: assumir
  compromisso até evidência de rotação.

## 🔐 Secrets Inventory

| Secret | Frequência | Última rotação conhecida | Próxima rotação | Estado em 2026-12-31 |
|--------|-----------|--------------------------|-----------------|----------------------|
| `JWT_SECRET` | 90 dias | 2026-08-25 | 2026-11-23 | 🔴 VENCIDO — rotação manual obrigatória (invalida sessões) |
| Password PostgreSQL/Supabase (`DB_URL`/`DB_PASSWORD`) | 90 dias | 2026-08-25 | 2026-11-23 | 🔴 VENCIDO — rotação manual obrigatória |
| Password Redis/Upstash (`REDIS_PASSWORD`) | 90 dias | 2026-08-25 | 2026-11-23 | 🔴 VENCIDO — rotação manual obrigatória |
| `ADMIN_PASSWORD` (admin inicial) | 90 dias / incidente | desconhecida | imediata | 🟠 PENDENTE — confirmar/alterar após rotação |
| `RESEND_API_KEY` | 180 dias | desconhecida | imediata | 🔴 PENDENTE/COMPROMETIDO — rotação manual obrigatória (consola Resend) |
| `CLOUDINARY_API_SECRET` | 180 dias | desconhecida | imediata | 🔴 PENDENTE/COMPROMETIDO — rotação manual obrigatória (consola Cloudinary) |
| `GOOGLE_CLIENT_SECRET` | 180 dias | desconhecida | imediata | 🔴 PENDENTE/COMPROMETIDO — valor real no workspace; rotacionar (Google Cloud Console) |
| `FACEBOOK_APP_SECRET` | 180 dias | desconhecida | imediata | 🔴 PENDENTE/COMPROMETIDO — rotação manual obrigatória (Facebook Developers) |
| `VAPID_PRIVATE_KEY` / par VAPID | 180 dias / incidente | desconhecida | imediata | 🟠 PENDENTE — partilhado `.env`/`.env.prod`; rotacionar implica ressubscrição push |

> Não marcar nenhuma linha como "rodado" ou "ativo" sem prova: data, operador,
> fornecedor/consola, referência da operação e confirmação de que a chave antiga
> foi revogada.

## 📅 Calendário e prazos

| Prazo | Ação | Evidência a anexar |
|-------|------|--------------------|
| **2026-12-31 (feito nesta revisão)** | Auditar estado; `chmod 600 .env .env.prod` no workspace; documentar pendências sem alterar valores | `stat -c '%a %n' .env .env.prod` = `600` |
| **Imediato — até 2027-01-07** | Rotacionar no fornecedor: DB/Redis, JWT_SECRET, ADMIN_PASSWORD, Resend, Cloudinary, Google, Facebook e VAPID; revogar chaves antigas; separar `.env` de `.env.prod` | Registo datado por fornecedor + confirmação de revogação |
| **Até 2027-01-10** | Confirmar `chmod 600` no VPS, reiniciar API, validar readiness/login/checkout/email/upload/push | `stat`, logs sem segredos, smoke tests |
| **Após cada rotação** | Definir próxima data: +90 dias para JWT/DB/Redis/Admin; +180 dias para Resend/Cloudinary/Google/Facebook/VAPID | Tabela de auditoria atualizada |
| **Mensal (até dia 5)** | Rever acessos, permissões (`600`), logs e rotação de emergência | Checklist mensal |
| **Revisão seguinte** | 2027-01-31 (confirmar que todas as rotações P0 foram concluídas) | Este documento atualizado |

## 🔄 Rotation Procedure

Em todos os casos: editar `.env.prod` no VPS (nunca commitar), garantir
`chmod 600 .env.prod`, recriar a API e verificar a saúde. O `deploy.sh` faz
backup pré-deploy antes de recriar a API.

```bash
cd ~/NorteShopMoz
stat -c '%a %n' .env.prod   # confirmar 600 antes/depois
# depois de atualizar .env.prod:
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --force-recreate api
curl -fsS http://localhost:8080/actuator/health/readiness
```

Se as credenciais da nova base ainda não funcionarem, o deploy prévio falha —
para rotação de DB/Redis atualize primeiro o `.env.prod` e use o comando acima
(ou `./deploy.sh prod` depois de confirmar que o backup pré-deploy consegue
autenticar-se).

### 1. JWT_SECRET (Critical — invalida todos os tokens ativos)

```bash
# 1. Gerar no gestor de segredos ou em terminal protegido (NUNCA imprimir/colar
#    em logs, chat ou CI; não usar `printf` para mostrar o valor):
umask 077
openssl rand -base64 48 > /tmp/novo_jwt_secret.txt
chmod 600 /tmp/novo_jwt_secret.txt
# 2. Abrir o ficheiro com editor local e substituir apenas JWT_SECRET no
#    .env.prod do VPS (editor com histórico/backups desativados se possível).
# 3. Apagar o temporário de forma segura:
shred -u /tmp/novo_jwt_secret.txt
# 4. Recriar a API (procedimento acima) e confirmar que os tokens antigos
#    deixam de ser aceites e que um novo login cria sessão.
```

### 2. Password do PostgreSQL (Supabase — requer coordenação)

```text
1. Supabase Dashboard → Project Settings → Database → Reset database password.
2. Guardar a nova password no gestor de segredos; se tiver caracteres
   especiais, usar a versão percent-encoded na URI (ex.: @ → %40, : → %3A, # → %23).
3. Atualizar no .env.prod (sem imprimir o valor):
   - DB_URL=postgresql://postgres.<ref>:<nova_password>@aws-0-<regiao>.pooler.supabase.com:5432/postgres?sslmode=require
   - ou manter DB_URL sem credenciais e atualizar DB_PASSWORD/DB_USER.
4. Confirmar chmod 600, recriar a API e verificar /actuator/health/readiness.
5. Confirmar que o backup pré-deploy seguinte autentica no Supabase.
```

### 3. Password do Redis (Upstash)

```text
1. Upstash Console → Redis → Details/Connect → reset/copy da password.
2. Atualizar REDIS_PASSWORD no .env.prod (e CACHE_REDIS_PASSWORD se aplicável).
3. Confirmar chmod 600, recriar a API (as ligações antigas deixam de autenticar).
4. Verificar /actuator/health/readiness UP e login/rate limit operacionais.
```

### 4. Chaves Externas (Resend, Cloudinary, OAuth, VAPID)

```text
Resend: Console Resend → API Keys → revogar chave antiga → criar nova → atualizar RESEND_API_KEY.
Cloudinary: Console → Security → regenerar API Secret → revogar antigo → atualizar CLOUDINARY_API_SECRET.
Google OAuth: Google Cloud Console → Credentials → regenerar client secret → revogar antigo → atualizar GOOGLE_CLIENT_SECRET.
Facebook: Facebook Developers → Settings → Basic → reset App Secret → atualizar FACEBOOK_APP_SECRET.
VAPID: gerar novo par com `node scripts/generate-vapid-keys.mjs` num ambiente protegido,
       atualizar VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY/VAPID_SUBJECT e avisar que
       subscrições push antigas terão de ser renovadas.
Depois de atualizar o .env.prod, confirmar chmod 600, recriar a API e testar o fluxo.
```

### 5. Separar desenvolvimento de produção

Após rotacionar as chaves de produção, remover de `.env` local os valores reais
partilhados com produção e usar credenciais de desenvolvimento/sandbox próprias
(ou deixar os serviços externos desligados em desenvolvimento). Confirmar que
`.env` e `.env.prod` continuam fora do Git (`git check-ignore -v .env .env.prod`)
e com `600`.

## 🚨 Checklist de Rotação

- [ ] Agendar janela de manutenção (baixo tráfego)
- [ ] Confirmar backup mais recente (`./scripts/backup_status.sh`) e cópia off-site
- [ ] Confirmar permissões: `stat -c '%a %n' .env .env.prod` → `600`
- [ ] Executar rotação/revogação na consola do fornecedor (Supabase/Upstash/Resend/Cloudinary/Google/Facebook)
- [ ] Atualizar `.env.prod` no VPS sem imprimir valores; apagar temporários
- [ ] Recriar a API e verificar `/actuator/health/readiness`
- [ ] Testar login/registo/checkout/email/upload/push
- [ ] Verificar logs (`docker logs --tail=100 nsm-api-prod`) sem segredos
- [ ] Atualizar este documento (data, próxima rotação, operador, prova de revogação)
- [ ] Notificar equipa e registar incidente/fecho

## 🚨 Emergência - Comprometimento de Segredo

```text
1. Revogar imediatamente o segredo comprometido no fornecedor (Supabase/Upstash/Resend/Cloudinary/Google/Facebook/VAPID).
2. Gerar/obter novo valor no gestor de segredos e atualizar o .env.prod no VPS (chmod 600).
3. Recriar a API: docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --force-recreate api
4. Se JWT_SECRET mudou: as sessões antigas ficam invalidadas; forçar novo login.
5. Auditar acessos/uso suspeito nos logs do fornecedor e da API; preservar evidências sem copiar segredos.
6. Atualizar a tabela de auditoria e este documento com data/operador.
```

## 📋 Auditoria (histórico)

| Secret | Última Rotação | Próxima | Responsável | Observações |
|--------|----------------|---------|-------------|-------------|
| JWT_SECRET | 2026-08-25 | 2026-11-23 (vencida) | DevOps | Rotação pendente; sem prova de execução em 2026-12-31 |
| Supabase DB password | 2026-08-25 | 2026-11-23 (vencida) | DevOps | Rotação pendente |
| Upstash REDIS_PASSWORD | 2026-08-25 | 2026-11-23 (vencida) | DevOps | Rotação pendente |
| RESEND_API_KEY | desconhecida | imediata | DevOps | Declarada comprometida; pendente |
| CLOUDINARY_API_SECRET | desconhecida | imediata | DevOps | Declarada comprometida; pendente |
| GOOGLE_CLIENT_SECRET | desconhecida | imediata | DevOps | Valor não-placeholder no workspace; pendente |
| FACEBOOK_APP_SECRET | desconhecida | imediata | DevOps | Declarada comprometida; pendente |
| VAPID_PRIVATE_KEY | desconhecida | imediata | DevOps | Partilhado dev/prod; pendente |

## 📁 Onde os Segredos Estão Armazenados

| Ambiente | Método | Localização |
|----------|--------|-------------|
| Produção (VPS) | `.env.prod` (gitignored; `chmod 600` a confirmar no VPS) | `~/NorteShopMoz/.env.prod` |
| CI/CD | GitHub Secrets | Repository Settings → Secrets (sem valores em workflows) |
| Local/Dev | `.env` (gitignored; `chmod 600` no workspace auditado) | `.env` |

## 🔐 Boas Práticas

1. **NUNCA** commitar segredos no Git nem imprimir valores em logs/relatórios/CI.
2. Usar **gestor de segredos** se disponível; manter o `.env.prod` do VPS sincronizado apenas através de canal seguro.
3. Restringir permissões: `chmod 600 .env .env.prod`; diretório do projeto sem acesso de terceiros.
4. **Auditoria** mensal de acessos ao VPS e aos painéis Supabase/Upstash/Resend/Cloudinary/Google/Facebook.
5. **Rotação de emergência** documentada e testada; revogar sempre a chave antiga.
6. **Mínimo privilégio** — cada serviço só acessa o que precisa; separar credenciais de dev/prod.
