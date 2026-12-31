"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { BadgeCheck, ChevronDown, Loader2, Send, Star } from "lucide-react";
import type { Product, Review } from "@/lib/types";
import { getFaqsFor } from "@/lib/data/reviews";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useLoginModal } from "@/context/LoginModalContext";
import { useToast } from "@/context/ToastContext";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { Rating } from "@/components/ui/Rating";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const tabs = [
  { id: "descricao", label: "Descrição" },
  { id: "especificacoes", label: "Especificações" },
  { id: "avaliacoes", label: "Avaliações" },
  { id: "perguntas", label: "Perguntas frequentes" },
] as const;

type TabId = (typeof tabs)[number]["id"];

/** Seletor de estrelas (1–5) para o formulário de avaliação. */
function StarPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [hover, setHover] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (v: number) => {
    const clamped = Math.min(5, Math.max(1, v));
    onChange(clamped);
    buttons.current[clamped - 1]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      select((value || 0) + 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      select((value || 2) - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      select(1);
    } else if (e.key === "End") {
      e.preventDefault();
      select(5);
    }
  };

  return (
    <div
      className="flex items-center gap-1"
      role="radiogroup"
      aria-label="Classificação"
      onKeyDown={onKeyDown}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          ref={(el) => {
            buttons.current[n - 1] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} ${n === 1 ? "estrela" : "estrelas"}`}
          tabIndex={value === 0 ? 0 : value === n ? 0 : -1}
          onMouseEnter={() => setHover(n)}
          onMouseLeave={() => setHover(0)}
          onClick={() => onChange(n)}
          className="flex size-11 items-center justify-center rounded-full transition active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
        >
          <Star
            className={cn(
              "size-6",
              (hover || value) >= n
                ? "fill-amber-400 text-amber-400"
                : "fill-slate-200 text-slate-200 hover:fill-amber-200 hover:text-amber-200",
            )}
          />
        </button>
      ))}
    </div>
  );
}

export function ProductTabs({ product }: { product: Product }) {
  const [active, setActive] = useState<TabId>("descricao");
  const { user } = useAuth();
  const { openLogin } = useLoginModal();
  const { notify } = useToast();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Avaliações reais: começa vazio e é preenchido pela API. Nunca há reviews
  // de demonstração — um produto sem avaliações não pode parecer avaliado.
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [reviewsError, setReviewsError] = useState(false);
  const [reloadReviews, setReloadReviews] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ rating: 0, title: "", comment: "" });

  useEffect(() => {
    let alive = true;
    queueMicrotask(() => {
      if (!alive) return;
      setLoadingReviews(true);
      setReviewsError(false);
    });
    apiGet<{ data: Review[] }>(
      `/api/products/${encodeURIComponent(product.slug)}/reviews`,
      15 * 60_000,
    )
      .then(({ data }) => {
        if (!alive) return;
        // Normaliza o id (Long → string) e mostra as novas no topo.
        setReviews(data.map((r) => ({ ...r, id: String(r.id) })));
      })
      .catch(() => {
        if (!alive) return;
        setReviewsError(true);
        // API indisponível — mantém a lista vazia (não inventar avaliações).
      })
      .finally(() => {
        if (alive) setLoadingReviews(false);
      });
    return () => {
      alive = false;
    };
  }, [product.slug, reloadReviews]);

  // Mantém o resumo do BuyBox sincronizado com as avaliações reais carregadas.
  useEffect(() => {
    if (loadingReviews || reviewsError) return;
    const count = reviews.length;
    const value =
      count > 0 ? reviews.reduce((sum, r) => sum + r.rating, 0) / count : 0;
    window.dispatchEvent(
      new CustomEvent("nsm:product-reviews-updated", { detail: { value, count } }),
    );
  }, [reviews, loadingReviews, reviewsError]);

  // O botão de avaliação no BuyBox abre diretamente este separador.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const tab = (e as CustomEvent<string>).detail;
      if (tabs.some((t) => t.id === tab)) setActive(tab as TabId);
    };
    window.addEventListener("nsm:open-product-tab", onOpen);
    return () => window.removeEventListener("nsm:open-product-tab", onOpen);
  }, []);

  const faqs = getFaqsFor(product);

  const onTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    let next = index;
    if (e.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    const target = tabs[next];
    setActive(target.id);
    tabRefs.current[next]?.focus();
  };

  const submitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      notify("Entre na sua conta para avaliar este produto.");
      return;
    }
    if (form.rating < 1) {
      notify("Dê uma classificação de 1 a 5 estrelas.");
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await apiPost<{ data: Review }>(
        `/api/products/${encodeURIComponent(product.slug)}/reviews`,
        { rating: form.rating, title: form.title.trim() || null, comment: form.comment.trim() },
      );
      setReviews((prev) => [{ ...data, id: String(data.id) }, ...prev]);
      setForm({ rating: 0, title: "", comment: "" });
      notify("Obrigado! A sua avaliação foi publicada");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível enviar a avaliação.");
    } finally {
      setSubmitting(false);
    }
  };

  const logged = Boolean(user);
  const reviewCount = reviews.length;
  const averageRating =
    reviewCount > 0
      ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount
      : 0;

  return (
    <div id="produto-info" className="mt-12">
      <div className="relative">
        <div
          className="no-scrollbar flex snap-x gap-1 overflow-x-auto border-b border-slate-200"
          role="tablist"
          aria-label="Informação do produto"
        >
          {tabs.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={active === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={active === t.id ? 0 : -1}
              onClick={() => setActive(t.id)}
              onKeyDown={(e) => onTabKeyDown(e, i)}
              className={cn(
                "snap-start whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
                active === t.id
                  ? "border-primary-600 text-primary-700"
                  : "border-transparent text-slate-500 hover:text-slate-800",
              )}
            >
              {t.label}
              {t.id === "avaliacoes" && (
                <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                  {loadingReviews ? "…" : reviews.length}
                </span>
              )}
            </button>
          ))}
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-page to-transparent sm:hidden"
        />
      </div>

      <div
        role="tabpanel"
        id={`panel-${active}`}
        aria-labelledby={`tab-${active}`}
        tabIndex={0}
        className="pt-6 outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-4"
      >
        {active === "descricao" && (
          <div className="max-w-3xl space-y-4 text-sm leading-relaxed text-slate-600">
            {product.shortDescription && (
              <p className="text-base font-medium leading-relaxed text-slate-700">
                {product.shortDescription}
              </p>
            )}
            {product.description
              .filter((p) => p !== product.shortDescription)
              .map((p, i) => (
                <p key={i}>{p}</p>
              ))}
          </div>
        )}

        {active === "especificacoes" && (
          <div className="max-w-3xl">
            {product.specs.length > 0 ? (
              <div className="overflow-hidden rounded-2xl border border-slate-100">
                {product.specs.map((s, i) => (
                  <div
                    key={`${s.label}-${i}`}
                    className={cn(
                      "grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-4 px-5 py-3.5 text-sm",
                      i % 2 === 0 ? "bg-slate-50/70" : "bg-surface",
                    )}
                  >
                    <span className="font-semibold text-slate-700">{s.label}</span>
                    <span className="text-slate-600">{s.value}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-2xl border border-slate-100 p-6 text-center text-sm text-slate-500">
                Ainda não há especificações técnicas registadas para este produto.
              </p>
            )}
          </div>
        )}

        {active === "avaliacoes" && (
          <div className="max-w-3xl space-y-6">
            {loadingReviews ? (
              <div className="space-y-3" aria-label="A carregar avaliações" role="status">
                <div className="h-24 animate-pulse rounded-2xl bg-slate-100" />
                <div className="h-28 animate-pulse rounded-2xl bg-slate-100" />
              </div>
            ) : reviewsError ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                <p className="font-semibold">Não foi possível carregar as avaliações.</p>
                <p className="mt-1">Verifique a ligação ou tente novamente dentro de instantes.</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => setReloadReviews((n) => n + 1)}
                >
                  Tentar novamente
                </Button>
              </div>
            ) : reviewCount > 0 ? (
              <div className="flex items-center gap-4 rounded-2xl bg-slate-50 p-5">
                <span className="font-display text-5xl font-extrabold text-slate-900">
                  {averageRating.toFixed(1)}
                </span>
                <div>
                  <Rating value={averageRating} size="md" />
                  <p className="mt-1 text-sm text-slate-500">
                    Baseado em {reviewCount} {reviewCount === 1 ? "avaliação" : "avaliações"}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-slate-50 p-5">
                <p className="font-display text-base font-bold text-slate-900">
                  Ainda sem avaliações
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Seja o primeiro a partilhar a sua experiência com este produto.
                </p>
              </div>
            )}

            {/* Formulário de avaliação — apenas clientes autenticados */}
            {logged ? (
              <form
                onSubmit={submitReview}
                className="rounded-2xl border border-primary-100 bg-primary-50/40 p-5"
              >
                <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
                  <Star className="size-4 text-primary-600" aria-hidden /> Avalie este produto
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  A sua opinião ajuda outros clientes. Se já comprou este produto, a avaliação
                  fica marcada como compra verificada.
                </p>
                <div className="mt-3">
                  <StarPicker
                    value={form.rating}
                    onChange={(v) => setForm((f) => ({ ...f, rating: v }))}
                  />
                </div>
                <div className="mt-3 grid gap-3">
                  <Input
                    label="Título (opcional)"
                    value={form.title}
                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="Ex.: Excelente qualidade pelo preço"
                    maxLength={120}
                  />
                  <Textarea
                    label="Comentário"
                    required
                    rows={3}
                    value={form.comment}
                    onChange={(e) => setForm((f) => ({ ...f, comment: e.target.value }))}
                    placeholder="Conte a sua experiência com o produto…"
                    maxLength={600}
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <Button type="submit" size="sm" loading={submitting} disabled={submitting}>
                    {submitting ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" aria-hidden /> A publicar…
                      </>
                    ) : (
                      <>
                        <Send className="size-3.5" aria-hidden /> Publicar avaliação
                      </>
                    )}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 p-5 text-center">
                <p className="text-sm text-slate-500">
                  <button
                    type="button"
                    onClick={openLogin}
                    className="rounded font-semibold text-primary-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
                  >
                    Entre na sua conta
                  </button>{" "}
                  para avaliar este produto.
                </p>
              </div>
            )}

            {!loadingReviews && !reviewsError && reviewCount > 0 && (
              <div className="space-y-4">
                {reviews.map((r) => (
                  <article key={r.id} className="rounded-2xl border border-slate-100 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={r.author} className="size-9" textClassName="text-sm" />
                        <div>
                          <p className="text-sm font-semibold text-slate-800">{r.author}</p>
                          <p className="text-xs text-slate-400">{formatDate(r.date)}</p>
                        </div>
                      </div>
                      {r.verified && (
                        <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <BadgeCheck className="size-4" aria-hidden /> Compra verificada
                        </span>
                      )}
                    </div>
                    <Rating value={r.rating} size="xs" className="mt-2.5" />
                    {r.title && <h4 className="mt-1.5 text-sm font-bold text-slate-800">{r.title}</h4>}
                    <p className="mt-1 text-sm leading-relaxed text-slate-600">{r.comment}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {active === "perguntas" && (
          <div className="max-w-3xl space-y-2.5">
            {faqs.map((f, i) => (
              <details
                key={i}
                className="group rounded-2xl border border-slate-100 open:bg-slate-50/60"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-5 py-4 text-sm font-semibold text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown
                    className="size-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180"
                    aria-hidden
                  />
                </summary>
                <p className="px-5 pb-4 text-sm leading-relaxed text-slate-600">{f.a}</p>
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
