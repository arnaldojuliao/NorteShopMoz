"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, MailCheck, XCircle, RotateCcw, Mail } from "lucide-react";
import { apiPost, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { OtpInput } from "@/components/ui/OtpInput";
import { useAuth } from "@/context/AuthContext";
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
    expiresLabel,
    codeExpired,
    startValidity,
  } = useEmailVerificationCode();
  const canUseCode = Boolean(user && user.emailVerified !== true);

  useEffect(() => {
    if (canUseCode && state.status === "error") startValidity();
  }, [canUseCode, state.status, startValidity]);

  /** Confirma pelo código e passa para o estado de sucesso. */
  const confirmWithCode = async () => {
    if (!user) return;
    if (await submitCode()) setState({ status: "success", email: user.email });
  };

  const handleCodeSubmit = (event: FormEvent) => {
    event.preventDefault();
    void confirmWithCode();
  };

  // Auto-redirect after successful verification
  useEffect(() => {
    if (state.status === "success") {
      const timer = setTimeout(() => {
        router.push("/configuracoes");
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [state.status, router]);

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
    if (SUPABASE_ENABLED && !token) return;
    let alive = true;
    const doVerify = async () => {
      if (!token) {
        if (alive) {
          setState({
            status: "error",
            message: "Link de verificação inválido — falta o token.",
            canResend: false,
          });
        }
        return;
      }
      try {
        const { data } = await apiPost<{ data: { email: string } }>("/api/auth/verify-email", { token });
        if (alive) setState({ status: "success", email: data.email });
      } catch (err) {
        if (!alive) return;
        const message = err instanceof ApiError ? err.message : "Não foi possível verificar o email.";
        const canResend = err instanceof ApiError && err.message.includes("expirado");
        setState({ status: "error", message, canResend });
      }
    };
    void doVerify();
    return () => {
      alive = false;
    };
  }, [token]);

  // Callback do Supabase (`/auth/callback?next=/verificar-email`): a sessão já
  // foi criada no servidor; aguarda o boot do AuthContext para obter o email.
  useEffect(() => {
    if (!SUPABASE_ENABLED || token || initializing) return;
    let alive = true;
    let next: State;
    if (authError) {
      const friendly = /expired|invalid|expirad|inválid/i.test(authError)
        ? "O link de verificação é inválido ou expirou. Pode pedir um novo email abaixo."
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
    <div className="container-nsm flex justify-center py-16">
      <div className="w-full max-w-md rounded-2xl border border-slate-100 bg-surface p-8 text-center shadow-card">
        {state.status === "verifying" && (
          <>
            <Loader2 className="mx-auto size-12 animate-spin text-primary-600" aria-hidden />
            <h1 className="mt-4 font-display text-xl font-extrabold text-slate-900">
              A confirmar o seu email…
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">Um momento, por favor.</p>
          </>
        )}

        {state.status === "success" && (
          <>
            <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="size-9 text-emerald-700" aria-hidden />
            </span>
            <h1 className="mt-4 font-display text-xl font-extrabold text-slate-900">
              Email confirmado com sucesso!
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              <span className="font-semibold text-slate-700">{state.email}</span> está verificado.
              Já pode comprar, guardar favoritos e acompanhar os seus pedidos.
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <Button href="/configuracoes" className="w-full">
                Ir para a minha conta
              </Button>
              <Button href="/" variant="outline" fullWidth>
                Continuar a comprar
              </Button>
            </div>
            <p className="mt-3 text-xs text-slate-400">
              Redirecionando para a sua conta em 3 segundos...
            </p>
          </>
        )}

        {state.status === "error" && (
          <>
            <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-red-100">
              <XCircle className="size-9 text-red-600" aria-hidden />
            </span>
            <h1 className="mt-4 font-display text-xl font-extrabold text-slate-900">
              Não foi possível confirmar o email
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{state.message}</p>

            {canUseCode && (
              <form
                onSubmit={handleCodeSubmit}
                className="mt-5 w-full rounded-xl border border-slate-200 bg-slate-50 p-4 text-left"
              >
                <p className="text-xs font-semibold text-slate-600">
                  {SUPABASE_ENABLED
                    ? "Ou insira o código de 6 dígitos que enviámos para o seu email:"
                    : "Ou insira o código de 6 dígitos que enviámos para o seu email (vale 15 minutos):"}
                </p>
                <OtpInput
                  label="Código de verificação"
                  value={code}
                  onChange={setCode}
                  onComplete={() => void confirmWithCode()}
                  disabled={verifying || codeExpired}
                  required
                  error={
                    error ?? (codeExpired ? "O código expirou — peça um novo código." : null) ?? undefined
                  }
                  hint={
                    codeExpired ? undefined : `Expira em ${expiresLabel} · verifique também o spam.`
                  }
                  className="mt-3"
                />
                <Button
                  type="submit"
                  fullWidth
                  loading={verifying}
                  disabled={codeExpired || code.length !== CODE_LENGTH}
                  className="mt-3"
                >
                  Confirmar com o código
                </Button>
                <button
                  type="button"
                  onClick={() => void resendCode()}
                  className="mx-auto mt-3 block text-xs font-semibold text-primary-700 transition hover:text-primary-800 hover:underline"
                >
                  Não recebeu? Enviar novo código
                </button>
              </form>
            )}

            {SUPABASE_ENABLED && !token && !user && (
              <form
                onSubmit={handleResendEmailSubmit}
                className="mt-5 w-full space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left"
              >
                <p className="text-xs text-slate-600">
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
                  <RotateCcw className={cn("size-3.5", resendLoading && "animate-spin")} />
                  {countdown > 0
                    ? `Reenviar email (${countdown}s)`
                    : "Reenviar email de confirmação"}
                </Button>
              </form>
            )}

            {!SUPABASE_ENABLED && state.canResend && !canUseCode && (
              <div className="mt-4 p-4 rounded-xl bg-amber-50 border border-amber-200">
                <p className="flex items-center justify-center gap-1.5 text-xs text-amber-700 mb-3">
                  <Mail className="size-3.5" />
                  O link expirou ou é inválido. Pode pedir um novo link de verificação.
                </p>
                <Button
                  onClick={() => void resendVerificationEmail()}
                  disabled={resendLoading || countdown > 0}
                  variant="secondary"
                  fullWidth
                  className={cn("gap-2", countdown > 0 && "opacity-70")}
                >
                  <RotateCcw className={cn("size-3.5", resendLoading && "animate-spin")} />
                  {countdown > 0 ? (
                    <>Reenviar email ({countdown}s)</>
                  ) : (
                    <>Reenviar email de verificação</>
                  )}
                </Button>
              </div>
            )}

            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-slate-400">
              <MailCheck className="size-3.5" /> Pode pedir um novo link na sua conta
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <Button href="/configuracoes" variant="secondary" fullWidth>
                Ir para a minha conta
              </Button>
              <Button href="/entrar" variant="outline" fullWidth>
                Entrar
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmailContent />
    </Suspense>
  );
}
