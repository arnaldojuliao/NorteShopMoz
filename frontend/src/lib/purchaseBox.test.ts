// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PURCHASE_BOX_EVENT,
  PURCHASE_BOX_STORAGE_KEY,
  PURCHASES_PER_CYCLE,
  getPurchaseBoxProgress,
  getPurchaseBoxTotal,
  recordPurchase,
  type PurchaseBoxDetail,
} from "./purchaseBox";

describe("purchaseBox", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("começa vazia e enche 1/4 a cada compra", () => {
    expect(getPurchaseBoxProgress()).toBe(0);
    expect(getPurchaseBoxTotal()).toBe(0);

    const first = recordPurchase();
    expect(first).toEqual({ progress: 0.25, shipping: false, totalPurchases: 1 });
    expect(getPurchaseBoxProgress()).toBe(0.25);
    expect(window.localStorage.getItem(PURCHASE_BOX_STORAGE_KEY)).toBe("1");

    expect(recordPurchase().progress).toBe(0.5);
    expect(recordPurchase().progress).toBe(0.75);
  });

  it("ao chegar ao topo avisa o envio e recomeça o ciclo", () => {
    for (let i = 1; i < PURCHASES_PER_CYCLE; i += 1) recordPurchase();

    const handler = vi.fn<(event: Event) => void>();
    window.addEventListener(PURCHASE_BOX_EVENT, handler);
    const full = recordPurchase();
    window.removeEventListener(PURCHASE_BOX_EVENT, handler);

    expect(full).toEqual({ progress: 1, shipping: true, totalPurchases: PURCHASES_PER_CYCLE });
    expect(getPurchaseBoxTotal()).toBe(PURCHASES_PER_CYCLE);
    expect(getPurchaseBoxProgress()).toBe(0);
    expect(handler).toHaveBeenCalledTimes(1);
    const detail = (handler.mock.calls[0][0] as CustomEvent<PurchaseBoxDetail>).detail;
    expect(detail.shipping).toBe(true);
    expect(detail.progress).toBe(1);
  });
});
