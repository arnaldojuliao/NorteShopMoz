package mz.norteshopmoz.api.security;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import mz.norteshopmoz.api.domain.UserAccount;
import mz.norteshopmoz.api.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

/**
 * Resolve um {@code sub} do Supabase para a linha local {@code public.users}.
 *
 * <p>Ordem de resolução:</p>
 * <ol>
 *   <li>procura por {@code id} = {@code sub} (contas criadas/provisionadas a partir
 *       do Supabase; o trigger de sincronização em V15 usa o mesmo UUID);</li>
 *   <li>fallback por email (contas legadas que já existiam só na tabela local,
 *       ex.: admin semeado pelo DataSeeder — mantêm o id local e todas as FKs);</li>
 *   <li>se não existir, provisiona uma conta CUSTOMER com {@code id = sub} e
 *       {@code password_hash = NULL} (fallback caso o trigger não exista).</li>
 * </ol>
 *
 * <p>O estado local é lido com uma cache TTL curta (30 s) para evitar uma query
 * por pedido; o painel admin invalida-a ao mudar role/bloquear, pelo que uma
 * promoção ou ban aplica-se logo no pedido seguinte. A line local é a fonte de
 * verdade para role e {@code banned}.</p>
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
    private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();

    public SupabaseUserService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    /**
     * Resolve (ou provisiona) o utilizador local para a identidade Supabase.
     * Nunca devolve {@code null}; o chamador verifica {@link LocalUser#banned()}.
     */
    public LocalUser resolveOrProvision(SupabaseIdentity identity) {
        String sub = identity.sub();
        if (sub == null || sub.isBlank()) {
            throw new IllegalArgumentException("Token Supabase sem claim sub");
        }
        LocalUser cached = cached(sub);
        if (cached != null) {
            return cached;
        }
        Optional<UserAccount> existing = userRepository.findById(sub);
        if (existing.isEmpty() && identity.email() != null && !identity.email().isBlank()) {
            existing = userRepository.findByEmailIgnoreCase(identity.email().trim());
        }
        UserAccount user = existing.orElseGet(() -> provision(identity));
        LocalUser resolved = toLocal(user);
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
                .emailVerified(identity.emailVerified())
                .createdAt(Instant.now())
                .role("CUSTOMER")
                .authProvider(normalizeProvider(identity.provider()))
                .build();
        try {
            return userRepository.save(user);
        } catch (DataIntegrityViolationException ex) {
            // Corrida: trigger/outro pedido criou a linha entretanto. Relê.
            log.debug("Provisionamento local concorrente para {}: {}", sub, ex.getMessage());
            return userRepository.findById(sub)
                    .or(() -> userRepository.findByEmailIgnoreCase(email))
                    .orElseThrow(() -> ex);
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
        return UUID.randomUUID().toString();
    }
}
