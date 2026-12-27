package mz.norteshopmoz.api.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import mz.norteshopmoz.api.domain.UserAccount;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.CategoryRepository;
import mz.norteshopmoz.api.repository.ProductRepository;
import mz.norteshopmoz.api.security.JwtService;
import mz.norteshopmoz.api.service.CatalogService;
import mz.norteshopmoz.api.web.dto.ProductRequest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Sistema de categorias hierárquicas (3 níveis) + coleções dinâmicas:
 * criação/edição/remoção, bloqueio de 4.º nível e ciclos, integridade com
 * produtos, permissões admin, árvore, pesquisa por slug e filtro por subárvore.
 */
@SpringBootTest
@ActiveProfiles("unit-test")
@AutoConfigureMockMvc
class CategoryHierarchyApiTest {

    private static final String CSRF = "csrf-" + UUID.randomUUID();

    @Autowired
    MockMvc mockMvc;

    @Autowired
    JwtService jwtService;

    @Autowired
    CategoryRepository categoryRepository;

    @Autowired
    ProductRepository productRepository;

    @Autowired
    CatalogService catalogService;

    private String token(String role, String uid) {
        UserAccount user = UserAccount.builder()
                .id(uid)
                .email("cat-" + UUID.randomUUID() + "@example.com")
                .fullName("Cat Test")
                .passwordHash("hash")
                .role(role)
                .build();
        return jwtService.generateToken(user, null);
    }

    private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder builder) {
        return builder
                .cookie(new Cookie("nsm_csrf", CSRF))
                .header("X-CSRF-Token", CSRF);
    }

    private MockHttpServletRequestBuilder adminJson(
            MockHttpServletRequestBuilder builder, String adminToken, String body) {
        return withCsrf(builder)
                .header("Authorization", "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
    }

    private String createCategory(String adminToken, String slug, String name, String parentSlug,
            Integer displayOrder) throws Exception {
        String parent = parentSlug == null ? "null" : "\"" + parentSlug + "\"";
        String body = """
                {"slug":"%s","name":"%s","emoji":"🧪","parentSlug":%s,"displayOrder":%s,"active":true}
                """.formatted(slug, name, parent, displayOrder == null ? "0" : displayOrder);
        MvcResult result = mockMvc.perform(adminJson(post("/api/admin/categories"), adminToken, body))
                .andExpect(status().isCreated())
                .andReturn();
        return JsonPath.read(result.getResponse().getContentAsString(), "$.data.slug");
    }

    @Test
    void criaTresNiveisEBloqueiaQuarto() throws Exception {
        String admin = token("ADMIN", "cat-admin-" + UUID.randomUUID());
        String base = "cat-" + UUID.randomUUID().toString().substring(0, 8);
        String root = createCategory(admin, base, "Categoria Raiz", null, 0);
        String sub = createCategory(admin, base + "-sub", "Subcategoria", root, 0);
        String third = createCategory(admin, base + "-third", "Terceiro Nivel", sub, 0);

        mockMvc.perform(get("/api/categories/tree"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.slug=='" + root + "')].level").value(1));

        String body = """
                {"slug":"%s-fourth","name":"Quarto Nivel","parentSlug":"%s"}
                """.formatted(base, third);
        mockMvc.perform(adminJson(post("/api/admin/categories"), admin, body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("Profundidade máxima")));

        assertThat(categoryRepository.findById(root).orElseThrow().getLevel()).isEqualTo(1);
        assertThat(categoryRepository.findById(sub).orElseThrow().getLevel()).isEqualTo(2);
        assertThat(categoryRepository.findById(third).orElseThrow().getLevel()).isEqualTo(3);
    }

    @Test
    void bloqueiaCiclosEAutoParentesco() throws Exception {
        String admin = token("ADMIN", "cat-admin-" + UUID.randomUUID());
        String base = "cat-" + UUID.randomUUID().toString().substring(0, 8);
        String root = createCategory(admin, base, "Root", null, 0);
        String sub = createCategory(admin, base + "-sub", "Sub", root, 0);

        // categoria não pode ser sua própria superior
        mockMvc.perform(adminJson(put("/api/admin/categories/" + sub), admin,
                        "{\"name\":\"Sub\",\"parentSlug\":\"" + sub + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("própria")));

        // mover a raiz para baixo da sua descendente criaria um ciclo
        mockMvc.perform(adminJson(put("/api/admin/categories/" + root), admin,
                        "{\"name\":\"Root\",\"parentSlug\":\"" + sub + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("Ciclo")));
    }

    @Test
    void editaDesativaEProtegeIntegridadeDosProdutos() throws Exception {
        String admin = token("ADMIN", "cat-admin-" + UUID.randomUUID());
        String base = "cat-" + UUID.randomUUID().toString().substring(0, 8);
        String root = createCategory(admin, base, "Root Integridade", null, 0);
        String sub = createCategory(admin, base + "-sub", "Sub Integridade", root, 0);
        String leaf = createCategory(admin, base + "-leaf", "Leaf Integridade", sub, 0);

        // editar
        mockMvc.perform(adminJson(put("/api/admin/categories/" + leaf), admin,
                        "{\"name\":\"Leaf Editada\",\"description\":\"Nova descrição\",\"featured\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Leaf Editada"))
                .andExpect(jsonPath("$.data.featured").value(true));

        // associar produto à categoria de 3.º nível
        var product = catalogService.createProduct(new ProductRequest(
                "Produto de Categoria", null, leaf, new BigDecimal("100.00"), null, 5,
                "Descrição curta", List.of(), List.of(), List.of(), List.of(), List.of(),
                List.of(), List.of(1, 3), false, false, false, false, false));
        assertThat(product.getCategory()).isEqualTo(leaf);

        // não pode apagar categoria com produtos
        mockMvc.perform(withCsrf(delete("/api/admin/categories/" + leaf))
                        .header("Authorization", "Bearer " + admin))
                .andExpect(status().isConflict());
        // nem uma categoria com subcategorias
        mockMvc.perform(withCsrf(delete("/api/admin/categories/" + root))
                        .header("Authorization", "Bearer " + admin))
                .andExpect(status().isConflict());

        // desativar → página pública 404, admin ainda vê
        mockMvc.perform(withCsrf(patch("/api/admin/categories/" + leaf + "/status"))
                        .header("Authorization", "Bearer " + admin)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"active\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.active").value(false));
        mockMvc.perform(get("/api/categories/slug/" + leaf))
                .andExpect(status().isNotFound());
        mockMvc.perform(withCsrf(get("/api/admin/categories"))
                        .header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.slug=='" + leaf + "')].active").value(false));

        // criar produto em categoria inativa é rejeitado
        assertThatThrownBy(() -> catalogService.createProduct(new ProductRequest(
                "Produto Inativo", null, leaf, new BigDecimal("10.00"), null, 1,
                "Curta", List.of(), List.of(), List.of(), List.of(), List.of(),
                List.of(), List.of(1, 2), false, false, false, false, false)))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("inativa");
    }

    @Test
    void pesquisaPorSlugArvoreEFiltraProdutosPelaSubarvore() throws Exception {
        String admin = token("ADMIN", "cat-admin-" + UUID.randomUUID());
        String base = "cat-" + UUID.randomUUID().toString().substring(0, 8);
        String root = createCategory(admin, base, "Root Filtro", null, 0);
        String sub = createCategory(admin, base + "-sub", "Sub Filtro", root, 0);
        String leaf = createCategory(admin, base + "-leaf", "Leaf Filtro", sub, 0);
        String publicId = categoryRepository.findById(root).orElseThrow().getPublicId().toString();

        catalogService.createProduct(new ProductRequest(
                "Produto Subárvore", null, leaf, new BigDecimal("55.00"), null, 3,
                "Curta", List.of(), List.of(), List.of(), List.of(), List.of(),
                List.of(), List.of(1, 2), false, false, false, false, false));

        // por UUID e por slug
        mockMvc.perform(get("/api/categories/" + publicId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.slug").value(root));
        mockMvc.perform(get("/api/categories/slug/" + leaf))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.path.length()").value(3));
        mockMvc.perform(get("/api/categories/" + root + "/children"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].slug").value(sub));

        // árvore contém a hierarquia
        mockMvc.perform(get("/api/categories/tree"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.slug=='" + root + "')].children[0].slug").value(sub));

        // produtos do nó raiz incluem o produto do 3.º nível (subárvore)
        mockMvc.perform(get("/api/categories/" + root + "/products?size=50"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.data.items[?(@.category=='" + leaf + "')]").isNotEmpty());

        // filtro do catálogo público por categoria também usa a subárvore
        mockMvc.perform(get("/api/products?category=" + root + "&limit=50"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.category=='" + leaf + "')]").isNotEmpty());
    }

    @Test
    void colecoesDinamicasAparecemNaArvoreEServemProdutos() throws Exception {
        mockMvc.perform(get("/api/categories/tree"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.slug=='novidades')].collection").value(true))
                .andExpect(jsonPath("$.data[?(@.slug=='em-promocao')].collection").value(true))
                .andExpect(jsonPath("$.data[?(@.slug=='so-para-voce')].collection").value(true));

        mockMvc.perform(get("/api/categories/em-promocao/products?size=10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items").isArray());
        mockMvc.perform(get("/api/categories/novidades/children"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.slug=='novidades-femininas')]").isNotEmpty());

        // não se pode associar produto diretamente a uma coleção dinâmica
        assertThatThrownBy(() -> catalogService.createProduct(new ProductRequest(
                "Produto Coleção", null, "novidades", new BigDecimal("10.00"), null, 1,
                "Curta", List.of(), List.of(), List.of(), List.of(), List.of(),
                List.of(), List.of(1, 2), false, false, false, false, false)))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("coleção dinâmica");
    }

    @Test
    void endpointsAdministrativosExigemAdmin() throws Exception {
        String customer = token("CUSTOMER", "cat-customer-" + UUID.randomUUID());
        mockMvc.perform(adminJson(post("/api/admin/categories"), customer,
                        "{\"name\":\"Sem Permissão\",\"slug\":\"sem-permissao-" + UUID.randomUUID() + "\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(withCsrf(get("/api/admin/categories")).header("Authorization", "Bearer " + customer))
                .andExpect(status().isForbidden());

        // sem sessão → 401/403 (CSRF antes da autorização em mutações)
        mockMvc.perform(post("/api/admin/categories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"X\"}"))
                .andExpect(status().is4xxClientError());
    }
}
