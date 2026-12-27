"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderTree,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Select, Textarea } from "@/components/ui/Input";
import {
  createCategory,
  deleteCategory,
  listAdminCategories,
  reorderCategories,
  setCategoryStatus,
  updateCategory,
  type AdminCategory,
  type CategoryPayload,
} from "@/lib/admin";
import { cn } from "@/lib/utils";

interface CategoryNode extends AdminCategory {
  children: CategoryNode[];
}

function buildTree(flat: AdminCategory[]): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>();
  for (const c of flat) nodes.set(c.slug, { ...c, children: [] });
  const roots: CategoryNode[] = [];
  for (const node of nodes.values()) {
    if (node.parentSlug && nodes.has(node.parentSlug)) {
      nodes.get(node.parentSlug)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sortNodes = (list: CategoryNode[]) => {
    list.sort(
      (a, b) =>
        (a.displayOrder ?? 0) - (b.displayOrder ?? 0) ||
        a.name.localeCompare(b.name),
    );
    list.forEach((n) => sortNodes(n.children));
  };
  sortNodes(roots);
  return roots;
}

/** Gestão completa da árvore de categorias (3 níveis) no painel admin. */
export function AdminCategoriesPanel() {
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminCategory | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [image, setImage] = useState("");
  const [description, setDescription] = useState("");
  const [parentSlug, setParentSlug] = useState("");
  const [displayOrder, setDisplayOrder] = useState("0");
  const [active, setActive] = useState(true);
  const [featured, setFeatured] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listAdminCategories();
      setCategories(list);
      setExpanded((prev) => {
        if (prev.size > 0) return prev;
        return new Set(list.filter((c) => !c.parentSlug).map((c) => c.slug));
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar categorias");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const tree = useMemo(() => buildTree(categories), [categories]);

  const stats = useMemo(() => {
    const real = categories.filter((c) => !c.collection);
    return {
      total: real.length,
      roots: real.filter((c) => (c.level ?? 1) === 1).length,
      level2: real.filter((c) => c.level === 2).length,
      level3: real.filter((c) => c.level === 3).length,
      active: real.filter((c) => c.active !== false).length,
      inactive: real.filter((c) => c.active === false).length,
    };
  }, [categories]);

  const parentOptions = useMemo(() => {
    return categories.filter(
      (c) =>
        !c.collection &&
        (c.level ?? 1) < 3 &&
        (!editing || c.slug !== editing.slug),
    );
  }, [categories, editing]);

  const resetForm = () => {
    setCreating(false);
    setEditing(null);
    setName("");
    setSlug("");
    setImage("");
    setDescription("");
    setParentSlug("");
    setDisplayOrder("0");
    setActive(true);
    setFeatured(false);
  };

  const openEdit = (c: AdminCategory) => {
    setCreating(false);
    setEditing(c);
    setName(c.name);
    setSlug(c.slug);
    setImage(c.image ?? "");
    setDescription(c.description ?? "");
    setParentSlug(c.parentSlug ?? "");
    setDisplayOrder(String(c.displayOrder ?? 0));
    setActive(c.active !== false);
    setFeatured(Boolean(c.featured));
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload: CategoryPayload = {
        name: name.trim(),
        image: image.trim() || undefined,
        description: description.trim() || undefined,
        parentSlug: parentSlug || "",
        displayOrder: Number(displayOrder) || 0,
        active,
        featured,
      };
      if (editing) {
        await updateCategory(editing.slug, payload);
      } else {
        await createCategory({ ...payload, slug: slug.trim() || undefined });
      }
      resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operação falhou");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c: AdminCategory) => {
    if (!window.confirm(`Apagar a categoria "${c.name}" (${c.slug})? Esta ação é irreversível.`)) return;
    setBusy(true);
    setError(null);
    try {
      await deleteCategory(c.slug);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operação falhou");
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (c: AdminCategory) => {
    const next = c.active === false;
    if (!window.confirm(`${next ? "Ativar" : "Desativar"} a categoria "${c.name}"?`)) return;
    setBusy(true);
    setError(null);
    try {
      await setCategoryStatus(c.slug, next);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operação falhou");
    } finally {
      setBusy(false);
    }
  };

  const move = async (c: AdminCategory, dir: -1 | 1) => {
    const siblings = categories
      .filter((x) => (x.parentSlug ?? "") === (c.parentSlug ?? "") && !x.collection)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.name.localeCompare(b.name));
    const index = siblings.findIndex((s) => s.slug === c.slug);
    const swapWith = siblings[index + dir];
    if (index < 0 || !swapWith) return;
    const orderA = c.displayOrder ?? index;
    const orderB = swapWith.displayOrder ?? index + dir;
    const items = siblings.map((s, i) => {
      if (s.slug === c.slug) return { slug: s.slug, displayOrder: orderB === orderA ? orderB + dir : orderB };
      if (s.slug === swapWith.slug) return { slug: s.slug, displayOrder: orderA === orderB ? orderA - dir : orderA };
      return { slug: s.slug, displayOrder: s.displayOrder ?? i };
    });
    setBusy(true);
    setError(null);
    try {
      await reorderCategories(items);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operação falhou");
    } finally {
      setBusy(false);
    }
  };

  const toggleExpand = (slugValue: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(slugValue)) next.delete(slugValue);
      else next.add(slugValue);
      return next;
    });
  };

  const renderNode = (node: CategoryNode, depth = 0) => {
    const hasChildren = node.children.length > 0;
    const isExpanded = expanded.has(node.slug);
    return (
      <div key={node.slug}>
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-surface p-3",
            depth > 0 && "border-l-2 border-l-primary-100",
          )}
          style={{ marginLeft: depth ? depth * 18 : 0 }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleExpand(node.slug)}
                aria-label={isExpanded ? "Recolher" : "Expandir"}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                {isExpanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              </button>
            ) : (
              <span className="w-6" />
            )}
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                <span className="truncate">{node.name}</span>
                {node.collection && (
                  <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                    Coleção dinâmica
                  </span>
                )}
                {node.featured && (
                  <Star className="size-3.5 fill-amber-400 text-amber-400" aria-label="Destaque" />
                )}
                {node.active === false && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                    Inativa
                  </span>
                )}
              </p>
              <p className="truncate text-xs text-slate-400">
                Nível {node.level ?? 1} · {node.slug}
                {node.productCount != null ? ` · ${node.productCount} produto(s)` : ""}
                {node.parentSlug ? ` · pai: ${node.parentSlug}` : ""}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void move(node, -1)}
              disabled={busy || node.collection}
              aria-label="Mover para cima"
              title="Mover para cima"
            >
              <ArrowUp className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void move(node, 1)}
              disabled={busy || node.collection}
              aria-label="Mover para baixo"
              title="Mover para baixo"
            >
              <ArrowDown className="size-3.5" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => openEdit(node)}>
              <Pencil className="size-3.5" /> Editar
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void toggleStatus(node)}
              disabled={busy || node.collection}
            >
              {node.active === false ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
              {node.active === false ? "Ativar" : "Desativar"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="border-red-200 text-red-600"
              onClick={() => void remove(node)}
              disabled={busy || node.collection}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>
        {hasChildren && isExpanded && (
          <div className="mt-1.5 space-y-1.5">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="mt-6 space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Total", stats.total],
          ["Principais", stats.roots],
          ["Subcategorias", stats.level2],
          ["3.º nível", stats.level3],
          ["Ativas", stats.active],
          ["Inativas", stats.inactive],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-2xl border border-slate-100 bg-surface p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
            <p className="mt-0.5 font-display text-xl font-extrabold text-slate-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          {categories.length} registo(s) na base de dados
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} /> Atualizar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setExpanded((prev) => {
                if (prev.size > 0) return new Set();
                return new Set(categories.map((c) => c.slug));
              })
            }
          >
            <FolderTree className="size-3.5" /> {expanded.size > 0 ? "Recolher tudo" : "Expandir tudo"}
          </Button>
          {!creating && !editing && (
            <Button size="sm" onClick={() => { resetForm(); setCreating(true); }}>
              <Plus className="size-3.5" /> Nova categoria
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">
          {error}
        </div>
      )}

      {(creating || editing) && (
        <div className="rounded-2xl border border-primary-100 bg-primary-50/40 p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-slate-900">
              {editing ? `Editar “${editing.name}”${editing.collection ? " (coleção dinâmica)" : ""}` : "Nova categoria"}
            </h3>
            <Button variant="ghost" size="sm" onClick={resetForm}>
              <X className="size-3.5" /> Fechar
            </Button>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              <span className="font-semibold text-slate-700">Nome *</span>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vestidos" className="mt-1" />
            </label>
            <label className="text-sm">
              <span className="font-semibold text-slate-700">Slug {editing ? "(fixo)" : ""}</span>
              <Input
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="gerado do nome"
                disabled={Boolean(editing)}
                className="mt-1"
              />
            </label>
            <label className="text-sm">
              <span className="font-semibold text-slate-700">Categoria superior</span>
              <Select
                value={parentSlug}
                onChange={(e) => setParentSlug(e.target.value)}
                disabled={Boolean(editing?.collection)}
                className="mt-1"
              >
                <option value="">— Nenhuma (categoria principal) —</option>
                {parentOptions.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {"— ".repeat(Math.max(0, (p.level ?? 1) - 1))}{p.name} ({p.slug})
                  </option>
                ))}
              </Select>
            </label>
            <label className="text-sm">
              <span className="font-semibold text-slate-700">Ordem de apresentação</span>
              <Input
                type="number"
                value={displayOrder}
                onChange={(e) => setDisplayOrder(e.target.value)}
                className="mt-1"
              />
            </label>
            <label className="text-sm">
              <span className="font-semibold text-slate-700">URL da imagem</span>
              <Input value={image} onChange={(e) => setImage(e.target.value)} placeholder="https://…" className="mt-1" />
            </label>
            <label className="text-sm sm:col-span-2">
              <span className="font-semibold text-slate-700">Descrição</span>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1" />
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} disabled={Boolean(editing?.collection)} />
              Ativa (publicada na loja)
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              <input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} />
              Em destaque
            </label>
          </div>
          <Button className="mt-4" onClick={() => void save()} loading={busy} disabled={!name.trim()}>
            {editing ? "Guardar alterações" : "Criar categoria"}
          </Button>
        </div>
      )}

      {loading && categories.length === 0 && (
        <div className="flex justify-center py-10">
          <Loader2 className="size-7 animate-spin text-primary-600" />
        </div>
      )}

      {!loading && categories.length === 0 && !error && (
        <EmptyState
          icon={Tag}
          title="Sem categorias"
          description="Crie a primeira categoria para organizar o catálogo."
        />
      )}

      <div className="space-y-2">
        {tree.map((node) => renderNode(node))}
      </div>
    </div>
  );
}
