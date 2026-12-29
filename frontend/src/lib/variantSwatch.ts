import type { CSSProperties } from "react";
import type { VariantOption } from "@/lib/types";

/** Cores por nome (PT) para opções antigas criadas sem `hex`. */
const COLOR_NAME_HEX: Record<string, string> = {
  preto: "#111827",
  branco: "#f8fafc",
  cinza: "#9ca3af",
  grafite: "#374151",
  prateado: "#cbd5e1",
  azul: "#1d4ed8",
  "azul claro": "#60a5fa",
  "azul escuro": "#1e3a8a",
  verde: "#16a34a",
  vermelho: "#dc2626",
  rosa: "#ec4899",
  roxo: "#7c3aed",
  violeta: "#7c3aed",
  lilás: "#c4b5fd",
  laranja: "#f97316",
  amarelo: "#facc15",
  castanho: "#92400e",
  marrom: "#92400e",
  bege: "#e7d3b5",
  areia: "#e2c799",
  nude: "#c08457",
  creme: "#f5f0e1",
  dourado: "#d4af37",
  vinho: "#7f1d1d",
  bordô: "#7f1d1d",
  turquesa: "#14b8a6",
  ciano: "#06b6d4",
  coral: "#ff7f50",
  salmão: "#fa8072",
  magenta: "#d946ef",
};

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

/** `true` para grupos de variantes de cor ("Cor", "Cores", "Color"…). */
export function isColorVariantType(type: string): boolean {
  const key = normalize(type);
  return key === "cor" || key === "cores" || key === "color" || key === "colour";
}

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Estilo do círculo de uma opção de cor. Usa o `hex` válido do catálogo;
 * quando falta, resolve nomes comuns em PT e desenha "Transparente" com o
 * padrão xadrez.
 */
export function swatchStyle(option: Pick<VariantOption, "name" | "hex">): CSSProperties {
  const hex = option.hex?.trim();
  if (hex && HEX_RE.test(hex)) return { backgroundColor: hex };

  const key = normalize(option.name);
  if (key === "transparente" || key === "transparent") {
    return {
      backgroundColor: "#ffffff",
      backgroundImage:
        "linear-gradient(45deg, #cbd5e1 25%, transparent 25%, transparent 75%, #cbd5e1 75%), linear-gradient(45deg, #cbd5e1 25%, transparent 25%, transparent 75%, #cbd5e1 75%)",
      backgroundSize: "8px 8px",
      backgroundPosition: "0 0, 4px 4px",
    };
  }

  return { backgroundColor: COLOR_NAME_HEX[key] ?? "#cbd5e1" };
}
