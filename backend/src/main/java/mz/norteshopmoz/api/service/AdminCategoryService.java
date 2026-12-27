package mz.norteshopmoz.api.service;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import mz.norteshopmoz.api.domain.Category;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.CategoryRepository;
import mz.norteshopmoz.api.repository.ProductRepository;
import mz.norteshopmoz.api.web.dto.CategoryDtos.CategoryDto;
import mz.norteshopmoz.api.web.dto.CategoryDtos.CategoryReorderRequest;
import mz.norteshopmoz.api.web.dto.CategoryRequest;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Gestão administrativa de categorias (árvore de 3 níveis).
 *
 * <p>Regras: nível máximo 3; parent tem de existir e não pode ser uma coleção
 * dinâmica; proibido criar ciclos (uma categoria não pode ficar descendente de
 * si própria); slug único e imutável; apagar só com a categoria vazia (sem
 * filhos nem produtos) — para esconder sem apagar usa-se o estado `active`.
 * Todas as mutações invalidam a cache do catálogo.</p>
 */
@Service
public class AdminCategoryService {

    private static final int MAX_LEVEL = 3;

    private final CategoryRepository categoryRepository;
    private final ProductRepository productRepository;
    private final CategoryService categoryService;
    private final CategoryHierarchyResolver hierarchyResolver;

    public AdminCategoryService(CategoryRepository categoryRepository,
            ProductRepository productRepository,
            CategoryService categoryService,
            CategoryHierarchyResolver hierarchyResolver) {
        this.categoryRepository = categoryRepository;
        this.productRepository = productRepository;
        this.categoryService = categoryService;
        this.hierarchyResolver = hierarchyResolver;
    }

    @Transactional(readOnly = true)
    public List<CategoryDto> list() {
        return categoryService.listAdminFlat();
    }

    @Transactional
    @CacheEvict(cacheNames = {"products", "product", "categories"}, allEntries = true)
    public CategoryDto create(CategoryRequest req) {
        String name = requireText(req.name(), "Nome é obrigatório");
        String slug = req.slug() == null || req.slug().isBlank()
                ? slugify(name)
                : slugify(req.slug());
        if (categoryRepository.existsById(slug)) {
            throw ApiException.conflict("Já existe uma categoria com o slug: " + slug);
        }
        Category parent = resolveParent(req.parentSlug(), null);
        int level = parent == null ? 1 : parent.getLevel() + 1;
        if (level > MAX_LEVEL) {
            throw ApiException.badRequest("Profundidade máxima de " + MAX_LEVEL
                    + " níveis: não é possível criar uma subcategoria de uma categoria de nível "
                    + parent.getLevel());
        }
        int order = req.displayOrder() != null ? req.displayOrder() : nextOrder(parent == null ? null : parent.getSlug());
        Category category = Category.builder()
                .slug(slug)
                .name(name)
                .emoji(emojiOf(req))
                .image(trimToNull(req.image()))
                .description(trimToNull(req.description()))
                .parentSlug(parent == null ? null : parent.getSlug())
                .level(level)
                .displayOrder(order)
                .active(req.active() == null || req.active())
                .featured(Boolean.TRUE.equals(req.featured()))
                .collection(false)
                .build();
        return categoryService.dtoFor(categoryRepository.save(category));
    }

    @Transactional
    @CacheEvict(cacheNames = {"products", "product", "categories"}, allEntries = true)
    public CategoryDto update(String idOrSlug, CategoryRequest req) {
        Category category = categoryService.resolveCategory(idOrSlug);
        if (req.name() != null && !req.name().isBlank()) {
            category.setName(req.name().trim());
        }
        String emoji = emojiOf(req);
        if (emoji != null || req.emoji() != null || req.icon() != null) {
            category.setEmoji(emoji);
        }
        if (req.image() != null) {
            category.setImage(trimToNull(req.image()));
        }
        if (req.description() != null) {
            category.setDescription(trimToNull(req.description()));
        }
        if (req.displayOrder() != null) {
            category.setDisplayOrder(req.displayOrder());
        }
        if (req.active() != null) {
            category.setActive(req.active());
        }
        if (req.featured() != null) {
            category.setFeatured(req.featured());
        }

        if (req.parentSlug() != null) {
            if (category.isCollection()) {
                throw ApiException.badRequest("As coleções dinâmicas não podem ter categoria superior");
            }
            String newParentSlug = trimToNull(req.parentSlug());
            Category parent = resolveParent(newParentSlug, category.getSlug());
            int newLevel = parent == null ? 1 : parent.getLevel() + 1;
            int depthBelow = hierarchyResolver.maxDepthBelow(category.getSlug());
            if (newLevel > MAX_LEVEL || newLevel + depthBelow > MAX_LEVEL) {
                throw ApiException.badRequest("Mover esta categoria criaria uma hierarquia superior a "
                        + MAX_LEVEL + " níveis.");
            }
            category.setParentSlug(parent == null ? null : parent.getSlug());
            category.setLevel(newLevel);
            Category saved = categoryRepository.save(category);
            updateDescendantLevels(saved.getSlug(), newLevel);
            return categoryService.dtoFor(saved);
        }
        return categoryService.dtoFor(categoryRepository.save(category));
    }

    @Transactional
    @CacheEvict(cacheNames = {"products", "product", "categories"}, allEntries = true)
    public CategoryDto setStatus(String idOrSlug, Boolean active) {
        if (active == null) {
            throw ApiException.badRequest("Indique o estado (active true/false)");
        }
        Category category = categoryService.resolveCategory(idOrSlug);
        if (category.isCollection()) {
            throw ApiException.badRequest("As coleções dinâmicas são sempre dinâmicas e não podem ser desativadas");
        }
        category.setActive(active);
        return categoryService.dtoFor(categoryRepository.save(category));
    }

    @Transactional
    @CacheEvict(cacheNames = {"products", "product", "categories"}, allEntries = true)
    public List<CategoryDto> reorder(CategoryReorderRequest request) {
        if (request == null || request.items() == null || request.items().isEmpty()) {
            throw ApiException.badRequest("Lista de ordenação vazia");
        }
        for (CategoryReorderRequest.ReorderItem item : request.items()) {
            if (item.slug() == null || item.slug().isBlank() || item.displayOrder() == null) {
                throw ApiException.badRequest("Cada item precisa de slug e displayOrder");
            }
            Category category = categoryService.resolveCategory(item.slug());
            if (category.isCollection()) {
                continue;
            }
            category.setDisplayOrder(item.displayOrder());
            categoryRepository.save(category);
        }
        return categoryService.listAdminFlat();
    }

    @Transactional
    @CacheEvict(cacheNames = {"products", "product", "categories"}, allEntries = true)
    public Map<String, Object> delete(String idOrSlug) {
        Category category = categoryService.resolveCategory(idOrSlug);
        if (category.isCollection()) {
            throw ApiException.badRequest("As coleções dinâmicas não podem ser apagadas");
        }
        if (categoryRepository.existsByParentSlug(category.getSlug())) {
            throw ApiException.conflict("A categoria " + category.getSlug()
                    + " tem subcategorias. Mova ou apague-as primeiro.");
        }
        long productsInCategory = productRepository.countByCategory(category.getSlug());
        if (productsInCategory > 0) {
            // Recusa em vez de apagar produtos em cascata: uma categoria com
            // produtos não é um acidente — mover os produtos é uma decisão.
            throw ApiException.conflict("A categoria tem " + productsInCategory
                    + " produto(s). Mova-os para outra categoria antes de apagar.");
        }
        categoryRepository.delete(category);
        return Map.of("deleted", true, "slug", category.getSlug());
    }

    private Category resolveParent(String parentSlug, String selfSlug) {
        String slug = trimToNull(parentSlug);
        if (slug == null) {
            return null;
        }
        if (selfSlug != null && selfSlug.equals(slug)) {
            throw ApiException.badRequest("Uma categoria não pode ser sua própria categoria superior");
        }
        Category parent = categoryService.resolveCategory(slug);
        if (parent.isCollection()) {
            throw ApiException.badRequest("As coleções dinâmicas não podem ser categorias superiores");
        }
        if (selfSlug != null && hierarchyResolver.isDescendant(slug, selfSlug)) {
            throw ApiException.badRequest("Ciclo hierárquico: a categoria não pode ficar descendente de si própria");
        }
        if (!parent.isActive()) {
            throw ApiException.badRequest("A categoria superior está inativa: " + parent.getSlug());
        }
        if (parent.getLevel() >= MAX_LEVEL) {
            throw ApiException.badRequest("Profundidade máxima de " + MAX_LEVEL
                    + " níveis: a categoria superior já está no nível " + parent.getLevel());
        }
        return parent;
    }

    private void updateDescendantLevels(String parentSlug, int parentLevel) {
        List<Category> children = categoryRepository.findByParentSlugOrderByDisplayOrderAscNameAsc(parentSlug);
        for (Category child : children) {
            child.setLevel(parentLevel + 1);
            categoryRepository.save(child);
            updateDescendantLevels(child.getSlug(), child.getLevel());
        }
    }

    private int nextOrder(String parentSlug) {
        List<Category> siblings = parentSlug == null
                ? categoryRepository.findByParentSlugIsNullOrderByDisplayOrderAscNameAsc()
                : categoryRepository.findByParentSlugOrderByDisplayOrderAscNameAsc(parentSlug);
        return siblings.stream().mapToInt(Category::getDisplayOrder).max().orElse(-1) + 1;
    }

    private static String emojiOf(CategoryRequest req) {
        String emoji = trimToNull(req.emoji());
        if (emoji != null) {
            return emoji;
        }
        return trimToNull(req.icon());
    }

    private static String requireText(String value, String message) {
        if (value == null || value.isBlank()) {
            throw ApiException.badRequest(message);
        }
        return value.trim();
    }

    private static String trimToNull(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }

    /**
     * Slug amigável: minúsculas, sem acentos, espaços → hífenes
     * (mesma regra dos produtos, para o frontend não ver dois formatos).
     */
    private static String slugify(String value) {
        String normalized = Normalizer.normalize(value.toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "");
        String slug = normalized.replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        if (slug.isBlank()) {
            throw ApiException.badRequest("Não foi possível gerar um slug válido a partir de: " + value);
        }
        return slug;
    }
}
