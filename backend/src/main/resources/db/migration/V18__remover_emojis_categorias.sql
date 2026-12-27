-- V18 — remove os emojis das categorias existentes (a interface não usa emojis).
UPDATE categories SET emoji = NULL WHERE emoji IS NOT NULL;
