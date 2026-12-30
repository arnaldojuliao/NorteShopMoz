"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, KeyRound, Loader2, MailCheck, ShieldCheck, XCircle } from "lucide-react";
import { apiPost, ApiError } from "@/lib/api";
import { AuthLoading, AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { LogoMark } from "@/components/ui/Logo";
import { PasswordField } from "@/components/ui/PasswordField";
import { PasswordStrength } from "@/components/ui/PasswordStrength";
import { useAuth } from "@/context/AuthContext";
import { useLoginModal } from "@/context/LoginModalContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  authCallbackUrl,
  mapSupabaseAuthError,
  validateStrongPassword,
} from "@/lib/supabase/auth";

const SUPABASE_ENABLED = isSupabaseAuthEnabled();

type DoneKind = "requested" | "reset" | null;

type FieldErrors = Partial<Record<"password" | "confirmPassword", string>>;

function ErrorBanner({
  message,
  errorRef,
}: {
  message: string;
  errorRef: React.RefObject<HTMLParagraphElement | null>;
}) {
  return (
    <p
      ref={errorRef}
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
    >
      <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{message}</span>
    </p>
  );
}

function ForgotPasswordContent() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") ?? "";
  const recovery = params.get("recovery") === "1";
  const authError = params.get("auth_error") ?? "";
  const { user, initializing } = useAuth();
  const { openLogin } = useLoginModal();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [done, setDone] = useState<DoneKind>(null);
  // No modo legado o token só é validado ao submeter: se o backend o rejeitar
  // (inválido/expirado) mostramos o estado dedicado com «Pedir novo link».
  const [linkInvalid, setLinkInvalid] = useState(false);

  const errorRef = useRef<HTMLParagraphElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  // No Supabase a recuperação chega via `/auth/callback?next=/recuperar-password?recovery=1`:
  // o callback troca o código por sessão e esta página deixa atualizar a password.
  const recoverySession = SUPABASE_ENABLED && recovery && Boolean(user);
  const waitingRecovery = SUPABASE_ENABLED && recovery && initializing;
  const resetMode = SUPABASE_ENABLED ? recoverySession : Boolean(token);

  // Erro derivado do estado do callback (sem efeito): a ligação de recuperação
  // é inválida/expirada se o callback devolveu `auth_error` ou não criou sessão.
  const recoveryError =
    SUPABASE_ENABLED && recovery && !initializing && !done && !user
      ? authError && !/expired|invalid|expirad|inválid/i.test(authError)
        ? authError
        : "A ligação de recuperação é inválida ou expirou. Peça um novo email."
      : null;

  const invalidLinkError = linkInvalid
    ? "A ligação de recuperação é inválida ou expirou. Peça um novo link."
    : recoveryError;

  const goToLogin = () => {
    openLogin();
    router.push("/");
  };

  /** Volta ao pedido de recuperação, limpando o estado do token inválido. */
  const requestNewLink = () => {
    setLinkInvalid(false);
    setError(null);
    setFieldErrors({});
    setPassword("");
    setConfirm("");
    router.replace("/recuperar-password");
  };

  // Erros de rede/API aparecem junto ao botão e nunca ficam fora do ecrã.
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

  const requestReset = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      if (SUPABASE_ENABLED) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("O serviço de autenticação não está disponível.");
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(
          email.trim().toLowerCase(),
          { redirectTo: authCallbackUrl("/recuperar-password?recovery=1") },
        );
        if (resetError) {
          throw new Error(
            mapSupabaseAuthError(resetError, "Não foi possível enviar o email de recuperação."),
          );
        }
      } else {
        await apiPost("/api/auth/forgot-password", { email: email.trim() });
      }
      setDone("requested");
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Não foi possível enviar o email.",
      );
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const nextErrors: FieldErrors = {};
    const strengthError = password ? validateStrongPassword(password) : "Escolha uma nova palavra-passe.";
    if (strengthError) nextErrors.password = "A palavra-passe não cumpre os requisitos indicados.";
    if (!confirm) nextErrors.confirmPassword = "Confirme a palavra-passe.";
    else if (password !== confirm) nextErrors.confirmPassword = "As palavras-passe não coincidem.";
    if (nextErrors.password || nextErrors.confirmPassword) {
      setError(null);
      setFieldErrors(nextErrors);
      (nextErrors.password ? passwordRef : confirmRef).current?.focus();
      return;
    }
    setFieldErrors({});
    setError(null);
    setLoading(true);
    try {
      if (SUPABASE_ENABLED) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("O serviço de autenticação não está disponível.");
        const { error: updateError } = await supabase.auth.updateUser({ password });
        if (updateError) {
          throw new Error(
            mapSupabaseAuthError(updateError, "Não foi possível repor a palavra-passe."),
          );
        }
        // A sessão de recuperação (criada pelo callback) só serve para provar
        // a identidade neste passo; termina-se para o utilizador voltar a
        // entrar com a nova palavra-passe, em vez de ficar autenticado.
        try {
          await supabase.auth.signOut();
        } catch {
          /* ignora — o essencial é a password já ter sido atualizada */
        }
      } else {
        await apiPost("/api/auth/reset-password", { token, password });
      }
      setDone("reset");
    } catch (err) {
      const message =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Não foi possível repor a palavra-passe.";
      if (!SUPABASE_ENABLED && /inválid|expirad/i.test(message)) {
        setLinkInvalid(true);
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  };

  if (waitingRecovery) {
    return (
      <AuthShell>
        <div className="flex flex-col items-center py-8 text-center" aria-busy="true">
          <Loader2 className="size-8 animate-spin text-primary-600" aria-hidden />
          <p className="mt-3 text-sm text-slate-600">A validar a ligação de recuperação…</p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      {done === "requested" && (
        <div className="flex flex-col items-center text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-emerald-100">
            <MailCheck className="size-9 text-emerald-700" aria-hidden />
          </span>
          <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-slate-900">
            Verifique o seu email
          </h1>
          <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-slate-600">
            Se existir uma conta com esse email, enviámos um link para repor a palavra-passe.
            Verifique a caixa de entrada e o spam.
          </p>
          <div className="mt-6 flex w-full flex-col gap-2.5">
            <Button size="lg" fullWidth onClick={goToLogin}>
              Voltar para o início de sessão
            </Button>
            <Button href="/" variant="outline" fullWidth>
              Continuar a comprar
            </Button>
          </div>
          <button
            type="button"
            onClick={() => {
              setDone(null);
              setEmail("");
            }}
            className="mt-2 inline-flex min-h-11 items-center justify-center px-2 text-sm font-semibold text-primary-700 hover:underline"
          >
            Usar outro email
          </button>
        </div>
      )}

      {done === "reset" && (
        <div className="flex flex-col items-center text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-emerald-100">
            <CheckCircle2 className="size-9 text-emerald-700" aria-hidden />
          </span>
          <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-slate-900">
            Palavra-passe atualizada
          </h1>
          <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-slate-600">
            Já pode entrar com a nova palavra-passe.
          </p>
          <div className="mt-6 flex w-full flex-col gap-2.5">
            <Button size="lg" fullWidth onClick={goToLogin}>
              Entrar com a nova palavra-passe
            </Button>
            <Button href="/" variant="outline" fullWidth>
              Continuar a comprar
            </Button>
          </div>
        </div>
      )}

      {!done && invalidLinkError && (
        <div className="flex flex-col items-center text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-red-100">
            <XCircle className="size-9 text-red-600" aria-hidden />
          </span>
          <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-slate-900">
            Ligação inválida ou expirada
          </h1>
          <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-slate-600">{invalidLinkError}</p>
          <div className="mt-6 flex w-full flex-col gap-2.5">
            <Button size="lg" fullWidth onClick={requestNewLink}>
              Pedir novo link
            </Button>
            <Button variant="outline" fullWidth onClick={goToLogin}>
              Voltar a entrar
            </Button>
          </div>
        </div>
      )}

      {!done && !invalidLinkError && !waitingRecovery && (
        <>
          <div className="flex flex-col items-center text-center">
            <LogoMark className="size-12 sm:size-14" />
            <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-900">
              {resetMode ? "Repor palavra-passe" : "Recuperar palavra-passe"}
            </h1>
            <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-slate-600">
              {resetMode
                ? "Escolha uma nova palavra-passe para a sua conta."
                : "Insira o email da conta para receber o link de recuperação."}
            </p>
          </div>

          {resetMode ? (
            <form onSubmit={resetPassword} className="mt-6 flex flex-col gap-4">
              <PasswordField
                ref={passwordRef}
                name="password"
                label="Nova palavra-passe"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => ({ ...prev, password: undefined }));
                  }
                }}
                placeholder="••••••••"
                autoComplete="new-password"
                toggleName="nova palavra-passe"
                error={fieldErrors.password}
                hint={
                  password
                    ? undefined
                    : "Mínimo 8 caracteres, com maiúscula, minúscula, número e símbolo."
                }
              />
              {password.length > 0 && (
                <PasswordStrength password={password} className="-mt-1" />
              )}
              <PasswordField
                ref={confirmRef}
                name="confirmPassword"
                label="Confirmar palavra-passe"
                required
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value);
                  setError(null);
                  if (fieldErrors.confirmPassword) {
                    setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                  }
                }}
                placeholder="••••••••"
                autoComplete="new-password"
                toggleName="confirmação da palavra-passe"
                error={fieldErrors.confirmPassword}
              />
              {error && <ErrorBanner message={error} errorRef={errorRef} />}
              <Button type="submit" fullWidth size="lg" loading={loading}>
                <ShieldCheck className="size-4" aria-hidden /> Repor palavra-passe
              </Button>
            </form>
          ) : (
            <form onSubmit={requestReset} className="mt-6 flex flex-col gap-4">
              <Input
                name="email"
                type="email"
                label="Email da conta"
                required
                placeholder="nome@email.com"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError(null);
                }}
              />
              {error && <ErrorBanner message={error} errorRef={errorRef} />}
              <Button type="submit" fullWidth size="lg" loading={loading}>
                <MailCheck className="size-4" aria-hidden /> Enviar link de recuperação
              </Button>
              <button
                type="button"
                onClick={goToLogin}
                className="inline-flex min-h-11 items-center justify-center text-sm font-semibold text-primary-700 hover:underline"
              >
                Lembrei-me — voltar a entrar
              </button>
            </form>
          )}

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-slate-500">
            <KeyRound className="size-3.5 shrink-0" aria-hidden /> O link é válido por 1 hora e só
            pode ser usado uma vez.
          </p>
        </>
      )}
    </AuthShell>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense
      fallback={
        <AuthShell>
          <AuthLoading label="A carregar a recuperação…" />
        </AuthShell>
      }
    >
      <ForgotPasswordContent />
    </Suspense>
  );
}
