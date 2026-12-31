import { NextResponse } from "next/server";
import type { Order } from "@/lib/types";
import { apiGet, ApiError, forwardedAuthHeaders } from "@/lib/api";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/orders/:id
 * Proxy same-origin para o lookup de estado do pedido no backend (pedidos de
 * convidados são consultáveis por ID de alta entropia sem token).
 *
 * Os cookies são encaminhados e a cache da API é ignorada: sem isso um pedido
 * autenticado era tratado como anónimo (404) e uma resposta podia ser servida
 * da cache partilhada do processo do Next.
 *
 * O `email` (prova de contacto dos pedidos de convidado) é reencaminhado tal e
 * qual para o backend.
 */
export async function GET(request: Request, { params }: RouteCtx) {
  const { id } = await params;
  const email = new URL(request.url).searchParams.get("email");
  try {
    const { data } = await apiGet<{ data: Order }>(
      `/api/orders/${encodeURIComponent(id)}${email ? `?email=${encodeURIComponent(email)}` : ""}`,
      0,
      true,
      forwardedAuthHeaders(request),
    );
    return NextResponse.json({ data });
  } catch (err) {
    if (err instanceof ApiError) {
      // 404 só quando o backend confirma que o pedido não existe; 401/403/5xx
      // mantêm o status real para a UI distinguir falta de sessão/avaria.
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Serviço de pedidos indisponível. Tente novamente em instantes." },
      { status: 503 },
    );
  }
}
