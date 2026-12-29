import { describe, expect, it } from "vitest";
import { isColorVariantType, swatchStyle } from "./variantSwatch";

describe("variantSwatch", () => {
  it("reconhece tipos de variante de cor sem distinguir maiúsculas", () => {
    expect(isColorVariantType("Cor")).toBe(true);
    expect(isColorVariantType("cores")).toBe(true);
    expect(isColorVariantType("Color")).toBe(true);
    expect(isColorVariantType("Tamanho")).toBe(false);
    expect(isColorVariantType("Metros")).toBe(false);
  });

  it("usa o hex válido da opção", () => {
    expect(swatchStyle({ name: "Personalizada", hex: "#123abc" })).toEqual({
      backgroundColor: "#123abc",
    });
  });

  it("resolve nomes PT quando falta hex e desenha Transparente em xadrez", () => {
    expect(swatchStyle({ name: "Dourado" })).toEqual({ backgroundColor: "#d4af37" });
    expect(swatchStyle({ name: "Prateado" })).toEqual({ backgroundColor: "#cbd5e1" });
    const transparente = swatchStyle({ name: "Transparente" });
    expect(transparente.backgroundColor).toBe("#ffffff");
    expect(transparente.backgroundImage).toContain("linear-gradient");
  });

  it("ignora hex inválido e cai num cinza neutro para nomes desconhecidos", () => {
    expect(swatchStyle({ name: "Inexistente", hex: "javascript:alert(1)" })).toEqual({
      backgroundColor: "#cbd5e1",
    });
  });
});
