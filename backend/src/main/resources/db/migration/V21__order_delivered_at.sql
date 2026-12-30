-- V21 — guarda o momento da entrega para calcular a janela de devolução
-- (7 dias após a receção, e não após a criação do pedido).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at timestamp(6) with time zone;
