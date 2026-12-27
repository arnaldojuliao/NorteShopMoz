package mz.norteshopmoz.api.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;
import mz.norteshopmoz.api.domain.UserAccount;
import mz.norteshopmoz.api.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/** Resolução do `sub` Supabase para a linha local: id, fallback por email, provisão, role/ban. */
@ExtendWith(MockitoExtension.class)
class SupabaseUserServiceTest {

    private static final String SUB = "22222222-2222-2222-2222-222222222222";

    @Mock
    UserRepository userRepository;

    SupabaseUserService service;

    @BeforeEach
    void setUp() {
        service = new SupabaseUserService(userRepository);
    }

    private static SupabaseIdentity identity() {
        return new SupabaseIdentity(SUB, "Ana@Example.com", "Ana Silva", "https://img.example/a.png",
                "+258840000000", "google", true, "session-1");
    }

    @Test
    void resolvePorIdLocalMantemRoleEBloqueio() {
        UserAccount local = UserAccount.builder()
                .id("local-1")
                .email("ana@example.com")
                .fullName("Ana Local")
                .role("ADMIN")
                .banned(false)
                .build();
        when(userRepository.findById(SUB)).thenReturn(Optional.of(local));

        SupabaseUserService.LocalUser resolved = service.resolveOrProvision(identity());

        assertThat(resolved.id()).isEqualTo("local-1");
        assertThat(resolved.email()).isEqualTo("ana@example.com");
        assertThat(resolved.fullName()).isEqualTo("Ana Local");
        assertThat(resolved.role()).isEqualTo("ADMIN");
        assertThat(resolved.banned()).isFalse();
    }

    @Test
    void resolvePorEmailQuandoContaLocalLegadaTemOutroId() {
        UserAccount legacy = UserAccount.builder()
                .id("legacy-id")
                .email("ana@example.com")
                .fullName("Ana Legada")
                .role("CUSTOMER")
                .build();
        when(userRepository.findById(SUB)).thenReturn(Optional.empty());
        when(userRepository.findByEmailIgnoreCase("Ana@Example.com")).thenReturn(Optional.of(legacy));

        SupabaseUserService.LocalUser resolved = service.resolveOrProvision(identity());

        assertThat(resolved.id()).isEqualTo("legacy-id");
        assertThat(resolved.role()).isEqualTo("CUSTOMER");
    }

    @Test
    void provisionaContaCustomerSemPasswordLocal() {
        when(userRepository.findById(SUB)).thenReturn(Optional.empty());
        when(userRepository.findByEmailIgnoreCase("Ana@Example.com")).thenReturn(Optional.empty());
        when(userRepository.save(any(UserAccount.class))).thenAnswer(inv -> inv.getArgument(0));

        SupabaseUserService.LocalUser resolved = service.resolveOrProvision(identity());

        ArgumentCaptor<UserAccount> captor = ArgumentCaptor.forClass(UserAccount.class);
        verify(userRepository).save(captor.capture());
        UserAccount saved = captor.getValue();
        assertThat(saved.getId()).isEqualTo(SUB);
        assertThat(saved.getEmail()).isEqualTo("ana@example.com");
        assertThat(saved.getFullName()).isEqualTo("Ana Silva");
        assertThat(saved.getAvatar()).isEqualTo("https://img.example/a.png");
        assertThat(saved.getPhone()).isEqualTo("+258840000000");
        assertThat(saved.getRole()).isEqualTo("CUSTOMER");
        assertThat(saved.getAuthProvider()).isEqualTo("GOOGLE");
        assertThat(saved.isEmailVerified()).isTrue();
        assertThat(saved.getPasswordHash()).isNull();
        assertThat(saved.getCreatedAt()).isNotNull();
        assertThat(resolved.id()).isEqualTo(SUB);
        assertThat(resolved.role()).isEqualTo("CUSTOMER");
        assertThat(resolved.banned()).isFalse();
    }

    @Test
    void cacheEvitaQueryEPodeSerInvalidadaAposMudancaDeRole() {
        UserAccount customer = UserAccount.builder()
                .id("local-1").email("ana@example.com").fullName("Ana").role("CUSTOMER").build();
        when(userRepository.findById(SUB)).thenReturn(Optional.of(customer));

        assertThat(service.resolveOrProvision(identity()).role()).isEqualTo("CUSTOMER");
        assertThat(service.resolveOrProvision(identity()).role()).isEqualTo("CUSTOMER");
        verify(userRepository, times(1)).findById(SUB);

        UserAccount admin = UserAccount.builder()
                .id("local-1").email("ana@example.com").fullName("Ana").role("ADMIN").build();
        when(userRepository.findById(SUB)).thenReturn(Optional.of(admin));

        // Antes de invalidar, a cache ainda serve a role antiga (TTL curto).
        assertThat(service.resolveOrProvision(identity()).role()).isEqualTo("CUSTOMER");

        service.invalidate("local-1");
        assertThat(service.resolveOrProvision(identity()).role()).isEqualTo("ADMIN");
    }

    @Test
    void contaBloqueadaEhSinalizada() {
        UserAccount banned = UserAccount.builder()
                .id("local-1").email("ana@example.com").fullName("Ana").role("CUSTOMER").banned(true).build();
        when(userRepository.findById(SUB)).thenReturn(Optional.of(banned));

        assertThat(service.resolveOrProvision(identity()).banned()).isTrue();
    }
}
