"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { apiGet, apiPost, apiPut, ApiError } from "@/lib/api";
import { unsubscribeFromPush } from "@/lib/push";
import { useLocalStorageState } from "@/lib/hooks";
import { hasStoredUser, setStoredUser, clearUserOrders } from "@/lib/orders";
import type { UserProfile } from "@/lib/types";
import { isSupabaseAuthEnabled } from "@/lib/supabase/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  authCallbackUrl,
  mapSupabaseAuthError,
  validateStrongPassword,
} from "@/lib/supabase/auth";

export interface NotificationPrefs {
  emailOffers: boolean;
  emailNews: boolean;
  emailOrder: boolean;
  whatsappOffers: boolean;
  whatsappOrder: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role?: string;
  avatar?: string;
  emailVerified?: boolean;
  authProvider?: string;
  notificationPrefs?: NotificationPrefs;
}

/**
 * Resposta de autenticação do backend. NÃO contém os tokens JWT: o access e o
 * refresh token vivem em cookies HttpOnly (invisíveis ao JavaScript). O backend
 * devolve apenas a validade do access token, para agendar a renovação.
 */
interface AuthResponse {
  user: AuthUser;
  csrfToken?: string;
  expiresInSeconds?: number;
}

interface AuthContextValue {
  user: AuthUser | null;
  initializing: boolean;
  sessionExpired: boolean;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<AuthUser>;
  register: (data: { fullName: string; email: string; password: string; phone?: string }) => Promise<AuthUser>;
  socialLogin: (provider: "google" | "facebook", token: string) => Promise<AuthUser>;
  signInWithOAuth: (provider: "google" | "facebook") => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
  updateAvatar: (avatar: string | null) => Promise<AuthUser>;
  resendVerification: (email?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Modo Supabase Auth: ativo apenas quando NEXT_PUBLIC_SUPABASE_URL e
 * NEXT_PUBLIC_SUPABASE_ANON_KEY estão definidas no build. Sem elas, todo o
 * fluxo legado (backend Spring Boot + cookies HttpOnly) continua igual.
 */
const SUPABASE_ENABLED = isSupabaseAuthEnabled();

/** Marca local de que os cookies legacy já foram limpos neste browser. */
const AUTH_MODE_KEY = "nsm:auth-mode";
/** Mensagem única (ex.: conta bloqueada no arranque) para o próximo login. */
export const AUTH_NOTICE_KEY = "nsm:auth-notice";
let legacyCookiesCleanupPromise: Promise<void> | null = null;

/**
 * Limpa os cookies de sessão legados (`nsm_at`/`nsm_rt`) ao entrar no modo
 * Supabase. Sem isto, o backend dá precedência ao cookie legacy sobre o Bearer
 * e o utilizador continuaria autenticado na conta antiga.
 *
 * Só grava a marca de limpeza quando o `/api/auth/logout` confirma; se a API
 * estiver temporariamente indisponível, a tentativa é repetida na chamada
 * seguinte. Chamadas concorrentes partilham o mesmo pedido.
 */
async function ensureLegacyCookiesCleared(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if (window.localStorage.getItem(AUTH_MODE_KEY) === "supabase") return;
  } catch {
    /* armazenamento bloqueado — tenta limpar na mesma */
  }
  if (!legacyCookiesCleanupPromise) {
    legacyCookiesCleanupPromise = (async () => {
      try {
        await apiPost("/api/auth/logout", {});
        try {
          window.localStorage.setItem(AUTH_MODE_KEY, "supabase");
        } catch {
          /* ignora — sem marca repete o logout (inofensivo) */
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          // Não há sessão legacy válida para terminar (ex.: utilizador novo só
          // com Supabase): não há cookies ativos a limpar — marca como feito
          // para não repetir o pedido em cada login/arranque.
          try {
            window.localStorage.setItem(AUTH_MODE_KEY, "supabase");
          } catch {
            /* ignora */
          }
          return;
        }
        // API indisponível: limpa a promessa para permitir nova tentativa (ex.:
        // o login Supabase não deve ficar bloqueado por causa da limpeza de
        // cookies antigos).
        legacyCookiesCleanupPromise = null;
      }
    })();
  }
  await legacyCookiesCleanupPromise;
}

interface SupabaseUserLike {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
  email_confirmed_at?: string | null;
  identities?: unknown[];
}

/** Constrói o perfil mínimo devolvido pelo registo enquanto a sessão não existe. */
function profileFromSupabaseUser(
  sbUser: SupabaseUserLike,
  fallbackEmail: string,
  fallbackName: string,
): AuthUser {
  const meta = sbUser.user_metadata ?? {};
  const metaName =
    typeof meta.full_name === "string" && meta.full_name.trim()
      ? meta.full_name.trim()
      : typeof meta.name === "string" && meta.name.trim()
        ? meta.name.trim()
        : "";
  const avatar =
    typeof meta.avatar_url === "string" && meta.avatar_url.trim()
      ? meta.avatar_url.trim()
      : typeof meta.picture === "string" && meta.picture.trim()
        ? meta.picture.trim()
        : undefined;
  return {
    id: sbUser.id,
    email: sbUser.email ?? fallbackEmail,
    fullName: metaName || fallbackName || fallbackEmail.split("@")[0] || "Cliente",
    avatar,
    emailVerified: Boolean(sbUser.email_confirmed_at),
    authProvider: "EMAIL",
  };
}

/**
 * Tempo de inatividade após o qual a sessão expira completamente (requer login).
 * Configurável via NEXT_PUBLIC_SESSION_TIMEOUT_MINUTES (padrão: 30 minutos).
 */
const DEFAULT_SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 min
/** Validade padrão do access token (1 hora) — usada quando o backend não a indica. */
const DEFAULT_ACCESS_TOKEN_SECONDS = 60 * 60;
const LAST_ACTIVE_KEY = "nsm:last-active";

function readLastActive(): number {
  try {
    const raw = window.localStorage.getItem(LAST_ACTIVE_KEY);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : Date.now();
  } catch {
    return Date.now();
  }
}

function writeLastActive() {
  try {
    window.localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
  } catch {
    /* armazenamento indisponível */
  }
}

/**
 * Existia sessão neste navegador? Um visitante anónimo também termina o arranque
 * com 401 (`/me` e `/refresh`), e tratá-lo como "sessão expirada" expulsava-o da
 * página onde estava (o efeito de `sessionExpired` faz `router.replace("/")`) a
 * poucos segundos de a abrir, além de apagar o perfil local que preenche o
 * formulário de checkout.
 *
 * Sinal de sessão: a marca `nsm:user`, escrita no login/refresh e removida no
 * logout.
 *
 * O cookie `nsm_csrf` **não** serve de sinal: sendo um double-submit, o backend
 * emite-o sempre que alguém pede um token — incluindo a um visitante anónimo
 * (o carrinho de convidado faz PUT e pede token). Com ele como sinal, bastava
 * uma visita ao checkout para o convidado passar a ter «sessão», e o
 * carregamento seguinte terminava em 401 em `/me` e `/refresh` → sessão dada
 * como expirada → `router.replace("/")` a partir de qualquer página, para
 * sempre (o cookie nunca é limpo). O convidado era assim expulso do carrinho e
 * do checkout e perdia o perfil local que os pré-preenche.
 */
function hadSession(): boolean {
  if (typeof window === "undefined") return false;
  return hasStoredUser();
}

function getSessionTimeout(): number {
  // A variável pode chegar vazia (build arg/env não definidos): `Number("")` é 0,
  // o que expiraria a sessão de imediato; um valor não numérico dá NaN e a sessão
  // nunca expirava. Em qualquer dos casos usa-se o default (30 min).
  const minutes = Number(process.env.NEXT_PUBLIC_SESSION_TIMEOUT_MINUTES);
  return Number.isFinite(minutes) && minutes > 0
    ? minutes * 60 * 1000
    : DEFAULT_SESSION_TIMEOUT_MS;
}

/**
 * Perfil local correspondente a um utilizador autenticado.
 *
 * Os campos que não vêm do servidor (telefone, usado para pré-preencher o
 * checkout) só são herdados quando o perfil guardado é do MESMO email. Antes
 * eram herdados sempre, pelo que entrar noutra conta mostrava o telefone e a
 * foto de perfil da conta anterior — cada conta passa a ter apenas os seus
 * dados. A foto vem do servidor (`user.avatar`), que é a única fonte por conta.
 */
function profileForUser(prev: UserProfile | null, user: AuthUser): UserProfile {
  const sameAccount = Boolean(prev?.email) && prev!.email.toLowerCase() === user.email.toLowerCase();
  return {
    fullName: user.fullName,
    email: user.email,
    phone: sameAccount ? prev!.phone ?? "" : "",
    avatar: user.avatar ?? undefined,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  // Estado atual do user acessível fora do render (efeitos em voo — o boot pode
  // terminar depois de um login ter já estabelecido a sessão).
  const userRef = useRef<AuthUser | null>(null);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  const [initializing, setInitializing] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [, setProfile] = useLocalStorageState<UserProfile | null>("nsm:profile", null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bootRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActiveWriteRef = useRef(0);
  const [bootRetryKey, setBootRetryKey] = useState(0);

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const expireSession = useCallback(() => {
    clearRefreshTimer();
    if (SUPABASE_ENABLED) {
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        void supabase.auth.signOut().catch(() => {
          /* ignora falhas de rede no logout local */
        });
      }
    }
    setUser(null);
    setStoredUser(null); // Remove a chave nsm:user (não gravar um utilizador vazio)
    setProfile(null); // Limpa avatar e dados do perfil do localStorage
    setSessionExpired(true);
  }, [clearRefreshTimer, setProfile]);

  const refreshTokensRef = useRef<() => Promise<void>>(async () => {});

  /**
   * Agenda a renovação do access token. Recebe a validade em segundos que o
   * backend devolve no login/refresh; sem valor (arranque a partir de /me, onde
   * os cookies são HttpOnly e o frontend não vê o token) usa o padrão.
   *
   * No modo Supabase o `supabase-js` renova a sessão automaticamente
   * (`autoRefreshToken`) e o `api.ts` lê sempre o token atual via
   * `getSession()`, por isso não há timer legado para agendar.
   */
  const scheduleTokenRefresh = useCallback((expiresInSeconds?: number) => {
    clearRefreshTimer();
    if (SUPABASE_ENABLED) return;
    const seconds = expiresInSeconds && expiresInSeconds > 0
      ? expiresInSeconds
      : DEFAULT_ACCESS_TOKEN_SECONDS;
    // Renova 5 minutos antes de expirar, com um mínimo de 30s (evita um ciclo
    // apertado se a validade configurada for muito curta).
    const delay = Math.max(30_000, seconds * 1000 - 5 * 60 * 1000);
    refreshTimerRef.current = setTimeout(() => {
      void refreshTokensRef.current();
    }, delay);
  }, [clearRefreshTimer]);

  const refreshTokens = useCallback(async () => {
    try {
      const { data } = await apiPost<{ data: AuthResponse }>("/api/auth/refresh", {});
      setUser(data.user);
      setStoredUser({ email: data.user.email, name: data.user.fullName });
      setProfile((prev: UserProfile | null) => profileForUser(prev, data.user));
      scheduleTokenRefresh(data.expiresInSeconds);
    } catch {
      expireSession();
    }
  }, [setProfile, scheduleTokenRefresh, expireSession]);

  // Atualiza a ref após criar refreshTokens
  useEffect(() => {
    refreshTokensRef.current = refreshTokens;
  }, [refreshTokens]);

  const applyUserProfile = useCallback(
    (profile: AuthUser, expiresInSeconds?: number) => {
      setUser(profile);
      setStoredUser({ email: profile.email, name: profile.fullName });
      setProfile((prev: UserProfile | null) => profileForUser(prev, profile));
      scheduleTokenRefresh(expiresInSeconds);
    },
    [setProfile, scheduleTokenRefresh],
  );

  const applyAuth = useCallback(
    (auth: AuthResponse) => {
      applyUserProfile(auth.user, auth.expiresInSeconds);
    },
    [applyUserProfile],
  );

  const fetchMeProfile = useCallback(async (): Promise<AuthUser> => {
    // Sem cache: o perfil é sensível ao utilizador e tem de vir sempre fresco
    // (ex.: após confirmar o email ou mudar avatar/role).
    const { data } = await apiGet<{ data: AuthUser }>("/api/auth/me", 0, true);
    return data;
  }, []);

  const logout = useCallback(async () => {
    // Inicia a limpeza push sem bloquear o logout local (rede lenta não pode
    // deixar a sessão visível no browser). Corre em paralelo com o resto.
    const pushCleanup = unsubscribeFromPush(true).catch(() => {});
    if (user?.id) clearUserOrders(user.id);
    if (SUPABASE_ENABLED) {
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        void supabase.auth.signOut().catch(() => {
          /* ignora — limpamos o estado local de qualquer forma */
        });
      }
    }
    try {
      await apiPost("/api/auth/logout", {});
    } catch {
      // Ignora erros — backend limpa cookies de qualquer forma
    }
    expireSession();
    await pushCleanup;
  }, [expireSession, user]);

  useEffect(() => {
    if (!sessionExpired) return;
    router.replace("/");
    queueMicrotask(() => setSessionExpired(false));
  }, [router, sessionExpired]);

  useEffect(() => {
    // Escrita de last-active com throttle (30s): cliques/teclas não podem fazer
    // I/O síncrono ao localStorage a cada evento.
    const touch = () => {
      const now = Date.now();
      if (now - lastActiveWriteRef.current < 30_000) return;
      lastActiveWriteRef.current = now;
      writeLastActive();
    };
    const checkIdle = (writeWhenFresh = false) => {
      if (document.visibilityState !== "visible") return;
      // Verifica expiração por inatividade — só com sessão para expirar
      // (visitante anónimo não é expulso da página ao voltar ao separador).
      const hasActiveSession = SUPABASE_ENABLED ? Boolean(userRef.current) : hadSession();
      if (Date.now() - readLastActive() > getSessionTimeout() && hasActiveSession) {
        expireSession();
      } else if (writeWhenFresh) {
        lastActiveWriteRef.current = Date.now();
        writeLastActive();
      }
    };
    const onReturn = () => checkIdle(true);
    const interval = window.setInterval(() => checkIdle(false), 30_000);
    window.addEventListener("click", touch);
    window.addEventListener("keydown", touch);
    window.addEventListener("touchstart", touch, { passive: true });
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pageshow", onReturn);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("click", touch);
      window.removeEventListener("keydown", touch);
      window.removeEventListener("touchstart", touch);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pageshow", onReturn);
    };
  }, [expireSession]);

  // Sincroniza o estado local quando a sessão Supabase termina (logout noutro
  // separador, updateUser + signOut na recuperação de password, refresh token
  // expirado). O evento é síncrono — só atualiza estado, sem chamar o cliente.
  useEffect(() => {
    if (!SUPABASE_ENABLED) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        setUser(null);
        setStoredUser(null);
        setProfile(null);
      }
    });
    return () => subscription.unsubscribe();
  }, [setProfile]);

  useEffect(() => {
    let alive = true;
    const finish = () => {
      if (alive) setInitializing(false);
    };

    const bootLegacy = async () => {
      if (Date.now() - readLastActive() > getSessionTimeout()) {
        if (hadSession()) expireSession();
        queueMicrotask(() => {
          if (alive) setInitializing(false);
        });
        return;
      }
      writeLastActive();
      // Sem qualquer sinal de sessão (marca `nsm:user` ou cookie `nsm_csrf`) não
      // há nada para validar: sem isto, cada visitante anónimo fazia dois pedidos
      // (me + refresh) que acabavam em 401 em todas as páginas.
      if (!hadSession()) {
        queueMicrotask(() => {
          if (alive) setInitializing(false);
        });
        return;
      }
      try {
        // /api/auth/me lê o access token do cookie HttpOnly automaticamente.
        // Sem cache (ttl 0 + bypass): o perfil é sensível ao utilizador e um
        // cache de 60 s podia devolver o perfil de quem estava ligado antes
        // (ex.: após troca rápida de conta no mesmo browser).
        const { data } = await apiGet<{ data: AuthUser }>("/api/auth/me", 0, true);
        if (!alive) return;
        setUser(data);
        setStoredUser({ email: data.email, name: data.fullName });
        setProfile((prev) => profileForUser(prev, data));
        // Tokens em cookies HttpOnly — não há token para inspecionar. Usa a
        // validade padrão do access token para agendar a renovação.
        scheduleTokenRefresh();
      } catch {
        if (!alive) return;
        // Uma sessão pode ter sido estabelecida enquanto este boot estava em
        // voo (ex.: login submetido no arranque) — não a destruir.
        if (userRef.current) {
          setInitializing(false);
          return;
        }
        // Token inválido/expirado → tenta refresh automático via cookie
        try {
          const { data } = await apiPost<{ data: AuthResponse }>("/api/auth/refresh", {});
          if (!alive) return;
          if (userRef.current) {
            // Sessão entretanto estabelecida — não sobrescrever com tokens velhos.
            setInitializing(false);
            return;
          }
          setUser(data.user);
          setStoredUser({ email: data.user.email, name: data.user.fullName });
          setProfile((prev) => profileForUser(prev, data.user));
          scheduleTokenRefresh(data.expiresInSeconds);
        } catch {
          if (!alive) return;
          // Só expulsa a sessão se nenhuma foi estabelecida entretanto — e só
          // se havia sessão para expirar (ver `hadSession`).
          if (!userRef.current && hadSession()) expireSession();
        }
      } finally {
        finish();
      }
    };

    const bootSupabase = async () => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        finish();
        return;
      }
      let session = null;
      try {
        const { data } = await supabase.auth.getSession();
        session = data.session;
      } catch {
        finish();
        return;
      }
      if (!alive) return;

      if (!session) {
        // Migração de um deploy anterior: limpa cookies legacy remanescentes
        // para não autenticarem chamadas à API como outro utilizador.
        void ensureLegacyCookiesCleared();
        setUser(null);
        finish();
        return;
      }

      if (Date.now() - readLastActive() > getSessionTimeout()) {
        expireSession();
        finish();
        return;
      }
      writeLastActive();

      try {
        await ensureLegacyCookiesCleared();
        const profile = await fetchMeProfile();
        if (!alive) return;
        if (userRef.current) {
          finish();
          return;
        }
        applyUserProfile(profile, session.expires_in);
      } catch (err) {
        if (!alive) return;
        if (userRef.current) {
          finish();
          return;
        }
        if (err instanceof ApiError && err.status === 403) {
          // Conta bloqueada localmente: termina a sessão Supabase para não
          // ficar num ciclo de pedidos recusados e guarda o aviso para o
          // próximo início de sessão.
          try {
            await supabase.auth.signOut();
          } catch {
            /* ignora */
          }
          try {
            sessionStorage.setItem(
              AUTH_NOTICE_KEY,
              err.message || "Esta conta está bloqueada. Contacte o suporte.",
            );
          } catch {
            /* armazenamento indisponível */
          }
          if (!alive) return;
          expireSession();
        } else if (err instanceof ApiError && err.status === 503) {
          // API indisponível: mantém a sessão Supabase e tenta novamente em
          // breve (não apaga a sessão nem força novo login).
          setUser(null);
          if (bootRetryTimerRef.current) clearTimeout(bootRetryTimerRef.current);
          bootRetryTimerRef.current = setTimeout(() => {
            bootRetryTimerRef.current = null;
            setBootRetryKey((k) => k + 1);
          }, 8_000);
        } else {
          expireSession();
        }
      } finally {
        finish();
      }
    };

    if (SUPABASE_ENABLED) {
      void bootSupabase();
    } else {
      void bootLegacy();
    }
    return () => {
      alive = false;
      clearRefreshTimer();
      if (bootRetryTimerRef.current) {
        clearTimeout(bootRetryTimerRef.current);
        bootRetryTimerRef.current = null;
      }
    };
    // `setProfile`/`applyUserProfile`/`fetchMeProfile` são estáveis; incluídos
    // para satisfazer o exhaustive-deps sem recriar o boot em cada render.
  }, [expireSession, setProfile, scheduleTokenRefresh, clearRefreshTimer, applyUserProfile, fetchMeProfile, bootRetryKey]);

  const login = useCallback(
    async (email: string, password: string, rememberMe = false) => {
      if (SUPABASE_ENABLED) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("O serviço de autenticação não está disponível.");
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (error) {
          throw new Error(mapSupabaseAuthError(error, "Não foi possível entrar. Tente novamente."));
        }
        if (!data.session) {
          throw new Error("Não foi possível iniciar sessão. Tente novamente.");
        }
        try {
          await ensureLegacyCookiesCleared();
          const profile = await fetchMeProfile();
          applyUserProfile(profile, data.session.expires_in);
          return profile;
        } catch (err) {
          // Conta bloqueada (403) ou identidade recusada pelo backend: não
          // deixar uma sessão Supabase órfã sem perfil local.
          try {
            await supabase.auth.signOut();
          } catch {
            /* ignora */
          }
          throw err;
        }
      }
      const { data } = await apiPost<{ data: AuthResponse }>("/api/auth/login", { email, password, rememberMe });
      applyAuth(data);
      return data.user;
    },
    [applyAuth, applyUserProfile, fetchMeProfile],
  );

  const socialLogin = useCallback(
    async (provider: "google" | "facebook", token: string) => {
      const { data } = await apiPost<{ data: AuthResponse }>("/api/auth/social", { provider, token });
      applyAuth(data);
      return data.user;
    },
    [applyAuth],
  );

  const signInWithOAuth = useCallback(async (provider: "google" | "facebook") => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) throw new Error("O serviço de autenticação não está disponível.");
    await ensureLegacyCookiesCleared();
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: authCallbackUrl("/") },
    });
    if (error) {
      throw new Error(
        mapSupabaseAuthError(
          error,
          `Não foi possível entrar com ${provider === "google" ? "o Google" : "o Facebook"}.`,
        ),
      );
    }
  }, []);

  const register = useCallback(
    async (data: { fullName: string; email: string; password: string; phone?: string }) => {
      if (SUPABASE_ENABLED) {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("O serviço de autenticação não está disponível.");
        const strengthError = validateStrongPassword(data.password);
        if (strengthError) throw new Error(strengthError);
        const email = data.email.trim().toLowerCase();
        const fullName = data.fullName.trim();
        await ensureLegacyCookiesCleared();
        const { data: signUpData, error } = await supabase.auth.signUp({
          email,
          password: data.password,
          options: {
            data: {
              full_name: fullName,
              ...(data.phone?.trim() ? { phone: data.phone.trim() } : {}),
            },
            emailRedirectTo: authCallbackUrl("/verificar-email"),
          },
        });
        if (error) {
          throw new Error(mapSupabaseAuthError(error, "Não foi possível criar a conta. Tente novamente."));
        }
        const sbUser = signUpData.user;
        if (!sbUser) {
          throw new Error("Não foi possível criar a conta. Tente novamente.");
        }
        // O Supabase devolve identities vazio para emails já registados (por
        // omissão não revela o erro para evitar enumeração de contas).
        if (Array.isArray(sbUser.identities) && sbUser.identities.length === 0) {
          throw new Error("Já existe uma conta com este email. Tente entrar.");
        }
        const profile = profileFromSupabaseUser(sbUser, email, fullName);
        if (signUpData.session) {
          try {
            const me = await fetchMeProfile();
            applyUserProfile(me, signUpData.session.expires_in);
            return me;
          } catch (err) {
            try {
              await supabase.auth.signOut();
            } catch {
              /* ignora */
            }
            throw err;
          }
        }
        // Confirmação de email pendente: sem sessão até o link/código ser usado.
        return profile;
      }
      const { data: auth } = await apiPost<{ data: AuthResponse }>("/api/auth/register", data);
      applyAuth(auth);
      return auth.user;
    },
    [applyAuth, applyUserProfile, fetchMeProfile],
  );

  const refresh = useCallback(async () => {
    try {
      // `bypassCache`: o perfil tem de vir sempre fresco. Com a cache em memória
      // (60s), um refresh logo após uma alteração (ex.: confirmar o email por
      // código) devolvia o objeto antigo e a UI não atualizava.
      const { data } = await apiGet<{ data: AuthUser }>("/api/auth/me", 0, true);
      setUser(data);
      setStoredUser({ email: data.email, name: data.fullName });
      setProfile((prev) => profileForUser(prev, data));
    } catch {
      // Perfil inacessível — mantém o estado atual.
    }
  }, [setProfile]);

  const updateAvatar = useCallback(
    async (avatar: string | null) => {
      const { data } = await apiPut<{ data: AuthUser }>(
        "/api/auth/me/avatar",
        { avatar: avatar ?? "" },
      );
      setUser(data);
      setProfile((prev) => profileForUser(prev, data));
      return data;
    },
    [setProfile],
  );

  const resendVerification = useCallback(async (emailOverride?: string) => {
    if (SUPABASE_ENABLED) {
      const supabase = getSupabaseBrowserClient();
      const email = (emailOverride ?? userRef.current?.email ?? "").trim().toLowerCase();
      if (!supabase || !email) {
        throw new Error("Não foi possível identificar o email da conta.");
      }
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: authCallbackUrl("/verificar-email") },
      });
      if (error) {
        throw new Error(
          mapSupabaseAuthError(error, "Não foi possível reenviar o email de confirmação."),
        );
      }
      return;
    }
    const { data } = await apiPost<{ data: AuthUser }>(
      "/api/auth/resend-verification",
      {},
    );
    setUser(data);
  }, []);

  const value = useMemo(
    () => ({
      user,
      initializing,
      sessionExpired,
      login,
      register,
      socialLogin,
      signInWithOAuth,
      logout,
      refresh,
      updateAvatar,
      resendVerification,
    }),
    [
      user,
      initializing,
      sessionExpired,
      login,
      register,
      socialLogin,
      signInWithOAuth,
      logout,
      refresh,
      updateAvatar,
      resendVerification,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de <AuthProvider>");
  return ctx;
}

/**
 * Foto de perfil a apresentar.
 *
 * Com sessão iniciada vem sempre do servidor (`user.avatar`) — é o que garante
 * que cada conta mostra apenas a sua foto, mesmo depois de outra conta ter
 * usado o mesmo navegador. A cópia local (`nsm:profile`) só serve de apoio a
 * quem não tem sessão (o upload otimista antes de o PUT responder).
 */
export function useAvatarSrc(): string | null | undefined {
  const { user } = useAuth();
  const [profile] = useLocalStorageState<UserProfile | null>("nsm:profile", null);
  return user ? user.avatar : profile?.avatar;
}
