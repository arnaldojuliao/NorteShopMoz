-- Schema mínimo auth.users (Supabase) para o teste de integração das
-- migrações Flyway: permite à V15 instalar os triggers de sincronização e
-- validar o comportamento real em PostgreSQL.
CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.users (
    id uuid PRIMARY KEY,
    email varchar(255),
    phone varchar(15),
    raw_user_meta_data jsonb,
    raw_app_meta_data jsonb,
    email_confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);
