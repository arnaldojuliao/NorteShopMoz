-- V16 — nova taxonomia de categorias (23 categorias, estilo SHEIN).
--
-- Substitui as 14 categorias antigas pela lista pedida para a loja. Os produtos
-- já existentes são remapeados para as novas categorias equivalentes antes de
-- as antigas serem removidas (as que mudam de slug). `eletronicos` e `criancas`
-- mantêm o slug e só têm nome/descrição atualizados.
--
-- Segurança: os UPDATEs só tocam em produtos que estão nas categorias antigas
-- conhecidas; categorias criadas manualmente pelo admin com outros slugs não
-- são apagadas. Categorias novas sem produtos ficam prontas a receber o
-- catálogo importado no painel.

INSERT INTO categories (slug, name, emoji, image, description) VALUES
  ('so-para-voce', 'Só para você', '🛍️', 'https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?auto=format&fit=crop&w=800&q=70', 'Seleção especial de produtos para você.'),
  ('novidades', 'Novidades', '✨', 'https://images.unsplash.com/photo-1607083206968-13611e3d76db?auto=format&fit=crop&w=800&q=70', 'Produtos que acabaram de chegar à loja.'),
  ('em-promocao', 'Em promoção', '🔥', 'https://images.unsplash.com/photo-1607082349566-187342175e2f?auto=format&fit=crop&w=800&q=70', 'Descontos imperdíveis por tempo limitado.'),
  ('roupas-femininas', 'Roupas femininas', '👗', 'https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=800&q=70', 'Vestidos, blusas, saias e roupa feminina.'),
  ('criancas', 'Crianças', '🧸', 'https://images.unsplash.com/photo-1503454537195-1dcabb73ffb9?auto=format&fit=crop&w=800&q=70', 'Roupa, calçado e acessórios para crianças.'),
  ('curva', 'Curva', '👗', 'https://images.unsplash.com/photo-1539008835657-9e8e9680c956?auto=format&fit=crop&w=800&q=70', 'Moda plus size e looks para todos os corpos.'),
  ('roupas-masculinas', 'Roupas masculinas', '👔', 'https://images.unsplash.com/photo-1556909114-f6e7ad7d3136?auto=format&fit=crop&w=800&q=70', 'Camisas, t-shirts, calças e roupa masculina.'),
  ('roupa-intima-e-pijamas', 'Roupa íntima e pijamas', '🩱', 'https://images.unsplash.com/photo-1595777457583-95e059d581b8?auto=format&fit=crop&w=800&q=70', 'Roupa íntima, pijamas e meias.'),
  ('sapatos', 'Sapatos', '👟', 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=800&q=70', 'Ténis, sandálias, sapatos sociais e chinelos.'),
  ('casa-e-decoracao', 'Casa e decoração', '🏠', 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=800&q=70', 'Decoração, mobiliário, cozinha e artigos para casa.'),
  ('joias-e-acessorios', 'Joias e acessórios', '💍', 'https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?auto=format&fit=crop&w=800&q=70', 'Joias, relógios, óculos e acessórios.'),
  ('beleza-e-saude', 'Beleza e saúde', '💄', 'https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=800&q=70', 'Perfumes, cuidados de pele, cabelo e maquilhagem.'),
  ('bebe-e-maternidade', 'Bebê e maternidade', '🍼', 'https://images.unsplash.com/photo-1519238263530-99bdd11df2ea?auto=format&fit=crop&w=800&q=70', 'Roupa e artigos para bebê e mamã.'),
  ('esportes-e-atividades-ao-ar-livre', 'Esportes e atividades ao ar livre', '⚽', 'https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=800&q=70', 'Roupa e equipamento para desporto e ar livre.'),
  ('bolsas-e-malas', 'Bolsas e malas', '👜', 'https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=800&q=70', 'Bolsas, mochilas, malas e carteiras.'),
  ('artigos-texteis-para-o-lar', 'Artigos têxteis para o lar', '🛏️', 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=800&q=70', 'Roupa de cama, cortinas, mantas e têxteis.'),
  ('celulares-e-acessorios', 'Celulares e acessórios', '📱', 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=70', 'Smartphones, capas, cabos e acessórios.'),
  ('eletronicos', 'Eletrônicos', '📺', 'https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=800&q=70', 'TV, áudio, informática e eletrónica.'),
  ('brinquedos-e-jogos', 'Brinquedos e jogos', '🧩', 'https://images.unsplash.com/photo-1503454537195-1dcabb73ffb9?auto=format&fit=crop&w=800&q=70', 'Brinquedos educativos, jogos e diversão.'),
  ('ferramentas-e-artigos-para-casa', 'Ferramentas e artigos para casa', '🛠️', 'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=800&q=70', 'Ferramentas, bricolage e utensílios para casa.'),
  ('eletrodomesticos', 'Eletrodomésticos', '🔌', 'https://images.unsplash.com/photo-1574269909862-7e1d70bb8078?auto=format&fit=crop&w=800&q=70', 'Pequenos e grandes eletrodomésticos.'),
  ('artigos-para-escritorio-e-escola', 'Artigos para escritório e escola', '📚', 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=800&q=70', 'Material escolar, escritório e papelaria.'),
  ('automotivo', 'Automotivo', '🚗', 'https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=800&q=70', 'Acessórios e produtos para o automóvel.')
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  emoji = EXCLUDED.emoji,
  image = EXCLUDED.image,
  description = EXCLUDED.description;

-- Remapeamento dos produtos das categorias antigas para as novas.
UPDATE products SET category = 'roupa-intima-e-pijamas'
  WHERE slug IN ('pijama', 'meias-pack-de-5');

UPDATE products SET category = 'roupas-femininas'     WHERE category = 'mulheres';
UPDATE products SET category = 'roupas-masculinas'    WHERE category = 'homens';
UPDATE products SET category = 'sapatos'              WHERE category = 'calcados';
UPDATE products SET category = 'esportes-e-atividades-ao-ar-livre' WHERE category = 'desporto';

UPDATE products SET category = 'brinquedos-e-jogos'
  WHERE slug = 'conjunto-brinquedos-educativo';

UPDATE products SET category = 'bolsas-e-malas'
  WHERE category = 'acessorios'
    AND slug IN ('mochila-para-portatil', 'bolsa-de-mao', 'carteira-de-couro',
                 'necessaire-de-viagem', 'chaveiro', 'porta-cartoes');

UPDATE products SET category = 'joias-e-acessorios'
  WHERE category IN ('joias', 'acessorios');

UPDATE products SET category = 'artigos-texteis-para-o-lar'
  WHERE category = 'casa'
    AND slug IN ('manta-de-sofa', 'jogo-de-lencois', 'almofada-decorativa', 'cortina-blackout');

UPDATE products SET category = 'eletrodomesticos'
  WHERE slug = 'liquidificador';

UPDATE products SET category = 'casa-e-decoracao'
  WHERE category IN ('casa', 'moveis', 'cozinha');

UPDATE products SET category = 'celulares-e-acessorios' WHERE category = 'telemoveis';
UPDATE products SET category = 'eletronicos'            WHERE category = 'informatica';

-- Remove apenas as categorias antigas conhecidas (não toca em categorias
-- personalizadas criadas pelo admin).
DELETE FROM categories WHERE slug IN (
  'mulheres', 'homens', 'casa', 'calcados', 'telemoveis', 'joias',
  'desporto', 'beleza', 'acessorios', 'moveis', 'cozinha', 'informatica'
);
