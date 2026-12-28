import { ImageResponse } from "next/og";

import { OG_LOGO_DATA_URI } from "./og-logo";

// Logótipo real (PNG 128px otimizado) embutido como data URI — a marca aparece
// no preview sem ler ficheiros com `node:fs` (indisponível no Workers) nem
// carregar o master de 1,3 MB. A fonte Geist por omissão do ImageResponse já é
// a mesma usada antes via `readFileSync`.

export const alt =
  "NorteShopMoz — Compras simples, seguras e acessíveis em Moçambique";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background:
            "linear-gradient(135deg, #0b1030 0%, #15215e 55%, #1f46e6 130%)",
          color: "#ffffff",
        }}
      >
        {/* topo: marca */}
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <img src={OG_LOGO_DATA_URI} width={64} height={64} alt="" style={{ borderRadius: 18 }} />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>
              NorteShopMoz
            </span>
            <span style={{ fontSize: 18, opacity: 0.75, marginTop: 2 }}>
              Loja online moçambicana
            </span>
          </div>
        </div>

        {/* centro: mensagem */}
        <div style={{ display: "flex", flexDirection: "column", maxWidth: 900 }}>
          <span
            style={{
              fontSize: 60,
              fontWeight: 700,
              lineHeight: 1.1,
              letterSpacing: -2,
            }}
          >
            Compras simples, seguras e acessíveis
          </span>
          <span
            style={{
              fontSize: 26,
              opacity: 0.85,
              marginTop: 20,
              maxWidth: 720,
              lineHeight: 1.4,
            }}
          >
            Eletrónica, moda, casa, beleza e muito mais. Entrega para todo o
            Moçambique e pagamento por M-Pesa, e-Mola ou cartão.
          </span>
        </div>

        {/* rodapé: selos */}
        <div
          style={{
            display: "flex",
            gap: 16,
            fontSize: 20,
            opacity: 0.85,
          }}
        >
          <span>Entrega em todas as províncias</span>
          <span style={{ opacity: 0.5 }}>·</span>
          <span>M-Pesa · e-Mola · Cartão</span>
          <span style={{ opacity: 0.5 }}>·</span>
          <span>Garantia de 6 meses</span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
