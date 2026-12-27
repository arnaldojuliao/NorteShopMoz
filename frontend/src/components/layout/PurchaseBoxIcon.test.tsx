// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { PURCHASE_BOX_STORAGE_KEY } from "@/lib/purchaseBox";
import { PurchaseBoxIcon } from "./PurchaseBoxIcon";

describe("PurchaseBoxIcon", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("desenha a caixa com contorno lateral e lê o enchimento guardado", async () => {
    window.localStorage.setItem(PURCHASE_BOX_STORAGE_KEY, "2");
    render(<PurchaseBoxIcon className="size-6" />);

    const icon = screen.getByTestId("purchase-box-icon");
    expect(icon).toHaveClass("size-6");
    expect(icon.querySelector('rect[stroke="currentColor"]')).toBeInTheDocument();
    expect(icon.querySelector("clipPath")).toBeInTheDocument();

    await waitFor(() => expect(icon).toHaveAttribute("data-progress", "0.50"));
    expect(icon).toHaveAttribute("data-shipping", "false");
  });
});
