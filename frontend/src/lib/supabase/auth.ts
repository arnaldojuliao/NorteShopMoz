import { envOr } from "@/lib/env";

/**
 * Utilitários puros do fluxo de autenticação Supabase no browser.
 *
 * Mantidos sem dependências de React/Supabase para serem testáveis em Node e
 * reutilizados pelo AuthContext, LoginModal, callbacks e páginas de conta.
 */

/** Regra de força espelhada do registo local do backend Spring Boot. */
export const STRONG_PASSWORD_PATTERN =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

/** Devolve a mensagem de erro se a password não cumprir a política; null se válida. */
export function validateStrongPassword(password: string): string | null {
  if (!STRONG_PASSWORD_PATTERN.test(password)) {
    return "A palavra-passe deve ter pelo menos 8 caracteres, com uma letra maiúscula, uma minúscula, um número e um símbolo (@$!%*?&).";
  }
  return null;
}

/**
 * Origem pública da loja usada nos `redirectTo` do Supabase (email de
 * confirmação, recuperação de password, OAuth).
 */
export function appOrigin(): string {
  const configured = envOr(
    process.env.NEXT_PUBLIC_SITE_URL,
    envOr(process.env.NEXT_PUBLIC_APP_URL, ""),
  ).replace(/\/+$/, "");
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      /* URL inválida — tenta a origem do browser */
    }
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "";
}

/**
 * Sanitiza o parâmetro `next` do callback de autenticação para impedir open
 * redirects (só caminhos internos começados por uma única `/`).
 */
export function sanitizeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (
    !trimmed ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    // Controlos C0/DEL e barras invertidas: o parser WHATWG remove TAB/CR/LF
    // e interpreta '\\' como '/', o que transformava "/\t/evil" em "//evil".
    /[\u0000-\u001f\u007f\\]/.test(trimmed)
  ) {
    return fallback;
  }
  try {
    const base = new URL("https://norteshopmoz.invalid");
    const parsed = new URL(trimmed, base);
    if (parsed.origin !== base.origin || !parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
      return fallback;
    }
  } catch {
    return fallback;
  }
  return trimmed;
}

/**
 * Resolve o destino interno do callback de autenticação, garantindo por
 * construção que nunca sai da origem da loja. Defesa em profundidade sobre
 * sanitizeNextPath (usada também no route handler /auth/callback).
 */
export function resolveInternalRedirect(origin: string, next: string | null | undefined): URL {
  const base = new URL(origin);
  const path = sanitizeNextPath(next, "/");
  let target: URL;
  try {
    target = new URL(path, base);
  } catch {
    return new URL("/", base);
  }
  if (target.origin !== base.origin) return new URL("/", base);
  return target;
}

/** URL absoluta `/auth/callback?next=…` (route handler que troca o código PKCE). */
export function authCallbackUrl(next = "/"): string {
  const origin = appOrigin();
  const params = new URLSearchParams({ next: sanitizeNextPath(next) });
  return `${origin}/auth/callback?${params.toString()}`;
}

/** Forma mínima de um erro devolvido pelo supabase-js. */
export interface SupabaseErrorLike {
  message?: string;
  code?: string;
  status?: number;
}

/**
 * Traduz os erros do Supabase Auth para mensagens PT-PT acionáveis.
 * O `fallback` é usado quando o erro não é reconhecido (ex.: falha de rede).
 */
export function mapSupabaseAuthError(
  error: SupabaseErrorLike | null | undefined,
  fallback = "Não foi possível concluir a operação de autenticação. Tente novamente.",
): string {
  if (!error) return fallback;
  const code = (error.code ?? "").toLowerCase();
  const message = (error.message ?? "").toLowerCase();

  if (
    code === "invalid_credentials" ||
    message.includes("invalid login credentials") ||
    message.includes("invalid credentials")
  ) {
    return "Email ou palavra-passe incorretos.";
  }
  if (code === "email_not_confirmed" || message.includes("email not confirmed")) {
    return "Confirme o seu email antes de entrar. Verifique a caixa de entrada.";
  }
  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    message.includes("already registered") ||
    message.includes("already been registered")
  ) {
    return "Já existe uma conta com este email. Tente entrar.";
  }
  if (
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    error.status === 429 ||
    message.includes("rate limit") ||
    message.includes("too many requests")
  ) {
    return "Demasiados pedidos. Aguarde alguns minutos antes de tentar novamente.";
  }
  if (
    code === "weak_password" ||
    message.includes("password should be at least") ||
    message.includes("password is too weak")
  ) {
    return "A palavra-passe é demasiado fraca. Use pelo menos 8 caracteres, com maiúsculas, minúsculas, número e símbolo.";
  }
  if (code === "otp_expired" || message.includes("token has expired") || message.includes("otp expired")) {
    return "O código ou link expirou. Peça um novo.";
  }
  if (code === "invalid_otp" || message.includes("invalid otp") || message.includes("invalid token")) {
    return "Código inválido. Verifique os 6 dígitos e tente novamente.";
  }
  if (code === "same_password" || message.includes("should be different from the old password")) {
    return "A nova palavra-passe tem de ser diferente da atual.";
  }
  if (
    message.includes("failed to fetch") ||
    message.includes("fetch failed") ||
    message.includes("networkerror") ||
    message.includes("network request failed")
  ) {
    return "Não foi possível contactar o serviço de autenticação. Verifique a ligação e tente novamente.";
  }
  if (message.includes("provider is not enabled") || message.includes("unsupported provider")) {
    return "Este método de início de sessão não está disponível de momento.";
  }
  return error.message?.trim() || fallback;
}
