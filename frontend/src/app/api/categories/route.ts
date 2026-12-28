import { NextResponse } from "next/server";
import { forwardedAuthHeaders } from "@/lib/api";
import { repo } from "@/lib/repo";

/**
 * GET /api/categories
 * Devolve cada categoria com `productCount`. Faz uma única leitura do catálogo
 * (repo.getProducts) e conta localmente — antes fazia um pedido de produtos por
 * categoria (N+1).
 */
export async function GET(request: Request) {
  // Encaminha X-Proxy-Token/IP real/sessão para o backend (rate limit por
  // cliente atrás do Worker — ver src/app/api/products/route.ts).
  const headers = forwardedAuthHeaders(request);
  const [categories, products] = await Promise.all([
    repo.getCategories(headers),
    repo.getProducts({}, headers),
  ]);

  const counts = new Map<string, number>();
  for (const p of products) {
    counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  }

  const data = categories.map((c) => ({
    ...c,
    productCount: counts.get(c.slug) ?? 0,
  }));

  return NextResponse.json({ data });
}
