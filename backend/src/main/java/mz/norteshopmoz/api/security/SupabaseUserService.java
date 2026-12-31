package mz.norteshopmoz.api.security;

import java.time.Instant;
import java.util.Map;
import mz.norteshopmoz.api.domain.UserAccount;
import mz.norteshopmoz.api.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

/**
 * Resolve um {@code sub} do Supabase para a linha local {@code public.users}.
 *
 * <p>Regras de segurança:</p>
 * <ul>
 *   <li>a resolução é feita <strong>apenas por {@code id = sub}</strong>; nunca
 *       se liga uma identidade externa a uma conta local existente por email
 *       (isso permitiria takeover de contas locais, incluindo ADMIN);</li>
 *   <li>só se autentica/provisiona com email confirmado pelo emissor;</li>
 *   <li>se existir uma conta local com o mesmo email mas outro id, a autenticação
 *       é recusada (não se faz fusão silenciosa de identidades).</li>
 * </ul>
 */
@Service
public class SupabaseUserService {

    private static final Logger log = LoggerFactory.getLogger(SupabaseUserService.class);
    private static final long CACHE_TTL_MS = 30_000;
    private static final int MAX_CACHE_ENTRIES = 20_000;

    /** Snapshot local usado pelo filtro de autenticação. */
    public record LocalUser(String id, String email, String fullName, String role, boolean banned) {}

    private record CacheEntry(LocalUser user, long expiresAt) {}

    private final UserRepository userRepository;
    private final Map<String, CacheEntry> cache = new java.util.concurrent.ConcurrentHashMap<>();

    public SupabaseUserService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    /**
     * Resolve (ou provisiona) o utilizador local para a identidade Supabase.
     * Nunca devolve {@code null}; o chamador verifica {@link LocalUser#banned()}.
     *
     * @throws IllegalStateException se o email não estiver verificado pelo
     *         emissor, ou se existir colisão de email com outra conta local
     */
    public LocalUser resolveOrProvision(SupabaseIdentity identity) {
        String sub = identity.sub();
        if (sub == null || sub.isBlank()) {
            throw new IllegalArgumentException("Token Supabase sem claim sub");
        }
        if (!identity.emailVerified()) {
            throw new IllegalStateException("Email Supabase não confirmado — autenticação recusada");
        }
        LocalUser cached = cached(sub);
        if (cached != null) {
            return cached;
        }
        var existing = userRepository.findById(sub);
        if (existing.isEmpty()) {
            String email = identity.email() == null ? null : identity.email().trim().toLowerCase();
            if (email == null || email.isBlank()) {
                throw new IllegalStateException("Token Supabase sem email para provisionamento");
            }
            // Nunca associar a uma conta local existente por email: se o email já
            // pertence a outro id, recusar (evita takeover de contas legadas/ADMIN).
            if (userRepository.findByEmailIgnoreCase(email).isPresent()) {
                throw new IllegalStateException(
                        "Email Supabase já pertence a outra conta local — ligação automática recusada");
            }
            existing = java.util.Optional.of(provision(identity));
        }
        LocalUser resolved = toLocal(existing.get());
        cacheUser(sub, resolved);
        return resolved;
    }

    /** Invalida a entrada de cache de um utilizador local (role/ban alterados). */
    public void invalidate(String localUserId) {
        if (localUserId == null) {
            return;
        }
        cache.values().removeIf(entry -> localUserId.equals(entry.user().id()));
    }

    /** Limpa toda a cache (mudanças administrativas em lote/testes). */
    public void invalidateAll() {
        cache.clear();
    }

    private LocalUser cached(String sub) {
        CacheEntry entry = cache.get(sub);
        if (entry == null) {
            return null;
        }
        if (entry.expiresAt() < System.currentTimeMillis()) {
            cache.remove(sub, entry);
            return null;
        }
        return entry.user();
    }

    private void cacheUser(String sub, LocalUser user) {
        if (cache.size() >= MAX_CACHE_ENTRIES && !cache.containsKey(sub)) {
            return;
        }
        cache.put(sub, new CacheEntry(user, System.currentTimeMillis() + CACHE_TTL_MS));
    }

    private UserAccount provision(SupabaseIdentity identity) {
        String sub = identity.sub().trim();
        String rawEmail = identity.email() == null || identity.email().isBlank()
                ? sub + "@supabase.local"
                : identity.email().trim().toLowerCase();
        String email = rawEmail.length() > 150 ? rawEmail.substring(0, 150) : rawEmail;
        String fullName = identity.fullName() == null || identity.fullName().isBlank()
                ? defaultFullName(email)
                : truncate(identity.fullName().trim(), 100);
        UserAccount user = UserAccount.builder()
                .id(sub)
                // passwordHash null: conta gerida pelo Supabase Auth (sem password local)
                .email(email)
                .fullName(fullName)
                .phone(truncate(identity.phone(), 30))
                .avatar(identity.avatar())
                .emailVerified(true)
                .createdAt(Instant.now())
                .role("CUSTOMER")
                .authProvider(normalizeProvider(identity.provider()))
                .build();
        try {
            return userRepository.save(user);
        } catch (DataIntegrityViolationException ex) {
            // Corrida: outro pedido criou a linha do MESMO sub entretanto. Relê
            // apenas por id; nunca cai para busca por email.
            return userRepository.findById(sub).orElseThrow(() -> {
                log.warn("Provisionamento local recusado para sub {}: {}", sub, ex.getMessage());
                return ex;
            });
        }
    }

    private static LocalUser toLocal(UserAccount user) {
        String role = user.getRole() == null || user.getRole().isBlank() ? "CUSTOMER" : user.getRole();
        String fullName = user.getFullName() == null || user.getFullName().isBlank()
                ? defaultFullName(user.getEmail())
                : user.getFullName();
        return new LocalUser(user.getId(), user.getEmail(), fullName, role, user.isBanned());
    }

    private static String defaultFullName(String email) {
        if (email == null || email.isBlank()) {
            return "Cliente NorteShopMoz";
        }
        int at = email.indexOf('@');
        String name = at > 0 ? email.substring(0, at) : email;
        return truncate(name.isBlank() ? "Cliente NorteShopMoz" : name, 100);
    }

    private static String normalizeProvider(String provider) {
        String value = provider == null || provider.isBlank() ? "EMAIL" : provider.trim().toUpperCase();
        return truncate(value, 20);
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
    }

    /** Utilidade para testes/provisionamento manual: UUID alinhado com auth.users. */
    public static String newSupabaseId() {
        return java.util.UUID.randomUUID().toString();
    }
}
