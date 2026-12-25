# NorteShopMoz - Secret Rotation Guide

> Produção corre no VPS (`docker-compose.prod.yml`) com PostgreSQL gerido no
> **Supabase** e Redis gerido no **Upstash**. O `.env.prod` no VPS (gitignored,
> permissões `600`) é a fonte de verdade dos segredos; não há contentores locais
> `db`/`redis`. Não é usado AWS Secrets Manager nem Kubernetes neste deploy.

## 🔐 Secrets Inventory

| Secret | Rotation Frequency | Last Rotated | Next Rotation | Status |
|--------|-------------------|--------------|---------------|--------|
| JWT_SECRET | 90 dias | 2026-08-25 (local) | 2026-11-23 | ✅ Ativo |
| Supabase DB password (`DB_URL` / `DB_PASSWORD`) | 90 dias | 2026-08-25 | 2026-11-23 | ✅ Ativo |
| Upstash Redis password (`REDIS_PASSWORD`) | 90 dias | 2026-08-25 | 2026-11-23 | ✅ Ativo |
| RESEND_API_KEY | 180 dias | - | - | ⚠️ Pendente (exige console Resend) |
| CLOUDINARY_API_SECRET | 180 dias | - | - | ⚠️ Pendente (exige console Cloudinary) |
| GOOGLE_CLIENT_SECRET | 180 dias | - | - | ⚠️ Pendente — `.env.prod` tem placeholder `YOUR_GOOGLE_CLIENT_SECRET_HERE`; login Google falha em prod até ser preenchido |
| FACEBOOK_APP_SECRET | 180 dias | - | - | ⚠️ Pendente (exige console Facebook Developers) |

> **Nota (2026-08-25):** o JWT_SECRET de produção foi rodado localmente com
> `openssl rand -base64 48` e atualizado no `.env.prod` — reinicie a API para
> invalidar sessões antigas. As chaves externas (Resend, Cloudinary, Google,
> Facebook) exigem rotação nos respetivos consoles — os valores atuais ficaram
> expostos em ficheiros versionados anteriormente e DEVEM ser considerados
> comprometidos.

## 🔄 Rotation Procedure

Em todos os casos: editar `.env.prod` no VPS (nunca commitar), recriar a API e
verificar a saúde. O `deploy.sh` faz backup pré-deploy antes de recriar a API.

```bash
cd ~/NorteShopMoz
# depois de atualizar .env.prod:
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --force-recreate api
curl -fsS http://localhost:8080/actuator/health/readiness
```

Se as credenciais da nova base ainda não funcionarem, o deploy prévio falha —
para rotação de DB/Redis atualize primeiro o `.env.prod` e use o comando acima
(ou `./deploy.sh prod` depois de confirmar que o backup pré-deploy consegue
autenticar-se).

### 1. JWT_SECRET (Critical - Invalida todos os tokens ativos)

```bash
# 1. Gerar novo secret
NEW_JWT=$(openssl rand -base64 48)
printf 'Novo JWT_SECRET: %s\n' "$NEW_JWT"
# 2. Atualizar JWT_SECRET no .env.prod do VPS (editor, sem colar em logs)
# 3. Recriar a API (procedimento acima)
# 4. Verificar: readiness UP e login a criar nova sessão
```

### 2. Password do PostgreSQL (Supabase — requer coordenação)

```text
1. Supabase Dashboard → Project Settings → Database → Reset database password.
2. Copiar a nova password. Se tiver caracteres especiais, usar a versão
   percent-encoded na URI (ex.: @ → %40, : → %3A, # → %23).
3. Atualizar no .env.prod:
   - DB_URL=postgresql://postgres.<ref>:<nova_password>@aws-0-<regiao>.pooler.supabase.com:5432/postgres?sslmode=require
   - (ou manter DB_URL sem credenciais e atualizar DB_PASSWORD/DB_USER)
4. Recriar a API e verificar /actuator/health/readiness.
5. Confirmar que o backup pré-deploy seguinte autentica no Supabase.
```

### 3. Password do Redis (Upstash)

```text
1. Upstash Console → Redis → Details/Connect → reset/copy da password.
2. Atualizar REDIS_PASSWORD no .env.prod (e CACHE_REDIS_PASSWORD se estiver
   definida uma instância de cache dedicada).
3. Recriar a API (as ligações antigas deixam de autenticar).
4. Verificar /actuator/health/readiness UP e o login/rate limit operacionais.
```

### 4. Chaves Externas (Resend, Cloudinary, OAuth)

```text
Resend: Console Resend → API Keys → criar nova chave → atualizar RESEND_API_KEY.
Cloudinary: Console → Security → regenerar API Secret → CLOUDINARY_API_SECRET.
Google OAuth: Google Cloud Console → Credentials → regenerar client secret.
Facebook: Facebook Developers → Settings → Basic → reset App Secret.
Depois de atualizar o .env.prod, recriar a API e testar o fluxo respetivo.
```

## 📅 Agendamento Automatizado

A rotação é manual e registada na tabela acima. Se no futuro for adotado um
gestor de segredos (ex.: AWS Secrets Manager/SSM), o automatismo tem de
atualizar o `.env.prod` no VPS e recriar a API — não basta atualizar o cofre.

## 🚨 Checklist de Rotação

- [ ] Agendar janela de manutenção (baixo tráfego)
- [ ] Comunicar equipe (Slack/email)
- [ ] Confirmar backup mais recente (`./scripts/backup_status.sh`) e cópia off-site
- [ ] Executar rotação na consola do fornecedor (Supabase/Upstash/Resend/…)
- [ ] Atualizar `.env.prod` (permissões `600`)
- [ ] Recriar a API e verificar `/actuator/health/readiness`
- [ ] Testar login/registo/checkout
- [ ] Verificar logs (`docker logs --tail=100 nsm-api-prod`)
- [ ] Atualizar documentação (data/próxima rotação)
- [ ] Notificar equipe conclusão

## 🚨 Emergência - Comprometimento de Segredo

```bash
# ROTAÇÃO IMEDIATA:
# 1. Revogar o segredo comprometido no fornecedor (Supabase/Upstash/Resend/...)
# 2. Gerar/obter o novo valor e atualizar o .env.prod no VPS
# 3. Recriar a API: docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --force-recreate api
# 4. Se JWT_SECRET mudou: as sessões antigas ficam invalidadas automaticamente
# 5. Auditoria de acessos suspeitos nos logs do fornecedor e da API
```

## 📋 Auditoria

| Secret | Última Rotação | Próxima | Responsável | Observações |
|--------|----------------|---------|-------------|-------------|
| JWT_SECRET | 2026-08-25 | 2026-11-23 | DevOps | Primeira rotação |
| Supabase DB password | 2026-08-25 | 2026-11-23 | DevOps | Primeira rotação |
| Upstash REDIS_PASSWORD | 2026-08-25 | 2026-11-23 | DevOps | Primeira rotação |

## 📁 Onde os Segredos Estão Armazenados

| Ambiente | Método | Localização |
|----------|--------|-------------|
| Produção (VPS) | `.env.prod` (gitignored, chmod 600) | `~/NorteShopMoz/.env.prod` |
| CI/CD | GitHub Secrets | Repository Settings → Secrets |
| Local/Dev | `.env` (gitignored) | `.env` |

## 🔐 Boas Práticas

1. **NUNCA** commit segredos no Git
2. Use **gerenciador de segredos** se disponível, mas mantenha o `.env.prod` do VPS sincronizado
3. Restrinja permissões do `.env.prod` (`chmod 600 .env.prod`)
4. **Auditoria** mensal de acessos ao VPS e aos painéis Supabase/Upstash
5. **Rotação de emergência** documentada e testada
6. **Mínimo privilégio** — cada serviço só acessa o que precisa
