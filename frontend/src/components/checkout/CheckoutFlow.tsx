"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Loader2,
  Lock,
  MapPin,
  PackageCheck,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tag,
  Trash2,
  Truck,
} from "lucide-react";
import type { AddressBookEntry, Coupon, Order, UserProfile } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { ProductImage } from "@/components/product/ProductImage";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useCurrency } from "@/context/CurrencyContext";
import { useLoginModal } from "@/context/LoginModalContext";
import { useToast } from "@/context/ToastContext";
import { useAsyncData, useLocalStorageState } from "@/lib/hooks";
import { apiGet, apiPost, ApiError } from "@/lib/api";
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
    : `chk-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface CheckoutItemInput {
  productId: string;
  slug: string;
  name: string;
  image: string;
  price: number;
  qty: number;
  variant?: string;
}

interface CheckoutFlowProps {
  items: CheckoutItemInput[];
  mode: "sheet" | "page";
  onClose?: () => void;
  clearCartOnSuccess?: boolean;
}

/**
 * Arquitetura única de checkout usada pelo Express Checkout (sheet) e pela
 * página /checkout (carrinho). Resolve autenticação, endereço guardado/novo,
 * cupão, método de pagamento, criação do pedido, redirecionamento Debito Pay,
 * polling mobile money e repetição de pagamento.
 */
export function CheckoutFlow({
  items,
  mode,
  onClose,
  clearCartOnSuccess = false,
}: CheckoutFlowProps) {
  const { format } = useCurrency();
  const { user: authUser } = useAuth();
  const { openLogin } = useLoginModal();
  const { notify } = useToast();
  const { clear: clearCart } = useCart();
  const [profile] = useLocalStorageState<UserProfile | null>("nsm:profile", null);
  const { data: shippingConfig } = useAsyncData(getShippingConfig, []);
  const provinces = shippingConfig?.provinces ?? localProvinces;
  const freeThreshold = shippingConfig?.freeShippingThreshold ?? LOCAL_FREE_SHIPPING_THRESHOLD;

  const [localUser, setLocalUser] = useState<{ email: string; name: string } | null>(null);
  const [addresses, setAddresses] = useState<AddressBookEntry[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [editingAddress, setEditingAddress] = useState(false);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addressError, setAddressError] = useState("");
  const [locating, setLocating] = useState(false);
  const [newAddr, setNewAddr] = useState({
    fullName: "",
    phone: "",
    address: "",
    city: "",
    province: localProvinces[0]?.name ?? "",
    neighborhood: "",
    reference: "",
    coords: undefined as AddressBookEntry["coords"],
  });

  const [availableNames, setAvailableNames] = useState<Set<string> | null>(null);
  const [method, setMethod] = useState("mpesa");
  const [paymentPhone, setPaymentPhone] = useState("");
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [couponError, setCouponError] = useState("");
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);

  const [error, setError] = useState("");
  const [paymentState, setPaymentState] = useState<PaymentState>("idle");
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [idemKey, setIdemKey] = useState("");

  useEffect(() => {
    queueMicrotask(() => setLocalUser(getStoredUser()));
  }, []);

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

  const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  const provinceName = selectedAddress?.province ?? newAddr.province;
  const shippingFee = provinces.find((p) => p.name === provinceName)?.fee ?? 0;
  const shipping = subtotal >= freeThreshold ? 0 : shippingFee;
  const couponDiscount = coupon?.discount ?? 0;
  const total = Math.max(0, subtotal - couponDiscount) + shipping;

  const provinceInfo = provinces.find((p) => p.name === provinceName);
  const deliveryEstimate = provinceInfo
    ? `${provinceInfo.days[0]}–${provinceInfo.days[1]} dias úteis`
    : null;

  const effectivePaymentPhone =
    paymentPhone.trim() ||
    selectedAddress?.phone ||
    newAddr.phone ||
    profile?.phone ||
    "";

  // Carrega endereços (local + servidor) e telefone de pagamento. Também em
  // modo convidado: o formulário fica visível e só o pagamento exige login.
  useEffect(() => {
    let alive = true;
    const local = readLocalAddresses(userId);
    queueMicrotask(() => {
      if (!alive) return;
      setAddresses(local);
      const def = local.find((a) => a.isDefault) ?? local[0] ?? null;
      setSelectedAddressId(def?.id ?? null);
      setEditingAddress(local.length === 0);
      setShowAddressForm(local.length === 0);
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
        setShowAddressForm(false);
        setPaymentPhone((prev) => prev || (list.find((a) => a.isDefault) ?? list[0]).phone);
      });
    }
    return () => {
      alive = false;
    };
  }, [logged, userId, authUser, profile?.fullName, profile?.phone]);

  // Métodos disponíveis no backend.
  useEffect(() => {
    let alive = true;
    apiGet<{ data: { methods: string[] } }>("/api/payments/methods", 60_000)
      .then((res) => {
        if (!alive) return;
        const names = res.data?.methods;
        if (Array.isArray(names)) setAvailableNames(new Set(names));
      })
      .catch(() => {
        /* mantém todos visíveis; o servidor valida no fim */
      });
    return () => {
      alive = false;
    };
  }, []);

  // Escolhe o método inicial (último usado ou primeiro disponível).
  useEffect(() => {
    if (availableMethods.length === 0) return;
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
  }, [availableMethods, method]);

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

  const persistAddresses = async (next: AddressBookEntry[]) => {
    setAddresses(next);
    writeLocalAddresses(userId, next);
    if (authUser) {
      const saved = await saveMyAddresses(next);
      if (saved && saved.length > 0) {
        setAddresses(saved);
        writeLocalAddresses(userId, saved);
        return saved;
      }
    }
    return next;
  };

  const saveNewAddress = async () => {
    if (!newAddr.fullName.trim() || !newAddr.phone.trim() || !newAddr.address.trim() || !newAddr.city.trim()) {
      setAddressError("Preencha nome, telefone, endereço e cidade.");
      return;
    }
    setAddressError("");
    const existing = editingAddressId ? addresses.find((a) => a.id === editingAddressId) : null;
    const entry: AddressBookEntry = {
      id: existing?.id ?? `addr-${Date.now()}`,
      label: existing?.label ?? "Entrega",
      fullName: newAddr.fullName.trim(),
      phone: newAddr.phone.trim(),
      address: newAddr.address.trim(),
      city: newAddr.city.trim(),
      province: newAddr.province || localProvinces[0]?.name || "",
      neighborhood: newAddr.neighborhood.trim() || undefined,
      reference: newAddr.reference.trim() || undefined,
      isDefault: existing ? existing.isDefault : addresses.length === 0,
      coords: newAddr.coords ?? existing?.coords,
    };
    const next = existing
      ? addresses.map((a) => (a.id === entry.id ? entry : a))
      : [...addresses, entry];
    const saved = await persistAddresses(next);
    const savedEntry = existing
      ? saved.find((a) => a.id === entry.id)
      : saved[saved.length - 1];
    setSelectedAddressId(savedEntry?.id ?? entry.id);
    setPaymentPhone((prev) => prev || entry.phone);
    setEditingAddress(false);
    setShowAddressForm(false);
    setEditingAddressId(null);
    notify(existing ? "Endereço atualizado" : "Endereço de entrega guardado");
  };

  const startNewAddress = () => {
    setEditingAddressId(null);
    setAddressError("");
    setNewAddr({
      fullName: profile?.fullName || authUser?.fullName || "",
      phone: profile?.phone || "",
      address: "",
      city: "",
      province: localProvinces[0]?.name ?? "",
      neighborhood: "",
      reference: "",
      coords: undefined,
    });
    setShowAddressForm(true);
  };

  const startEditAddress = (a: AddressBookEntry) => {
    setEditingAddressId(a.id);
    setAddressError("");
    setNewAddr({
      fullName: a.fullName,
      phone: a.phone,
      address: a.address,
      city: a.city,
      province: a.province || localProvinces[0]?.name || "",
      neighborhood: a.neighborhood ?? "",
      reference: a.reference ?? "",
      coords: a.coords,
    });
    setShowAddressForm(true);
  };

  const deleteAddress = async (entry: AddressBookEntry) => {
    if (typeof window !== "undefined" && !window.confirm("Remover este endereço de entrega?")) {
      return;
    }
    const next = addresses.filter((a) => a.id !== entry.id);
    const saved = await persistAddresses(next);
    if (selectedAddressId === entry.id) {
      const fallback = saved.find((a) => a.isDefault) ?? saved[0] ?? null;
      setSelectedAddressId(fallback?.id ?? null);
      if (!fallback) {
        setEditingAddress(true);
        setShowAddressForm(true);
        setEditingAddressId(null);
      }
    }
    notify("Endereço removido");
  };

  const makeDefaultAddress = async (entry: AddressBookEntry) => {
    const next = addresses.map((a) => ({ ...a, isDefault: a.id === entry.id }));
    await persistAddresses(next);
    setSelectedAddressId(entry.id);
    setPaymentPhone(entry.phone);
    notify("Endereço predefinido atualizado");
  };

  const locateMe = () => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      notify("O seu navegador não suporta geolocalização.", "info");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setNewAddr((prev) => ({ ...prev, coords: { lat, lng } }));
        setLocating(false);
        notify("Localização marcada.");
      },
      () => {
        setLocating(false);
        notify("Não foi possível obter a sua localização.", "info");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const applyCoupon = async () => {
    if (!couponCode.trim()) {
      setCoupon(null);
      setCouponError("");
      return;
    }
    setValidatingCoupon(true);
    setCouponError("");
    try {
      const { data } = await apiPost<{
        data: {
          code: string;
          discountType: string;
          discountValue: number;
          discount: number;
          minimumSubtotal?: number;
        };
      }>("/api/orders/validate-coupon", { code: couponCode, subtotal });
      setCoupon({
        code: data.code,
        discountType: data.discountType,
        discountValue: data.discountValue,
        discount: data.discount,
        minimumSubtotal: data.minimumSubtotal,
      });
    } catch (err) {
      setCoupon(null);
      setCouponError(err instanceof ApiError ? err.message : "Cupão inválido.");
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleSubmit = async () => {
    if (paymentState === "submitting") return;
    if (items.length === 0) return;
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
        items: items.map((i) => ({
          productId: i.productId,
          slug: i.slug,
          name: i.name,
          image: i.image,
          price: i.price,
          qty: i.qty,
          variant: i.variant,
        })),
        subtotal,
        shipping,
        discount: couponDiscount,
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
        couponCode: coupon?.code || undefined,
      };
      const order = await submitOrder(payload, key);
      saveLocalOrder(order, authUser?.id);
      recordPurchase();
      pushNotification(authUser?.id ?? null, {
        id: `order-created:${order.id}`,
        title: "Pedido registado",
        message: `O seu pedido ${order.id} foi registado com sucesso.`,
      });
      if (clearCartOnSuccess) clearCart();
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
      setPaymentState(isProviderPaymentLink(updated.checkoutUrl) ? "redirect" : "waiting");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível repetir o pagamento.");
    } finally {
      setRetrying(false);
    }
  };

  if (placedOrder) {
    const orderLink = `/pedido/${placedOrder.id}${contactEmail ? `?email=${encodeURIComponent(contactEmail)}` : ""}`;
    const successView = (
      <div className={cn("mx-auto w-full", mode === "page" ? "max-w-2xl" : "")}>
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
          <h2 className="mt-3 font-display text-lg font-extrabold text-slate-900">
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
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            {paymentState === "redirect" ? (
              <>Vamos abrir a página segura da Debito Pay. Se não abrir, use o botão «Pagar agora».</>
            ) : paymentState === "waiting" ? (
              <>
                Enviámos o pedido de pagamento para{" "}
                <strong className="text-slate-800">{effectivePaymentPhone || "o seu telemóvel"}</strong>.
                Introduza o PIN para confirmar — o estado atualiza automaticamente.
              </>
            ) : paymentState === "paid" ? (
              <>O seu pedido <strong>{placedOrder.id}</strong> está pago e confirmado.</>
            ) : paymentState === "timeout" ? (
              <>Ainda não recebemos a confirmação do pagamento. Pode tentar novamente ou acompanhar o estado.</>
            ) : (
              <>{error || "O pagamento não foi concluído. Pode tentar novamente."}</>
            )}
          </p>
          {error && paymentState !== "failed" && (
            <p role="alert" className="mt-2 text-xs font-semibold text-red-600">{error}</p>
          )}
        </div>

        <div className="mt-4 rounded-2xl border border-slate-100 p-4 text-sm">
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

        {placedOrder.items?.length > 0 && (
          <div className="mt-4 rounded-2xl border border-slate-100 p-4 text-sm">
            <p className="font-bold text-slate-900">Resumo da compra</p>
            <ul className="mt-2 space-y-2">
              {placedOrder.items.map((i, idx) => (
                <li key={`${i.productId}|${i.variant ?? ""}|${idx}`} className="flex justify-between gap-3 text-xs">
                  <span className="min-w-0 text-slate-600">
                    {i.qty}× {i.name}
                    {i.variant ? ` · ${i.variant}` : ""}
                  </span>
                  <span className="shrink-0 font-semibold text-slate-800 tabular-nums">
                    {format(i.price * i.qty)}
                  </span>
                </li>
              ))}
            </ul>
            {placedOrder.address && (
              <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
                Entrega: {placedOrder.address.fullName} · {placedOrder.address.address},{" "}
                {placedOrder.address.city} — {placedOrder.address.province}
              </p>
            )}
          </div>
        )}

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {paymentState === "redirect" && placedOrder.checkoutUrl ? (
            <Button href={placedOrder.checkoutUrl} size="lg">Pagar agora</Button>
          ) : paymentState === "paid" ? (
            <Button href={orderLink} size="lg">Acompanhar pedido</Button>
          ) : paymentState === "waiting" || paymentState === "timeout" || paymentState === "failed" ? (
            <Button size="lg" loading={retrying} onClick={() => void handleRetryPayment()}>
              <RefreshCw className="size-4" aria-hidden />
              {paymentState === "failed" ? "Tentar novamente" : "Reenviar pagamento"}
            </Button>
          ) : null}
          <Button href={orderLink} variant="outline" size="lg">Acompanhar pedido</Button>
          <Button href="/" variant="outline" size="lg">Continuar a comprar</Button>
          {onClose && (
            <Button variant="ghost" size="lg" onClick={onClose} className="sm:col-span-2">
              Fechar
            </Button>
          )}
        </div>
      </div>
    );
    return successView;
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center py-14 text-center">
        <PackageCheck className="size-12 text-primary-600" aria-hidden />
        <h1 className="mt-4 font-display text-2xl font-bold">Não há nada para finalizar</h1>
        <p className="mt-2 text-sm text-slate-500">
          O seu carrinho está vazio. Adicione produtos antes de avançar para o checkout.
        </p>
        <Button href="/" className="mt-6">Ver produtos</Button>
      </div>
    );
  }

  const addressSection = (
    <section aria-label="Entrega">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <MapPin className="size-4 text-primary-600" aria-hidden /> Entrega
        </h4>
        {selectedAddress && !editingAddress && (
          <button
            type="button"
            onClick={() => {
              setEditingAddress(true);
              setShowAddressForm(false);
            }}
            className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-semibold text-primary-700 hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
          >
            <Pencil className="size-3.5" aria-hidden /> Alterar
          </button>
        )}
        {editingAddress && selectedAddress && (
          <button
            type="button"
            onClick={() => {
              setEditingAddress(false);
              setShowAddressForm(false);
              setEditingAddressId(null);
            }}
            className="rounded-lg px-1.5 py-1 text-xs font-semibold text-primary-700 hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
          >
            Concluir
          </button>
        )}
      </div>

      {editingAddress ? (
        <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
          {addresses.length > 0 && (
            <div className="space-y-2">
              {addresses.map((a) => (
                <div
                  key={a.id}
                  className={cn(
                    "rounded-xl border bg-surface p-3 text-xs transition",
                    a.id === selectedAddress?.id
                      ? "border-primary-500 ring-2 ring-primary-500/15"
                      : "border-slate-200",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAddressId(a.id);
                      setPaymentPhone(a.phone);
                      setEditingAddress(false);
                      setShowAddressForm(false);
                      setEditingAddressId(null);
                    }}
                    className="w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
                  >
                    <span className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                      {a.fullName} · {a.phone}
                      {a.isDefault && (
                        <span className="rounded-full bg-primary-50 px-1.5 py-0.5 text-[10px] font-bold text-primary-700">
                          Padrão
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-slate-500">
                      {a.address}, {a.city} — {a.province}
                    </span>
                  </button>
                  <div className="mt-2 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2 text-[11px] font-semibold">
                    {!a.isDefault && (
                      <button
                        type="button"
                        onClick={() => void makeDefaultAddress(a)}
                        className="text-primary-700 hover:underline"
                      >
                        Definir padrão
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEditAddress(a)}
                      className="text-primary-700 hover:underline"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteAddress(a)}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="size-3" aria-hidden /> Remover
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!showAddressForm && (
            <Button type="button" variant="outline" size="sm" onClick={startNewAddress}>
              <Plus className="size-3.5" aria-hidden /> Adicionar novo endereço
            </Button>
          )}

          {showAddressForm && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-surface p-3">
              <p className="flex items-center justify-between text-xs font-bold text-slate-900">
                <span>{editingAddressId ? "Editar endereço" : "Novo endereço"}</span>
                {addresses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddressForm(false);
                      setEditingAddressId(null);
                      setAddressError("");
                    }}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                  >
                    Cancelar
                  </button>
                )}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Nome completo"
                  required
                  autoComplete="name"
                  value={newAddr.fullName}
                  onChange={(e) => setNewAddr((f) => ({ ...f, fullName: e.target.value }))}
                  maxLength={120}
                />
                <Input
                  label="Telefone"
                  required
                  type="tel"
                  autoComplete="tel"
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
                  autoComplete="address-level2"
                  value={newAddr.city}
                  onChange={(e) => setNewAddr((f) => ({ ...f, city: e.target.value }))}
                  maxLength={80}
                />
                <div className="sm:col-span-2">
                  <Input
                    label="Endereço"
                    required
                    autoComplete="street-address"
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

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {newAddr.coords ? (
                  <>
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <MapPin className="size-3.5" aria-hidden />
                      {newAddr.coords.lat.toFixed(6)}, {newAddr.coords.lng.toFixed(6)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setNewAddr((p) => ({ ...p, coords: undefined }))}
                      className="font-semibold text-red-600 hover:underline"
                    >
                      Remover localização
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={locateMe}
                    disabled={locating}
                    className="inline-flex items-center gap-1 font-semibold text-primary-700 hover:underline disabled:opacity-50"
                  >
                    {locating ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <MapPin className="size-3.5" aria-hidden />
                    )}
                    {locating ? "A obter localização…" : "Usar localização atual (GPS)"}
                  </button>
                )}
              </div>

              {addressError && (
                <p role="alert" className="text-xs font-semibold text-red-600">{addressError}</p>
              )}
              <Button type="button" size="sm" onClick={() => void saveNewAddress()}>
                {editingAddressId ? "Guardar alterações" : "Guardar endereço"}
              </Button>
            </div>
          )}
        </div>
      ) : selectedAddress ? (
        <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-3 text-xs">
          <p className="font-semibold text-slate-800">
            {selectedAddress.fullName} · {selectedAddress.phone}
          </p>
          <p className="mt-0.5 text-slate-500">
            {selectedAddress.address}, {selectedAddress.city} — {selectedAddress.province}
          </p>
          {(selectedAddress.neighborhood || selectedAddress.reference) && (
            <p className="mt-0.5 text-[11px] text-slate-400">
              {[selectedAddress.neighborhood, selectedAddress.reference].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );

  const couponSection = (
    <section aria-label="Cupão de desconto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCouponOpen((v) => !v)}
          aria-expanded={couponOpen}
          className="inline-flex items-center gap-1.5 rounded-lg text-sm font-bold text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
        >
          <Tag className="size-4 text-primary-600" aria-hidden /> Cupão de desconto
          <ChevronDown
            className={cn("size-4 text-slate-400 transition-transform", couponOpen && "rotate-180")}
            aria-hidden
          />
        </button>
        {coupon && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
            {coupon.code} · -{format(couponDiscount)}
            <button
              type="button"
              onClick={() => {
                setCoupon(null);
                setCouponError("");
                setCouponCode("");
              }}
              className="rounded-full p-0.5 text-emerald-700 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-700"
              aria-label="Remover cupão"
            >
              <Trash2 className="size-3" aria-hidden />
            </button>
          </span>
        )}
      </div>
      {couponOpen && (
        <div className="mt-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.trim().toUpperCase())}
              aria-label="Código do cupão de desconto"
              placeholder="EX: BEMVINDO10"
              className="h-10 flex-1 rounded-xl border border-slate-200 bg-surface px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary-500 focus:outline-none focus:ring-4 focus:ring-primary-500/15"
            />
            <Button
              type="button"
              size="sm"
              onClick={() => void applyCoupon()}
              loading={validatingCoupon}
              disabled={!couponCode.trim()}
            >
              Aplicar
            </Button>
          </div>
          {couponError && <p className="mt-1.5 text-xs text-red-600">{couponError}</p>}
        </div>
      )}
    </section>
  );

  const paymentSection = (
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
                  "relative flex items-center gap-2 rounded-xl border-2 p-2.5 pr-6 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
                  active
                    ? "border-primary-600 bg-primary-50"
                    : "border-slate-200 hover:border-slate-300",
                )}
              >
                {active && (
                  <span className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-primary-600 text-white">
                    <Check className="size-2.5" aria-hidden />
                  </span>
                )}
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
                  <span className="block truncate text-xs font-semibold text-slate-900">{m.name}</span>
                  <span className="block text-[11px] text-slate-500">
                    {active ? "Selecionado" : m.id === "card" ? "Checkout seguro" : "Telemóvel"}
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
  );

  const itemsSummary = (
    <ul className="space-y-3">
      {items.map((i, idx) => (
        <li key={`${i.productId}|${i.variant ?? ""}|${idx}`} className="flex items-center gap-3">
          <span className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-slate-100">
            <ProductImage
              src={i.image}
              alt={i.name}
              fill
              sizes="56px"
              label={i.name}
              imgClassName="object-contain"
            />
            <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-navy-900 text-xs font-bold text-white">
              {i.qty}
            </span>
          </span>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-xs font-medium text-slate-700">{i.name}</p>
            {i.variant && <p className="text-[11px] text-slate-400">{i.variant}</p>}
          </div>
          <p className="text-sm font-semibold text-slate-800 tabular-nums">
            {format(i.price * i.qty)}
          </p>
        </li>
      ))}
    </ul>
  );

  const totalsSummary = (
    <div className="rounded-2xl bg-slate-50 p-4 text-sm">
      <div className="flex justify-between text-slate-600">
        <span>Subtotal</span>
        <span className="font-semibold tabular-nums">{format(subtotal)}</span>
      </div>
      {couponDiscount > 0 && (
        <div className="mt-1.5 flex justify-between text-emerald-700">
          <span>Cupão{coupon?.code ? ` (${coupon.code})` : ""}</span>
          <span className="font-semibold tabular-nums">-{format(couponDiscount)}</span>
        </div>
      )}
      <div className="mt-1.5 flex justify-between text-slate-600">
        <span className="flex items-center gap-1.5">
          <Truck className="size-4 text-primary-500" aria-hidden />
          Envio{provinceName ? ` (${provinceName})` : ""}
        </span>
        <span className="font-semibold tabular-nums">
          {shipping === 0 ? "Grátis" : format(shipping)}
        </span>
      </div>
      {deliveryEstimate && (
        <p className="mt-1 text-[11px] text-slate-500">
          Entrega estimada: {deliveryEstimate}
        </p>
      )}
      <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
        <span>TOTAL</span>
        <span className="font-display font-extrabold tabular-nums">{format(total)}</span>
      </div>
    </div>
  );

  const authBar = !logged ? (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary-100 bg-primary-50/40 px-4 py-3">
      <p className="text-xs leading-relaxed text-slate-700">
        Pode preparar o pedido agora. Para pagar, entre ou crie a sua conta — os dados
        preenchidos mantêm-se.
      </p>
      <Button type="button" size="sm" onClick={() => openLogin()}>
        Entrar / Criar conta
      </Button>
    </div>
  ) : null;

  const progress = (
    <ol
      className="mb-5 flex items-center gap-2 text-[11px] font-semibold sm:text-xs"
      aria-label="Progresso do checkout"
    >
      <li className="flex items-center gap-1.5 text-emerald-700">
        <span className="flex size-5 items-center justify-center rounded-full bg-emerald-600 text-white">
          <Check className="size-3" aria-hidden />
        </span>
        <Link href="/carrinho" className="hover:underline">Carrinho</Link>
      </li>
      <li className="h-px flex-1 bg-slate-200" aria-hidden />
      <li className="flex items-center gap-1.5 text-primary-700" aria-current="step">
        <span className="flex size-5 items-center justify-center rounded-full bg-primary-600 text-white">
          2
        </span>
        Entrega e pagamento
      </li>
      <li className="h-px flex-1 bg-slate-200" aria-hidden />
      <li className="flex items-center gap-1.5 text-slate-400">
        <span className="flex size-5 items-center justify-center rounded-full bg-slate-200 text-slate-600">
          3
        </span>
        Confirmação
      </li>
    </ol>
  );

  const trustNote = (
    <div className="space-y-2 rounded-2xl border border-slate-100 bg-surface p-3 text-xs text-slate-600">
      <p className="flex items-start gap-2">
        <Lock className="mt-0.5 size-3.5 shrink-0 text-emerald-700" aria-hidden />
        Pagamento seguro processado pela Debito Pay.
      </p>
      {deliveryEstimate && (
        <p className="flex items-start gap-2">
          <Truck className="mt-0.5 size-3.5 shrink-0 text-primary-600" aria-hidden />
          Entrega estimada: {deliveryEstimate}.
        </p>
      )}
      <p className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary-600" aria-hidden />
        <span>
          Devolução em 7 dias ·{" "}
          <Link href="/devolucoes" className="font-semibold text-primary-700 underline underline-offset-2">
            Política de devoluções
          </Link>
        </span>
      </p>
    </div>
  );

  const payContent = !logged ? (
    <>
      <Lock className="size-5" aria-hidden /> Entrar para pagar
    </>
  ) : selectedMethod?.needsPhone ? (
    <>
      <Smartphone className="size-5" aria-hidden /> Pagar {format(total)}
    </>
  ) : (
    <>
      <CreditCard className="size-5" aria-hidden /> Pagar {format(total)}
    </>
  );

  const mobileSummary = (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setMobileSummaryOpen((v) => !v)}
        aria-expanded={mobileSummaryOpen}
        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-surface px-4 py-3 text-left shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
      >
        <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-slate-900">
          <PackageCheck className="size-4 shrink-0 text-primary-600" aria-hidden />
          <span className="truncate">Resumo do pedido</span>
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
            {items.reduce((sum, i) => sum + i.qty, 0)} item(ns)
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="font-display text-base font-extrabold text-slate-900 tabular-nums">
            {format(total)}
          </span>
          <ChevronDown
            className={cn("size-4 text-slate-400 transition-transform", mobileSummaryOpen && "rotate-180")}
            aria-hidden
          />
        </span>
      </button>
      {mobileSummaryOpen && (
        <div className="mt-2 space-y-3 rounded-2xl border border-slate-100 bg-surface p-4 shadow-sm">
          {itemsSummary}
          {totalsSummary}
        </div>
      )}
    </div>
  );

  if (mode === "page") {
    return (
      <div className="py-4">
        {progress}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8">
          <div className="space-y-6">
            {authBar}
            {mobileSummary}
            {addressSection}
            {couponSection}
            {paymentSection}
            {trustNote}
          </div>
          <aside className="hidden h-fit space-y-4 lg:block">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">O seu pedido</h2>
              <div className="mt-4">{itemsSummary}</div>
              <div className="mt-4">{totalsSummary}</div>
            </div>
            {error && (
              <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                {error}
              </p>
            )}
            <Button
              type="button"
              size="lg"
              fullWidth
              loading={paymentState === "submitting"}
              disabled={!selectedMethod || paymentState === "submitting"}
              onClick={() => void handleSubmit()}
            >
              {payContent}
            </Button>
            {trustNote}
            <p className="text-center text-xs text-slate-400">
              Ao confirmar, concorda com os{" "}
              <Link href="/termos" className="text-primary-600 underline underline-offset-2">
                Termos e condições
              </Link>.
            </p>
          </aside>
        </div>

        {/* CTA fixo no mobile */}
        <div className="fixed inset-x-0 bottom-[env(safe-area-inset-bottom)] z-40 border-t border-slate-200 bg-surface/95 px-3 py-2.5 shadow-[0_-6px_24px_rgba(15,23,42,0.12)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-slate-500">
                {items.reduce((sum, i) => sum + i.qty, 0)} artigo(s)
              </p>
              <p className="font-display text-lg font-extrabold text-slate-900 tabular-nums">
                {format(total)}
              </p>
            </div>
            <Button
              type="button"
              size="md"
              loading={paymentState === "submitting"}
              disabled={!selectedMethod || paymentState === "submitting"}
              onClick={() => void handleSubmit()}
              className="h-11 shrink-0 px-5"
            >
              {!logged ? "Entrar para pagar" : "Pagar"}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-100 p-3">
        {itemsSummary}
      </div>
      {authBar}
      {addressSection}
      {couponSection}
      {paymentSection}
      {totalsSummary}
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
      <Button
        type="button"
        size="lg"
        fullWidth
        loading={paymentState === "submitting"}
        disabled={!selectedMethod || paymentState === "submitting"}
        onClick={() => void handleSubmit()}
        className="h-14 text-base"
      >
        {payContent}
      </Button>
      {trustNote}
    </div>
  );
}
