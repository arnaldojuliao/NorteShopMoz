import { notFound, redirect } from "next/navigation";
import { repo } from "@/lib/repo";
import { categoryHref } from "@/lib/categories";

/**
 * Compatibilidade: os URLs antigos `/categoria/<slug>` redirecionam para o
 * URL canónico hierárquico `/category/<raiz>/<sub>/<terceiro>`.
 */
export default async function LegacyCategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const category = await repo.getCategoryBySlug(slug);
  if (!category) notFound();
  redirect(categoryHref(category));
}
