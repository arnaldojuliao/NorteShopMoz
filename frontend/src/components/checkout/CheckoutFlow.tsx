"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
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
  fetchOrderTrackingResult,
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

type AddressField = "fullName" | "phone" | "address" | "city" | "province";
type AddressFieldErrors = Partial<Record<AddressField, string>>;

const ADDRESS_FIELD_IDS: Record<AddressField, string> = {
  fullName: "checkout-fullName",
  phone: "checkout-phone",
  address: "checkout-address",
  city: "checkout-city",
  province: "checkout-province",
};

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
  const [profile, , profileHydrated] = useLocalStorageState<UserProfile | null>("nsm:profile", null);
  const { data: shippingConfig } = useAsyncData(getShippingConfig, []);
  const provinces = shippingConfig?.provinces ?? localProvinces;
  const freeThreshold = shippingConfig?.freeShippingThreshold ?? LOCAL_FREE_SHIPPING_THRESHOLD;

  const [addresses, setAddresses] = useState<AddressBookEntry[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [editingAddress, setEditingAddress] = useState(false);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addressError, setAddressError] = useState("");
  const [addressFieldErrors, setAddressFieldErrors] = useState<AddressFieldErrors>({});
  const [locating, setLocating] = useState(false);
  const couponInputId = useId();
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
  const summaryTitleId = useId();
  const summaryRef = useRef<HTMLDivElement>(null);
  const [summaryFocusRequest, setSummaryFocusRequest] = useState(0);

  useEffect(() => {
    if (summaryFocusRequest > 0) summaryRef.current?.focus();
  }, [summaryFocusRequest]);

  const logged = Boolean(authUser);
  const contactEmail = authUser?.email ?? "";
  const userId = authUser?.id ?? null;

  // Refs para prefill estável sem re-executar o carregamento de endereços
  // (e perder edições) quando o objeto authUser/profile muda de identidade.
  const profileRef = useRef(profile);
  const authUserRef = useRef(authUser);
  useEffect(() => {
    profileRef.current = profile;
    authUserRef.current = authUser;
  }, [profile, authUser]);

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
  // Depende apenas de userId: refresh/updateAvatar (novo objeto authUser) não
  // pode re-executar isto e descartar edições em curso.
  useEffect(() => {
    let alive = true;
    const prof = profileRef.current;
    const currentUser = authUserRef.current;
    const local = readLocalAddresses(userId);
    const def = local.find((a) => a.isDefault) ?? local[0] ?? null;
    queueMicrotask(() => {
      if (!alive) return;
      setAddresses(local);
      setSelectedAddressId(def?.id ?? null);
      setEditingAddress(local.length === 0);
      setShowAddressForm(local.length === 0);
      setPaymentPhone((prev) => prev || def?.phone || prof?.phone || "");
    });
    if (currentUser) {
      void fetchMyAddresses().then((list) => {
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
  }, [userId]);

  // Preenche campos vazios quando o perfil localStorage hidrata (sem tocar no
  // que o utilizador já escreveu).
  useEffect(() => {
    if (!profileHydrated) return;
    queueMicrotask(() => {
      setNewAddr((prev) => {
        const next = {
          ...prev,
          fullName: prev.fullName || profile?.fullName || authUser?.fullName || "",
          phone: prev.phone || profile?.phone || "",
          province: prev.province || localProvinces[0]?.name || "",
        };
        return next.fullName === prev.fullName && next.phone === prev.phone && next.province === prev.province
          ? prev
          : next;
      });
      setPaymentPhone((prev) => prev || profile?.phone || "");
    });
  }, [profileHydrated, profile?.fullName, profile?.phone, authUser?.fullName]);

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
      const result = await fetchOrderTrackingResult(orderId, contactEmail);
      if (!alive) return;
      if (result.kind === "not-found") {
        setPaymentState("failed");
        setError("O pedido já não está disponível.");
        return;
      }
      if (result.kind === "ok") {
        const latest = result.order;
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

  const requestSummaryFocus = () => {
    setSummaryFocusRequest((n) => n + 1);
  };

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

  const updateAddressField = (
    field: "fullName" | "phone" | "address" | "city" | "province" | "neighborhood" | "reference",
    value: string,
  ) => {
    setNewAddr((prev) => ({ ...prev, [field]: value }));
    if (field in addressFieldErrors) {
      setAddressFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    if (addressError) setAddressError("");
  };

  const saveNewAddress = async () => {
    const errors: AddressFieldErrors = {};
    if (!newAddr.fullName.trim()) errors.fullName = "Indique o nome de quem recebe.";
    if (!newAddr.phone.trim()) errors.phone = "Indique um telefone de contacto.";
    if (!newAddr.address.trim()) errors.address = "Indique a rua, bairro e número.";
    if (!newAddr.city.trim()) errors.city = "Indique a cidade.";
    if (!newAddr.province.trim()) errors.province = "Escolha a província.";
    if (Object.keys(errors).length > 0) {
      setAddressFieldErrors(errors);
      setAddressError("Preencha os campos assinalados para guardar o endereço.");
      requestSummaryFocus();
      return;
    }
    setAddressFieldErrors({});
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
    setAddressFieldErrors({});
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
    setAddressFieldErrors({});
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
      requestSummaryFocus();
    } finally {
      setValidatingCoupon(false);
    }
  };

  const addressFormOpen = editingAddress && showAddressForm;

  const handleSubmit = async () => {
    if (paymentState === "submitting") return;
    if (items.length === 0) return;
    if (!logged) {
      openLogin();
      return;
    }
    if (addressFormOpen) {
      setError("Guarde ou cancele as alterações do endereço antes de continuar.");
      requestSummaryFocus();
      return;
    }
    if (!contactEmail.trim()) {
      setError("A sua conta não tem email associado. Entre novamente para atualizar a sessão.");
      requestSummaryFocus();
      return;
    }
    if (!selectedAddress) {
      setEditingAddress(true);
      setError("Adicione um endereço de entrega para continuar.");
      requestSummaryFocus();
      return;
    }
    if (!selectedMethod) {
      setError("Nenhum método de pagamento disponível neste momento.");
      requestSummaryFocus();
      return;
    }
    if (selectedMethod.needsPhone && !effectivePaymentPhone.trim()) {
      setError("Indique o número de telemóvel para receber o pedido de pagamento.");
      requestSummaryFocus();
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
        order.status === "Pagamento confirmado"
          ? "paid"
          : isProviderPaymentLink(order.checkoutUrl)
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
      requestSummaryFocus();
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
        {mode === "page" && <h1 className="sr-only">Finalizar compra</h1>}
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
    <section id="checkout-address-section" aria-label="Entrega">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
          <MapPin className="size-4 text-primary-600" aria-hidden /> Entrega
        </h2>
        {selectedAddress && !editingAddress && (
          <button
            type="button"
            onClick={() => {
              setEditingAddress(true);
              setShowAddressForm(false);
            }}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-primary-700 hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
          >
            <Pencil className="size-4" aria-hidden /> Alterar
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
            className="rounded-lg px-2 min-h-11 text-sm font-semibold text-primary-700 hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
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
                        <span className="rounded-full bg-primary-50 px-1.5 py-0.5 text-xs font-bold text-primary-700">
                          Padrão
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-slate-500">
                      {a.address}, {a.city} — {a.province}
                    </span>
                  </button>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-100 pt-1 text-xs font-semibold">
                    {!a.isDefault && (
                      <button
                        type="button"
                        onClick={() => void makeDefaultAddress(a)}
                        className="inline-flex min-h-11 items-center rounded-lg px-2 text-primary-700 hover:bg-primary-50 hover:underline"
                      >
                        Definir padrão
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEditAddress(a)}
                      className="inline-flex min-h-11 items-center rounded-lg px-2 text-primary-700 hover:bg-primary-50 hover:underline"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteAddress(a)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="size-3.5" aria-hidden /> Remover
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
                    className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  >
                    Cancelar
                  </button>
                )}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  id="checkout-fullName"
                  label="Nome completo"
                  required
                  autoComplete="name"
                  value={newAddr.fullName}
                  onChange={(e) => updateAddressField("fullName", e.target.value)}
                  error={addressFieldErrors.fullName}
                  maxLength={120}
                />
                <Input
                  id="checkout-phone"
                  label="Telefone"
                  required
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={newAddr.phone}
                  onChange={(e) => updateAddressField("phone", e.target.value)}
                  error={addressFieldErrors.phone}
                  placeholder="+258 84 123 4567"
                  maxLength={40}
                />
                <Select
                  id="checkout-province"
                  label="Província"
                  required
                  value={newAddr.province}
                  onChange={(e) => updateAddressField("province", e.target.value)}
                  error={addressFieldErrors.province}
                >
                  {provinces.map((p) => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </Select>
                <Input
                  id="checkout-city"
                  label="Cidade"
                  required
                  autoComplete="address-level2"
                  value={newAddr.city}
                  onChange={(e) => updateAddressField("city", e.target.value)}
                  error={addressFieldErrors.city}
                  maxLength={80}
                />
                <div className="sm:col-span-2">
                  <Input
                    id="checkout-address"
                    label="Endereço"
                    required
                    autoComplete="street-address"
                    value={newAddr.address}
                    onChange={(e) => updateAddressField("address", e.target.value)}
                    error={addressFieldErrors.address}
                    maxLength={300}
                  />
                </div>
                <Input
                  label="Bairro (opcional)"
                  value={newAddr.neighborhood}
                  onChange={(e) => updateAddressField("neighborhood", e.target.value)}
                  maxLength={120}
                />
                <Input
                  label="Referência (opcional)"
                  value={newAddr.reference}
                  onChange={(e) => updateAddressField("reference", e.target.value)}
                  maxLength={300}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {newAddr.coords ? (
                  <>
                    <span className="inline-flex min-h-11 items-center gap-1 text-emerald-700">
                      <MapPin className="size-3.5" aria-hidden />
                      {newAddr.coords.lat.toFixed(6)}, {newAddr.coords.lng.toFixed(6)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setNewAddr((p) => ({ ...p, coords: undefined }))}
                      className="inline-flex min-h-11 items-center px-2 font-semibold text-red-700 hover:underline"
                    >
                      Remover localização
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={locateMe}
                    disabled={locating}
                    className="inline-flex min-h-11 items-center gap-1 px-1 font-semibold text-primary-700 hover:underline disabled:opacity-50"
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
                <p role="alert" className="text-[13px] font-semibold text-red-700">{addressError}</p>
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
            <p className="mt-0.5 text-xs text-slate-500">
              {[selectedAddress.neighborhood, selectedAddress.reference].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );

  const couponSection = (
    <section id="checkout-coupon-section" aria-label="Cupão de desconto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCouponOpen((v) => !v)}
          aria-expanded={couponOpen}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-bold text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
        >
          <Tag className="size-4 text-primary-600" aria-hidden /> Cupão de desconto
          <ChevronDown
            className={cn("size-4 text-slate-400 transition-transform", couponOpen && "rotate-180")}
            aria-hidden
          />
        </button>
        {coupon && (
          <span className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-0.5 text-xs font-semibold text-emerald-700">
            {coupon.code} · -{format(couponDiscount)}
            <button
              type="button"
              onClick={() => {
                setCoupon(null);
                setCouponError("");
                setCouponCode("");
              }}
              className="flex size-11 items-center justify-center rounded-full text-emerald-800 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-700"
              aria-label="Remover cupão"
            >
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          </span>
        )}
      </div>
      {couponOpen && (
        <div className="mt-2">
          <label
            htmlFor={couponInputId}
            className="mb-1 block text-[13px] font-semibold text-slate-700"
          >
            Código do cupão de desconto
          </label>
          <div className="flex gap-2">
            <input
              id={couponInputId}
              type="text"
              autoComplete="off"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.trim().toUpperCase())}
              placeholder="EX: BEMVINDO10"
              aria-invalid={couponError ? true : undefined}
              aria-describedby={couponError ? `${couponInputId}-error` : undefined}
              className="h-12 min-w-0 flex-1 rounded-xl border border-border-control bg-surface px-3 text-base text-slate-900 placeholder:text-slate-500 focus:border-primary-600 focus:outline-none focus:ring-4 focus:ring-primary-500/25 sm:h-11 sm:text-sm"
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
          {couponError && (
            <p id={`${couponInputId}-error`} role="alert" className="mt-1.5 text-[13px] font-medium text-red-700">
              {couponError}
            </p>
          )}
        </div>
      )}
    </section>
  );

  const paymentSection = (
    <section id="checkout-payment-section" aria-label="Método de pagamento">
      <h2 className="mb-2 flex items-center gap-1.5 text-base font-bold text-slate-900">
        <CreditCard className="size-4 text-primary-600" aria-hidden /> Pagamento
      </h2>
      {availableMethods.length === 0 ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900">
          Pagamentos online temporariamente indisponíveis. Tente novamente mais
          tarde ou contacte o suporte.
        </p>
      ) : (
        <fieldset>
          <legend className="sr-only">Método de pagamento</legend>
          <div
            role="radiogroup"
            aria-label="Método de pagamento"
            className="grid gap-2 sm:grid-cols-2"
          >
            {availableMethods.map((m) => {
              const active = selectedMethod?.id === m.id;
              const logo = methodLogos[m.id];
              return (
                <button
                  key={m.id}
                  id={`checkout-payment-${m.id}`}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => selectMethod(m.id)}
                  onKeyDown={(e) => {
                    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
                    if (!keys.includes(e.key)) return;
                    e.preventDefault();
                    const idx = availableMethods.findIndex((x) => x.id === m.id);
                    let nextIdx = idx;
                    if (e.key === "ArrowRight" || e.key === "ArrowDown") nextIdx = (idx + 1) % availableMethods.length;
                    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") nextIdx = (idx - 1 + availableMethods.length) % availableMethods.length;
                    else if (e.key === "Home") nextIdx = 0;
                    else if (e.key === "End") nextIdx = availableMethods.length - 1;
                    const next = availableMethods[nextIdx];
                    if (!next) return;
                    selectMethod(next.id);
                    requestAnimationFrame(() => document.getElementById(`checkout-payment-${next.id}`)?.focus());
                  }}
                  className={cn(
                    "relative flex min-h-16 items-center gap-2.5 rounded-xl border-2 p-2.5 pr-7 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
                    active
                      ? "border-primary-600 bg-primary-50"
                      : "border-border-control/70 hover:border-slate-400",
                  )}
                >
                  {active && (
                    <span className="absolute right-2 top-2 flex size-5 items-center justify-center rounded-full bg-brand text-white">
                      <Check className="size-3" aria-hidden />
                    </span>
                  )}
                  <span
                    className={cn(
                      "relative block size-10 shrink-0 overflow-hidden rounded-lg border border-slate-200",
                      methodBg[m.id] ?? "bg-white",
                    )}
                  >
                    {logo && (
                      <ProductImage
                        src={logo.src}
                        alt=""
                        fill
                        sizes="40px"
                        imgClassName="object-contain p-0.5"
                      />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold leading-tight text-slate-900">
                      {m.name}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {active ? "Selecionado" : m.id === "card" ? "Checkout seguro" : "Telemóvel"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      {selectedMethod?.needsPhone && (
        <div className="mt-3">
          <Input
            id="checkout-payment-phone"
            label="Número para pagamento"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={paymentPhone}
            onChange={(e) => setPaymentPhone(e.target.value)}
            placeholder="+258 84 123 4567"
            hint={
              selectedMethod.id === "mpesa"
                ? "Vai receber um pedido M-Pesa neste número; confirme com o PIN."
                : selectedMethod.id === "emola"
                  ? "Vai receber um pedido e-Mola neste número para confirmar."
                  : "Vai receber um pedido mKesh neste número para confirmar."
            }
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
            <p className="line-clamp-2 text-[13px] font-medium text-slate-700">{i.name}</p>
            {i.variant && <p className="text-xs text-slate-500">{i.variant}</p>}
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
        <p className="mt-1 text-xs text-slate-500">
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
      className="mb-5 flex flex-wrap items-center gap-2 text-xs font-semibold"
      aria-label="Progresso do checkout"
    >
      <li className="flex items-center gap-1.5 text-emerald-700">
        <span className="flex size-6 items-center justify-center rounded-full bg-success text-white">
          <Check className="size-3.5" aria-hidden />
        </span>
        <Link href="/carrinho" className="inline-flex min-h-11 items-center hover:underline">
          Carrinho
        </Link>
      </li>
      <li className="h-px min-w-3 flex-1 bg-slate-200" aria-hidden />
      <li className="flex items-center gap-1.5 text-primary-700" aria-current="step">
        <span className="flex size-6 items-center justify-center rounded-full bg-brand text-white">
          2
        </span>
        Entrega e pagamento
      </li>
      <li className="h-px min-w-3 flex-1 bg-slate-200" aria-hidden />
      <li className="flex items-center gap-1.5 text-slate-500">
        <span className="flex size-6 items-center justify-center rounded-full bg-slate-200 text-slate-700">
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
      <p className="border-t border-slate-100 pt-2 text-center text-xs text-slate-500">
        Ao confirmar, concorda com os{" "}
        <Link href="/termos" className="font-semibold text-primary-700 underline underline-offset-2">
          Termos e condições
        </Link>
        .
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
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
            {items.reduce((sum, i) => sum + i.qty, 0)}{" "}
            {items.reduce((sum, i) => sum + i.qty, 0) === 1 ? "artigo" : "artigos"}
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

  const addressFieldErrorEntries: Array<[AddressField, string]> = [];
  for (const field of Object.keys(addressFieldErrors) as AddressField[]) {
    const message = addressFieldErrors[field];
    if (message) addressFieldErrorEntries.push([field, message]);
  }

  const summaryErrors: Array<{ key: string; message: string; targetId: string }> = [];
  for (const [field, message] of addressFieldErrorEntries) {
    summaryErrors.push({
      key: `address-${field}`,
      message,
      targetId:
        editingAddress && showAddressForm
          ? ADDRESS_FIELD_IDS[field]
          : "checkout-address-section",
    });
  }
  if (addressError && addressFieldErrorEntries.length === 0) {
    summaryErrors.push({
      key: "address",
      message: addressError,
      targetId: "checkout-address-section",
    });
  }
  if (couponError) {
    summaryErrors.push({
      key: "coupon",
      message: couponError,
      targetId: "checkout-coupon-section",
    });
  }
  if (error) {
    const targetId = error.includes("endereço")
      ? "checkout-address-section"
      : error.includes("telemóvel")
        ? "checkout-payment-phone"
        : "checkout-payment-section";
    summaryErrors.push({ key: "general", message: error, targetId });
  }

  const errorSummary =
    summaryErrors.length > 0 ? (
      <div
        ref={summaryRef}
        tabIndex={-1}
        role="alert"
        aria-labelledby={summaryTitleId}
        className="scroll-mt-4 rounded-xl border border-red-200 bg-red-50 p-3 focus:outline-2 focus:outline-offset-2 focus:outline-red-700"
      >
        <h2 id={summaryTitleId} className="text-sm font-bold text-red-800">
          Corrija os seguintes erros para continuar
        </h2>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13px] font-medium text-red-700">
          {summaryErrors.map((item) => (
            <li key={item.key}>
              <a
                href={`#${item.targetId}`}
                className="inline-flex min-h-11 items-center rounded-sm underline underline-offset-2 hover:text-red-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 sm:min-h-0 sm:py-0.5"
              >
                {item.message}
              </a>
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  if (mode === "page") {
    const itemCount = items.reduce((sum, i) => sum + i.qty, 0);
    return (
      <div className="py-4">
        <h1 className="mb-3 font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Finalizar compra
        </h1>
        {progress}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8">
          <div className="space-y-6">
            {errorSummary}
            {authBar}
            {mobileSummary}
            {error && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] font-semibold text-red-700 lg:hidden"
              >
                {error}
              </p>
            )}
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
              <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] font-semibold text-red-700">
                {error}
              </p>
            )}
            <Button
              type="button"
              size="lg"
              fullWidth
              loading={paymentState === "submitting"}
              disabled={!selectedMethod || paymentState === "submitting" || addressFormOpen}
              onClick={() => void handleSubmit()}
            >
              {payContent}
            </Button>
            {trustNote}
          </aside>
        </div>

        {/* CTA fixo no mobile */}
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-surface/95 px-3 pb-[calc(0.625rem+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-6px_24px_rgba(15,23,42,0.12)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-500">
                {itemCount} {itemCount === 1 ? "artigo" : "artigos"}
              </p>
              <p className="font-display text-lg font-extrabold text-slate-900 tabular-nums">
                {format(total)}
              </p>
            </div>
            <Button
              type="button"
              size="md"
              loading={paymentState === "submitting"}
              disabled={!selectedMethod || paymentState === "submitting" || addressFormOpen}
              onClick={() => void handleSubmit()}
              className="min-h-12 shrink-0 px-5"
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
      {errorSummary}
      <div className="rounded-2xl border border-slate-100 p-3">
        {itemsSummary}
      </div>
      {authBar}
      {addressSection}
      {couponSection}
      {paymentSection}
      {totalsSummary}
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] font-semibold text-red-700">
          {error}
        </p>
      )}
      <Button
        type="button"
        size="lg"
        fullWidth
        loading={paymentState === "submitting"}
        disabled={!selectedMethod || paymentState === "submitting" || addressFormOpen}
        onClick={() => void handleSubmit()}
        className="h-14 text-base"
      >
        {payContent}
      </Button>
      {trustNote}
    </div>
  );
}
