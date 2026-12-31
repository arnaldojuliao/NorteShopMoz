"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Heart,
  Loader2,
  LogIn,
  Mail,
  PackageCheck,
  User,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { LogoMark } from "@/components/ui/Logo";
import { OtpInput } from "@/components/ui/OtpInput";
import { PasswordField } from "@/components/ui/PasswordField";
import { PasswordStrength } from "@/components/ui/PasswordStrength";
import { AUTH_NOTICE_KEY, useAuth } from "@/context/AuthContext";
import { CODE_LENGTH, useEmailVerificationCode } from "@/lib/useEmailVerificationCode";
import { useLoginModal } from "@/context/LoginModalContext";
import { useToast } from "@/context/ToastContext";
import { ApiError } from "@/lib/api";
import { useDialog } from "@/lib/useDialog";
import { cn } from "@/lib/utils";
import { isSupabaseAuthEnabled } from "@/lib/supabase/env";
import { validateStrongPassword } from "@/lib/supabase/auth";
import { FacebookIcon, GoogleIcon } from "@/components/ui/SocialIcons";

type Mode = "login" | "register";

type FieldErrors = Partial<Record<"fullName" | "email" | "password" | "confirmPassword", string>>;

interface FormState {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  rememberMe: boolean;
}

const EMPTY_FORM: FormState = {
  fullName: "",
  email: "",
  password: "",
  confirmPassword: "",
  rememberMe: false,
};

/** Modo Supabase Auth (quando URL + anon key estão definidas no build). */
const SUPABASE_ENABLED = isSupabaseAuthEnabled();

/**
 * Login social — no modo legado os botões dependem das variáveis NEXT_PUBLIC_
 * (vazias → ocultos). No modo Supabase são geridos pelo próprio Supabase Auth,
 * por isso aparecem sempre (o provider tem de estar ativo no dashboard).
 */
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
const FACEBOOK_APP_ID = process.env.NEXT_PUBLIC_FACEBOOK_APP_ID ?? "";
const FACEBOOK_SDK_SRC = "https://connect.facebook.net/pt_PT/sdk.js";
const GOOGLE_GSI_SRC = "https://accounts.google.com/gsi/client";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
            auto_select?: boolean;
          }) => void;
          renderButton: (el: HTMLElement, options: Record<string, unknown>) => void;
          prompt: (notification?: (notification: { isNotDisplayed: () => boolean; isSkippedMoment: () => boolean }) => void) => void;
        };
      };
    };
    FB?: {
      init: (config: { appId: string; version: string; xfbml?: boolean }) => void;
      login: (
        cb: (response: { status?: string; authResponse?: { accessToken?: string } }) => void,
        options: { scope: string; return_scopes?: boolean },
      ) => void;
    };
  }
}

/** Injeta um script uma única vez (SDKs de login social). */
const loadedScripts = new Set<string>();
function loadScript(src: string): Promise<void> {
  if (loadedScripts.has(src)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.onload = () => {
      loadedScripts.add(src);
      resolve();
    };
    script.onerror = () => reject(new Error("Não foi possível carregar o serviço de login"));
    document.head.appendChild(script);
  });
}

/** Carrega e inicializa o SDK do Facebook (uma vez) com o appId da loja. */
async function getFacebookSdk() {
  const existing = window.FB;
  if (existing) return existing;
  await loadScript(FACEBOOK_SDK_SRC);
  const fb = window.FB;
  if (!fb) throw new Error("Não foi possível carregar o login do Facebook");
  fb.init({ appId: FACEBOOK_APP_ID, version: "v19.0", xfbml: false });
  return fb;
}

/** Marca NorteShopMoz (monograma + nome) — usada no painel de marca (desktop). */
function BrandMark({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark className={cn(size === "sm" ? "size-10" : "size-11")} />
      <span className="flex flex-col leading-none">
        <span className="font-display text-lg font-extrabold tracking-tight text-white">
          Norte<span className="text-sky-400">Shop</span>Moz
        </span>
        <span className="mt-0.5 text-xs font-medium uppercase tracking-[0.18em] text-white/60">
          Compras fáceis · Moçambique
        </span>
      </span>
    </span>
  );
}

/** Benefícios exibidos no painel de marca (desktop). */
const BENEFITS = [
  {
    icon: PackageCheck,
    title: "Acompanhe os seus pedidos",
    desc: "Estado em tempo real, do checkout à entrega.",
  },
  {
    icon: Heart,
    title: "Guarde os seus favoritos",
    desc: "As suas escolhas à mão em qualquer dispositivo.",
  },
  {
    icon: Zap,
    title: "Checkout mais rápido",
    desc: "Dados e endereços guardados para comprar num toque.",
  },
];

export function LoginModal() {
  const { open } = useLoginModal();
  // Montar o diálogo apenas quando aberto reinicia naturalmente todo o estado
  // (modo, campos, erros, passo «Conta criada») em cada abertura.
  if (!open) return null;
  return <LoginModalDialog />;
}

function LoginModalDialog() {
  const { closeLogin } = useLoginModal();
  const { login, register, socialLogin, signInWithOAuth } = useAuth();
  const { notify } = useToast();

  const [mode, setMode] = useState<Mode>("login");
  // Confirmação de registo: guarda o nome para mostrar na mensagem.
  const [registered, setRegistered] = useState<{ name: string; email: string } | null>(null);
  const [codeConfirmed, setCodeConfirmed] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const panelRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const fullNameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const codeSuccessRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const handleClose = useCallback(() => {
    closeLogin();
  }, [closeLogin]);

  useDialog(true, panelRef, { onClose: handleClose, initialFocusRef: emailRef });

  // Confirmação do email pelo código de 6 dígitos no próprio ecrã de registo: o
  // `register` já deixa a sessão ativa (legado) ou o código é validado no
  // Supabase com o email registado. O código vale 15 min — o contador arranca
  // quando o ecrã «Conta criada» aparece.
  const {
    code,
    setCode,
    error: codeError,
    verifying,
    submit: submitCode,
    resend: resendCode,
    resending,
    resendCooldown,
    expiresLabel,
    codeExpired,
    startValidity,
  } = useEmailVerificationCode({ email: registered?.email, notifyOnSuccess: false, active: Boolean(registered) });

  useEffect(() => {
    if (registered) startValidity();
  }, [registered, startValidity]);

  // Aviso deixado por um bloqueio detetado no arranque da sessão (ex.: conta
  // banida pelo admin enquanto o utilizador tinha sessão Supabase ativa).
  useEffect(() => {
    let notice: string | null = null;
    try {
      notice = window.sessionStorage.getItem(AUTH_NOTICE_KEY);
      if (notice) window.sessionStorage.removeItem(AUTH_NOTICE_KEY);
    } catch {
      /* armazenamento indisponível */
    }
    if (!notice) return;
    let alive = true;
    queueMicrotask(() => {
      if (!alive) return;
      setMode("login");
      setError(notice);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Mensagens de erro nunca ficam escondidas pelo scroll do painel.
  useEffect(() => {
    if (!error) return;
    const node = errorRef.current;
    if (!node) return;
    if (typeof requestAnimationFrame !== "function") {
      node.scrollIntoView({ block: "nearest" });
      return;
    }
    const raf = requestAnimationFrame(() => {
      node.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(raf);
  }, [error]);

  useEffect(() => {
    if (codeConfirmed) codeSuccessRef.current?.focus({ preventScroll: true });
  }, [codeConfirmed]);

  /** Confirma o código e passa a mostrar a conta como verificada. */
  const confirmWithCode = async (value?: string) => {
    if (await submitCode(undefined, value)) setCodeConfirmed(true);
  };

  const handleCodeSubmit = (event: FormEvent) => {
    event.preventDefault();
    void confirmWithCode();
  };

  /** Credencial (ID token) do Google → valida no backend e liga/cria a conta. */
  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      setLoading(true);
      setError(null);
      try {
        await socialLogin("google", credential);
        closeLogin();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Não foi possível entrar com o Google.");
      } finally {
        setLoading(false);
      }
    },
    [socialLogin, closeLogin],
  );

  /**
   * Login com Google: carrega o GSI (Identity Services) e abre o pedido de
   * credencial. Sem carregar o script, `window.google` é undefined e o botão
   * não fazia nada (falha silenciosa).
   */
  const handleSupabaseOAuth = async (provider: "google" | "facebook") => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      await signInWithOAuth(provider);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Não foi possível entrar com ${provider === "google" ? "o Google" : "o Facebook"}.`,
      );
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (loading) return;
    if (SUPABASE_ENABLED) {
      await handleSupabaseOAuth("google");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await loadScript(GOOGLE_GSI_SRC);
      const gsi = window.google?.accounts?.id;
      if (!gsi) {
        setError("Não foi possível carregar o login do Google. Tente novamente.");
        setLoading(false);
        return;
      }
      gsi.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (resp) => {
          if (resp.credential) {
            void handleGoogleCredential(resp.credential);
          } else {
            setLoading(false);
          }
        },
        auto_select: false,
      });
      // Se o utilizador fechar o pedido sem escolher conta, repõe o botão.
      gsi.prompt((notification) => {
        if (notification.isNotDisplayed() || notification.isSkippedMoment()) setLoading(false);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível entrar com o Google.");
      setLoading(false);
    }
  };

  /** Login com Facebook: no modo Supabase redireciona via OAuth; no legado SDK → backend. */
  const handleFacebookLogin = async () => {
    if (loading) return;
    if (SUPABASE_ENABLED) {
      await handleSupabaseOAuth("facebook");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const FB = await getFacebookSdk();
      FB.login(
        async (response) => {
          try {
            if (response?.status !== "connected" || !response.authResponse?.accessToken) {
              setError("Login com Facebook cancelado.");
              return;
            }
            await socialLogin("facebook", response.authResponse.accessToken);
            closeLogin();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Não foi possível entrar com o Facebook.");
          } finally {
            setLoading(false);
          }
        },
        { scope: "email", return_scopes: true },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível entrar com o Facebook.");
      setLoading(false);
    }
  };

  const setField = (key: keyof FormState, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (error) setError(null);
    if (key !== "rememberMe") {
      setFieldErrors((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key as keyof FieldErrors];
        return next;
      });
    }
  };

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setError(null);
    setFieldErrors({});
    if (next === "login") {
      setForm((prev) => ({ ...prev, password: "", confirmPassword: "" }));
    }
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next: Mode =
      event.key === "Home" ? "login" : event.key === "End" ? "register" : mode === "login" ? "register" : "login";
    switchMode(next);
    requestAnimationFrame(() => document.getElementById(`auth-tab-${next}`)?.focus());
  };

  const focusField = (key: keyof FieldErrors) => {
    const refs: Record<keyof FieldErrors, RefObject<HTMLInputElement | null>> = {
      fullName: fullNameRef,
      email: emailRef,
      password: passwordRef,
      confirmPassword: confirmRef,
    };
    refs[key].current?.focus();
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading) return;
    const email = form.email.trim();
    const fullName = form.fullName.trim();
    const password = form.password;
    const confirmPassword = form.confirmPassword;

    const nextErrors: FieldErrors = {};
    if (mode === "register") {
      if (!fullName) nextErrors.fullName = "Indique o seu nome completo.";
      if (!email) nextErrors.email = "Indique o seu email.";
      if (!password) nextErrors.password = "Escolha uma palavra-passe.";
      else if (validateStrongPassword(password)) {
        nextErrors.password = "A palavra-passe não cumpre os requisitos indicados.";
      }
      if (!confirmPassword) nextErrors.confirmPassword = "Confirme a palavra-passe.";
      else if (password !== confirmPassword) {
        nextErrors.confirmPassword = "As palavras-passe não coincidem.";
      }
    } else {
      if (!email) nextErrors.email = "Indique o seu email.";
      if (!password) nextErrors.password = "Indique a palavra-passe.";
    }
    const firstInvalid = (["fullName", "email", "password", "confirmPassword"] as const).find(
      (key) => nextErrors[key],
    );
    if (firstInvalid) {
      setError(null);
      setFieldErrors(nextErrors);
      focusField(firstInvalid);
      return;
    }

    setFieldErrors({});
    setError(null);
    setLoading(true);
    try {
      const name = fullName.split(" ")[0] || email.split("@")[0] || "Cliente";
      const authUser =
        mode === "register"
          ? await register({ fullName, email, password, phone: "" })
          : await login(email, password, form.rememberMe);
      if (mode === "register") {
        if (authUser.emailVerified) {
          // Supabase com confirmação automática: a conta já está ativa.
          notify("Conta criada com sucesso!");
          handleClose();
        } else {
          // Passo de confirmação no próprio modal (sem toast duplicado).
          setCodeConfirmed(false);
          setRegistered({ name: authUser.fullName || name, email: authUser.email || email });
        }
      } else {
        handleClose();
      }
    } catch (err) {
      if (err instanceof ApiError || err instanceof Error) {
        // Erros do backend (ApiError, incluindo 503 de rede) e do Supabase Auth
        // já chegam traduzidos pelo AuthContext/api — mostra a causa real.
        setError(err.message);
      } else {
        // Falha inesperada no próprio cliente. NÃO simular sessão: sem JWT do
        // backend a conta não fica autenticada (o AuthContext continuaria com
        // user=null e o header não mudava). Mostra o erro e deixa tentar de novo.
        setError("Não foi possível concluir o login. Tente novamente.");
      }
    } finally {
      setLoading(false);
    }
  };

  const showGoogle = SUPABASE_ENABLED || Boolean(GOOGLE_CLIENT_ID);
  const showFacebook = SUPABASE_ENABLED || Boolean(FACEBOOK_APP_ID);
  const title = registered
    ? "Conta criada com sucesso!"
    : mode === "login"
      ? "Entrar na sua conta"
      : "Criar conta";

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6">
      {/* Fundo escuro difuso */}
      <div
        className="animate-fade-in absolute inset-0 bg-navy-950/70 backdrop-blur-sm"
        onClick={handleClose}
        aria-hidden
      />

      {/* Painel — bottom sheet no telemóvel, diálogo centrado a partir de sm,
          split-screen (marca + formulário) só em ecrãs largos (lg). */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="animate-fade-up relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface shadow-2xl focus:outline-none sm:max-w-md sm:rounded-2xl lg:max-w-4xl"
      >
        <span
          aria-hidden
          className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-slate-200 sm:hidden"
        />
        {/* Fechar — fixo ao painel (não rola com o conteúdo) */}
        <button
          type="button"
          onClick={handleClose}
          aria-label="Fechar"
          className="absolute right-3 top-3 z-20 flex size-11 items-center justify-center rounded-full bg-surface/90 text-slate-500 shadow-sm backdrop-blur transition hover:bg-slate-100 hover:text-slate-700 sm:shadow-none"
        >
          <X className="size-5" aria-hidden />
        </button>

        <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          {/* ── Painel de marca (apenas desktop largo) ─────────────── */}
          <aside className="theme-inverse relative hidden overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-primary-800 p-10 text-white lg:flex lg:flex-col">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-sky-400/20 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-28 -left-16 size-80 rounded-full bg-primary-400/15 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-12 right-8 size-44 rounded-full border border-white/10"
            />

            <BrandMark />

            <div className="relative my-auto py-8">
              <p className="text-xs font-bold uppercase tracking-[0.22em] text-sky-300">
                Bem-vindo à NorteShopMoz
              </p>
              <p className="mt-3 font-display text-3xl font-extrabold leading-tight text-white">
                A sua loja,
                <br />
                sempre consigo.
              </p>
              <p className="mt-3 max-w-xs text-sm leading-relaxed text-white/70">
                Entre para acompanhar pedidos, guardar favoritos e comprar mais rápido.
              </p>

              <ul className="mt-8 space-y-4">
                {BENEFITS.map((b) => (
                  <li key={b.title} className="flex items-start gap-3.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
                      <b.icon className="size-4 text-sky-300" aria-hidden />
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-white">{b.title}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-white/60">
                        {b.desc}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="relative text-xs text-white/60">
              Entrega para todo Moçambique · M-Pesa · e-Mola · Cartão
            </p>
          </aside>

          {/* ── Conteúdo (formulário ou confirmação) ───────────────── */}
          <div className="min-h-0 overflow-y-auto px-4 pb-6 pt-6 sm:p-8 lg:p-10">
            <div className="mx-auto w-full max-w-sm">
              {registered ? (
                /* ── Conta criada + confirmação do email ─────────────── */
                <div className="flex flex-col items-center text-center">
                  <span className="flex size-14 items-center justify-center rounded-full bg-emerald-100">
                    <CheckCircle2 className="size-8 text-emerald-700" aria-hidden />
                  </span>
                  <h2
                    id={titleId}
                    className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-900"
                  >
                    {title}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Enviámos um código de 6 dígitos para{" "}
                    <span className="font-semibold text-slate-900">{registered.email}</span>.{" "}
                    {SUPABASE_ENABLED
                      ? "Insira-o abaixo ou abra o link do email para ativar a conta."
                      : "Insira-o abaixo em 15 minutos para confirmar a sua conta — também pode confirmar pelo link do email."}
                  </p>

                  {codeConfirmed ? (
                    <div
                      ref={codeSuccessRef}
                      tabIndex={-1}
                      role="status"
                      className="mt-6 w-full rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-left focus:outline-none"
                    >
                      <p className="flex items-start gap-2.5 text-sm font-semibold text-emerald-700">
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
                        Email confirmado! A sua conta está verificada.
                      </p>
                      <p className="mt-1 pl-6 text-xs leading-relaxed text-emerald-700">
                        Já pode comprar, guardar favoritos e acompanhar os seus pedidos.
                      </p>
                    </div>
                  ) : (
                    <form onSubmit={handleCodeSubmit} className="mt-6 w-full">
                      <OtpInput
                        autoFocus
                        label="Código de verificação"
                        value={code}
                        onChange={setCode}
                        onComplete={(value) => void confirmWithCode(value)}
                        disabled={verifying || codeExpired}
                        required
                        error={
                          codeError ??
                          (codeExpired ? "O código expirou — peça um novo código." : null) ??
                          undefined
                        }
                        hint={
                          codeExpired
                            ? undefined
                            : `Expira em ${expiresLabel} · verifique também o spam.`
                        }
                      />
                      <Button
                        type="submit"
                        fullWidth
                        size="lg"
                        loading={verifying}
                        disabled={codeExpired || code.length !== CODE_LENGTH}
                        className="mt-4"
                      >
                        Confirmar email
                      </Button>
                      <button
                        type="button"
                        onClick={() => void resendCode()}
                        disabled={resending || resendCooldown > 0}
                        className="mx-auto mt-1 inline-flex min-h-11 items-center justify-center gap-1.5 px-2 text-sm font-semibold text-primary-700 transition hover:text-primary-800 hover:underline disabled:cursor-not-allowed disabled:text-slate-500 disabled:no-underline"
                      >
                        {resending && <Loader2 className="size-4 animate-spin" aria-hidden />}
                        {resendCooldown > 0
                          ? `Não recebeu? Reenviar em ${resendCooldown}s`
                          : SUPABASE_ENABLED
                            ? "Não recebeu? Reenviar email de confirmação"
                            : "Não recebeu? Enviar novo código"}
                      </button>
                    </form>
                  )}

                  {codeConfirmed ? (
                    <div className="mt-5 w-full">
                      <Button size="lg" fullWidth onClick={handleClose}>
                        Continuar para a loja
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-4 flex w-full flex-col items-center gap-1">
                      <button
                        type="button"
                        onClick={handleClose}
                        className="inline-flex min-h-11 items-center justify-center rounded-xl px-3 text-sm font-semibold text-slate-600 underline underline-offset-2 transition hover:text-slate-900"
                      >
                        Confirmar mais tarde
                      </button>
                      <p className="max-w-xs text-xs leading-relaxed text-slate-500">
                        {SUPABASE_ENABLED
                          ? "Precisa de confirmar o email antes de iniciar sessão — use o link ou o código."
                          : "Pode confirmar quando quiser em Configurações → Segurança da conta."}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* Cabeçalho do formulário */}
                  <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
                    <LogoMark className="size-12 sm:size-14 lg:hidden" />
                    <h2
                      id={titleId}
                      className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-900 lg:mt-0"
                    >
                      {title}
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                      {mode === "login"
                        ? "Bem-vindo de volta! Entre para acompanhar pedidos e guardar favoritos."
                        : "Registe-se para comprar mais rápido e acompanhar os seus pedidos."}
                    </p>
                  </div>

                  {/* Separadores Entrar / Criar conta */}
                  <div
                    role="tablist"
                    aria-label="Entrar ou criar conta"
                    className="relative mt-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-lg bg-surface shadow-sm transition-transform duration-300 ease-out",
                        mode === "register" && "translate-x-full",
                      )}
                    />
                    {(["login", "register"] as Mode[]).map((m) => (
                      <button
                        key={m}
                        id={`auth-tab-${m}`}
                        type="button"
                        role="tab"
                        aria-selected={mode === m}
                        aria-controls="auth-form-panel"
                        tabIndex={mode === m ? 0 : -1}
                        onClick={() => switchMode(m)}
                        onKeyDown={onTabKeyDown}
                        className={cn(
                          "relative z-10 inline-flex h-11 items-center justify-center rounded-lg text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
                          mode === m
                            ? "text-primary-700"
                            : "text-slate-600 hover:text-slate-800",
                        )}
                      >
                        {m === "login" ? "Entrar" : "Criar conta"}
                      </button>
                    ))}
                  </div>

                  <div
                    id="auth-form-panel"
                    role="tabpanel"
                    aria-labelledby={`auth-tab-${mode}`}
                  >
                    <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
                      {mode === "register" && (
                        <Input
                          ref={fullNameRef}
                          name="fullName"
                          label="Nome completo"
                          required
                          value={form.fullName}
                          onChange={(e) => setField("fullName", e.target.value)}
                          placeholder="Ex.: Anabela dos Santos"
                          autoComplete="name"
                          leadingIcon={<User className="size-4" />}
                          error={fieldErrors.fullName}
                        />
                      )}
                      <Input
                        ref={emailRef}
                        name="email"
                        type="email"
                        label="Email"
                        required
                        value={form.email}
                        onChange={(e) => setField("email", e.target.value)}
                        placeholder="nome@email.com"
                        autoComplete="email"
                        leadingIcon={<Mail className="size-4" />}
                        error={fieldErrors.email}
                      />
                      <PasswordField
                        ref={passwordRef}
                        name="password"
                        label="Palavra-passe"
                        required
                        value={form.password}
                        onChange={(e) => setField("password", e.target.value)}
                        placeholder="••••••••"
                        autoComplete={mode === "login" ? "current-password" : "new-password"}
                        toggleName="palavra-passe"
                        error={fieldErrors.password}
                        hint={
                          mode === "register" && !form.password
                            ? "Mínimo 8 caracteres, com maiúscula, minúscula, número e símbolo."
                            : undefined
                        }
                      />
                      {mode === "register" && form.password.length > 0 && (
                        <PasswordStrength password={form.password} className="-mt-1" />
                      )}

                      {mode === "register" && (
                        <PasswordField
                          ref={confirmRef}
                          name="confirmPassword"
                          label="Confirmar palavra-passe"
                          required
                          value={form.confirmPassword}
                          onChange={(e) => setField("confirmPassword", e.target.value)}
                          placeholder="••••••••"
                          autoComplete="new-password"
                          toggleName="confirmação da palavra-passe"
                          error={fieldErrors.confirmPassword}
                        />
                      )}

                      {mode === "login" && (
                        <div className="-my-2 flex justify-end">
                          <Link
                            href="/recuperar-password"
                            onClick={handleClose}
                            className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-primary-700 transition hover:text-primary-800 hover:underline"
                          >
                            Esqueceu a palavra-passe?
                          </Link>
                        </div>
                      )}

                      {/* Remember me checkbox (apenas login legado; no Supabase a
                          persistência da sessão é gerida pelos cookies do SSR). */}
                      {mode === "login" && !SUPABASE_ENABLED && (
                        <label className="flex min-h-11 cursor-pointer select-none items-center gap-2.5 text-sm text-slate-600">
                          <input
                            type="checkbox"
                            name="rememberMe"
                            checked={form.rememberMe}
                            onChange={(e) => setField("rememberMe", e.target.checked)}
                            className="peer sr-only"
                          />
                          <span
                            aria-hidden
                            className="flex size-5 shrink-0 items-center justify-center rounded-md border border-border-control bg-surface text-transparent transition peer-checked:border-brand peer-checked:bg-brand peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-600"
                          >
                            <Check className="size-3.5" strokeWidth={3} />
                          </span>
                          Lembrar-me (30 dias)
                        </label>
                      )}

                      {error && (
                        <p
                          ref={errorRef}
                          role="alert"
                          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
                        >
                          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                          <span>{error}</span>
                        </p>
                      )}

                      <Button type="submit" fullWidth size="lg" loading={loading}>
                        {mode === "login" ? (
                          <>
                            <LogIn className="size-4" aria-hidden /> Entrar
                          </>
                        ) : (
                          <>
                            <UserPlus className="size-4" aria-hidden /> Criar conta
                          </>
                        )}
                      </Button>
                    </form>

                    {/* Login social — Google e Facebook */}
                    {(showGoogle || showFacebook) && (
                      <div className="mt-6">
                        <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                          <span className="h-px flex-1 bg-slate-200" aria-hidden />
                          ou
                          <span className="h-px flex-1 bg-slate-200" aria-hidden />
                        </div>
                        <div className="mt-4 flex flex-col gap-2.5">
                          {showGoogle && (
                            <button
                              type="button"
                              onClick={() => void handleGoogleLogin()}
                              disabled={loading}
                              className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-border-control bg-surface px-4 text-sm font-semibold text-slate-700 transition hover:border-primary-400 hover:bg-slate-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <GoogleIcon className="size-5" />
                              Continuar com Google
                            </button>
                          )}
                          {showFacebook && (
                            <button
                              type="button"
                              onClick={() => void handleFacebookLogin()}
                              disabled={loading}
                              className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-border-control bg-surface px-4 text-sm font-semibold text-slate-700 transition hover:border-primary-400 hover:bg-slate-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <FacebookIcon className="size-5 text-[#1877F2]" />
                              Continuar com Facebook
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <p className="mt-6 text-center text-xs leading-relaxed text-slate-500">
                      Ao {mode === "login" ? "entrar" : "criar uma conta"}, aceita os{" "}
                      <Link
                        href="/termos"
                        onClick={handleClose}
                        className="inline-block py-1 font-semibold text-slate-700 underline underline-offset-2 transition hover:text-primary-700"
                      >
                        Termos e Condições
                      </Link>{" "}
                      e a{" "}
                      <Link
                        href="/privacidade"
                        onClick={handleClose}
                        className="inline-block py-1 font-semibold text-slate-700 underline underline-offset-2 transition hover:text-primary-700"
                      >
                        Política de Privacidade
                      </Link>
                      .
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
