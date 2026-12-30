-- V22 — lembretes de pagamento para pedidos em «Aguarda pagamento»
-- (dois no máximo: ao 5.º dia e ao 10.º dia após a criação).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_reminder_count integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS last_payment_reminder_at timestamp(6) with time zone;
