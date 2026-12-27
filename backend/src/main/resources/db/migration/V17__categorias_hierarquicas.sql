-- V17 — categorias hierárquicas (3 níveis) + coleções dinâmicas.
--
-- Adapta a tabela `categories` existente (slug é a chave natural referenciada
-- por `products.category`) em vez de criar uma tabela paralela. Adiciona:
--   * public_id UUID (id público estável; os endpoints aceitam UUID ou slug);
--   * parent_slug (auto-referência), level 1..3, display_order;
--   * active, featured, collection, created_at, updated_at;
--   * índices para consultas hierárquicas e integridade referencial.
--
-- As categorias `so-para-voce`, `novidades` e `em-promocao` ficam marcadas
-- como `collection = true`: são apresentadas na árvore, mas os produtos são
-- resolvidos por regras dinâmicas (CollectionService), não por associação
-- direta na tabela products.

ALTER TABLE categories ADD COLUMN IF NOT EXISTS public_id uuid;
UPDATE categories SET public_id = gen_random_uuid() WHERE public_id IS NULL;
ALTER TABLE categories ALTER COLUMN public_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_categories_public_id ON categories (public_id);

ALTER TABLE categories ADD COLUMN IF NOT EXISTS parent_slug varchar(60);
ALTER TABLE categories ADD COLUMN IF NOT EXISTS level integer NOT NULL DEFAULT 1;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS collection boolean NOT NULL DEFAULT false;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS created_at timestamp(6) with time zone NOT NULL DEFAULT now();
ALTER TABLE categories ADD COLUMN IF NOT EXISTS updated_at timestamp(6) with time zone NOT NULL DEFAULT now();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ck_categories_level'
    ) THEN
        ALTER TABLE categories ADD CONSTRAINT ck_categories_level
            CHECK (level BETWEEN 1 AND 3);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ck_categories_not_self_parent'
    ) THEN
        ALTER TABLE categories ADD CONSTRAINT ck_categories_not_self_parent
            CHECK (parent_slug IS NULL OR parent_slug <> slug);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_categories_parent'
    ) THEN
        ALTER TABLE categories ADD CONSTRAINT fk_categories_parent
            FOREIGN KEY (parent_slug) REFERENCES categories (slug) ON DELETE RESTRICT;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_categories_parent_order
    ON categories (parent_slug, display_order, name);
CREATE INDEX IF NOT EXISTS ix_categories_active
    ON categories (active);
CREATE INDEX IF NOT EXISTS ix_categories_level
    ON categories (level);
CREATE INDEX IF NOT EXISTS ix_products_category
    ON products (category);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_products_category'
    ) AND NOT EXISTS (
        SELECT 1 FROM products p
        LEFT JOIN categories c ON c.slug = p.category
        WHERE c.slug IS NULL
    ) THEN
        ALTER TABLE products ADD CONSTRAINT fk_products_category
            FOREIGN KEY (category) REFERENCES categories (slug) ON DELETE RESTRICT;
    END IF;
END $$;

-- Ordem inicial das 23 raízes (a lista pedida para a loja).
UPDATE categories SET display_order = CASE slug
    WHEN 'so-para-voce' THEN 0
    WHEN 'novidades' THEN 1
    WHEN 'em-promocao' THEN 2
    WHEN 'roupas-femininas' THEN 3
    WHEN 'criancas' THEN 4
    WHEN 'curva' THEN 5
    WHEN 'roupas-masculinas' THEN 6
    WHEN 'roupa-intima-e-pijamas' THEN 7
    WHEN 'sapatos' THEN 8
    WHEN 'casa-e-decoracao' THEN 9
    WHEN 'joias-e-acessorios' THEN 10
    WHEN 'beleza-e-saude' THEN 11
    WHEN 'bebe-e-maternidade' THEN 12
    WHEN 'esportes-e-atividades-ao-ar-livre' THEN 13
    WHEN 'bolsas-e-malas' THEN 14
    WHEN 'artigos-texteis-para-o-lar' THEN 15
    WHEN 'celulares-e-acessorios' THEN 16
    WHEN 'eletronicos' THEN 17
    WHEN 'brinquedos-e-jogos' THEN 18
    WHEN 'ferramentas-e-artigos-para-casa' THEN 19
    WHEN 'eletrodomesticos' THEN 20
    WHEN 'artigos-para-escritorio-e-escola' THEN 21
    WHEN 'automotivo' THEN 22
    ELSE display_order
END
WHERE parent_slug IS NULL
  AND slug IN ('so-para-voce', 'novidades', 'em-promocao', 'roupas-femininas', 'criancas',
               'curva', 'roupas-masculinas', 'roupa-intima-e-pijamas', 'sapatos',
               'casa-e-decoracao', 'joias-e-acessorios', 'beleza-e-saude', 'bebe-e-maternidade',
               'esportes-e-atividades-ao-ar-livre', 'bolsas-e-malas', 'artigos-texteis-para-o-lar',
               'celulares-e-acessorios', 'eletronicos', 'brinquedos-e-jogos',
               'ferramentas-e-artigos-para-casa', 'eletrodomesticos',
               'artigos-para-escritorio-e-escola', 'automotivo');

UPDATE categories
   SET collection = true
 WHERE slug IN ('so-para-voce', 'novidades', 'em-promocao');
