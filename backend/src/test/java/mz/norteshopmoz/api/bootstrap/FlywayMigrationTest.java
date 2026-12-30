package mz.norteshopmoz.api.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.List;
import javax.sql.DataSource;
import mz.norteshopmoz.api.repository.ProductRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Verifica as migrações Flyway na configuração real — PostgreSQL, schema vazio,
 * `ddl-auto=validate` — e não no H2 dos testes unitários (onde o Flyway está
 * desativado e o schema é gerado pelas entidades).
 *
 * <p>É o teste que apanha aquilo que os testes unitários não vêem: SQL de
 * migração inválido, colunas em falta face às entidades, ou um baseline que faria
 * saltar a migração inicial. Corre só quando há Docker disponível
 * ({@code disabledWithoutDocker}); em ambientes sem Docker é ignorado em vez de
 * falhar.</p>
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest
class FlywayMigrationTest {

    @Container
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("norteshopmoz_migration")
            .withUsername("test")
            .withPassword("test")
            // Emula o schema auth do Supabase (auth.users mínimo) para a V15
            // instalar e testar os triggers de sincronização.
            .withInitScript("supabase-auth-init.sql");

    @Container
    static final GenericContainer<?> redis = new GenericContainer<>("redis:7-alpine")
            .withExposedPorts(6379);

    @DynamicPropertySource
    static void configureProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.data.redis.host", redis::getHost);
        registry.add("spring.data.redis.port", redis::getFirstMappedPort);
        // Comportamento de produção: o schema vem das migrações e o Hibernate
        // só valida (nunca cria/alterar).
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @Autowired
    DataSource dataSource;

    @Autowired
    ProductRepository productRepository;

    @Test
    void aplicaMigracoesEmSchemaVazioEValidaComAsEntidades() throws Exception {
        try (Connection conn = dataSource.getConnection()) {
            // Histórico do Flyway: schema vazio → a V1 é aplicada diretamente,
            // SEM linha de baseline (version 0). Se aparecesse um baseline, a
            // migração inicial tinha sido saltada e o schema viria vazio.
            List<String> applied = new ArrayList<>();
            boolean allSucceeded = true;
            try (PreparedStatement ps = conn.prepareStatement(
                    "select version, success from flyway_schema_history order by installed_rank");
                 ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    applied.add(rs.getString("version"));
                    allSucceeded &= rs.getBoolean("success");
                }
            }
            // A lista é deliberadamente explícita: crescer o schema obriga a
            // passar por aqui e a confirmar que a migração nova foi mesmo
            // aplicada (e que nenhuma foi saltada por um baseline).
            // Versões atuais: V1 a V18, V20 (push subscriptions), V21
            // (orders.delivered_at) e V22 (lembretes de pagamento).
            assertThat(applied)
                    .as("num schema vazio o Flyway aplica todas as migrações, sem baseline")
                    .containsExactly("1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "20", "21", "22");
            assertThat(allSucceeded).isTrue();
            assertThat(applied).doesNotContain("0");

            // As tabelas centrais existem depois da migração.
            assertThat(tableExists(conn, "products")).isTrue();
            assertThat(tableExists(conn, "orders")).isTrue();
            assertThat(tableExists(conn, "order_items")).isTrue();
            assertThat(tableExists(conn, "users")).isTrue();
            assertThat(tableExists(conn, "coupons")).isTrue();

            // As chaves estrangeiras da V1 foram criadas.
            assertThat(foreignKeyOn(conn, "order_items", "order_id")).isTrue();
            assertThat(foreignKeyOn(conn, "reviews", "product_id")).isTrue();

            // A V2 acrescentou o carimbo que permite expurgar carrinhos de
            // convidado (a coluna faz parte do mapeamento das entidades, pelo
            // que ddl-auto=validate também depende dela).
            assertThat(columnExists(conn, "user_carts", "updated_at")).isTrue();

            // A V3 acrescentou os índices que suportam as agregações do painel.
            assertThat(indexExists(conn, "idx_orders_status")).isTrue();
            assertThat(indexExists(conn, "idx_orders_date")).isTrue();
            assertThat(indexExists(conn, "idx_order_items_product_id")).isTrue();

            // A V4 acrescentou os índices das consultas por utilizador e por
            // token (histórico de pedidos e reposição de palavra-passe).
            assertThat(indexExists(conn, "idx_orders_user_id")).isTrue();
            assertThat(indexExists(conn, "idx_users_reset_token")).isTrue();
            assertThat(indexExists(conn, "idx_users_verification_token")).isTrue();

            // A V6 tem de deixar a constraint de estado a aceitar CANCELADO —
            // sem isso cancelar um pedido falha com violação de check constraint.
            assertThat(constraintDefinition(conn, "orders", "orders_status_check"))
                    .contains("CANCELADO");

            // A V7 criou a tabela do ShedLock (uma só execução das tarefas
            // periódicas por período, mesmo com várias réplicas da API).
            assertThat(tableExists(conn, "shedlock")).isTrue();

            // A V14 adicionou neighborhood e reference nas moradas de entrega.
            assertThat(columnExists(conn, "orders", "neighborhood")).isTrue();
            assertThat(columnExists(conn, "orders", "reference")).isTrue();
            assertThat(columnExists(conn, "address_book_entries", "neighborhood")).isTrue();
            assertThat(columnExists(conn, "address_book_entries", "reference")).isTrue();

            // A V15 tornou password_hash opcional (contas Supabase não têm
            // password local) e instalou os triggers sobre auth.users.
            assertThat(columnNullable(conn, "users", "password_hash")).isTrue();
            assertThat(triggerExists(conn, "auth", "users", "on_auth_user_created")).isTrue();
            assertThat(triggerExists(conn, "auth", "users", "on_auth_user_updated")).isTrue();

            // A V17 criou a hierarquia de 3 níveis nas categorias.
            assertThat(columnExists(conn, "categories", "parent_slug")).isTrue();
            assertThat(columnExists(conn, "categories", "level")).isTrue();
            assertThat(columnExists(conn, "categories", "display_order")).isTrue();
            assertThat(columnExists(conn, "categories", "active")).isTrue();
            assertThat(indexExists(conn, "ix_categories_parent_order")).isTrue();
            assertThat(foreignKeyOn(conn, "categories", "parent_slug")).isTrue();

            // A V21 guarda a data real de entrega (janela de devolução).
            assertThat(columnExists(conn, "orders", "delivered_at")).isTrue();
            // A V22 controla os lembretes de pagamento (máx. 2).
            assertThat(columnExists(conn, "orders", "payment_reminder_count")).isTrue();
            assertThat(columnExists(conn, "orders", "last_payment_reminder_at")).isTrue();
        }

        // O contexto arrancou com ddl-auto=validate (senão o teste nem corria) e
        // o DataSeeder semeou o catálogo sobre o schema migrado.
        assertThat(productRepository.count()).isGreaterThan(0);
    }

    @Test
    void triggerSincronizaContaSupabaseComUtilizadorLocal() throws Exception {
        java.util.UUID authId = java.util.UUID.randomUUID();
        String email = "sb-" + authId + "@example.com";
        try (Connection conn = dataSource.getConnection()) {
            try (PreparedStatement ps = conn.prepareStatement(
                    "insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) "
                            + "values (?::uuid, ?, ?::jsonb, ?::jsonb, now())")) {
                ps.setString(1, authId.toString());
                ps.setString(2, email);
                ps.setString(3, "{\"full_name\":\"Cliente Supabase\",\"avatar_url\":\"https://img.example/a.png\"}");
                ps.setString(4, "{\"provider\":\"google\"}");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "select id, full_name, role, password_hash, auth_provider, email_verified, avatar "
                            + "from users where email = ?")) {
                ps.setString(1, email);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).as("o trigger criou a linha local").isTrue();
                    assertThat(rs.getString("id")).isEqualTo(authId.toString());
                    assertThat(rs.getString("full_name")).isEqualTo("Cliente Supabase");
                    assertThat(rs.getString("role")).isEqualTo("CUSTOMER");
                    assertThat(rs.getString("password_hash")).isNull();
                    assertThat(rs.getString("auth_provider")).isEqualTo("GOOGLE");
                    assertThat(rs.getBoolean("email_verified")).isTrue();
                    assertThat(rs.getString("avatar")).isEqualTo("https://img.example/a.png");
                }
            }
        }
    }

    private static boolean tableExists(Connection conn, String table) throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "select 1 from information_schema.tables where table_schema = 'public' and table_name = ?")) {
            ps.setString(1, table);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private static boolean indexExists(Connection conn, String index) throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "select 1 from pg_indexes where schemaname = 'public' and indexname = ?")) {
            ps.setString(1, index);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private static boolean columnExists(Connection conn, String table, String column) throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "select 1 from information_schema.columns where table_schema = 'public' and table_name = ? and column_name = ?")) {
            ps.setString(1, table);
            ps.setString(2, column);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private static boolean columnNullable(Connection conn, String table, String column) throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "select is_nullable from information_schema.columns where table_schema = 'public' "
                        + "and table_name = ? and column_name = ?")) {
            ps.setString(1, table);
            ps.setString(2, column);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() && "YES".equalsIgnoreCase(rs.getString(1));
            }
        }
    }

    private static boolean triggerExists(Connection conn, String schema, String table, String trigger)
            throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "select 1 from information_schema.triggers where trigger_schema = ? "
                        + "and event_object_table = ? and trigger_name = ?")) {
            ps.setString(1, schema);
            ps.setString(2, table);
            ps.setString(3, trigger);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private static String constraintDefinition(Connection conn, String table, String constraint) throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "select pg_get_constraintdef(c.oid) from pg_constraint c "
                        + "where c.conrelid = ?::regclass and c.conname = ?")) {
            ps.setString(1, table);
            ps.setString(2, constraint);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getString(1) : "";
            }
        }
    }

    private static boolean foreignKeyOn(Connection conn, String table, String column) throws Exception {
        try (PreparedStatement ps = conn.prepareStatement(
                "select 1 from pg_constraint c "
                        + "join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey) "
                        + "where c.conrelid = ?::regclass and c.contype = 'f' and a.attname = ?")) {
            ps.setString(1, table);
            ps.setString(2, column);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }
}
