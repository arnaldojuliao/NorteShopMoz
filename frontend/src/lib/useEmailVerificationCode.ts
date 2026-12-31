"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiPost, ApiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { isSupabaseAuthEnabled } from "@/lib/supabase/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { mapSupabaseAuthError } from "@/lib/supabase/auth";

/** Modo Supabase Auth (código confirmado via `verifyOtp`, não pelo backend). */
const SUPABASE_ENABLED = isSupabaseAuthEnabled();

/** Validade do código de verificação (sincronizada com o backend: 15 min). */
const CODE_VALIDITY_SECONDS = 15 * 60;

/** Dígitos do código de verificação (espelho do `newVerificationCode` do backend). */
export const CODE_LENGTH = 6;

/**
 * Confirmação de email pelo código de 6 dígitos recebido no email.
 *
 * No modo legado o endpoint (`POST /api/auth/verify-email-code`) é
 * **autenticado** — é a sessão que identifica a conta. No modo Supabase o
 * código é confirmado com `verifyOtp({ email, token, type: "signup" })`, que
 * também funciona antes de existir sessão (registo pendente de confirmação).
 * Reúne o estado e o envio partilhados pelos três sítios que pedem o código:
 * `Configurações` (modal «Confirmar email»), a página `/verificar-email` e o
 * ecrã de boas-vindas do registo.
 *
 * O código vale 15 minutos (`CODE_VALIDITY_SECONDS`, espelho do `CODE_TTL` do
 * backend): o contador corre a partir de `startValidity()` — chamado quando o ecrã
 * do código aparece — e ao chegar a zero o código é rejeitado, obrigando a pedir
 * um novo (`resend` repor o contador).
 *
 * `email` pode ser passado para o registo pendente (ainda sem `user` no
 * AuthContext); caso contrário usa o email do utilizador autenticado.
 */
export function useEmailVerificationCode(options?: {
  email?: string;
  /** Notificar por toast no sucesso (desligar quando o ecrã já mostra o estado). */
  notifyOnSuccess?: boolean;
  /**
   * Só corre o countdown quando o ecrã/modal do código está realmente ativo.
   * Evita re-renders por segundo em páginas grandes (ex.: Configurações) com
   * o modal fechado e no LoginModal no separador de login.
   */
  active?: boolean;
}) {
  const { user, refresh, resendVerification } = useAuth();
  const { notify } = useToast();
  const notifyOnSuccess = options?.notifyOnSuccess ?? true;
  const active = options?.active ?? true;
  const email = (options?.email ?? user?.email ?? "").trim();
  const [code, setCodeState] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(CODE_VALIDITY_SECONDS);

  const codeExpired = secondsLeft <= 0;

  /**
   * Tempo restante legível (`mm:ss`). Com uma validade de 15 minutos, mostrar os
   * segundos crus ("Expira em 899s") não diz nada a quem lê.
   */
  const expiresLabel = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`;

  /** Reinicia a validade — quando o ecrã do código aparece ou após reenvio. */
  const startValidity = useCallback(() => setSecondsLeft(CODE_VALIDITY_SECONDS), []);

  /** Limpa todo o estado do código (fechar modal, nova tentativa de registo). */
  const reset = useCallback(() => {
    setCodeState("");
    setError(null);
    setResending(false);
    setResendCooldown(0);
    setSecondsLeft(CODE_VALIDITY_SECONDS);
  }, []);

  useEffect(() => {
    if (!active || secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [active, secondsLeft]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  /** Escrever limpa o erro — a mensagem deixa de corresponder ao valor atual. */
  const setCode = useCallback((value: string) => {
    setCodeState(value);
    setError(null);
  }, []);

  /**
   * Submete o código (aceita o evento do formulário). `value` permite passar o
   * código acabado de completar no OTP (auto-submissão), antes de o estado do
   * componente pai refletir o último dígito. `true` se ficou confirmado.
   */
  const submit = useCallback(
    async (event?: FormEvent, value?: string) => {
      event?.preventDefault();
      const submittedCode = value ?? code;
      if (codeExpired) {
        setError("O código expirou — peça um novo código de verificação.");
        return false;
      }
      if (submittedCode.length !== CODE_LENGTH) {
        setError(`Insira os ${CODE_LENGTH} dígitos do código.`);
        return false;
      }
      setVerifying(true);
      setError(null);
      try {
        if (SUPABASE_ENABLED) {
          const supabase = getSupabaseBrowserClient();
          if (!supabase) {
            setError("O serviço de autenticação não está disponível.");
            return false;
          }
          if (!email) {
            setError("Não foi possível identificar o email da conta. Inicie sessão e tente novamente.");
            return false;
          }
          const { error } = await supabase.auth.verifyOtp({
            email,
            token: submittedCode,
            type: "signup",
          });
          if (error) {
            setError(
              mapSupabaseAuthError(error, "Não foi possível verificar o código. Tente novamente."),
            );
            return false;
          }
        } else {
          await apiPost("/api/auth/verify-email-code", { code: submittedCode });
        }
        // O perfil tem de vir fresco: com a cache de 60s o ecrã continuava a
        // mostrar o aviso «Email não verificado» depois de confirmar.
        await refresh();
        setCodeState("");
        if (notifyOnSuccess) notify("Email confirmado! A sua conta está verificada.");
        return true;
      } catch (err) {
        setError(
          err instanceof ApiError || err instanceof Error
            ? err.message
            : "Não foi possível verificar agora. Verifique a ligação e tente novamente.",
        );
        return false;
      } finally {
        setVerifying(false);
      }
    },
    [code, codeExpired, refresh, notify, notifyOnSuccess, email],
  );

  /** Pede um código novo (o antigo é invalidado após 5 erros ou 15 minutos). */
  const resend = useCallback(async () => {
    if (resending || resendCooldown > 0) return false;
    setResending(true);
    try {
      if (SUPABASE_ENABLED && !email) {
        setError("Não foi possível identificar o email da conta.");
        return false;
      }
      await resendVerification(email || undefined);
      setError(null);
      setCodeState("");
      setSecondsLeft(CODE_VALIDITY_SECONDS);
      setResendCooldown(60);
      notify(
        SUPABASE_ENABLED
          ? "Enviámos um novo email de confirmação para o seu email."
          : "Enviámos um novo código para o seu email.",
      );
      return true;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Não foi possível reenviar o código. Tente novamente.";
      notify(message, "error");
      return false;
    } finally {
      setResending(false);
    }
  }, [resendVerification, notify, email, resending, resendCooldown]);

  return {
    code,
    setCode,
    error,
    verifying,
    submit,
    resend,
    resending,
    resendCooldown,
    secondsLeft,
    expiresLabel,
    codeExpired,
    startValidity,
    reset,
  };
}
