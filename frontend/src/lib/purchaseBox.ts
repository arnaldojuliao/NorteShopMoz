/**
 * Progresso da caixa de compras do cabeçalho.
 *
 * Cada compra concluída no checkout enche a caixa como água. Ao fim de
 * `PURCHASES_PER_CYCLE` compras a caixa chega ao topo, o ícone faz a animação
 * de envio e o ciclo recomeça vazio. O total fica guardado no dispositivo para
 * o progresso sobreviver a recargas e navegação entre páginas.
 */

export const PURCHASE_BOX_STORAGE_KEY = "nsm:purchase-box-total";
export const PURCHASE_BOX_EVENT = "nsm:purchase-box";

/** Quantas compras são necessárias para encher a caixa por completo. */
export const PURCHASES_PER_CYCLE = 4;

/** Tempo para o líquido terminar de subir antes da animação de envio. */
export const FILL_COMPLETE_DELAY_MS = 700;

/** Duração da animação de envio (o ícone aumenta de tamanho e salta). */
export const SHIPPING_ANIMATION_MS = 1600;

export interface PurchaseBoxDetail {
  /** 0..1 — quando `shipping` é true, vale 1 (cheia até ao topo). */
  progress: number;
  /** True quando esta compra completou o ciclo e a caixa vai ser enviada. */
  shipping: boolean;
  totalPurchases: number;
}

/** Total de compras registadas neste dispositivo. */
export function getPurchaseBoxTotal(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(PURCHASE_BOX_STORAGE_KEY);
    const total = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(total) && total > 0 ? total : 0;
  } catch {
    return 0;
  }
}

/** Nível atual de enchimento (0..1), derivado do total de compras. */
export function getPurchaseBoxProgress(total = getPurchaseBoxTotal()): number {
  const remainder = total % PURCHASES_PER_CYCLE;
  return remainder / PURCHASES_PER_CYCLE;
}

/**
 * Regista uma compra concluída e avisa os ícones montados no cabeçalho.
 * Devolve o detalhe emitido (útil em testes e para quem chama).
 */
export function recordPurchase(): PurchaseBoxDetail {
  if (typeof window === "undefined") {
    return { progress: 0, shipping: false, totalPurchases: 0 };
  }

  const totalPurchases = getPurchaseBoxTotal() + 1;
  try {
    window.localStorage.setItem(PURCHASE_BOX_STORAGE_KEY, String(totalPurchases));
  } catch {
    // Sem armazenamento (modo privado): a animação desta sessão continua.
  }

  const remainder = totalPurchases % PURCHASES_PER_CYCLE;
  const shipping = remainder === 0;
  const progress = shipping ? 1 : remainder / PURCHASES_PER_CYCLE;
  const detail: PurchaseBoxDetail = { progress, shipping, totalPurchases };

  window.dispatchEvent(
    new CustomEvent<PurchaseBoxDetail>(PURCHASE_BOX_EVENT, { detail }),
  );
  return detail;
}
