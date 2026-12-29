import type { Product } from "@/lib/types";

/**
 * Catálogo da NorteShopMoz — dados mock em Meticais (MT).
 * Quando o backend Spring Boot estiver disponível, este módulo é
 * substituído por chamadas REST (ver lib/repo.ts).
 *
 * Os produtos são declarados de forma enxuta e normalizados por
 * `product()`, que aplica as regras comuns:
 *   • `oldPrice` = preço + 15% por omissão (ou explícito/null nos produtos novos);
 *   • `images` a partir da lista da categoria;
 *   • `badges` derivados (OFERTA sempre; NOVO/MAIS VENDIDO conforme os flags);
 *   • defaults de rating, stock, prazo de entrega, etc.
 */

const u = (id: string, w = 900) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=70`;

/**
 * Fotos de apoio por categoria — TODAS verificadas visualmente (vê o conteúdo
 * real de cada foto, não só o ID): o pool da categoria só contém fotos que
 * representam produtos dessa categoria, para a rotação nunca pôr uma mochila
 * num "Chapéu" ou um sofá numa "Panela de pressão".
 */
const IMAGES: Record<string, string[]> = {
  "celulares-e-acessorios": [
    "photo-1511707171634-5f897ff02aa9", // iPhone sobre secretária
    "photo-1598327105666-5b89351aff97", // smartphone (ecrã bloqueado)
    "photo-1556656793-08538906a9f8", // flat lay de telemóveis e carregador
    "photo-1609091839311-d5365f9ff1c5", // telemóvel na mão
    "photo-1583863788434-e58a36330cf0", // carregador com cabo
    "photo-1601784551446-20c9e07cdbdb", // iPhone (produto)
    "photo-1512941937669-90a1b58e7e9c", // ecrã de smartphone
  ],
  eletronicos: [
    "photo-1608043152269-423dbba4e7e1", // coluna Bluetooth JBL
    "photo-1589003077984-894e133dabab", // coluna portátil
    "photo-1546435770-a3e426bf472b", // auscultadores brancos
    "photo-1599669454699-248893623440", // auscultadores pretos
    "photo-1593359677879-a4bb92f829d1", // TV com streaming
    "photo-1593784991095-a205069470b6", // TV Samsung
    "photo-1601944177325-f8867652837f", // móvel com TV
    "photo-1546868871-7041f2a55e12", // smartwatch preto
    "photo-1553545204-4f7d339aa06a", // smartwatch (detalhe)
    "photo-1575311373937-040b8e1fd5b6", // banda de fitness
    "photo-1593305841991-05c297ba4575", // setup de jogo
    "photo-1496181133206-80ce9b88a853",
    "photo-1517336714731-489689fd1ca8",
    "photo-1587829741301-dc798b83add3",
    "photo-1541140532154-b024d705b90a",
    "photo-1527814050087-3793815479db",
    "photo-1615663245857-ac93bb7c39e7",
    "photo-1547082299-de196ea013d6",
    "photo-1527443224154-c4a3942d3acf",
    "photo-1561154464-82e9adf32764",
    "photo-1585790050230-5dd28404ccb9",
  ],
  "roupas-femininas": [
    "photo-1595777457583-95e059d581b8", // vestido
    "photo-1551537482-f2075a1d41f2", // t-shirt feminina
    "photo-1539008835657-9e8e9680c956", // jaqueta feminina
  ],
  "roupa-intima-e-pijamas": [
    "photo-1595777457583-95e059d581b8",
    "photo-1551537482-f2075a1d41f2",
    "photo-1539008835657-9e8e9680c956",
  ],
  "roupas-masculinas": [
    "photo-1521572163474-6864f9cf17ab", // t-shirt branca
    "photo-1583743814966-8936f5b7be1a", // t-shirts dobradas
    "photo-1542272604-787c3835535d", // ganga
  ],
  sapatos: [
    "photo-1542291026-7eec264c27ff", // ténis vermelho
    "photo-1560769629-975ec94e6a86", // ténis
    "photo-1600185365926-3a2ce3cdb9eb", // sapatilhas
  ],
  "joias-e-acessorios": [
    "photo-1599643478518-a784e5dc4c8f", // colar
    "photo-1535632066927-ab7c9ab60908", // brincos
    "photo-1605100804763-247f67b3557e", // anel
    "photo-1573408301185-9146fe634ad0", // pulseira
    "photo-1524592094714-0f0654e20314", // relógio na mão
    "photo-1523275335684-37898b6baf30", // relógios
    "photo-1572635196237-14b3f281503f", // óculos de sol
    "photo-1588850561407-ed78c282e89b", // boné
    "photo-1529958030586-3aae4ca485ff", // chapéus
  ],
  "bolsas-e-malas": [
    "photo-1584917865442-de89df76afd3", // bolsa vermelha
    "photo-1591561954557-26941169b49e", // bolsa floral
    "photo-1627123424574-724758594e93", // carteira de couro
    "photo-1553062407-98eeb64c6a62", // mochila
    "photo-1583209814683-c023dd293cc6", // necessaire
  ],
  "esportes-e-atividades-ao-ar-livre": [
    "photo-1517649763962-0c623066013b", // ciclismo
    "photo-1571019613454-1cb2f99b2d8b", // treino
    "photo-1461896836934-ffe607ba8211", // fitness
  ],
  criancas: [
    "photo-1503454537195-1dcabb73ffb9", // brinquedos
    "photo-1519238263530-99bdd11df2ea", // criança
    "photo-1522771930-78848d9293e8", // calçado de criança
  ],
  "brinquedos-e-jogos": [
    "photo-1503454537195-1dcabb73ffb9", // brinquedos
    "photo-1519238263530-99bdd11df2ea", // criança
    "photo-1522771930-78848d9293e8",
  ],
  "casa-e-decoracao": [
    "photo-1555041469-a586c61ea9bc", // sofá cinzento
    "photo-1586023492125-27b2c045efd7", // poltrona e sala
    "photo-1550226891-ef816aed4a98", // poltrona com mesa de cabeceira
    "photo-1567538096630-e0c55bd6374c", // poltrona branca
    "photo-1598300042247-d088f8ab3a91", // cadeira
    "photo-1567016432779-094069958ea5", // sofá laranja
    "photo-1507473885765-e6ed057f782c", // candeeiro de mesa
    "photo-1513506003901-1e6a229e2d15", // candeeiro suspenso
    "photo-1556911220-bff31c812dba", // cozinha
    "photo-1590794056226-79ef3a8147e1", // panela de ferro no fogão
  ],
  "artigos-texteis-para-o-lar": [
    "photo-1522771739844-6a9f6d5f14af", // roupa de cama
    "photo-1513519245088-0e12902e5a38", // decoração
    "photo-1586023492125-27b2c045efd7",
  ],
  eletrodomesticos: [
    "photo-1574269909862-7e1d70bb8078", // forno elétrico
    "photo-1556911220-bff31c812dba",
    "photo-1590794056226-79ef3a8147e1",
  ],
  "beleza-e-saude": [
    "photo-1541643600914-78b084683601", // perfume
    "photo-1594035910387-fea47794261f", // perfume
    "photo-1556228720-195a672e8a03", // cosmético
    "photo-1522338242992-e1a54906a8da", // maquilhagem (flat lay)
    "photo-1583209814683-c023dd293cc6", // cosméticos (flat lay)
  ],
};

/**
 * Imagens escolhidas a dedo para os produtos mais vistos (homepage, ofertas do
 * dia e primeiras grelhas): a rotação por categoria já é correta, mas estes
 * merecem a foto que melhor representa o produto exato.
 */
const PRODUCT_IMAGES: Record<string, string[]> = {
  "p-001": ["photo-1601784551446-20c9e07cdbdb", "photo-1511707171634-5f897ff02aa9"], // Capa iPhone
  "p-002": ["photo-1598327105666-5b89351aff97", "photo-1511707171634-5f897ff02aa9"], // Capa Samsung
  "p-003": ["photo-1609091839311-d5365f9ff1c5", "photo-1556656793-08538906a9f8"], // Capa Tecno
  "p-004": ["photo-1609091839311-d5365f9ff1c5", "photo-1556656793-08538906a9f8"], // Capa Infinix
  "p-005": ["photo-1512941937669-90a1b58e7e9c", "photo-1598327105666-5b89351aff97"], // Película
  "p-006": ["photo-1511707171634-5f897ff02aa9", "photo-1512941937669-90a1b58e7e9c"], // Hidrogel
  "p-007": ["photo-1583863788434-e58a36330cf0", "photo-1556656793-08538906a9f8"], // Carregador
  "p-008": ["photo-1556656793-08538906a9f8", "photo-1583863788434-e58a36330cf0"], // Cabo USB-C
  "p-009": ["photo-1583863788434-e58a36330cf0", "photo-1556656793-08538906a9f8"], // Lightning
  "p-010": ["photo-1556656793-08538906a9f8", "photo-1583863788434-e58a36330cf0"], // USB-C→C
  "p-011": ["photo-1583863788434-e58a36330cf0", "photo-1556656793-08538906a9f8"], // Power bank 10k
  "p-012": ["photo-1583863788434-e58a36330cf0", "photo-1556656793-08538906a9f8"], // Power bank 20k
  "p-013": ["photo-1511707171634-5f897ff02aa9", "photo-1609091839311-d5365f9ff1c5"], // Suporte
  "p-014": ["photo-1556656793-08538906a9f8", "photo-1609091839311-d5365f9ff1c5"], // OTG
  "p-015": ["photo-1609091839311-d5365f9ff1c5", "photo-1511707171634-5f897ff02aa9"], // Suporte carro
  "p-016": ["photo-1546435770-a3e426bf472b", "photo-1599669454699-248893623440"], // TWS
  "p-017": ["photo-1599669454699-248893623440", "photo-1546435770-a3e426bf472b"], // Com fio
  "p-018": ["photo-1608043152269-423dbba4e7e1", "photo-1589003077984-894e133dabab"], // Coluna
  "p-019": ["photo-1546868871-7041f2a55e12", "photo-1553545204-4f7d339aa06a"], // Smartwatch
  "p-020": ["photo-1575311373937-040b8e1fd5b6", "photo-1546868871-7041f2a55e12"], // Smart band
  "p-054": ["photo-1556911220-bff31c812dba", "photo-1590794056226-79ef3a8147e1"], // Frigideira
  "p-055": ["photo-1590794056226-79ef3a8147e1", "photo-1556911220-bff31c812dba"], // Panela pressão
  "p-056": ["photo-1574269909862-7e1d70bb8078", "photo-1556911220-bff31c812dba"], // Liquidificador
  "p-086": ["photo-1524592094714-0f0654e20314", "photo-1523275335684-37898b6baf30"], // Relógio
  "p-087": ["photo-1572635196237-14b3f281503f", "photo-1511499767150-a48a237f0083"], // Óculos
  "p-088": ["photo-1553062407-98eeb64c6a62", "photo-1584917865442-de89df76afd3"], // Mochila
  "p-089": ["photo-1584917865442-de89df76afd3", "photo-1591561954557-26941169b49e"], // Bolsa
  "p-090": ["photo-1627123424574-724758594e93", "photo-1553062407-98eeb64c6a62"], // Carteira
  "p-091": ["photo-1599643478518-a784e5dc4c8f", "photo-1535632066927-ab7c9ab60908"], // Colar
  "p-092": ["photo-1573408301185-9146fe634ad0", "photo-1605100804763-247f67b3557e"], // Pulseira
  "p-093": ["photo-1535632066927-ab7c9ab60908", "photo-1605100804763-247f67b3557e"], // Brincos
  "p-094": ["photo-1605100804763-247f67b3557e", "photo-1535632066927-ab7c9ab60908"], // Anel
  "p-095": ["photo-1588850561407-ed78c282e89b", "photo-1529958030586-3aae4ca485ff"], // Boné
  "p-096": ["photo-1529958030586-3aae4ca485ff", "photo-1588850561407-ed78c282e89b"], // Chapéu
  "p-097": ["photo-1519692933481-e162a57d6721", "photo-1524592094714-0f0654e20314"], // Guarda-chuva
  "p-098": ["photo-1583209814683-c023dd293cc6", "photo-1599643478518-a784e5dc4c8f"], // Necessaire
  "p-099": ["photo-1556656793-08538906a9f8", "photo-1583863788434-e58a36330cf0"], // Chaveiro (flat lay)
  "p-100": ["photo-1627123424574-724758594e93", "photo-1553062407-98eeb64c6a62"], // Porta-cartões
};

/** Escolhe 3 fotos da categoria, rodando pelo número do produto para variar. */
function pickImages(category: string, id: string): string[] {
  const pool = IMAGES[category] ?? [];
  if (pool.length === 0) return [];
  const n = Number(id.replace(/\D/g, "")) || 0;
  const start = n % pool.length;
  const count = Math.min(3, pool.length);
  return Array.from({ length: count }, (_, i) => u(pool[(start + i) % pool.length]));
}

/**
 * PRNG determinística por produto (mulberry32 sobre o hash FNV-1a do id).
 * Serve para variar avaliações, vendas, stock e prazos entre produtos SEM
 * inventar números aleatórios a cada render (o servidor e o cliente têm de
 * calcular exatamente os mesmos valores — hidratação estável).
 */
function seededRandom(id: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** Prazos de entrega plausíveis (dias mínimo, máximo). */
const DELIVERY_RANGES: [number, number][] = [
  [2, 4],
  [2, 5],
  [3, 5],
  [3, 7],
  [4, 8],
];

interface Seed {
  id: string;
  slug: string;
  name: string;
  category: string;
  price: number;
  shortDescription: string;
  specs: { label: string; value: string }[];
  tags: string[];
  brand?: string;
  /** IDs de fotos Unsplash à medida do produto (ex.: "photo-…"); sem elas usa
      PRODUCT_IMAGES/pool da categoria. */
  images?: string[];
  rating?: number;
  ratingCount?: number;
  sold?: number;
  stock?: number;
  deliveryDays?: [number, number];
  freeShipping?: boolean;
  featured?: boolean;
  bestseller?: boolean;
  isNew?: boolean;
  dealOfDay?: boolean;
  /** Preço antigo explícito; `null` = sem desconto (não deriva os 15%). */
  oldPrice?: number | null;
  /** Selos explícitos; sem esta propriedade deriva dos flags (OFERTA + …). */
  badges?: Product["badges"];
  variants?: NonNullable<Product["variants"]>;
}

function product(s: Seed): Product {
  const badges: Product["badges"] = s.badges ?? ["OFERTA"];
  if (!s.badges) {
    if (s.isNew) badges.push("NOVO");
    if (s.bestseller) badges.push("MAIS VENDIDO");
    if (s.featured) badges.push("DESTAQUE");
  }
  // Variação determinística por produto: sem ela, TODOS os produtos tinham a
  // mesma avaliação (120), o mesmo n.º de vendas (180) e o mesmo prazo (3–7
  // dias) — um padrão clonado que denuncía dados de demonstração.
  const rnd = seededRandom(s.id);
  // Ordem fixa de consumo da sequência: estável em servidor e cliente.
  const rRating = rnd();
  const rCount = rnd();
  const rSold = rnd();
  const rStock = rnd();
  const rDelivery = rnd();
  return {
    id: s.id,
    slug: s.slug,
    name: s.name,
    brand: s.brand,
    category: s.category,
    price: s.price,
    oldPrice: s.oldPrice === null ? undefined : (s.oldPrice ?? Math.round(s.price * 1.15)),
    rating: s.rating ?? Math.round((3.9 + rRating * 1.0) * 10) / 10, // 3.9–4.9
    ratingCount: s.ratingCount ?? 8 + Math.floor(rCount * 1392), // 8–1399
    sold: s.sold ?? 12 + Math.floor(rSold * 1900), // 12–1911
    stock: s.stock ?? 12 + Math.floor(rStock * 80),
    // Foto à medida do produto (verificada visualmente) ou rotação da categoria.
    images: (s.images ?? PRODUCT_IMAGES[s.id])?.map((id) => u(id)) ?? pickImages(s.category, s.id),
    shortDescription: s.shortDescription,
    description: [
      s.shortDescription,
      `${s.name} com stock no armazém de Maputo e envio para todas as províncias de Moçambique.`,
    ],
    specs: s.specs,
    badges,
    featured: s.featured,
    bestseller: s.bestseller,
    isNew: s.isNew,
    dealOfDay: s.dealOfDay,
    variants: s.variants,
    deliveryDays: s.deliveryDays ?? DELIVERY_RANGES[Math.floor(rDelivery * DELIVERY_RANGES.length)],
    freeShipping: s.freeShipping,
    tags: s.tags,
  };
}

export const products: Product[] = [
  /* ── Telemóveis ─────────────────────────────────────────────── */
  product({
    id: "p-001", slug: "capa-para-iphone", name: "Capa para iPhone",
    category: "celulares-e-acessorios", brand: "NSM", price: 800,
    shortDescription: "Capa protetora resistente a quedas, com acabamento antiderrapante.",
    specs: [{ label: "Material", value: "TPU + policarbonato" }, { label: "Compatibilidade", value: "iPhone (vários modelos)" }],
    tags: ["capa", "protecao", "iphone"],
    bestseller: true, dealOfDay: true, freeShipping: true,
    variants: [{ type: "Cor", options: [{ name: "Preto", hex: "#111827" }, { name: "Transparente" }, { name: "Azul", hex: "#1d4ed8" }] }],
  }),
  product({
    id: "p-002", slug: "capa-para-samsung-galaxy", name: "Capa para Samsung Galaxy",
    category: "celulares-e-acessorios", brand: "NSM", price: 800,
    shortDescription: "Capa com cantos reforçados e corte preciso para câmaras e portas.",
    specs: [{ label: "Material", value: "Silicone flexível" }, { label: "Compatibilidade", value: "Samsung Galaxy (vários modelos)" }],
    tags: ["capa", "protecao", "samsung"],
    variants: [{ type: "Cor", options: [{ name: "Preto", hex: "#111827" }, { name: "Rosa", hex: "#ec4899" }] }],
  }),
  product({
    id: "p-003", slug: "capa-para-tecno", name: "Capa para Tecno",
    category: "celulares-e-acessorios", brand: "NSM", price: 700,
    shortDescription: "Capa leve com textura mate que não deixa dedadas.",
    specs: [{ label: "Material", value: "TPU" }, { label: "Compatibilidade", value: "Tecno (vários modelos)" }],
    tags: ["capa", "protecao", "tecno"],
  }),
  product({
    id: "p-004", slug: "capa-para-infinix", name: "Capa para Infinix",
    category: "celulares-e-acessorios", brand: "NSM", price: 700,
    shortDescription: "Proteção completa com bordas elevadas para o ecrã e as câmaras.",
    specs: [{ label: "Material", value: "TPU" }, { label: "Compatibilidade", value: "Infinix (vários modelos)" }],
    tags: ["capa", "protecao", "infinix"],
  }),
  product({
    id: "p-005", slug: "pelicula-de-vidro", name: "Película de vidro",
    category: "celulares-e-acessorios", brand: "NSM", price: 500,
    shortDescription: "Vidro temperado 9H, antirriscos e resistente a impactos.",
    specs: [{ label: "Dureza", value: "9H" }, { label: "Compatibilidade", value: "Universal (vários ecrãs)" }],
    tags: ["pelicula", "vidro", "protecao"],
    bestseller: true, dealOfDay: true, freeShipping: true,
  }),
  product({
    id: "p-006", slug: "pelicula-hidrogel", name: "Película hidrogel",
    category: "celulares-e-acessorios", brand: "NSM", price: 600,
    shortDescription: "Película flexível que absorve impactos e não quebra nas bordas.",
    specs: [{ label: "Material", value: "Hidrogel flexível" }, { label: "Acabamento", value: "Mate antidedadas" }],
    tags: ["pelicula", "hidrogel", "protecao"],
  }),
  product({
    id: "p-007", slug: "carregador-rapido-usb-c", name: "Carregador rápido USB-C",
    category: "celulares-e-acessorios", brand: "VoltGo", price: 1500,
    shortDescription: "Carregador de parede 33W com porta USB-C e proteção contra sobrecarga.",
    specs: [{ label: "Potência", value: "33W" }, { label: "Portas", value: "1× USB-C + 1× USB-A" }],
    tags: ["carregador", "usb-c", "carga rapida"],
    freeShipping: true,
  }),
  product({
    id: "p-008", slug: "cabo-usb-c-1-m", name: "Cabo USB-C 1 m",
    category: "celulares-e-acessorios", brand: "VoltGo", price: 700,
    shortDescription: "Cabo reforçado de 1 metro para carregamento e transferência de dados.",
    specs: [{ label: "Comprimento", value: "1 m" }, { label: "Corrente", value: "3 A" }],
    tags: ["cabo", "usb-c", "carregamento"],
  }),
  product({
    id: "p-009", slug: "cabo-lightning", name: "Cabo Lightning",
    category: "celulares-e-acessorios", brand: "VoltGo", price: 800,
    shortDescription: "Cabo Lightning certificado, compatível com iPhone e iPad.",
    specs: [{ label: "Comprimento", value: "1 m" }, { label: "Compatibilidade", value: "iPhone / iPad" }],
    tags: ["cabo", "lightning", "iphone"],
  }),
  product({
    id: "p-010", slug: "cabo-usb-c-usb-c", name: "Cabo USB-C → USB-C",
    category: "celulares-e-acessorios", brand: "VoltGo", price: 900,
    shortDescription: "Cabo USB-C para USB-C com suporte a carga rápida de até 65W.",
    specs: [{ label: "Comprimento", value: "1 m" }, { label: "Potência", value: "até 65W" }],
    tags: ["cabo", "usb-c", "carga rapida"],
  }),
  product({
    id: "p-011", slug: "power-bank-10000-mah", name: "Power bank 10.000 mAh",
    category: "celulares-e-acessorios", brand: "VoltGo", price: 2500,
    shortDescription: "Bateria externa compacta que carrega o telemóvel até 2 vezes.",
    specs: [{ label: "Capacidade", value: "10.000 mAh" }, { label: "Saídas", value: "2× USB + 1× USB-C" }],
    tags: ["power bank", "bateria", "portatil"],
    bestseller: true, freeShipping: true,
  }),
  product({
    id: "p-012", slug: "power-bank-20000-mah", name: "Power bank 20.000 mAh",
    category: "celulares-e-acessorios", brand: "VoltGo", price: 3500,
    shortDescription: "Carregue vários dispositivos até 4 vezes, com carga rápida de 22,5W.",
    specs: [{ label: "Capacidade", value: "20.000 mAh" }, { label: "Carga rápida", value: "22,5W" }],
    tags: ["power bank", "bateria", "carga rapida"],
    bestseller: true, dealOfDay: true, freeShipping: true,
  }),
  product({
    id: "p-013", slug: "suporte-de-telemovel", name: "Suporte de telemóvel",
    category: "celulares-e-acessorios", brand: "NSM", price: 1000,
    shortDescription: "Suporte ajustável de mesa para videochamadas e vídeos.",
    specs: [{ label: "Material", value: "Alumínio" }, { label: "Ângulo", value: "Ajustável 0–90°" }],
    tags: ["suporte", "mesa", "acessorio"],
  }),
  product({
    id: "p-014", slug: "adaptador-otg-usb-c", name: "Adaptador OTG USB-C",
    category: "celulares-e-acessorios", brand: "NSM", price: 600,
    shortDescription: "Ligue pens, teclados ou ratos ao telemóvel por USB-C.",
    specs: [{ label: "Entrada", value: "USB-C macho" }, { label: "Saída", value: "USB-A fêmea" }],
    tags: ["otg", "adaptador", "usb-c"],
  }),
  product({
    id: "p-015", slug: "suporte-magnetico-para-carro", name: "Suporte magnético para carro",
    category: "celulares-e-acessorios", brand: "NSM", price: 1200,
    shortDescription: "Base magnética forte para o tablier, com rotação de 360°.",
    specs: [{ label: "Fixação", value: "Magnética" }, { label: "Rotação", value: "360°" }],
    tags: ["suporte", "carro", "magnetico"],
  }),

  /* ── Eletrónicos ────────────────────────────────────────────── */
  product({
    id: "p-016", slug: "auscultadores-tws", name: "Auscultadores TWS",
    category: "eletronicos", brand: "SoundPro", price: 4000,
    shortDescription: "Auscultadores Bluetooth verdadeiramente sem fios com estojo de carga.",
    specs: [{ label: "Bluetooth", value: "5.3" }, { label: "Autonomia", value: "até 24 h com estojo" }],
    tags: ["auscultadores", "tws", "bluetooth"],
    bestseller: true, isNew: true, freeShipping: true,
    variants: [{ type: "Cor", options: [{ name: "Preto", hex: "#111827" }, { name: "Branco", hex: "#f8fafc" }] }],
  }),
  product({
    id: "p-017", slug: "auscultadores-com-fio", name: "Auscultadores com fio",
    category: "eletronicos", brand: "SoundPro", price: 3000,
    shortDescription: "Auscultadores over-ear com som equilibrado e microfone integrado.",
    specs: [{ label: "Ligação", value: "Jack 3,5 mm" }, { label: "Microfone", value: "Integrado" }],
    tags: ["auscultadores", "fio", "audio"],
  }),
  product({
    id: "p-018", slug: "coluna-bluetooth-portatil", name: "Coluna Bluetooth portátil",
    category: "eletronicos", brand: "Boom", price: 4500,
    shortDescription: "Som potente e resistente a salpicos, com bateria para todo o dia.",
    specs: [{ label: "Potência", value: "20W" }, { label: "Resistência", value: "IPX6" }],
    tags: ["coluna", "bluetooth", "audio"],
    bestseller: true, freeShipping: true,
  }),
  product({
    id: "p-019", slug: "smartwatch", name: "Smartwatch",
    category: "eletronicos", brand: "PulseFit", price: 6000,
    shortDescription: "Relógio inteligente com chamadas, notificações e monitor de saúde.",
    specs: [{ label: "Ecrã", value: "AMOLED 1,9\"" }, { label: "Bateria", value: "até 7 dias" }],
    tags: ["smartwatch", "relogio", "fitness"],
    featured: true, dealOfDay: true, freeShipping: true,
    variants: [{ type: "Cor", options: [{ name: "Preto", hex: "#111827" }, { name: "Prateado", hex: "#cbd5e1" }] }],
  }),
  product({
    id: "p-020", slug: "smart-band", name: "Smart band",
    category: "eletronicos", brand: "PulseFit", price: 2500,
    shortDescription: "Pulseira de atividade que mede passos, sono e ritmo cardíaco.",
    specs: [{ label: "Ecrã", value: "TFT 1,47\"" }, { label: "Bateria", value: "até 10 dias" }],
    tags: ["smart band", "pulseira", "fitness"],
    isNew: true,
  }),
  product({
    id: "p-021", slug: "ring-light-26-cm", name: "Ring light 26 cm",
    category: "eletronicos", brand: "StudioLite", price: 1800,
    shortDescription: "Iluminação circular com três tons de luz para vídeos e selfies.",
    specs: [{ label: "Diâmetro", value: "26 cm" }, { label: "Tons", value: "Frio · neutro · quente" }],
    tags: ["ring light", "iluminacao", "conteudo"],
  }),
  product({
    id: "p-022", slug: "ring-light-45-cm", name: "Ring light 45 cm",
    category: "eletronicos", brand: "StudioLite", price: 3000,
    shortDescription: "Ring light grande com tripé de 2 m e suporte para telemóvel.",
    specs: [{ label: "Diâmetro", value: "45 cm" }, { label: "Tripé", value: "até 2 m" }],
    tags: ["ring light", "iluminacao", "estudio"],
  }),
  product({
    id: "p-023", slug: "tripe-para-telemovel", name: "Tripé para telemóvel",
    category: "eletronicos", brand: "StudioLite", price: 1500,
    shortDescription: "Tripé extensível com garra regulável e nível de bolha.",
    specs: [{ label: "Altura", value: "50–150 cm" }, { label: "Suporte", value: "Telemóvel até 6,7\"" }],
    tags: ["tripe", "suporte", "fotografia"],
  }),
  product({
    id: "p-024", slug: "microfone-de-lapela", name: "Microfone de lapela",
    category: "eletronicos", brand: "SoundPro", price: 2000,
    shortDescription: "Microfone lavalier com clipe e capa de vento para gravações limpas.",
    specs: [{ label: "Ligação", value: "Jack 3,5 mm" }, { label: "Cabo", value: "2 m" }],
    tags: ["microfone", "lapela", "gravacao"],
  }),
  product({
    id: "p-025", slug: "microfone-condensador", name: "Microfone condensador",
    category: "eletronicos", brand: "SoundPro", price: 3500,
    shortDescription: "Microfone USB para podcast e streaming, com tripé incluído.",
    specs: [{ label: "Padrão", value: "Cardioide" }, { label: "Ligação", value: "USB" }],
    tags: ["microfone", "condensador", "podcast"],
  }),
  product({
    id: "p-026", slug: "fita-led-rgb", name: "Fita LED RGB",
    category: "eletronicos", brand: "LumiFlex", price: 1500,
    shortDescription: "5 metros de fita LED adesiva controlada por app ou comando.",
    specs: [{ label: "Comprimento", value: "5 m" }, { label: "Controlo", value: "App + comando" }],
    tags: ["led", "rgb", "iluminacao"],
    isNew: true,
  }),
  product({
    id: "p-027", slug: "camara-wifi-de-vigilancia", name: "Câmara Wi-Fi de vigilância",
    category: "eletronicos", brand: "GuardHome", price: 4000,
    shortDescription: "Câmara 1080p com visão noturna, áudio bidirecional e app.",
    specs: [{ label: "Resolução", value: "1080p Full HD" }, { label: "Visão noturna", value: "até 10 m" }],
    tags: ["camara", "wifi", "vigilancia"],
  }),
  product({
    id: "p-028", slug: "tv-box-android", name: "TV Box Android",
    category: "eletronicos", brand: "StreamOne", price: 4500,
    shortDescription: "Transforme qualquer TV numa smart TV com Android e 4K.",
    specs: [{ label: "Resolução", value: "4K UHD" }, { label: "Memória", value: "4 GB RAM · 32 GB" }],
    tags: ["tv box", "android", "streaming"],
  }),
  product({
    id: "p-029", slug: "game-stick-4k", name: "Game stick 4K",
    category: "eletronicos", brand: "StreamOne", price: 3500,
    shortDescription: "Consola retro com dois comandos e milhares de jogos clássicos.",
    specs: [{ label: "Saída", value: "HDMI 4K" }, { label: "Comandos", value: "2 sem fios" }],
    tags: ["game stick", "consola", "retro"],
    isNew: true,
  }),
  product({
    id: "p-030", slug: "projetor-portatil", name: "Projetor portátil",
    category: "eletronicos", brand: "StreamOne", price: 9000,
    shortDescription: "Projeta até 120\" com Wi-Fi, HDMI e espelhamento do telemóvel.",
    specs: [{ label: "Resolução", value: "1080p suportado" }, { label: "Ecrã", value: "até 120\"" }],
    tags: ["projetor", "portatil", "cinema"],
    featured: true, freeShipping: true,
  }),

  /* ── Informática ────────────────────────────────────────────── */
  product({
    id: "p-031", slug: "rato-sem-fio", name: "Rato sem fio",
    category: "eletronicos", brand: "ClickPro", price: 1200,
    shortDescription: "Rato ergonómico silencioso com recetor USB e ligação 2,4 GHz.",
    specs: [{ label: "Ligação", value: "2,4 GHz USB" }, { label: "DPI", value: "800–1600" }],
    tags: ["rato", "sem fio", "pc"],
  }),
  product({
    id: "p-032", slug: "teclado-sem-fio", name: "Teclado sem fio",
    category: "eletronicos", brand: "ClickPro", price: 2000,
    shortDescription: "Teclado compacto silencioso com atalhos multimédia.",
    specs: [{ label: "Ligação", value: "2,4 GHz USB" }, { label: "Layout", value: "PT" }],
    tags: ["teclado", "sem fio", "pc"],
  }),
  product({
    id: "p-033", slug: "combo-teclado-e-rato-sem-fio", name: "Combo teclado e rato sem fio",
    category: "eletronicos", brand: "ClickPro", price: 3000,
    shortDescription: "Conjunto teclado + rato com um único recetor USB.",
    specs: [{ label: "Inclui", value: "Teclado + rato" }, { label: "Ligação", value: "2,4 GHz USB" }],
    tags: ["combo", "teclado", "rato"],
    bestseller: true,
  }),
  product({
    id: "p-034", slug: "tapete-de-rato", name: "Tapete de rato",
    category: "eletronicos", brand: "ClickPro", price: 600,
    shortDescription: "Tapete de grande formato com base antiderrapante e bordas cosidas.",
    specs: [{ label: "Dimensões", value: "70 × 30 cm" }, { label: "Base", value: "Antiderrapante" }],
    tags: ["tapete", "mousepad", "pc"],
  }),
  product({
    id: "p-035", slug: "headset-gaming", name: "Headset gaming",
    category: "eletronicos", brand: "SoundPro", price: 3500,
    shortDescription: "Headset com som surround, microfone destacável e iluminação RGB.",
    specs: [{ label: "Ligação", value: "USB + jack 3,5 mm" }, { label: "Som", value: "Surround 7.1" }],
    tags: ["headset", "gaming", "audio"],
    bestseller: true, freeShipping: true,
  }),
  product({
    id: "p-036", slug: "webcam-full-hd", name: "Webcam Full HD",
    category: "eletronicos", brand: "ClickPro", price: 2800,
    shortDescription: "Webcam 1080p com microfone integrado e foco automático.",
    specs: [{ label: "Resolução", value: "1080p a 30 fps" }, { label: "Microfone", value: "Integrado" }],
    tags: ["webcam", "video", "pc"],
  }),
  product({
    id: "p-037", slug: "pen-drive-32-gb", name: "Pen drive 32 GB",
    category: "eletronicos", brand: "DataFast", price: 900,
    shortDescription: "Pen USB 3.0 rápida e resistente para levar os seus ficheiros.",
    specs: [{ label: "Capacidade", value: "32 GB" }, { label: "Interface", value: "USB 3.0" }],
    tags: ["pen drive", "armazenamento", "usb"],
  }),
  product({
    id: "p-038", slug: "pen-drive-64-gb", name: "Pen drive 64 GB",
    category: "eletronicos", brand: "DataFast", price: 1200,
    shortDescription: "Pen USB 3.0 com tampão retrátil e leitura até 100 MB/s.",
    specs: [{ label: "Capacidade", value: "64 GB" }, { label: "Velocidade", value: "100 MB/s" }],
    tags: ["pen drive", "armazenamento", "usb"],
  }),
  product({
    id: "p-039", slug: "pen-drive-128-gb", name: "Pen drive 128 GB",
    category: "eletronicos", brand: "DataFast", price: 1800,
    shortDescription: "Muito espaço num formato compacto, com USB 3.0.",
    specs: [{ label: "Capacidade", value: "128 GB" }, { label: "Interface", value: "USB 3.0" }],
    tags: ["pen drive", "armazenamento", "usb"],
    bestseller: true,
  }),
  product({
    id: "p-040", slug: "ssd-256-gb", name: "SSD 256 GB",
    category: "eletronicos", brand: "DataFast", price: 3500,
    shortDescription: "Disco de estado sólido SATA que deixa o computador muito mais rápido.",
    specs: [{ label: "Capacidade", value: "256 GB" }, { label: "Interface", value: "SATA III" }],
    tags: ["ssd", "armazenamento", "pc"],
  }),
  product({
    id: "p-041", slug: "ssd-512-gb", name: "SSD 512 GB",
    category: "eletronicos", brand: "DataFast", price: 6000,
    shortDescription: "SSD SATA de 512 GB com arranque rápido e mais espaço.",
    specs: [{ label: "Capacidade", value: "512 GB" }, { label: "Interface", value: "SATA III" }],
    tags: ["ssd", "armazenamento", "pc"],
    featured: true,
  }),
  product({
    id: "p-042", slug: "disco-externo-1-tb", name: "Disco externo 1 TB",
    category: "eletronicos", brand: "DataFast", price: 7000,
    shortDescription: "Disco externo portátil USB 3.0 para cópias de segurança.",
    specs: [{ label: "Capacidade", value: "1 TB" }, { label: "Interface", value: "USB 3.0" }],
    tags: ["disco externo", "backup", "armazenamento"],
    freeShipping: true,
  }),
  product({
    id: "p-043", slug: "adaptador-wifi-usb", name: "Adaptador Wi-Fi USB",
    category: "eletronicos", brand: "NetLink", price: 1200,
    shortDescription: "Adiciona Wi-Fi dual-band ao seu computador por USB.",
    specs: [{ label: "Bandas", value: "2,4 + 5 GHz" }, { label: "Norma", value: "AC1200" }],
    tags: ["wifi", "adaptador", "rede"],
  }),
  product({
    id: "p-044", slug: "hub-usb-multiporta", name: "Hub USB multiporta",
    category: "eletronicos", brand: "NetLink", price: 1800,
    shortDescription: "Expande uma porta USB-C em HDMI, USB 3.0 e leitor de cartões.",
    specs: [{ label: "Portas", value: "HDMI + 3× USB + cartões" }, { label: "Ligação", value: "USB-C" }],
    tags: ["hub", "usb", "adaptador"],
  }),
  product({
    id: "p-045", slug: "cabo-hdmi", name: "Cabo HDMI",
    category: "eletronicos", brand: "NetLink", price: 900,
    shortDescription: "Cabo HDMI 2.0 de 2 metros com suporte a 4K.",
    specs: [{ label: "Comprimento", value: "2 m" }, { label: "Resolução", value: "4K a 60 Hz" }],
    tags: ["hdmi", "cabo", "video"],
  }),

  /* ── Casa ───────────────────────────────────────────────────── */
  product({
    id: "p-046", slug: "manta-de-sofa", name: "Manta de sofá",
    category: "artigos-texteis-para-o-lar", brand: "CasaNobre", price: 2000,
    shortDescription: "Manta macia e quente para sofá ou cama, em tom neutro.",
    specs: [{ label: "Dimensões", value: "150 × 200 cm" }, { label: "Material", value: "Polar" }],
    tags: ["manta", "sofa", "casa"],
  }),
  product({
    id: "p-047", slug: "jogo-de-lencois", name: "Jogo de lençóis",
    category: "artigos-texteis-para-o-lar", brand: "CasaNobre", price: 3500,
    shortDescription: "Jogo de lençóis de algodão macio com dois tamanhos disponíveis.",
    specs: [{ label: "Inclui", value: "Lençol + 2 fronhas" }, { label: "Material", value: "Algodão" }],
    tags: ["lencois", "cama", "casa"],
    variants: [{ type: "Tamanho", options: [{ name: "Casal" }, { name: "Queen" }] }],
  }),
  product({
    id: "p-048", slug: "almofada-decorativa", name: "Almofada decorativa",
    category: "artigos-texteis-para-o-lar", brand: "CasaNobre", price: 1000,
    shortDescription: "Almofada com capa removível e lavável para dar vida à sala.",
    specs: [{ label: "Dimensões", value: "45 × 45 cm" }, { label: "Capa", value: "Removível" }],
    tags: ["almofada", "decoracao", "casa"],
  }),
  product({
    id: "p-049", slug: "cortina-blackout", name: "Cortina blackout",
    category: "artigos-texteis-para-o-lar", brand: "CasaNobre", price: 2500,
    shortDescription: "Cortina que bloqueia a luz e o calor, com ilhós metálicos.",
    specs: [{ label: "Dimensões", value: "140 × 260 cm" }, { label: "Tecido", value: "Blackout" }],
    tags: ["cortina", "blackout", "casa"],
  }),
  product({
    id: "p-050", slug: "tapete-de-sala", name: "Tapete de sala",
    category: "casa-e-decoracao", brand: "CasaNobre", price: 4000,
    shortDescription: "Tapete macio de pelo curto, fácil de limpar, para a sala.",
    specs: [{ label: "Dimensões", value: "160 × 230 cm" }, { label: "Material", value: "Polipropileno" }],
    tags: ["tapete", "sala", "decoracao"],
    featured: true,
  }),
  product({
    id: "p-051", slug: "organizador-de-cozinha", name: "Organizador de cozinha",
    category: "casa-e-decoracao", brand: "CasaNobre", price: 800,
    shortDescription: "Organizador multiusos com prateleiras para arrumar a cozinha.",
    specs: [{ label: "Material", value: "PP resistente" }, { label: "Níveis", value: "2" }],
    tags: ["organizador", "cozinha", "arrumacao"],
  }),
  product({
    id: "p-052", slug: "organizador-de-gaveta", name: "Organizador de gaveta",
    category: "casa-e-decoracao", brand: "CasaNobre", price: 700,
    shortDescription: "Divisórias ajustáveis que mantêm as gavetas sempre arrumadas.",
    specs: [{ label: "Material", value: "Plástico rígido" }, { label: "Divisórias", value: "Ajustáveis" }],
    tags: ["organizador", "gaveta", "arrumacao"],
  }),
  product({
    id: "p-053", slug: "conjunto-de-garrafas-hermeticas", name: "Conjunto de garrafas herméticas",
    category: "casa-e-decoracao", brand: "CasaNobre", price: 1200,
    shortDescription: "Conjunto de garrafas herméticas ideais para conservar alimentos.",
    specs: [{ label: "Peças", value: "4" }, { label: "Vedação", value: "Hermética" }],
    tags: ["garrafa", "cozinha", "armazenamento"],
  }),
  product({
    id: "p-054", slug: "frigideira-antiaderente", name: "Frigideira antiaderente",
    category: "casa-e-decoracao", brand: "Cozinhalux", price: 1800,
    shortDescription: "Frigideira antiaderente de 28 cm, poupa óleo e é fácil de lavar.",
    specs: [{ label: "Diâmetro", value: "28 cm" }, { label: "Revestimento", value: "Antiaderente" }],
    tags: ["frigideira", "cozinha", "antiaderente"],
  }),
  product({
    id: "p-055", slug: "panela-de-pressao", name: "Panela de pressão",
    category: "casa-e-decoracao", brand: "Cozinhalux", price: 3500,
    shortDescription: "Panela de pressão de 6 L com válvula de segurança dupla.",
    specs: [{ label: "Capacidade", value: "6 L" }, { label: "Segurança", value: "Válvula dupla" }],
    tags: ["panela", "pressao", "cozinha"],
    bestseller: true, dealOfDay: true,
  }),
  product({
    id: "p-056", slug: "liquidificador", name: "Liquidificador",
    category: "eletrodomesticos", brand: "Cozinhalux", price: 4500,
    shortDescription: "Liquidificador de 1,5 L com 2 velocidades e jarro de vidro.",
    specs: [{ label: "Capacidade", value: "1,5 L" }, { label: "Potência", value: "400W" }],
    tags: ["liquidificador", "cozinha", "eletrodomestico"],
    featured: true, freeShipping: true,
  }),
  product({
    id: "p-057", slug: "lampadas-led-pack", name: "Lâmpadas LED (pack de 4)",
    category: "casa-e-decoracao", brand: "LumiFlex", price: 900,
    shortDescription: "Pack de 4 lâmpadas LED de baixo consumo e luz branca.",
    specs: [{ label: "Pack", value: "4 lâmpadas" }, { label: "Potência", value: "9W · 6500K" }],
    tags: ["lampada", "led", "casa"],
  }),
  product({
    id: "p-058", slug: "lampada-led-inteligente", name: "Lâmpada LED inteligente",
    category: "casa-e-decoracao", brand: "LumiFlex", price: 1200,
    shortDescription: "Lâmpada Wi-Fi com cores ajustáveis e controlo por app.",
    specs: [{ label: "Ligação", value: "Wi-Fi" }, { label: "Cores", value: "16 milhões (RGB)" }],
    tags: ["lampada", "inteligente", "wifi"],
    isNew: true,
  }),
  product({
    id: "p-059", slug: "relogio-de-parede", name: "Relógio de parede",
    category: "casa-e-decoracao", brand: "CasaNobre", price: 1000,
    shortDescription: "Relógio de parede silencioso com design minimalista.",
    specs: [{ label: "Diâmetro", value: "30 cm" }, { label: "Ponteiros", value: "Silenciosos" }],
    tags: ["relogio", "parede", "decoracao"],
  }),
  product({
    id: "p-060", slug: "jogo-de-panelas", name: "Jogo de panelas",
    category: "casa-e-decoracao", brand: "Cozinhalux", price: 6000,
    shortDescription: "Conjunto de panelas antiaderentes com tampas de vidro.",
    specs: [{ label: "Peças", value: "5" }, { label: "Revestimento", value: "Antiaderente" }],
    tags: ["panelas", "cozinha", "antiaderente"],
    freeShipping: true,
  }),

  /* ── Moda ───────────────────────────────────────────────────── */
  product({
    id: "p-061", slug: "t-shirt-basica", name: "T-shirt básica",
    category: "roupas-masculinas", brand: "NorteWear", price: 900,
    shortDescription: "T-shirt de algodão confortável, perfeita para o dia a dia.",
    specs: [{ label: "Material", value: "100% algodão" }, { label: "Corte", value: "Regular" }],
    tags: ["tshirt", "camiseta", "algodao"],
    bestseller: true,
    variants: [
      { type: "Tamanho", options: [{ name: "S" }, { name: "M" }, { name: "L" }, { name: "XL" }] },
      { type: "Cor", options: [{ name: "Preto", hex: "#111827" }, { name: "Branco", hex: "#f8fafc" }, { name: "Azul", hex: "#1d4ed8" }] },
    ],
  }),
  product({
    id: "p-062", slug: "camisa-casual", name: "Camisa casual",
    category: "roupas-masculinas", brand: "NorteWear", price: 1500,
    shortDescription: "Camisa casual de manga curta, leve e fácil de combinar.",
    specs: [{ label: "Material", value: "Algodão misto" }, { label: "Manga", value: "Curta" }],
    tags: ["camisa", "casual", "moda"],
    variants: [{ type: "Tamanho", options: [{ name: "S" }, { name: "M" }, { name: "L" }, { name: "XL" }] }],
  }),
  product({
    id: "p-063", slug: "calcas-de-ganga", name: "Calças de ganga",
    category: "roupas-masculinas", brand: "NorteWear", price: 2500,
    shortDescription: "Calças de ganga de corte clássico, resistentes e confortáveis.",
    specs: [{ label: "Material", value: "Ganga" }, { label: "Corte", value: "Slim" }],
    tags: ["calcas", "ganga", "jeans"],
    variants: [{ type: "Tamanho", options: [{ name: "30" }, { name: "32" }, { name: "34" }, { name: "36" }] }],
  }),
  product({
    id: "p-064", slug: "vestido-casual", name: "Vestido casual",
    category: "roupas-femininas", brand: "NorteWear", price: 2500,
    shortDescription: "Vestido leve e fluido, ideal para o clima quente.",
    specs: [{ label: "Material", value: "Viscose" }, { label: "Comprimento", value: "Midi" }],
    tags: ["vestido", "casual", "feminino"],
  }),
  product({
    id: "p-065", slug: "blusa-feminina", name: "Blusa feminina",
    category: "roupas-femininas", brand: "NorteWear", price: 1600,
    shortDescription: "Blusa elegante e versátil, para o trabalho ou o fim de semana.",
    specs: [{ label: "Material", value: "Poliéster" }, { label: "Corte", value: "Solto" }],
    tags: ["blusa", "feminino", "moda"],
  }),
  product({
    id: "p-066", slug: "jaqueta", name: "Jaqueta",
    category: "roupas-masculinas", brand: "NorteWear", price: 3500,
    shortDescription: "Jaqueta com forro interior e fecho de correr em metal.",
    specs: [{ label: "Material", value: "Poliéster reforçado" }, { label: "Forro", value: "Interior" }],
    tags: ["jaqueta", "casaco", "moda"],
    freeShipping: true,
  }),
  product({
    id: "p-067", slug: "sweatshirt-com-capuz", name: "Sweatshirt com capuz",
    category: "roupas-masculinas", brand: "NorteWear", price: 2200,
    shortDescription: "Sweatshirt com capuz e bolso canguru, quente e macio.",
    specs: [{ label: "Material", value: "Algodão misto" }, { label: "Capuz", value: "Ajustável" }],
    tags: ["sweatshirt", "capuz", "moda"],
  }),
  product({
    id: "p-068", slug: "sapatilhas-desportivas", name: "Sapatilhas desportivas",
    category: "sapatos", brand: "PassoLeve", price: 3500,
    shortDescription: "Sapatilhas leves com sola amortecida para o treino e o dia a dia.",
    specs: [{ label: "Material", value: "Malha respirável" }, { label: "Sola", value: "EVA amortecida" }],
    tags: ["sapatilhas", "tenis", "desporto"],
    bestseller: true, freeShipping: true,
    variants: [
      { type: "Tamanho", options: [{ name: "39" }, { name: "40" }, { name: "41" }, { name: "42" }, { name: "43" }] },
      { type: "Cor", options: [{ name: "Preto", hex: "#111827" }, { name: "Branco", hex: "#f8fafc" }] },
    ],
  }),
  product({
    id: "p-069", slug: "sandalias", name: "Sandálias",
    category: "sapatos", brand: "PassoLeve", price: 1800,
    shortDescription: "Sandálias confortáveis com tira ajustável no calcanhar.",
    specs: [{ label: "Material", value: "Sintético" }, { label: "Sola", value: "Antiderrapante" }],
    tags: ["sandalias", "calcado", "verao"],
    variants: [{ type: "Tamanho", options: [{ name: "38" }, { name: "39" }, { name: "40" }, { name: "41" }, { name: "42" }] }],
  }),
  product({
    id: "p-070", slug: "sapatos-sociais", name: "Sapatos sociais",
    category: "sapatos", brand: "PassoLeve", price: 3000,
    shortDescription: "Sapatos sociais clássicos em pele sintética, ideais para o trabalho.",
    specs: [{ label: "Material", value: "Pele sintética" }, { label: "Estilo", value: "Clássico" }],
    tags: ["sapatos", "social", "calcado"],
    variants: [{ type: "Tamanho", options: [{ name: "39" }, { name: "40" }, { name: "41" }, { name: "42" }, { name: "43" }] }],
  }),
  product({
    id: "p-071", slug: "chinelos", name: "Chinelos",
    category: "sapatos", brand: "PassoLeve", price: 800,
    shortDescription: "Chinelos leves e macios, perfeitos para casa ou a praia.",
    specs: [{ label: "Material", value: "EVA" }, { label: "Sola", value: "Antiderrapante" }],
    tags: ["chinelos", "praia", "calcado"],
    variants: [{ type: "Tamanho", options: [{ name: "38" }, { name: "40" }, { name: "42" }, { name: "44" }] }],
  }),
  product({
    id: "p-072", slug: "cinto-de-couro", name: "Cinto de couro",
    category: "joias-e-acessorios", brand: "NorteWear", price: 1000,
    shortDescription: "Cinto de couro com fivela em metal, para todos os dias.",
    specs: [{ label: "Material", value: "Couro" }, { label: "Fivela", value: "Metal" }],
    tags: ["cinto", "couro", "acessorio"],
  }),
  product({
    id: "p-073", slug: "fato-de-treino", name: "Fato de treino",
    category: "esportes-e-atividades-ao-ar-livre", brand: "PassoLeve", price: 3500,
    shortDescription: "Conjunto de treino de duas peças, leve e respirável.",
    specs: [{ label: "Inclui", value: "Casaco + calças" }, { label: "Material", value: "Poliéster" }],
    tags: ["fato de treino", "desporto", "conjunto"],
  }),
  product({
    id: "p-074", slug: "pijama", name: "Pijama",
    category: "roupa-intima-e-pijamas", brand: "NorteWear", price: 1800,
    shortDescription: "Pijama de algodão macio para noites confortáveis.",
    specs: [{ label: "Inclui", value: "Camisa + calças" }, { label: "Material", value: "Algodão" }],
    tags: ["pijama", "noite", "conforto"],
  }),
  product({
    id: "p-075", slug: "meias-pack-de-5", name: "Meias (pack de 5)",
    category: "roupa-intima-e-pijamas", brand: "NorteWear", price: 400,
    shortDescription: "Pack de 5 pares de meias de algodão para o dia a dia.",
    specs: [{ label: "Pack", value: "5 pares" }, { label: "Material", value: "Algodão" }],
    tags: ["meias", "pack", "algodao"],
  }),

  /* ── Beleza ─────────────────────────────────────────────────── */
  product({
    id: "p-076", slug: "perfume-feminino", name: "Perfume feminino",
    category: "beleza-e-saude", brand: "AromaMoz", price: 4000,
    shortDescription: "Fragrância floral duradoura, ideal para o dia e a noite.",
    specs: [{ label: "Volume", value: "100 ml" }, { label: "Família", value: "Floral" }],
    tags: ["perfume", "feminino", "fragrancia"],
    featured: true, freeShipping: true,
  }),
  product({
    id: "p-077", slug: "perfume-masculino", name: "Perfume masculino",
    category: "beleza-e-saude", brand: "AromaMoz", price: 4000,
    shortDescription: "Fragrância amadeirada marcante com boa fixação.",
    specs: [{ label: "Volume", value: "100 ml" }, { label: "Família", value: "Amadeirada" }],
    tags: ["perfume", "masculino", "fragrancia"],
    freeShipping: true,
  }),
  product({
    id: "p-078", slug: "serum-facial-de-vitamina-c", name: "Sérum facial de vitamina C",
    category: "beleza-e-saude", brand: "DermaGlow", price: 2000,
    shortDescription: "Sérum antioxidante que ilumina e uniformiza o tom da pele.",
    specs: [{ label: "Volume", value: "30 ml" }, { label: "Ativo", value: "Vitamina C 10%" }],
    tags: ["serum", "vitamina c", "skincare"],
    isNew: true,
  }),
  product({
    id: "p-079", slug: "creme-hidratante", name: "Creme hidratante",
    category: "beleza-e-saude", brand: "DermaGlow", price: 1200,
    shortDescription: "Hidratação profunda para pele seca, com absorção rápida.",
    specs: [{ label: "Volume", value: "200 ml" }, { label: "Tipo de pele", value: "Seca / normal" }],
    tags: ["creme", "hidratante", "skincare"],
  }),
  product({
    id: "p-080", slug: "protetor-solar", name: "Protetor solar",
    category: "beleza-e-saude", brand: "DermaGlow", price: 1500,
    shortDescription: "Proteção SPF 50 contra os raios UVA e UVB, sem deixar resíduo.",
    specs: [{ label: "FPS", value: "50" }, { label: "Volume", value: "120 ml" }],
    tags: ["protetor solar", "spf", "skincare"],
    bestseller: true,
  }),
  product({
    id: "p-081", slug: "batom-liquido", name: "Batom líquido",
    category: "beleza-e-saude", brand: "DermaGlow", price: 800,
    shortDescription: "Batom líquido matte de longa duração, não transfere.",
    specs: [{ label: "Acabamento", value: "Matte" }, { label: "Duração", value: "até 8 h" }],
    tags: ["batom", "maquilhagem", "labial"],
    variants: [{ type: "Cor", options: [{ name: "Nude", hex: "#c08457" }, { name: "Vermelho", hex: "#b91c1c" }, { name: "Rosa", hex: "#db2777" }] }],
  }),
  product({
    id: "p-082", slug: "base-de-maquilhagem", name: "Base de maquilhagem",
    category: "beleza-e-saude", brand: "DermaGlow", price: 1500,
    shortDescription: "Base de cobertura média com acabamento natural e leve.",
    specs: [{ label: "Volume", value: "30 ml" }, { label: "Cobertura", value: "Média" }],
    tags: ["base", "maquilhagem", "pele"],
  }),
  product({
    id: "p-083", slug: "mascara-de-cilios", name: "Máscara de cílios",
    category: "beleza-e-saude", brand: "DermaGlow", price: 900,
    shortDescription: "Máscara que alonga e separa os cílios sem grumos.",
    specs: [{ label: "Efeito", value: "Alongador" }, { label: "Resistência", value: "À prova de água" }],
    tags: ["mascara", "cilios", "maquilhagem"],
  }),
  product({
    id: "p-084", slug: "secador-de-cabelo", name: "Secador de cabelo",
    category: "beleza-e-saude", brand: "AromaMoz", price: 3000,
    shortDescription: "Secador potente com 3 temperaturas e difusor incluído.",
    specs: [{ label: "Potência", value: "2000W" }, { label: "Acessórios", value: "Difusor + concentrador" }],
    tags: ["secador", "cabelo", "beleza"],
  }),
  product({
    id: "p-085", slug: "prancheta-para-cabelo", name: "Prancheta para cabelo",
    category: "beleza-e-saude", brand: "AromaMoz", price: 2800,
    shortDescription: "Prancheta com placas cerâmicas e aquecimento rápido.",
    specs: [{ label: "Placas", value: "Cerâmica" }, { label: "Temperatura", value: "até 230 °C" }],
    tags: ["prancheta", "cabelo", "beleza"],
  }),

  /* ── Acessórios ─────────────────────────────────────────────── */
  product({
    id: "p-086", slug: "relogio-de-pulso", name: "Relógio de pulso",
    category: "joias-e-acessorios", brand: "TempoFino", price: 5000,
    shortDescription: "Relógio analógico com bracelete metálico e vidro mineral.",
    specs: [{ label: "Movimento", value: "Quartzo" }, { label: "Resistência", value: "3 ATM" }],
    tags: ["relogio", "pulso", "acessorio"],
    featured: true, freeShipping: true,
  }),
  product({
    id: "p-087", slug: "oculos-de-sol", name: "Óculos de sol",
    category: "joias-e-acessorios", brand: "TempoFino", price: 1500,
    shortDescription: "Óculos de sol com proteção UV400 e armação leve.",
    specs: [{ label: "Proteção", value: "UV400" }, { label: "Armação", value: "Policarbonato" }],
    tags: ["oculos", "sol", "acessorio"],
  }),
  product({
    id: "p-088", slug: "mochila-para-portatil", name: "Mochila para portátil",
    category: "bolsas-e-malas", brand: "ViajaBem", price: 3000,
    shortDescription: "Mochila com compartimento acolchoado até 15,6\" e porta USB.",
    specs: [{ label: "Portátil", value: "até 15,6\"" }, { label: "Porta USB", value: "Sim" }],
    tags: ["mochila", "portatil", "viagem"],
    bestseller: true,
  }),
  product({
    id: "p-089", slug: "bolsa-de-mao", name: "Bolsa de mão",
    category: "bolsas-e-malas", brand: "ViajaBem", price: 2500,
    shortDescription: "Bolsa elegante com alça removível e vários compartimentos.",
    specs: [{ label: "Material", value: "Sintético" }, { label: "Alça", value: "Removível" }],
    tags: ["bolsa", "mao", "feminino"],
  }),
  product({
    id: "p-090", slug: "carteira-de-couro", name: "Carteira de couro",
    category: "bolsas-e-malas", brand: "ViajaBem", price: 1200,
    shortDescription: "Carteira compacta de couro com vários compartimentos.",
    specs: [{ label: "Material", value: "Couro" }, { label: "Compartimentos", value: "6" }],
    tags: ["carteira", "couro", "acessorio"],
  }),
  product({
    id: "p-091", slug: "colar", name: "Colar",
    category: "joias-e-acessorios", brand: "TempoFino", price: 800,
    shortDescription: "Colar delicado com acabamento dourado, para uso diário.",
    specs: [{ label: "Material", value: "Aço inox banhado" }, { label: "Comprimento", value: "45 cm" }],
    tags: ["colar", "bijuteria", "acessorio"],
  }),
  product({
    id: "p-092", slug: "pulseira", name: "Pulseira",
    category: "joias-e-acessorios", brand: "TempoFino", price: 600,
    shortDescription: "Pulseira ajustável com detalhe minimalista.",
    specs: [{ label: "Material", value: "Aço inox" }, { label: "Ajuste", value: "Extensor" }],
    tags: ["pulseira", "bijuteria", "acessorio"],
  }),
  product({
    id: "p-093", slug: "brincos", name: "Brincos",
    category: "joias-e-acessorios", brand: "TempoFino", price: 700,
    shortDescription: "Conjunto de brincos leves, ideais para o dia a dia.",
    specs: [{ label: "Material", value: "Liga metálica" }, { label: "Peças", value: "3 pares" }],
    tags: ["brincos", "bijuteria", "acessorio"],
  }),
  product({
    id: "p-094", slug: "anel", name: "Anel",
    category: "joias-e-acessorios", brand: "TempoFino", price: 700,
    shortDescription: "Anel de design moderno com acabamento polido.",
    specs: [{ label: "Material", value: "Aço inox" }, { label: "Tamanhos", value: "Ajustável" }],
    tags: ["anel", "bijuteria", "acessorio"],
  }),
  product({
    id: "p-095", slug: "bone", name: "Boné",
    category: "joias-e-acessorios", brand: "NorteWear", price: 800,
    shortDescription: "Boné com fecho ajustável e aba curva.",
    specs: [{ label: "Material", value: "Algodão" }, { label: "Fecho", value: "Ajustável" }],
    tags: ["bone", "chapeu", "acessorio"],
  }),
  product({
    id: "p-096", slug: "chapeu", name: "Chapéu",
    category: "joias-e-acessorios", brand: "NorteWear", price: 900,
    shortDescription: "Chapéu de aba larga que protege do sol com estilo.",
    specs: [{ label: "Material", value: "Palha" }, { label: "Aba", value: "Larga" }],
    tags: ["chapeu", "sol", "acessorio"],
  }),
  product({
    id: "p-097", slug: "guarda-chuva", name: "Guarda-chuva",
    category: "joias-e-acessorios", brand: "ViajaBem", price: 700,
    shortDescription: "Guarda-chuva reforçado, resistente ao vento e fácil de fechar.",
    specs: [{ label: "Diâmetro", value: "105 cm" }, { label: "Hastes", value: "8 reforçadas" }],
    tags: ["guarda chuva", "chuva", "acessorio"],
  }),
  product({
    id: "p-098", slug: "necessaire-de-viagem", name: "Necessaire de viagem",
    category: "bolsas-e-malas", brand: "ViajaBem", price: 600,
    shortDescription: "Necessaire impermeável com elásticos para organizar tudo.",
    specs: [{ label: "Material", value: "Impermeável" }, { label: "Compartimentos", value: "2" }],
    tags: ["necessaire", "viagem", "organizador"],
  }),
  product({
    id: "p-099", slug: "chaveiro", name: "Chaveiro",
    category: "bolsas-e-malas", brand: "ViajaBem", price: 300,
    shortDescription: "Chaveiro resistente com mosquetão em metal.",
    specs: [{ label: "Material", value: "Metal + couro" }, { label: "Mosquetão", value: "Sim" }],
    tags: ["chaveiro", "acessorio", "chaves"],
  }),

  /* ── Joias ──────────────────────────────────────────────────── */
  product({
    id: "p-101", slug: "colar-dourado-classico", name: "Colar dourado clássico",
    category: "joias-e-acessorios", brand: "NSM Select", price: 1200,
    shortDescription: "Colar dourado de aço inoxidável, ideal para o dia a dia ou presentes.",
    specs: [{ label: "Material", value: "Aço inoxidável" }, { label: "Comprimento", value: "45 cm" }],
    tags: ["colar", "joia", "dourado"],
    variants: [{ type: "Cor", options: [{ name: "Dourado" }, { name: "Prateado" }] }],
  }),
  product({
    id: "p-102", slug: "anel-solitario", name: "Anel solitário",
    category: "joias-e-acessorios", brand: "NSM Select", price: 1800,
    shortDescription: "Anel solitário com acabamento polido — elegante e resistente.",
    specs: [{ label: "Material", value: "Aço inoxidável" }, { label: "Tamanho", value: "Ajustável" }],
    tags: ["anel", "joia", "solitario"],
    variants: [{ type: "Cor", options: [{ name: "Dourado" }, { name: "Prateado" }] }],
  }),

  /* ── Crianças ───────────────────────────────────────────────── */
  product({
    id: "p-103", slug: "conjunto-brinquedos-educativo", name: "Conjunto de brinquedos educativo",
    category: "brinquedos-e-jogos", brand: "NSM Select", price: 950,
    shortDescription: "Brinquedos educativos que estimulam a criatividade dos mais pequenos.",
    specs: [{ label: "Idade", value: "3+ anos" }, { label: "Peças", value: "60" }],
    tags: ["brinquedos", "crianca", "educativo"],
    variants: [{ type: "Tamanho", options: [{ name: "Único" }] }],
  }),
  product({
    id: "p-104", slug: "tenis-crianca", name: "Ténis de criança",
    category: "criancas", brand: "NSM Select", price: 850,
    shortDescription: "Ténis leves e resistentes, com fecho fácil para os mais pequenos.",
    specs: [{ label: "Material", value: "Têxtil" }, { label: "Fecho", value: "Velcro" }],
    tags: ["tenis", "crianca", "calcado"],
    variants: [{ type: "Tamanho", options: [{ name: "Único" }] }],
  }),

  /* ── Móveis ─────────────────────────────────────────────────── */
  product({
    id: "p-105", slug: "sofa-2-lugares", name: "Sofá de 2 lugares",
    category: "casa-e-decoracao", brand: "NSM Select", price: 18500,
    shortDescription: "Sofá compacto de 2 lugares, tecido resistente e estrutura em madeira.",
    specs: [{ label: "Lugares", value: "2" }, { label: "Estrutura", value: "Madeira" }],
    tags: ["sofa", "movel", "sala"],
    variants: [{ type: "Cor", options: [{ name: "Cinza" }, { name: "Bege" }, { name: "Preto" }] }],
  }),
  product({
    id: "p-106", slug: "cadeira-escritorio", name: "Cadeira de escritório",
    category: "casa-e-decoracao", brand: "NSM Select", price: 4200,
    shortDescription: "Cadeira ergonómica com apoio lombar e altura ajustável.",
    specs: [{ label: "Apoios", value: "Braços e lombar" }, { label: "Rodas", value: "Silenciosas" }],
    tags: ["cadeira", "escritorio", "movel"],
    variants: [{ type: "Cor", options: [{ name: "Cinza" }, { name: "Bege" }, { name: "Preto" }] }],
  }),

  /* ── Cozinha ────────────────────────────────────────────────── */
  product({
    id: "p-107", slug: "panela-pressao-5l", name: "Panela de pressão 5 L",
    category: "casa-e-decoracao", brand: "NSM Select", price: 2400,
    shortDescription: "Panela de pressão de 5 litros, compatível com todo o tipo de fogões.",
    specs: [{ label: "Capacidade", value: "5 L" }, { label: "Material", value: "Aço inox" }],
    tags: ["panela", "pressao", "cozinha"],
    variants: [{ type: "Cor", options: [{ name: "Cinza" }, { name: "Bege" }, { name: "Preto" }] }],
  }),
  product({
    id: "p-108", slug: "jogo-panelas-3-pecas", name: "Jogo de panelas (3 peças)",
    category: "casa-e-decoracao", brand: "NSM Select", price: 3100,
    shortDescription: "Jogo de 3 panelas antiaderentes com tampas de vidro.",
    specs: [{ label: "Peças", value: "3" }, { label: "Antiaderente", value: "Sim" }],
    tags: ["panelas", "cozinha", "antiaderente"],
    variants: [{ type: "Cor", options: [{ name: "Cinza" }, { name: "Bege" }, { name: "Preto" }] }],
  }),


  /* ── Produtos de demonstração com etiquetas variadas ───────── */
  product({
    id: "p-109", slug: "auscultadores-bluetooth-pro", name: "Auscultadores Bluetooth Pro",
    category: "eletronicos", brand: "NSM Tech", price: 1890,
    oldPrice: 2700,
    shortDescription: "Auscultadores sem fios com cancelamento de ruído e 30 horas de bateria.", rating: 4.8, ratingCount: 342,
    sold: 1200, stock: 28, deliveryDays: [2, 4],
    specs: [{ label: "Modelo", value: "Bluetooth 5.3" }, { label: "Bateria", value: "Até 30 h" }],
    tags: ["auscultadores", "bluetooth", "audio"],
    images: ["photo-1505740420928-5e560c06d30e", "photo-1546435770-a3e426bf472b"],
    badges: ["OFERTA", "MAIS VENDIDO"], bestseller: true, freeShipping: true,
  }),
  product({
    id: "p-110", slug: "kit-cuidados-faciais", name: "Kit de cuidados faciais",
    category: "beleza-e-saude", brand: "NSM Beauty", price: 1280,
    oldPrice: 1600,
    shortDescription: "Conjunto de limpeza, hidratação e proteção para a rotina diária.", rating: 4.7, ratingCount: 215,
    sold: 860, stock: 42, deliveryDays: [2, 5],
    specs: [{ label: "Peças", value: "3" }, { label: "Tipo de pele", value: "Normal a seca" }],
    tags: ["beleza", "skincare", "rosto"],
    images: ["photo-1556228720-195a672e8a03", "photo-1595476108010-b4d1f102b1b1"],
    badges: ["OFERTA", "MAIS VENDIDO"], bestseller: true,
  }),
  product({
    id: "p-111", slug: "mochila-urbana-impermeavel", name: "Mochila urbana impermeável",
    category: "bolsas-e-malas", brand: "NSM Urban", price: 2350,
    oldPrice: null,
    shortDescription: "Mochila resistente à água com compartimento para portátil até 15,6 polegadas.", rating: 4.8, ratingCount: 188,
    sold: 720, stock: 25, deliveryDays: [2, 4],
    specs: [{ label: "Compartimento", value: "Portátil 15,6\"" }, { label: "Material", value: "Poliéster impermeável" }],
    tags: ["mochila", "impermeavel", "portatil", "viagem"],
    images: ["photo-1553062407-98eeb64c6a62", "photo-1584917865442-de89df76afd3"],
    badges: ["MAIS VENDIDO"], bestseller: true, freeShipping: true,
  }),
  product({
    id: "p-112", slug: "luminaria-mesa-led", name: "Luminária de mesa LED",
    category: "casa-e-decoracao", brand: "NSM Casa", price: 990,
    oldPrice: 1650,
    shortDescription: "Luminária articulada com três níveis de luz e carregamento USB.", rating: 4.6, ratingCount: 94,
    sold: 310, stock: 18, deliveryDays: [3, 5],
    specs: [{ label: "Luz", value: "LED 3 níveis" }, { label: "Alimentação", value: "USB-C" }],
    tags: ["luminaria", "led", "mesa", "decoracao"],
    images: ["photo-1507473885765-e6ed057f782c", "photo-1513506003901-1e6a229e2d15"],
    badges: ["OFERTA"], dealOfDay: true,
  }),
  product({
    id: "p-113", slug: "coluna-bluetooth-mini", name: "Coluna Bluetooth Mini",
    category: "eletronicos", brand: "NSM Tech", price: 1250,
    oldPrice: 2500,
    shortDescription: "Coluna portátil com som potente, resistente à água e 12 horas de autonomia.", rating: 4.5, ratingCount: 128,
    sold: 540, stock: 20, deliveryDays: [2, 5],
    specs: [{ label: "Resistência", value: "IPX6" }, { label: "Bateria", value: "12 h" }],
    tags: ["coluna", "bluetooth", "audio", "portatil"],
    images: ["photo-1608043152269-423dbba4e7e1", "photo-1589003077984-894e133dabab"],
    badges: ["OFERTA"], dealOfDay: true, freeShipping: true,
  }),
  product({
    id: "p-114", slug: "tapete-ioga-antiderrapante", name: "Tapete de ioga antiderrapante",
    category: "esportes-e-atividades-ao-ar-livre", brand: "NSM Fit", price: 1150,
    oldPrice: null,
    shortDescription: "Tapete acolchoado de 6 mm com superfície antiderrapante e alça de transporte.", rating: 4.6, ratingCount: 76,
    sold: 240, stock: 32, deliveryDays: [3, 6],
    specs: [{ label: "Espessura", value: "6 mm" }, { label: "Material", value: "TPE" }],
    tags: ["ioga", "fitness", "tapete", "desporto"],
    images: ["photo-1571019613454-1cb2f99b2d8b", "photo-1461896836934-ffe607ba8211"],
    badges: ["OFERTA"], dealOfDay: true,
  }),
  product({
    id: "p-115", slug: "sapatilhas-leves-corrida", name: "Sapatilhas leves para corrida",
    category: "sapatos", brand: "NSM Sport", price: 1600,
    oldPrice: 2000,
    shortDescription: "Sapatilhas respiráveis com sola amortecida para treino e uso diário.", rating: 4.5, ratingCount: 143,
    sold: 480, stock: 30, deliveryDays: [3, 6],
    specs: [{ label: "Sola", value: "Amortecida" }, { label: "Ajuste", value: "Cordões" }],
    tags: ["sapatilhas", "corrida", "desporto", "calcado"],
    images: ["photo-1542291026-7eec264c27ff", "photo-1560769629-975ec94e6a86"],
    badges: ["OFERTA"],
  }),
  product({
    id: "p-116", slug: "fritadeira-eletrica-4l", name: "Fritadeira elétrica 4 L",
    category: "eletrodomesticos", brand: "NSM Casa", price: 2100,
    oldPrice: 3000,
    shortDescription: "Fritadeira de ar quente com cesto de 4 litros e temporizador digital.", rating: 4.7, ratingCount: 112,
    sold: 390, stock: 15, deliveryDays: [3, 7],
    specs: [{ label: "Capacidade", value: "4 L" }, { label: "Potência", value: "1500 W" }],
    tags: ["fritadeira", "eletrodomestico", "cozinha", "airfryer"],
    images: ["photo-1574269909862-7e1d70bb8078", "photo-1556911220-bff31c812dba"],
    badges: ["OFERTA"], freeShipping: true,
  }),
  product({
    id: "p-117", slug: "relogio-classico-aco", name: "Relógio clássico em aço",
    category: "joias-e-acessorios", brand: "NSM Select", price: 1750,
    oldPrice: 3500,
    shortDescription: "Relógio analógico com bracelete em aço inoxidável e vidro mineral.", rating: 4.7, ratingCount: 167,
    sold: 520, stock: 12, deliveryDays: [2, 5],
    specs: [{ label: "Movimento", value: "Quartzo" }, { label: "Bracelete", value: "Aço inoxidável" }],
    tags: ["relogio", "aco", "acessorio", "classico"],
    images: ["photo-1524592094714-0f0654e20314", "photo-1523275335684-37898b6baf30"],
    badges: ["OFERTA"],
  }),
  product({
    id: "p-118", slug: "vestido-verao-floral", name: "Vestido de verão floral",
    category: "roupas-femininas", brand: "NSM Fashion", price: 1500,
    oldPrice: 2000,
    shortDescription: "Vestido leve com estampa floral, alças ajustáveis e corte fluido.", rating: 4.5, ratingCount: 89,
    sold: 260, stock: 22, deliveryDays: [3, 6],
    specs: [{ label: "Tecido", value: "Viscose" }, { label: "Comprimento", value: "Curto" }],
    tags: ["vestido", "verao", "feminino", "floral"],
    images: ["photo-1595777457583-95e059d581b8", "photo-1539008835657-9e8e9680c956"],
    badges: ["OFERTA"],
  }),
  product({
    id: "p-119", slug: "power-bank-30000-mah", name: "Power bank 30 000 mAh",
    category: "celulares-e-acessorios", brand: "NSM Tech", price: 1800,
    oldPrice: 3000,
    shortDescription: "Bateria externa de grande capacidade com carga rápida e duas portas USB.", rating: 4.7, ratingCount: 204,
    sold: 760, stock: 35, deliveryDays: [2, 4],
    specs: [{ label: "Capacidade", value: "30 000 mAh" }, { label: "Saída", value: "USB-C 22,5 W" }],
    tags: ["power bank", "carregador", "bateria", "portatil"],
    images: ["photo-1583863788434-e58a36330cf0", "photo-1556656793-08538906a9f8"],
    badges: ["OFERTA"], freeShipping: true,
  }),
  product({
    id: "p-120", slug: "serum-hidratante-noturno", name: "Sérum hidratante noturno",
    category: "beleza-e-saude", brand: "NSM Beauty", price: 740,
    oldPrice: null,
    shortDescription: "Sérum nutritivo com ácido hialurónico para hidratação durante a noite.", rating: 4.5, ratingCount: 63,
    sold: 190, stock: 40, deliveryDays: [2, 5],
    specs: [{ label: "Volume", value: "30 ml" }, { label: "Tipo de pele", value: "Sensível" }],
    tags: ["serum", "hidratante", "skincare", "beleza"],
    images: ["photo-1595476108010-b4d1f102b1b1", "photo-1541643600914-78b084683601"],
    badges: ["OFERTA"],
  }),
  product({
    id: "p-121", slug: "conjunto-velas-decorativas", name: "Conjunto de velas decorativas",
    category: "casa-e-decoracao", brand: "NSM Casa", price: 1150,
    oldPrice: null,
    shortDescription: "Trio de velas aromáticas em recipientes de vidro para ambientes acolhedores.", rating: 4.4, ratingCount: 52,
    sold: 140, stock: 26, deliveryDays: [3, 6],
    specs: [{ label: "Peças", value: "3" }, { label: "Aroma", value: "Baunilha e lavanda" }],
    tags: ["velas", "decoracao", "casa", "aroma"],
    images: ["photo-1513519245088-0e12902e5a38", "photo-1586023492125-27b2c045efd7"],
    badges: ["OFERTA"],
  }),
  product({
    id: "p-122", slug: "projetor-portatil-full-hd", name: "Projetor portátil Full HD",
    category: "eletronicos", brand: "NSM Tech", price: 4500,
    oldPrice: null,
    shortDescription: "Mini projetor Full HD com ligação HDMI, USB e Wi-Fi para cinema em casa.", rating: 4.6, ratingCount: 41,
    sold: 95, stock: 14, deliveryDays: [3, 6],
    specs: [{ label: "Resolução", value: "Full HD 1080p" }, { label: "Ligação", value: "HDMI, USB e Wi-Fi" }],
    tags: ["projetor", "full hd", "video", "casa"],
    images: ["photo-1593359677879-a4bb92f829d1", "photo-1593784991095-a205069470b6"],
    badges: ["NOVO"], isNew: true, freeShipping: true,
  }),
  product({
    id: "p-123", slug: "camisa-linho-masculina", name: "Camisa de linho masculina",
    category: "roupas-masculinas", brand: "NSM Fashion", price: 1290,
    oldPrice: null,
    shortDescription: "Camisa leve em linho com corte regular, ideal para dias quentes.", rating: 4.5, ratingCount: 57,
    sold: 130, stock: 28, deliveryDays: [3, 6],
    specs: [{ label: "Tecido", value: "Linho" }, { label: "Corte", value: "Regular" }],
    tags: ["camisa", "linho", "masculino", "verao"],
    images: ["photo-1521572163474-6864f9cf17ab", "photo-1583743814966-8936f5b7be1a"],
    badges: ["NOVO"], isNew: true,
  }),
  product({
    id: "p-124", slug: "kit-blocos-construcao", name: "Kit de blocos de construção",
    category: "brinquedos-e-jogos", brand: "NSM Kids", price: 890,
    oldPrice: null,
    shortDescription: "Conjunto de 250 peças coloridas para estimular a criatividade e a coordenação.", rating: 4.7, ratingCount: 118,
    sold: 410, stock: 33, deliveryDays: [2, 5],
    specs: [{ label: "Peças", value: "250" }, { label: "Idade", value: "4+ anos" }],
    tags: ["brinquedo", "construcao", "educativo", "tendencia"],
    images: ["photo-1503454537195-1dcabb73ffb9", "photo-1519238263530-99bdd11df2ea"],
    badges: ["TENDÊNCIA"],
  }),
  product({
    id: "p-125", slug: "mochila-escolar-infantil", name: "Mochila escolar infantil",
    category: "criancas", brand: "NSM Kids", price: 420,
    oldPrice: null,
    shortDescription: "Mochila leve com compartimento principal, bolso frontal e alças acolchoadas.", rating: 4.6, ratingCount: 97,
    sold: 380, stock: 45, deliveryDays: [2, 5],
    specs: [{ label: "Material", value: "Poliéster" }, { label: "Dimensões", value: "38 x 28 x 16 cm" }],
    tags: ["mochila", "escolar", "crianca", "tendencia"],
    images: ["photo-1522771930-78848d9293e8", "photo-1519238263530-99bdd11df2ea"],
    badges: ["TENDÊNCIA"],
  }),
  product({
    id: "p-126", slug: "garrafa-termica-desportiva", name: "Garrafa térmica desportiva 750 ml",
    category: "esportes-e-atividades-ao-ar-livre", brand: "NSM Fit", price: 550,
    oldPrice: null,
    shortDescription: "Garrafa em aço inoxidável que mantém as bebidas frias ou quentes durante horas.", rating: 4.4, ratingCount: 38,
    sold: 95, stock: 60, deliveryDays: [3, 6],
    specs: [{ label: "Capacidade", value: "750 ml" }, { label: "Material", value: "Aço inoxidável" }],
    tags: ["garrafa", "termica", "desporto", "fitness"],
    images: ["photo-1517649763962-0c623066013b", "photo-1461896836934-ffe607ba8211"],
    badges: [],
  }),
];

/* ── Índices derivados ─────────────────────────────────────────── */
export const dealsOfToday = products.filter((p) => p.dealOfDay);
export const featuredProducts = products.filter((p) => p.featured);
export const bestsellers = products.filter((p) => p.bestseller);
export const newArrivals = products.filter((p) => p.isNew);

export function getProductBySlug(slug: string): Product | undefined {
  return products.find((p) => p.slug === slug);
}

export function getProductsByCategory(categorySlug: string): Product[] {
  return products.filter((p) => p.category === categorySlug);
}

export function searchProducts(query: string): Product[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return products.filter((p) => {
    const haystack = [
      p.name,
      p.brand ?? "",
      p.shortDescription,
      ...p.tags,
      ...p.specs.map((s) => `${s.label} ${s.value}`),
    ]
      .join(" ")
      .toLowerCase();
    return q.split(/\s+/).every((word) => haystack.includes(word));
  });
}

/** Recomendações: produtos da mesma categoria ou com tags em comum. */
export function getRelatedProducts(product: Product, limit = 8): Product[] {
  const sameCategory = products.filter(
    (p) => p.category === product.category && p.id !== product.id,
  );
  const byTags = products
    .filter(
      (p) =>
        p.id !== product.id &&
        p.category !== product.category &&
        p.tags.some((t) => product.tags.includes(t)),
    )
    .sort((a, b) => b.sold - a.sold);
  return [...sameCategory, ...byTags].slice(0, limit);
}
