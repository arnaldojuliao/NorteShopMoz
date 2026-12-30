/* ────────────────────────────────────────────────────────────────
   NS · NorteShopMoz — Domain types
   Estes tipos espelham o contrato REST que o backend Spring Boot
   deverá expor no futuro. A camada de dados (lib/repo) é o único
   ponto de troca entre dados locais e a API real.
   ──────────────────────────────────────────────────────────────── */

export type Badge = "NOVO" | "OFERTA" | "MAIS VENDIDO" | "DESTAQUE" | "TENDÊNCIA";

export interface VariantOption {
  name: string;
  hex?: string;
}

export interface ProductVariant {
  /** Tipo de variante: "Cor", "Tamanho", "Metros", … */
  type: string;
  options: VariantOption[];
}

export interface ProductSpec {
  label: string;
  value: string;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  brand?: string;
  category: string; // slug da categoria
  price: number; // Meticais
  oldPrice?: number;
  rating: number; // 0–5
  ratingCount: number;
  sold: number;
  stock: number;
  images: string[];
  shortDescription: string;
  description: string[];
  specs: ProductSpec[];
  badges: Badge[];
  featured?: boolean;
  bestseller?: boolean;
  isNew?: boolean;
  dealOfDay?: boolean;
  /** Tendência (vendas/visitas a subir) — também aceite via selo/tag. */
  trending?: boolean;
  variants?: ProductVariant[];
  deliveryDays: [number, number];
  freeShipping?: boolean;
  tags: string[];
  /**
   * Momento em que o produto entrou no catálogo (ISO). Define a ordem por
   * omissão da loja: o mais recente fica em cima. Opcional porque os dados
   * locais de fallback (src/lib/data) não têm carimbo.
   */
  createdAt?: string;
}

export interface CategoryRef {
  slug: string;
  name: string;
}

export interface Category {
  /** UUID público (quando devolvido pela API). */
  id?: string;
  slug: string;
  name: string;
  emoji: string;
  image: string;
  description: string;
  parentSlug?: string | null;
  level?: number;
  displayOrder?: number;
  active?: boolean;
  featured?: boolean;
  collection?: boolean;
  productCount?: number;
  createdAt?: string;
  updatedAt?: string;
  /** Caminho da raiz até à categoria (breadcrumbs). */
  path?: CategoryRef[];
  children?: Category[];
  leaf?: boolean;
}

export interface CategoryProductsPage {
  items: Product[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
  hasNext: boolean;
}

export interface Review {
  id: string;
  author: string;
  rating: number;
  date: string;
  title: string;
  comment: string;
  verified: boolean;
}

export interface CartItem {
  productId: string;
  slug: string;
  name: string;
  image: string;
  price: number;
  oldPrice?: number;
  qty: number;
  variant?: string;
  freeShipping?: boolean;
  /** Stock disponível no momento em que foi adicionado (limite local). */
  stock?: number;
}

export interface Province {
  name: string;
  fee: number;
  days: [number, number];
}

export type OrderStatus =
  | "Aguarda pagamento"
  | "Pedido recebido"
  | "Pagamento confirmado"
  | "Em preparação"
  | "Enviado"
  | "Em trânsito"
  | "Entregue"
  | "Cancelado";

/** Cupão promocional. O `discount` só vem preenchido na validação (checkout). */
export interface Coupon {
  id?: number;
  code: string;
  /** `PERCENT` (descontoValue em %) ou `FIXED` (em MT). */
  discountType: string;
  discountValue: number;
  /** Subtotal mínimo para o cupão ser válido (MT). */
  minimumSubtotal?: number;
  /** ISO instant — ausente significa sem validade. */
  expiresAt?: string;
  active?: boolean;
  /** 0 = sem limite de utilizações. */
  usageLimit?: number;
  usedCount?: number;
  /** Desconto já calculado para o subtotal atual (MT). */
  discount?: number;
}

export interface OrderItem {
  productId: string;
  slug: string;
  name: string;
  image: string;
  price: number;
  qty: number;
  variant?: string;
}

export interface OrderAddress {
  fullName: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  province: string;
  notes?: string;
}

export interface Order {
  id: string;
  date: string;
  items: OrderItem[];
  subtotal: number;
  shipping: number;
  discount: number;
  total: number;
  status: OrderStatus;
  address: OrderAddress;
  paymentMethod: string;
  /** Referência da cobrança online (M-Pesa/e-Mola/mKesh/cartão) — opcional. */
  paymentReference?: string;
  /**
   * URL da página de pagamento do provedor (Debito Pay), devolvida pelo gateway
   * na criação (cartão). Persistida desde a V12: fica disponível no histórico e
   * na página do pedido.
   */
  checkoutUrl?: string;
  /** Código do cupão aplicado ao pedido — opcional. */
  couponCode?: string;
  /** Código de rastreamento do envio (definido pela operação) — opcional. */
  trackingCode?: string;
  /** Momento em que o pedido foi entregue (ISO) — base da janela de devolução. */
  deliveredAt?: string;
}

export interface UserProfile {
  fullName: string;
  email: string;
  phone: string;
  /** Foto de perfil (data URL) — opcional. */
  avatar?: string;
}

export interface AddressBookEntry {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  address: string;
  city: string;
  province: string;
  /** Bairro/zona (opcional). */
  neighborhood?: string;
  /** Ponto de referência para o entregador (opcional). */
  reference?: string;
  isDefault: boolean;
  /** Coordenadas GPS (para o entregador) — opcional. */
  coords?: { lat: number; lng: number };
}

export interface PaymentMethod {
  id: string;
  name: string;
  description: string;
  available: boolean;
  badge?: string;
  /** Método pago online no checkout — exige dados extra. */
  paidOnline?: boolean;
  needsPhone?: boolean;
  needsCard?: boolean;
}
