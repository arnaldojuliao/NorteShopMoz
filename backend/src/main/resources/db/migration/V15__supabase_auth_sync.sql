-- V15 — Supabase Auth: identidade externa + espelho local em public.users.
--
-- O Supabase Auth passa a ser o emissor de identidade (registo, login, social,
-- verificação de email, recuperação de password e MFA). A tabela local
-- public.users continua a ser a fonte de verdade para role, bloqueios
-- (banned), preferências e dados de negócio; o id local mantém-se varchar e
-- continua a ser referenciado por pedidos/favoritos/moradas existentes.
--
-- Contas Supabase não têm password local: password_hash passa a ser opcional
-- (o login local recusa contas com hash nulo).
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

-- Espelha auth.users → public.users.
--
-- Regras:
--   * Conta nova: cria linha local com id = auth.users.id (UUID) e role
--     CUSTOMER, sem password local.
--   * Já existe conta local com o mesmo email (ex.: admin semeado pelo
--     DataSeeder, cliente anterior à migração): preserva o id local (as FKs
--     e pedidos antigos ficam válidos) e actualiza apenas o perfil. O backend
--     resolve o token Supabase por email para essa linha.
--   * Nunca altera role, banned, preferências de notificação, tokens de
--     verificação/reset nem password_hash local.
--   * Uma falha de sincronização nunca bloqueia o login/registo no Supabase:
--     fica um WARNING e o backend provisiona a linha local no primeiro pedido
--     autenticado.
CREATE OR REPLACE FUNCTION public.sync_user_from_auth()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id text := NEW.id::text;
    v_email text := lower(nullif(trim(NEW.email), ''));
    v_full_name text;
    v_avatar text;
    v_phone text := nullif(trim(NEW.phone), '');
    v_provider text;
    v_verified boolean := NEW.email_confirmed_at IS NOT NULL;
    v_existing_id text;
BEGIN
    IF v_email IS NULL THEN
        v_email := v_id || '@supabase.local';
    END IF;
    IF length(v_email) > 150 THEN
        v_email := left(v_email, 150);
    END IF;

    v_full_name := coalesce(
        nullif(trim(NEW.raw_user_meta_data->>'full_name'), ''),
        nullif(trim(NEW.raw_user_meta_data->>'name'), ''),
        split_part(v_email, '@', 1)
    );
    v_full_name := coalesce(left(v_full_name, 100), 'Cliente NorteShopMoz');

    v_avatar := coalesce(
        nullif(trim(NEW.raw_user_meta_data->>'avatar_url'), ''),
        nullif(trim(NEW.raw_user_meta_data->>'picture'), '')
    );

    v_provider := upper(coalesce(
        nullif(trim(NEW.raw_app_meta_data->>'provider'), ''),
        nullif(trim(NEW.raw_user_meta_data->>'provider'), ''),
        'email'
    ));
    v_provider := coalesce(left(v_provider, 20), 'EMAIL');

    IF TG_OP = 'UPDATE' THEN
        UPDATE users
           SET email = v_email,
               full_name = coalesce(v_full_name, full_name),
               avatar = coalesce(v_avatar, avatar),
               phone = coalesce(v_phone, phone),
               email_verified = email_verified OR v_verified,
               auth_provider = v_provider
         WHERE id = v_id;
        IF FOUND THEN
            RETURN NEW;
        END IF;
    END IF;

    SELECT u.id INTO v_existing_id
      FROM users u
     WHERE u.id = v_id OR lower(u.email) = v_email
     ORDER BY (u.id = v_id) DESC
     LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
        UPDATE users
           SET email = v_email,
               full_name = coalesce(v_full_name, full_name),
               avatar = coalesce(v_avatar, avatar),
               phone = coalesce(v_phone, phone),
               email_verified = email_verified OR v_verified,
               auth_provider = v_provider
         WHERE id = v_existing_id;
    ELSE
        BEGIN
            INSERT INTO users (
                id, email, full_name, phone, avatar, email_verified,
                password_hash, created_at, role, auth_provider,
                notif_email_offers, notif_email_news, notif_email_order,
                notif_whatsapp_offers, notif_whatsapp_order,
                verification_code_attempts, banned
            ) VALUES (
                v_id, v_email, v_full_name, v_phone, v_avatar, v_verified,
                NULL, coalesce(NEW.created_at, now()), 'CUSTOMER', v_provider,
                true, false, true, false, true, 0, false
            );
        EXCEPTION WHEN unique_violation THEN
            -- Corrida com outra transação/trigger: actualiza a linha existente
            -- sem alterar o id local.
            UPDATE users
               SET full_name = coalesce(v_full_name, full_name),
                   avatar = coalesce(v_avatar, avatar),
                   phone = coalesce(v_phone, phone),
                   email_verified = email_verified OR v_verified,
                   auth_provider = v_provider
             WHERE lower(email) = v_email OR id = v_id;
        END;
    END IF;
    RETURN NEW;
EXCEPTION WHEN others THEN
    RAISE WARNING 'sync_user_from_auth(%): %', TG_OP, SQLERRM;
    RETURN NEW;
END;
$$;

-- Instala os triggers apenas se o schema auth do Supabase existir (em bases
-- PostgreSQL locais/testes sem Supabase o schema auth não existe e a migração
-- continua a aplicar-se sem erro). Inclui backfill das contas já existentes.
DO $$
BEGIN
    IF to_regclass('auth.users') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
        CREATE TRIGGER on_auth_user_created
            AFTER INSERT ON auth.users
            FOR EACH ROW EXECUTE FUNCTION public.sync_user_from_auth();

        DROP TRIGGER IF EXISTS on_auth_user_updated ON auth.users;
        CREATE TRIGGER on_auth_user_updated
            AFTER UPDATE OF email, phone, email_confirmed_at,
                raw_user_meta_data, raw_app_meta_data
            ON auth.users
            FOR EACH ROW EXECUTE FUNCTION public.sync_user_from_auth();

        INSERT INTO public.users (
            id, email, full_name, phone, avatar, email_verified,
            password_hash, created_at, role, auth_provider,
            notif_email_offers, notif_email_news, notif_email_order,
            notif_whatsapp_offers, notif_whatsapp_order,
            verification_code_attempts, banned
        )
        SELECT
            au.id::text,
            lower(coalesce(nullif(trim(au.email), ''), au.id::text || '@supabase.local')),
            coalesce(
                left(coalesce(
                    nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
                    nullif(trim(au.raw_user_meta_data->>'name'), ''),
                    split_part(coalesce(au.email, au.id::text), '@', 1)
                ), 100),
                'Cliente NorteShopMoz'
            ),
            nullif(trim(au.phone), ''),
            coalesce(
                nullif(trim(au.raw_user_meta_data->>'avatar_url'), ''),
                nullif(trim(au.raw_user_meta_data->>'picture'), '')
            ),
            au.email_confirmed_at IS NOT NULL,
            NULL,
            coalesce(au.created_at, now()),
            'CUSTOMER',
            coalesce(left(upper(coalesce(
                nullif(trim(au.raw_app_meta_data->>'provider'), ''),
                nullif(trim(au.raw_user_meta_data->>'provider'), ''),
                'email'
            )), 20), 'EMAIL'),
            true, false, true, false, true, 0, false
        FROM auth.users au
        WHERE NOT EXISTS (
            SELECT 1 FROM public.users pu
             WHERE pu.id = au.id::text
                OR lower(pu.email) = lower(coalesce(nullif(trim(au.email), ''), au.id::text || '@supabase.local'))
        )
        ON CONFLICT DO NOTHING;
    END IF;
END;
$$;
