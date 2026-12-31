-- V23 — Endurecimento de segurança backend.
--
-- 1) Webhook idempotente/durável: eventos de pagamento já processados.
-- 2) Histórico de referências de pagamento por pedido (retries não sobrescrevem
--    referências antigas; webhook de referência antiga continua reconciliável).
-- 3) Optimistic lock nas devoluções/reembolsos.
-- 4) Trigger Supabase: nunca associar auth.users a contas locais por email.

CREATE TABLE IF NOT EXISTS webhook_events (
    id VARCHAR(160) PRIMARY KEY,
    payment_id VARCHAR(100) NOT NULL,
    event_type VARCHAR(60) NOT NULL,
    order_id VARCHAR(40),
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_payment ON webhook_events (payment_id);

CREATE TABLE IF NOT EXISTS payment_attempts (
    id BIGSERIAL PRIMARY KEY,
    order_id VARCHAR(40) NOT NULL,
    reference VARCHAR(80) NOT NULL UNIQUE,
    amount NUMERIC(12, 2) NOT NULL,
    currency VARCHAR(3) NOT NULL DEFAULT 'MZN',
    status VARCHAR(30) NOT NULL DEFAULT 'PENDENTE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_order ON payment_attempts (order_id);

ALTER TABLE return_requests ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 0;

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
        RETURN NEW;
    END IF;

    -- Só sincroniza a linha cujo id é o próprio sub do Supabase. Nunca casa
    -- por email com contas locais (evita account takeover/ADMIN).
    IF EXISTS (SELECT 1 FROM users WHERE id = v_id) THEN
        UPDATE users
           SET email = v_email,
               full_name = coalesce(v_full_name, full_name),
               avatar = coalesce(v_avatar, avatar),
               phone = coalesce(v_phone, phone),
               email_verified = email_verified OR v_verified,
               auth_provider = v_provider
         WHERE id = v_id;
        RETURN NEW;
    END IF;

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
        -- Email já pertence a outra conta local: NÃO fazer merge. A identidade
        -- ficará sem linha local e o backend recusará a autenticação.
        RAISE WARNING 'sync_user_from_auth(%): email já pertence a outra conta; sync ignorado', TG_OP;
    END;
    RETURN NEW;
EXCEPTION WHEN others THEN
    RAISE WARNING 'sync_user_from_auth(%): %', TG_OP, SQLERRM;
    RETURN NEW;
END;
$$;
