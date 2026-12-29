import type { Metadata } from "next";
import { InfoPage } from "@/components/layout/InfoPage";
import { serializeJsonLd } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Perguntas frequentes",
  description: "Respostas às perguntas mais comuns sobre a NorteShopMoz: entregas, pagamentos, devoluções e mais.",
};

const faqs = [
  {
    q: "Como faço uma encomenda?",
    a: "Procure o produto, adicione ao carrinho e finalize a compra no checkout. Ao comprar, conclui o pagamento pelo método escolhido: com cartão é encaminhado para a página segura da Debito Pay; com carteira móvel recebe o pedido no telemóvel.",
  },
  {
    q: "Quanto demora a entrega?",
    a: "Maputo: 1–3 dias úteis. Restantes províncias: 2–10 dias úteis conforme a localização. O prazo exato é indicado no checkout.",
  },
  {
    q: "Que métodos de pagamento aceitam?",
    a: "Aceitamos M-Pesa, e-Mola, mKesh e cartão Visa/Mastercard, todos processados online pela Debito Pay. No checkout escolhe o método: no cartão é encaminhado para a página segura do provedor; nas carteiras móveis recebe um pedido de pagamento no telemóvel (associado ao número de contacto indicado).",
  },
  {
    q: "Onde pago ou acompanho o pedido?",
    a: "No cartão, é encaminhado automaticamente para a página de pagamento da Debito Pay; se fechar a página, pode voltar a pagar pela página do pedido em «Meus pedidos». Nas carteiras móveis (M-Pesa, e-Mola, mKesh), confirme o pedido no seu telemóvel. O estado fica sempre disponível no email de confirmação e na página do pedido.",
  },
  {
    q: "E se o produto não for o que esperava?",
    a: "Tem até 7 dias após a receção para pedir a devolução: em “Meus pedidos”, use o botão “Solicitar devolução” no cartão do pedido. A loja responde com a aprovação e o reembolso volta pelo mesmo método de pagamento.",
  },
  {
    q: "Os produtos têm garantia?",
    a: "Sim, todos os produtos têm garantia mínima de 6 meses contra defeitos de fabrico.",
  },
];

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
};

export default function AjudaPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqJsonLd) }}
      />
      <InfoPage
      title="Perguntas frequentes"
      subtitle="Tudo o que precisa de saber para comprar com confiança."
      updatedAt="Agosto de 2026"
      sections={faqs.map((f) => ({
        title: f.q,
        body: <p>{f.a}</p>,
      }))}
      />
    </>
  );
}
