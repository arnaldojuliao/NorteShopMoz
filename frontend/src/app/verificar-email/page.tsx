"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Loader2,
  MailCheck,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { apiPost, ApiError } from "@/lib/api";
import { AuthLoading, AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { OtpInput } from "@/components/ui/OtpInput";
import { useAuth } from "@/context/AuthContext";
import { useLoginModal } from "@/context/LoginModalContext";
import { useToast } from "@/context/ToastContext";
import { CODE_LENGTH, useEmailVerificationCode } from "@/lib/useEmailVerificationCode";
import { isSupabaseAuthEnabled } from "@/lib/supabase/env";
import { cn } from "@/lib/utils";

const SUPABASE_ENABLED = isSupabaseAuthEnabled();

type State =
  | { status: "verifying" }
  | { status: "success"; email: string }
  | { status: "error"; message: string; canResend: boolean };

function VerifyEmailContent() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const verifiedFlag = params.get("verified") === "1";
  const authError = params.get("auth_error") ?? "";
  const { notify } = useToast();
  const { user, initializing, resendVerification } = useAuth();
  const { openLogin } = useLoginModal();
  const [state, setState] = useState<State>({ status: "verifying" });
  const [resendLoading, setResendLoading] = useState(false);
  const [resendEmail, setResendEmail] = useState("");
  const [countdown, setCountdown] = useState(0);

  // Confirmação pelo código de 6 dígitos do email — alternativa ao link, útil
  // quando ele expira ou se abre a página sem link. No legado o endpoint
  // identifica a conta pela sessão (é autenticado); no Supabase o `verifyOtp`
  // usa o email do utilizador/registo. O código vale 15 min.
  const {
    code,
    setCode,
    error,
    verifying,
    submit: submitCode,
    resend: resendCode,
    resending,
    resendCooldown,
    expiresLabel,
    codeExpired,
    startValidity,
  } = useEmailVerificationCode({
    notifyOnSuccess: false,
    active: Boolean(user && user.emailVerified !== true && state.status === "error"),
  });
  const canUseCode = Boolean(user && user.emailVerified !== true);

  const goToLogin = () => {
    openLogin();
    router.push("/");
  };

  useEffect(() => {
    if (canUseCode && state.status === "error") startValidity();
  }, [canUseCode, state.status, startValidity]);

  /** Confirma pelo código e passa para o estado de sucesso. */
  const confirmWithCode = async (value?: string) => {
    if (!user) return;
    if (await submitCode(undefined, value)) setState({ status: "success", email: user.email });
  };

  const handleCodeSubmit = (event: FormEvent) => {
    event.preventDefault();
    void confirmWithCode();
  };

  // Depois de confirmado, quem tem sessão segue para a conta ao fim de 3 s.
  useEffect(() => {
    if (state.status !== "success" || !user) return;
    const timer = setTimeout(() => {
      router.push("/configuracoes");
    }, 3000);
    return () => clearTimeout(timer);
  }, [state.status, user, router]);

  // Countdown for resend button
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  const resendVerificationEmail = async (email?: string) => {
    if (resendLoading) return;
    setResendLoading(true);
    try {
      if (SUPABASE_ENABLED) {
        await resendVerification(email);
      } else {
        await apiPost("/api/auth/resend-verification", {});
      }
      notify(
        SUPABASE_ENABLED
          ? "Novo email de confirmação enviado! Verifique a sua caixa de entrada."
          : "Novo link de verificação enviado! Verifique o seu email.",
      );
      setCountdown(60); // 60 seconds cooldown
      setState((prev) => (prev.status === "error" ? { ...prev, canResend: false } : prev));
    } catch (err) {
      const message =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Não foi possível reenviar o email.";
      notify(message, "error");
    } finally {
      setResendLoading(false);
    }
  };

  const handleResendEmailSubmit = (event: FormEvent) => {
    event.preventDefault();
    void resendVerificationEmail(resendEmail.trim());
  };

  // Confirmação por token do backend legado (links antigos continuam válidos
  // mesmo depois de o Supabase estar configurado).
  useEffect(() => {
    if (!token) return;
    let alive = true;
    const doVerify = async () => {
      try {
        const { data } = await apiPost<{ data: { email: string } }>("/api/auth/verify-email", { token });
        if (alive) setState({ status: "success", email: data.email });
      } catch (err) {
        if (!alive) return;
        const expired = err instanceof ApiError && /expirad/i.test(err.message);
        const invalid = err instanceof ApiError && /inválid/i.test(err.message);
        const message = expired
          ? "O link de verificação expirou. Pode pedir um novo email de confirmação."
          : invalid
            ? "A ligação de verificação é inválida ou já foi usada."
            : err instanceof ApiError
              ? err.message
              : "Não foi possível verificar o email.";
        setState({ status: "error", message, canResend: expired });
      }
    };
    void doVerify();
    return () => {
      alive = false;
    };
  }, [token]);

  // Legado sem token: sem link, explica o que fazer consoante a sessão.
  useEffect(() => {
    if (SUPABASE_ENABLED || token || initializing) return;
    let alive = true;
    queueMicrotask(() => {
      if (!alive) return;
      if (user?.emailVerified) {
        setState({ status: "success", email: user.email });
      } else if (user) {
        setState({
          status: "error",
          message:
            "Ainda falta confirmar o seu email. Insira o código de 6 dígitos que enviámos ou peça um novo código.",
          canResend: false,
        });
      } else {
        setState({
          status: "error",
          message:
            "Ligação de verificação inválida ou expirada. Inicie sessão para reenviar o email de confirmação.",
          canResend: false,
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [token, initializing, user]);

  // Callback do Supabase (`/auth/callback?next=/verificar-email`): a sessão já
  // foi criada no servidor; aguarda o boot do AuthContext para obter o email.
  useEffect(() => {
    if (!SUPABASE_ENABLED || token || initializing) return;
    let alive = true;
    let next: State;
    if (authError) {
      const friendly = /expired|invalid|expirad|inválid/i.test(authError)
        ? "A ligação de verificação é inválida ou expirou. Pode pedir um novo email abaixo."
        : authError;
      next = { status: "error", message: friendly, canResend: false };
    } else if (verifiedFlag) {
      next = { status: "success", email: user?.email ?? "O seu email" };
    } else if (user && user.emailVerified === false) {
      next = {
        status: "error",
        message:
          "O seu email ainda não foi confirmado. Verifique a caixa de entrada ou insira o código recebido.",
        canResend: false,
      };
    } else if (user) {
      next = { status: "success", email: user.email };
    } else {
      next = {
        status: "error",
        message:
          "Ligação de verificação inválida ou expirada. Inicie sessão para reenviar o email de confirmação.",
        canResend: false,
      };
    }
    // Fora do corpo síncrono do efeito (evita renders em cascata no mount).
    queueMicrotask(() => {
      if (alive) setState(next);
    });
    return () => {
      alive = false;
    };
  }, [token, initializing, user, verifiedFlag, authError]);

  return (
    <AuthShell>
      {state.status === "verifying" && (
        <div className="flex flex-col items-center py-8 text-center" aria-busy="true">
          <Loader2 className="size-10 animate-spin text-primary-600" aria-hidden />
          <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-slate-900">
            A confirmar o seu email…
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">Um momento, por favor.</p>
        </div>
      )}

      {state.status === "success" && (
        <div className="flex flex-col items-center text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-emerald-100">
            <CheckCircle2 className="size-9 text-emerald-700" aria-hidden />
          </span>
          <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-slate-900">
            Email confirmado com sucesso!
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            <span className="font-semibold text-slate-900">{state.email}</span> está verificado.
            Já pode comprar, guardar favoritos e acompanhar os seus pedidos.
          </p>
          <div className="mt-6 flex w-full flex-col gap-2.5">
            {user ? (
              <Button href="/configuracoes" size="lg" className="w-full">
                Ir para a minha conta
              </Button>
            ) : (
              <Button size="lg" fullWidth onClick={goToLogin}>
                Entrar na minha conta
              </Button>
            )}
            <Button href="/" variant="outline" fullWidth>
              Continuar a comprar
            </Button>
          </div>
          {user && (
            <p className="mt-3 text-xs text-slate-500" role="status">
              A redirecionar para a sua conta em 3 segundos…
            </p>
          )}
        </div>
      )}

      {state.status === "error" && (
        <div className="flex flex-col items-center text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-red-100">
            <XCircle className="size-9 text-red-600" aria-hidden />
          </span>
          <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-slate-900">
            Não foi possível confirmar o email
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{state.message}</p>

          {canUseCode && (
            <form onSubmit={handleCodeSubmit} className="mt-6 w-full text-left">
              <p className="text-sm font-medium text-slate-700">
                {SUPABASE_ENABLED
                  ? "Insira o código de 6 dígitos que enviámos para o seu email:"
                  : "Insira o código de 6 dígitos que enviámos para o seu email (vale 15 minutos):"}
              </p>
              <OtpInput
                autoFocus
                label="Código de verificação"
                value={code}
                onChange={setCode}
                onComplete={(value) => void confirmWithCode(value)}
                disabled={verifying || codeExpired}
                required
                error={
                  error ?? (codeExpired ? "O código expirou — peça um novo código." : null) ?? undefined
                }
                hint={
                  codeExpired ? undefined : `Expira em ${expiresLabel} · verifique também o spam.`
                }
                className="mt-4"
              />
              <Button
                type="submit"
                fullWidth
                size="lg"
                loading={verifying}
                disabled={codeExpired || code.length !== CODE_LENGTH}
                className="mt-4"
              >
                Confirmar com o código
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
                  : "Não recebeu? Enviar novo código"}
              </button>
            </form>
          )}

          {SUPABASE_ENABLED && !token && !user && (
            <form onSubmit={handleResendEmailSubmit} className="mt-6 w-full space-y-3 text-left">
              <p className="text-sm text-slate-600">
                Indique o email da conta para reenviar o link de confirmação.
              </p>
              <Input
                name="resendEmail"
                type="email"
                label="Email"
                required
                placeholder="nome@email.com"
                autoComplete="email"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
              />
              <Button
                type="submit"
                variant="secondary"
                fullWidth
                loading={resendLoading}
                disabled={countdown > 0}
                className={cn("gap-2", countdown > 0 && "opacity-70")}
              >
                {countdown <= 0 && <RotateCcw className="size-3.5" aria-hidden />}
                {countdown > 0
                  ? `Reenviar email (${countdown}s)`
                  : "Reenviar email de confirmação"}
              </Button>
            </form>
          )}

          {!SUPABASE_ENABLED && state.canResend && !canUseCode && user && (
            <div className="mt-5 w-full rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="flex items-start gap-2 text-left text-sm text-amber-700">
                <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                O link expirou ou é inválido. Pode pedir um novo link de verificação.
              </p>
              <Button
                onClick={() => void resendVerificationEmail()}
                disabled={resendLoading || countdown > 0}
                variant="secondary"
                fullWidth
                loading={resendLoading}
                className={cn("mt-3 gap-2", countdown > 0 && "opacity-70")}
              >
                {countdown <= 0 && <RotateCcw className="size-3.5" aria-hidden />}
                {countdown > 0
                  ? `Reenviar email (${countdown}s)`
                  : "Reenviar email de verificação"}
              </Button>
            </div>
          )}

          <div className="mt-6 flex w-full flex-col gap-2.5">
            {user ? (
              <Button href="/configuracoes" size="lg" fullWidth>
                Ir para a minha conta
              </Button>
            ) : (
              <Button size="lg" fullWidth onClick={goToLogin}>
                Entrar na minha conta
              </Button>
            )}
            <Button href="/" variant="outline" fullWidth>
              Continuar a comprar
            </Button>
          </div>
        </div>
      )}
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <AuthShell>
          <AuthLoading label="A carregar a verificação…" />
        </AuthShell>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
