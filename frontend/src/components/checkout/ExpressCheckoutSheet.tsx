"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import type { AddressBookEntry, Order, Product, UserProfile } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { ProductImage } from "@/components/product/ProductImage";
import { useAuth } from "@/context/AuthContext";
import { useCurrency } from "@/context/CurrencyContext";
import { useLoginModal } from "@/context/LoginModalContext";
import { useToast } from "@/context/ToastContext";
import { useAsyncData, useLocalStorageState } from "@/lib/hooks";
import { apiGet, ApiError } from "@/lib/api";
import {
  fetchOrderTracking,
  getStoredUser,
  retryOrderPayment,
  saveLocalOrder,
  submitOrder,
  type OrderPayload,
} from "@/lib/orders";
import { pushNotification } from "@/lib/notifications";
import {
  fetchMyAddresses,
  readLocalAddresses,
  saveMyAddresses,
  writeLocalAddresses,
} from "@/lib/addresses";
import { getShippingConfig, LOCAL_FREE_SHIPPING_THRESHOLD } from "@/lib/shipping";
import { provinces as localProvinces } from "@/lib/data/provinces";
import { isProviderPaymentLink, paymentMethods } from "@/lib/payments";
import { recordPurchase } from "@/lib/purchaseBox";
import { cn } from "@/lib/utils";

const methodBg: Record<string, string> = {
  mpesa: "bg-white",
  emola: "bg-[#FFCE00]",
  mkesh: "bg-white",
  card: "bg-white",
};

const methodLogos: Partial<Record<string, { src: string; alt: string }>> = {
  mpesa: { src: "/payments/m-pesa.png", alt: "M-Pesa" },
  emola: { src: "/payments/emola.png", alt: "e-Mola" },
  mkesh: { src: "/payments/mkesh.svg", alt: "mKesh" },
  card: { src: "/payments/visa.jpg", alt: "Visa / Mastercard" },
};

type PaymentState = "idle" | "submitting" | "redirect" | "waiting" | "paid" | "timeout" | "failed";

const LAST_METHOD_KEY = "nsm:last-payment-method";

function newIdemKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `buy-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface ExpressCheckoutSheetProps {
  open: boolean;
  onClose: () => void;
  product: Product;
  qty: number;
  variant?: string;
}

/**
 * Checkout expresso do botão «Comprar agora».
 *
 * Não passa pelo carrinho: resume o item, usa o endereço guardado (ou recolhe
 * um rapidamente), escolhe o método e chama o mesmo POST /api/orders do
 * checkout. Para cartão redireciona para a Debito Pay; para mobile money mostra
 * o estado de espera com polling até o webhook confirmar.
 */
export function ExpressCheckoutSheet({
  open,
  onClose,
  product,
  qty,
  variant,
}: ExpressCheckoutSheetProps) {
  const { format } = useCurrency();
  const { user: authUser } = useAuth();
  const { openLogin } = useLoginModal();
  const { notify } = useToast();
  const [profile] = useLocalStorageState<UserProfile | null>("nsm:profile", null);
  const { data: shippingConfig } = useAsyncData(getShippingConfig, []);
  const provinces = shippingConfig?.provinces ?? localProvinces;
  const freeThreshold = shippingConfig?.freeShippingThreshold ?? LOCAL_FREE_SHIPPING_THRESHOLD;

  const [localUser, setLocalUser] = useState<{ email: string; name: string } | null>(null);
  const [addresses, setAddresses] = useState<AddressBookEntry[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [editingAddress, setEditingAddress] = useState(false);
  const [addressError, setAddressError] = useState("");
  const [newAddr, setNewAddr] = useState({
    fullName: "",
    phone: "",
    address: "",
    city: "",
    province: localProvinces[0]?.name ?? "",
    neighborhood: "",
    reference: "",
  });

  const [availableNames, setAvailableNames] = useState<Set<string> | null>(null);
  const [method, setMethod] = useState("mpesa");
  const [paymentPhone, setPaymentPhone] = useState("");
  const [error, setError] = useState("");
  const [paymentState, setPaymentState] = useState<PaymentState>("idle");
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [idemKey, setIdemKey] = useState<string>("");

  useEffect(() => {
    queueMicrotask(() => setLocalUser(getStoredUser()));
  }, [open]);

  const logged = Boolean(authUser || localUser);
  const contactEmail = authUser?.email ?? localUser?.email ?? "";
  const userId = authUser?.id ?? null;

  const availableMethods = useMemo(
    () =>
      paymentMethods.filter(
        (m) =>
          m.paidOnline &&
          m.available &&
          (availableNames === null || availableNames.has(m.name)),
      ),
    [availableNames],
  );
  const selectedMethod = availableMethods.find((m) => m.id === method) ?? availableMethods[0];
  const selectedAddress =
    addresses.find((a) => a.id === selectedAddressId) ??
    addresses.find((a) => a.isDefault) ??
    addresses[0] ??
    null;

  const subtotal = product.price * qty;
  const provinceName = selectedAddress?.province ?? newAddr.province;
  const shippingFee = provinces.find((p) => p.name === provinceName)?.fee ?? 0;
  const shipping = subtotal >= freeThreshold ? 0 : shippingFee;
  const total = subtotal + shipping;

  const effectivePaymentPhone =
    paymentPhone.trim() ||
    selectedAddress?.phone ||
    newAddr.phone ||
    profile?.phone ||
    "";

  // Reset ao fechar.
  useEffect(() => {
    if (open) return;
    queueMicrotask(() => {
      setPlacedOrder(null);
      setPaymentState("idle");
      setError("");
      setAddressError("");
      setEditingAddress(false);
      setIdemKey("");
      setRetrying(false);
    });
  }, [open]);

  // Carrega endereços (local + servidor) e telefone de pagamento ao abrir.
  useEffect(() => {
    if (!open || !logged) return;
    let alive = true;
    const local = readLocalAddresses(userId);
    queueMicrotask(() => {
      if (!alive) return;
      setAddresses(local);
      const def = local.find((a) => a.isDefault) ?? local[0] ?? null;
      setSelectedAddressId(def?.id ?? null);
      setEditingAddress(local.length === 0);
      setPaymentPhone((prev) => prev || def?.phone || profile?.phone || "");
      if (!def) {
        setNewAddr((prev) => ({
          ...prev,
          fullName: prev.fullName || profile?.fullName || authUser?.fullName || "",
          phone: prev.phone || profile?.phone || "",
          province: prev.province || localProvinces[0]?.name || "",
        }));
      }
    });
    if (authUser) {
      fetchMyAddresses().then((list) => {
        if (!alive || !list || list.length === 0) return;
        writeLocalAddresses(userId, list);
        setAddresses(list);
        setSelectedAddressId((prev) =>
          prev && list.some((a) => a.id === prev)
            ? prev
            : (list.find((a) => a.isDefault) ?? list[0]).id,
        );
        setEditingAddress(false);
        setPaymentPhone((prev) => prev || (list.find((a) => a.isDefault) ?? list[0]).phone);
      });
    }
    return () => {
      alive = false;
    };
  }, [open, logged, userId, authUser, profile?.fullName, profile?.phone]);

  // Métodos disponíveis no backend.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    apiGet<{ data: { methods: string[] } }>("/api/payments/methods", 60_000)
      .then((res) => {
        if (!alive) return;
        const names = res.data?.methods;
        if (Array.isArray(names)) setAvailableNames(new Set(names));
      })
      .catch(() => {
        /* mantém todos os métodos visíveis; o servidor valida no fim */
      });
    return () => {
      alive = false;
    };
  }, [open]);

  // Escolhe o método inicial (último usado ou primeiro disponível).
  useEffect(() => {
    if (!open || availableMethods.length === 0) return;
    const allowed = availableMethods.map((m) => m.id);
    if (allowed.includes(method)) return;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(LAST_METHOD_KEY);
    } catch {
      /* ignora */
    }
    const next = saved && allowed.includes(saved) ? saved : allowed[0];
    queueMicrotask(() => setMethod(next));
  }, [open, availableMethods, method]);

  // Redireciona para o checkout hospedado (cartão).
  useEffect(() => {
    if (paymentState !== "redirect" || !placedOrder?.checkoutUrl) return;
    const url = placedOrder.checkoutUrl;
    const timer = window.setTimeout(() => window.location.assign(url), 1800);
    return () => window.clearTimeout(timer);
  }, [paymentState, placedOrder?.checkoutUrl]);

  const placedOrderId = placedOrder?.id;

  // Polling do estado enquanto o cliente confirma no telemóvel.
  useEffect(() => {
    if (paymentState !== "waiting" || !placedOrderId) return;
    let alive = true;
    let timer: number | undefined;
    let attempts = 0;
    const orderId = placedOrderId;
    const poll = async () => {
      attempts += 1;
      const latest = await fetchOrderTracking(orderId, contactEmail);
      if (!alive) return;
      if (latest) {
        setPlacedOrder(latest);
        if (latest.status === "Pagamento confirmado") {
          setPaymentState("paid");
          return;
        }
        if (latest.status === "Cancelado") {
          setPaymentState("failed");
          setError("O pedido foi cancelado.");
          return;
        }
        if (latest.checkoutUrl && isProviderPaymentLink(latest.checkoutUrl)) {
          setPaymentState("redirect");
          return;
        }
      }
      if (attempts >= 40) {
        setPaymentState("timeout");
        return;
      }
      timer = window.setTimeout(poll, attempts < 5 ? 2500 : 5000);
    };
    timer = window.setTimeout(poll, 2500);
    return () => {
      alive = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [paymentState, placedOrderId, contactEmail]);

  const selectMethod = (id: string) => {
    setMethod(id);
    setError("");
    try {
      window.localStorage.setItem(LAST_METHOD_KEY, id);
    } catch {
      /* ignora */
    }
  };

  const saveNewAddress = async () => {
    if (!newAddr.fullName.trim() || !newAddr.phone.trim() || !newAddr.address.trim() || !newAddr.city.trim()) {
      setAddressError("Preencha nome, telefone, endereço e cidade.");
      return;
    }
    setAddressError("");
    const entry: AddressBookEntry = {
      id: `addr-${Date.now()}`,
      label: "Entrega",
      fullName: newAddr.fullName.trim(),
      phone: newAddr.phone.trim(),
      address: newAddr.address.trim(),
      city: newAddr.city.trim(),
      province: newAddr.province || localProvinces[0]?.name || "",
      neighborhood: newAddr.neighborhood.trim() || undefined,
      reference: newAddr.reference.trim() || undefined,
      isDefault: addresses.length === 0,
    };
    let next = [...addresses, entry];
    setAddresses(next);
    setSelectedAddressId(entry.id);
    setPaymentPhone((prev) => prev || entry.phone);
    writeLocalAddresses(userId, next);
    setEditingAddress(false);
    if (authUser) {
      const saved = await saveMyAddresses(next);
      if (saved && saved.length > 0) {
        next = saved;
        setAddresses(saved);
        setSelectedAddressId(saved.find((a) => a.id === entry.id)?.id ?? saved[0].id);
        writeLocalAddresses(userId, saved);
      }
    }
    notify("Endereço de entrega guardado");
  };

  const handleSubmit = async () => {
    if (paymentState === "submitting") return;
    if (!logged) {
      openLogin();
      return;
    }
    if (!contactEmail.trim()) {
      setError("A sua conta não tem email associado. Entre novamente para atualizar a sessão.");
      return;
    }
    if (!selectedAddress) {
      setEditingAddress(true);
      setError("Adicione um endereço de entrega para continuar.");
      return;
    }
    if (!selectedMethod) {
      setError("Nenhum método de pagamento disponível neste momento.");
      return;
    }
    if (selectedMethod.needsPhone && !effectivePaymentPhone.trim()) {
      setError("Indique o número de telemóvel para receber o pedido de pagamento.");
      return;
    }
    setError("");
    setPaymentState("submitting");
    const key = idemKey || newIdemKey();
    if (!idemKey) setIdemKey(key);
    try {
      const payload: OrderPayload = {
        items: [
          {
            productId: product.id,
            slug: product.slug,
            name: product.name,
            image: product.images[0],
            price: product.price,
            qty,
            variant,
          },
        ],
        subtotal,
        shipping,
        discount: 0,
        total,
        paymentMethod: selectedMethod.name,
        paymentInfo: selectedMethod.needsPhone ? { phone: effectivePaymentPhone } : undefined,
        address: {
          fullName: selectedAddress.fullName,
          phone: selectedAddress.phone,
          email: contactEmail,
          address: selectedAddress.address,
          city: selectedAddress.city,
          province: selectedAddress.province,
          neighborhood: selectedAddress.neighborhood,
          reference: selectedAddress.reference,
        },
      };
      const order = await submitOrder(payload, key);
      saveLocalOrder(order, authUser?.id);
      recordPurchase();
      pushNotification(authUser?.id ?? null, {
        id: `order-created:${order.id}`,
        title: "Pedido registado",
        message: `O seu pedido ${order.id} foi registado com sucesso.`,
      });
      setPlacedOrder(order);
      setPaymentState(
        isProviderPaymentLink(order.checkoutUrl)
          ? "redirect"
          : selectedMethod.needsPhone
            ? "waiting"
            : "timeout",
      );
    } catch (err) {
      setPaymentState("idle");
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível registar o pedido. Verifique a ligação e tente novamente.",
      );
    }
  };

  const handleRetryPayment = async () => {
    if (!placedOrder || retrying) return;
    setRetrying(true);
    setError("");
    try {
      const updated = await retryOrderPayment(placedOrder.id, effectivePaymentPhone);
      setPlacedOrder(updated);
      setPaymentState(
        isProviderPaymentLink(updated.checkoutUrl) ? "redirect" : "waiting",
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível repetir o pagamento.");
    } finally {
      setRetrying(false);
    }
  };

  const closeSheet = () => {
    onClose();
  };

  const orderLink = placedOrder
    ? `/pedido/${placedOrder.id}${contactEmail ? `?email=${encodeURIComponent(contactEmail)}` : ""}`
    : "/pedidos";

  return (
    <Modal open={open} onClose={closeSheet} title="Compra rápida" size="lg">
      {placedOrder ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-primary-100 bg-primary-50/50 p-5 text-center">
            <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary-100">
              {paymentState === "paid" ? (
                <CheckCircle2 className="size-7 text-emerald-700" aria-hidden />
              ) : paymentState === "redirect" || paymentState === "waiting" || paymentState === "submitting" ? (
                <Loader2 className="size-7 animate-spin text-primary-700" aria-hidden />
              ) : (
                <RefreshCw className="size-7 text-amber-700" aria-hidden />
              )}
            </span>
            <h3 className="mt-3 font-display text-lg font-extrabold text-slate-900">
              {paymentState === "paid"
                ? "Pagamento confirmado!"
                : paymentState === "redirect"
                  ? "Pedido registado — a abrir pagamento…"
                  : paymentState === "waiting"
                    ? "Confirme no seu telemóvel"
                    : paymentState === "timeout"
                      ? "Aguardando confirmação"
                      : paymentState === "failed"
                        ? "Pagamento não concluído"
                        : "Pedido registado"}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {paymentState === "redirect" ? (
                <>
                  Vamos abrir a página segura da Debito Pay. Se não abrir, use o botão
                  «Pagar agora».
                </>
              ) : paymentState === "waiting" ? (
                <>
                  Enviámos o pedido de pagamento para{" "}
                  <strong className="text-slate-800">{effectivePaymentPhone || "o seu telemóvel"}</strong>.
                  Introduza o PIN para confirmar — o estado atualiza automaticamente.
                </>
              ) : paymentState === "paid" ? (
                <>O seu pedido <strong>{placedOrder.id}</strong> está pago e confirmado.</>
              ) : paymentState === "timeout" ? (
                <>
                  Ainda não recebemos a confirmação do pagamento. Pode tentar novamente
                  ou acompanhar o estado na página do pedido.
                </>
              ) : (
                <>{error || "O pagamento não foi concluído. Pode tentar novamente."}</>
              )}
            </p>
            {error && paymentState !== "failed" && (
              <p role="alert" className="mt-2 text-xs font-semibold text-red-600">{error}</p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-100 p-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Pedido</span>
              <span className="font-mono font-semibold text-slate-800">{placedOrder.id}</span>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-3">
              <span className="text-slate-500">Total</span>
              <span className="font-display font-extrabold text-slate-900 tabular-nums">
                {format(placedOrder.total)}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">{placedOrder.paymentMethod}</p>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {paymentState === "redirect" && placedOrder.checkoutUrl ? (
              <Button href={placedOrder.checkoutUrl} size="lg">
                Pagar agora
              </Button>
            ) : paymentState === "paid" ? (
              <Button href={orderLink} size="lg">
                Acompanhar pedido
              </Button>
            ) : paymentState === "waiting" || paymentState === "timeout" || paymentState === "failed" ? (
              <Button size="lg" loading={retrying} onClick={() => void handleRetryPayment()}>
                <RefreshCw className="size-4" aria-hidden />
                {paymentState === "failed" ? "Tentar novamente" : "Reenviar pagamento"}
              </Button>
            ) : null}
            <Button href={orderLink} variant="outline" size="lg">
              Acompanhar pedido
            </Button>
            <Button variant="ghost" size="lg" onClick={closeSheet} className="sm:col-span-2">
              Fechar
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Resumo do item */}
          <div className="flex gap-3 rounded-2xl border border-slate-100 p-3">
            <span className="relative block size-16 shrink-0 overflow-hidden rounded-xl bg-slate-100">
              <ProductImage
                src={product.images[0]}
                alt={product.name}
                fill
                sizes="64px"
                label={product.name}
                imgClassName="object-contain"
              />
            </span>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-semibold text-slate-900">{product.name}</p>
              {variant && <p className="mt-0.5 text-xs text-slate-500">{variant}</p>}
              <p className="mt-1 text-xs text-slate-500">
                {qty} × {format(product.price)}
              </p>
            </div>
            <span className="shrink-0 font-display text-sm font-extrabold text-slate-900 tabular-nums">
              {format(subtotal)}
            </span>
          </div>

          {!logged ? (
            <div className="rounded-2xl border border-primary-100 bg-primary-50/40 p-5 text-center">
              <p className="text-sm font-semibold text-slate-900">
                Entre na sua conta para finalizar a compra
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Guardamos o produto selecionado e retomamos este checkout assim que entrar.
              </p>
              <Button className="mt-3" onClick={() => openLogin()}>
                Entrar / Criar conta
              </Button>
            </div>
          ) : (
            <>
              {/* Entrega */}
              <section aria-label="Entrega">
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <MapPin className="size-4 text-primary-600" aria-hidden /> Entrega
                  </h4>
                  {selectedAddress && !editingAddress && (
                    <button
                      type="button"
                      onClick={() => setEditingAddress(true)}
                      className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-semibold text-primary-700 hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
                    >
                      <Pencil className="size-3.5" aria-hidden /> Alterar
                    </button>
                  )}
                </div>

                {editingAddress ? (
                  <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
                    {addresses.length > 0 && (
                      <div className="space-y-2">
                        {addresses.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => {
                              setSelectedAddressId(a.id);
                              setPaymentPhone(a.phone);
                              setEditingAddress(false);
                            }}
                            className={cn(
                              "w-full rounded-xl border bg-surface p-3 text-left text-xs transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
                              a.id === selectedAddress?.id
                                ? "border-primary-500 ring-2 ring-primary-500/15"
                                : "border-slate-200 hover:border-primary-300",
                            )}
                          >
                            <span className="block font-semibold text-slate-900">
                              {a.fullName} · {a.phone}
                            </span>
                            <span className="mt-0.5 block text-slate-500">
                              {a.address}, {a.city} — {a.province}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Input
                        label="Nome completo"
                        required
                        value={newAddr.fullName}
                        onChange={(e) => setNewAddr((f) => ({ ...f, fullName: e.target.value }))}
                        maxLength={120}
                      />
                      <Input
                        label="Telefone"
                        required
                        value={newAddr.phone}
                        onChange={(e) => setNewAddr((f) => ({ ...f, phone: e.target.value }))}
                        placeholder="+258 84 123 4567"
                        maxLength={40}
                      />
                      <Select
                        label="Província"
                        required
                        value={newAddr.province}
                        onChange={(e) => setNewAddr((f) => ({ ...f, province: e.target.value }))}
                      >
                        {provinces.map((p) => (
                          <option key={p.name} value={p.name}>{p.name}</option>
                        ))}
                      </Select>
                      <Input
                        label="Cidade"
                        required
                        value={newAddr.city}
                        onChange={(e) => setNewAddr((f) => ({ ...f, city: e.target.value }))}
                        maxLength={80}
                      />
                      <div className="sm:col-span-2">
                        <Input
                          label="Endereço"
                          required
                          value={newAddr.address}
                          onChange={(e) => setNewAddr((f) => ({ ...f, address: e.target.value }))}
                          maxLength={300}
                        />
                      </div>
                      <Input
                        label="Bairro (opcional)"
                        value={newAddr.neighborhood}
                        onChange={(e) => setNewAddr((f) => ({ ...f, neighborhood: e.target.value }))}
                        maxLength={120}
                      />
                      <Input
                        label="Referência (opcional)"
                        value={newAddr.reference}
                        onChange={(e) => setNewAddr((f) => ({ ...f, reference: e.target.value }))}
                        maxLength={300}
                      />
                    </div>
                    {addressError && (
                      <p role="alert" className="text-xs font-semibold text-red-600">{addressError}</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" onClick={() => void saveNewAddress()}>
                        Guardar endereço
                      </Button>
                      {addresses.length > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditingAddress(false)}
                        >
                          Cancelar
                        </Button>
                      )}
                    </div>
                  </div>
                ) : selectedAddress ? (
                  <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-3 text-xs">
                    <p className="font-semibold text-slate-800">
                      {selectedAddress.fullName} · {selectedAddress.phone}
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      {selectedAddress.address}, {selectedAddress.city} — {selectedAddress.province}
                    </p>
                  </div>
                ) : null}
              </section>

              {/* Pagamento */}
              <section aria-label="Método de pagamento">
                <h4 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <CreditCard className="size-4 text-primary-600" aria-hidden /> Pagamento
                </h4>
                {availableMethods.length === 0 ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    Pagamentos online temporariamente indisponíveis.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {availableMethods.map((m) => {
                      const active = selectedMethod?.id === m.id;
                      const logo = methodLogos[m.id];
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => selectMethod(m.id)}
                          aria-pressed={active}
                          className={cn(
                            "flex items-center gap-2 rounded-xl border-2 p-2.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
                            active
                              ? "border-primary-600 bg-primary-50"
                              : "border-slate-200 hover:border-slate-300",
                          )}
                        >
                          <span
                            className={cn(
                              "relative block size-9 shrink-0 overflow-hidden rounded-lg border border-slate-100",
                              methodBg[m.id] ?? "bg-white",
                            )}
                          >
                            {logo && (
                              <ProductImage
                                src={logo.src}
                                alt={logo.alt}
                                fill
                                sizes="36px"
                                imgClassName="object-contain p-0.5"
                              />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-semibold text-slate-900">
                              {m.name}
                            </span>
                            <span className="block text-[11px] text-slate-500">
                              {m.id === "card" ? "Checkout seguro" : "Telemóvel"}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedMethod?.needsPhone && (
                  <div className="mt-3">
                    <Input
                      label="Número para pagamento"
                      value={paymentPhone || effectivePaymentPhone}
                      onChange={(e) => setPaymentPhone(e.target.value)}
                      placeholder="+258 84 123 4567"
                      hint="O pedido de pagamento será enviado para este número."
                      leadingIcon={<Smartphone className="size-4" aria-hidden />}
                      maxLength={20}
                    />
                  </div>
                )}
                {selectedMethod?.id === "card" && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                    <ShieldCheck className="size-4 text-primary-600" aria-hidden />
                    Será redirecionado para a página segura da Debito Pay.
                  </p>
                )}
              </section>

              {/* Totais */}
              <div className="rounded-2xl bg-slate-50 p-4 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-semibold tabular-nums">{format(subtotal)}</span>
                </div>
                <div className="mt-1.5 flex justify-between text-slate-600">
                  <span>Envio</span>
                  <span className="font-semibold tabular-nums">
                    {shipping === 0 ? "Grátis" : format(shipping)}
                  </span>
                </div>
                <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
                  <span>Total</span>
                  <span className="font-display font-extrabold tabular-nums">{format(total)}</span>
                </div>
              </div>

              {error && (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                  {error}
                </p>
              )}

              <Button
                size="lg"
                fullWidth
                loading={paymentState === "submitting"}
                disabled={!selectedMethod || paymentState === "submitting"}
                onClick={() => void handleSubmit()}
                className="h-14 text-base"
              >
                {selectedMethod?.needsPhone ? (
                  <>
                    <Smartphone className="size-5" aria-hidden /> Pagar {format(total)}
                  </>
                ) : (
                  <>
                    <CreditCard className="size-5" aria-hidden /> Pagar {format(total)}
                  </>
                )}
              </Button>
              <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="size-3.5" aria-hidden />
                Pagamento protegido pela Debito Pay. Não guardamos dados do cartão.
              </p>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
