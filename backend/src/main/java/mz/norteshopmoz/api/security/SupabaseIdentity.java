package mz.norteshopmoz.api.security;

/**
 * Identidade extraída de um access token válido do Supabase Auth.
 *
 * <p>É apenas a identidade externa: a role efetiva, o estado de bloqueio e os
 * dados de perfil continuam a vir da tabela local {@code public.users} (o
 * backend é a fonte de verdade das regras de negócio).</p>
 */
public record SupabaseIdentity(
        String sub,
        String email,
        String fullName,
        String avatar,
        String phone,
        String provider,
        boolean emailVerified,
        String sessionId) {}
