package mz.norteshopmoz.api.service;

import jakarta.persistence.criteria.Predicate;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import mz.norteshopmoz.api.domain.Category;
import mz.norteshopmoz.api.domain.Product;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.CategoryRepository;
import mz.norteshopmoz.api.repository.ProductRepository;
import mz.norteshopmoz.api.web.dto.CategoryDtos.CategoryDto;
import mz.norteshopmoz.api.web.dto.CategoryDtos.CategoryProductsPage;
import mz.norteshopmoz.api.web.dto.CategoryDtos.CategoryRef;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Leitura pública do sistema de categorias: árvore hierárquica (3 níveis),
 * listagens, breadcrumbs, subcategorias e produtos por categoria/coleção.
 *
 * <p>A árvore combina as categorias reais da tabela `categories` com as
 * coleções dinâmicas ({@link CollectionCatalog}). Tudo é cacheado no Redis
 * (`categories`) e invalidado pelas mutações do {@link AdminCategoryService}.</p>
 */
@Service
@Transactional(readOnly = true)
public class CategoryService {

    private static final int DEFAULT_PAGE_SIZE = 24;
    private static final int MAX_PAGE_SIZE = 100;

    private final CategoryRepository categoryRepository;
    private final ProductRepository productRepository;
    private final CategoryHierarchyResolver hierarchyResolver;
    private final CollectionService collectionService;

    public CategoryService(CategoryRepository categoryRepository,
            ProductRepository productRepository,
            CategoryHierarchyResolver hierarchyResolver,
            CollectionService collectionService) {
        this.categoryRepository = categoryRepository;
        this.productRepository = productRepository;
        this.hierarchyResolver = hierarchyResolver;
        this.collectionService = collectionService;
    }

    /** Árvore pública completa (raízes ativas + coleções dinâmicas + filhos/netos). */
    @Cacheable(cacheNames = "categories", key = "'tree'")
    public List<CategoryDto> getTree() {
        return buildTree(false);
    }

    /** Árvore completa para o admin (inclui categorias inativas). */
    public List<CategoryDto> getAdminTree() {
        return buildTree(true);
    }

    private List<CategoryDto> buildTree(boolean includeInactive) {
        List<Category> all = includeInactive
                ? categoryRepository.findAllByOrderByLevelAscDisplayOrderAscNameAsc()
                : categoryRepository.findByActiveTrueOrderByLevelAscDisplayOrderAscNameAsc();
        Map<String, Long> directCounts = directCounts();
        Map<String, List<Category>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c);
        }
        List<Category> roots = all.stream()
                .filter(c -> c.getParentSlug() == null)
                .sorted((a, b) -> {
                    int cmp = Integer.compare(a.getDisplayOrder(), b.getDisplayOrder());
                    return cmp != 0 ? cmp : a.getName().compareToIgnoreCase(b.getName());
                })
                .toList();
        List<CategoryDto> result = new ArrayList<>();
        for (Category root : roots) {
            if (root.isCollection()) {
                result.add(collectionRootDto(root, directCounts));
            } else {
                result.add(realDto(root, all, byParent, directCounts, new java.util.HashSet<>()));
            }
        }
        return result;
    }

    /** Lista plana das raízes ativas — contrato retrocompatível de GET /api/categories. */
    @Cacheable(cacheNames = "categories", key = "'all'")
    public List<CategoryDto> listActiveRoots() {
        List<Category> all = categoryRepository.findByActiveTrueOrderByLevelAscDisplayOrderAscNameAsc();
        List<Category> roots = all.stream()
                .filter(c -> c.getParentSlug() == null)
                .sorted((a, b) -> {
                    int cmp = Integer.compare(a.getDisplayOrder(), b.getDisplayOrder());
                    return cmp != 0 ? cmp : a.getName().compareToIgnoreCase(b.getName());
                })
                .toList();
        Map<String, Long> directCounts = directCounts();
        Map<String, List<Category>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c);
        }
        List<CategoryDto> out = new ArrayList<>();
        for (Category root : roots) {
            if (root.isCollection()) {
                out.add(collectionRootDto(root, directCounts));
            } else {
                CategoryDto full = realDto(root, all, byParent, directCounts, new java.util.HashSet<>());
                out.add(new CategoryDto(full.id(), full.slug(), full.name(), full.emoji(), full.image(),
                        full.description(), full.parentSlug(), full.level(), full.displayOrder(),
                        full.active(), full.featured(), full.collection(), full.productCount(),
                        full.createdAt(), full.updatedAt(), full.path(), null, full.leaf()));
            }
        }
        return out;
    }

    /** Lista plana para o painel admin (inclui inativas e filhas). */
    public List<CategoryDto> listAdminFlat() {
        List<Category> all = categoryRepository.findAllByOrderByLevelAscDisplayOrderAscNameAsc();
        Map<String, Long> directCounts = directCounts();
        Map<String, List<Category>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c);
        }
        List<CategoryDto> out = new ArrayList<>();
        for (Category c : all) {
            if (c.isCollection()) {
                out.add(collectionRootDto(c, directCounts));
            } else {
                CategoryDto full = realDto(c, all, byParent, directCounts, new java.util.HashSet<>());
                out.add(new CategoryDto(full.id(), full.slug(), full.name(), full.emoji(), full.image(),
                        full.description(), full.parentSlug(), full.level(), full.displayOrder(),
                        full.active(), full.featured(), full.collection(), full.productCount(),
                        full.createdAt(), full.updatedAt(), full.path(), null, full.leaf()));
            }
        }
        return out;
    }

    /** Categoria (ou nó de coleção) por UUID público ou slug. */
    public CategoryDto getByIdOrSlug(String idOrSlug, boolean includeInactive) {
        if (CollectionCatalog.contains(idOrSlug)) {
            return collectionNodeDto(idOrSlug, includeInactive);
        }
        Category category = resolveCategory(idOrSlug);
        if (!includeInactive && !category.isActive()) {
            throw ApiException.notFound("Categoria não encontrada: " + idOrSlug);
        }
        List<Category> all = includeInactive
                ? categoryRepository.findAllByOrderByLevelAscDisplayOrderAscNameAsc()
                : categoryRepository.findByActiveTrueOrderByLevelAscDisplayOrderAscNameAsc();
        Map<String, List<Category>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c);
        }
        return realDto(category, all, byParent, directCounts(), new java.util.HashSet<>());
    }

    public CategoryDto getBySlug(String slug) {
        return getByIdOrSlug(slug, false);
    }

    /** Subcategorias/filhos diretos de uma categoria ou nó de coleção. */
    public List<CategoryDto> getChildren(String idOrSlug, boolean includeInactive) {
        if (CollectionCatalog.contains(idOrSlug)) {
            CollectionCatalog.Match match = CollectionCatalog.find(idOrSlug).orElseThrow();
            return match.node().children().stream()
                    .map(child -> collectionChildDto(child, match.path(), includeInactive))
                    .toList();
        }
        Category parent = resolveCategory(idOrSlug);
        if (!includeInactive && !parent.isActive()) {
            throw ApiException.notFound("Categoria não encontrada: " + idOrSlug);
        }
        List<Category> children = includeInactive
                ? categoryRepository.findByParentSlugOrderByDisplayOrderAscNameAsc(parent.getSlug())
                : categoryRepository.findByParentSlugAndActiveTrueOrderByDisplayOrderAscNameAsc(parent.getSlug());
        List<Category> all = includeInactive
                ? categoryRepository.findAllByOrderByLevelAscDisplayOrderAscNameAsc()
                : categoryRepository.findByActiveTrueOrderByLevelAscDisplayOrderAscNameAsc();
        Map<String, List<Category>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c);
        }
        Map<String, Long> counts = directCounts();
        return children.stream()
                .map(c -> realDto(c, all, byParent, counts, new java.util.HashSet<>()))
                .toList();
    }

    /** Produtos de uma categoria (subárvore ativa) ou coleção dinâmica, paginados. */
    public CategoryProductsPage getCategoryProducts(String idOrSlug, int page, int size, String sort,
            BigDecimal minPrice, BigDecimal maxPrice, String brand, String q) {
        if (CollectionCatalog.contains(idOrSlug)) {
            return collectionService.products(idOrSlug, page, size, sort, minPrice, maxPrice, brand);
        }
        Category category = resolveCategory(idOrSlug);
        if (!category.isActive()) {
            throw ApiException.notFound("Categoria não encontrada: " + idOrSlug);
        }
        List<String> slugs = hierarchyResolver.activeSubtreeSlugs(category.getSlug());
        ProductQuery query = new ProductQuery(null, q, sort, false, false, false, false,
                minPrice, maxPrice, null);
        Specification<Product> spec = ProductSpecifications.from(query, slugs);
        if (brand != null && !brand.isBlank()) {
            String normalized = brand.trim().toLowerCase(Locale.ROOT);
            spec = spec.and((root, cq, cb) -> cb.equal(cb.lower(root.get("brand")), normalized));
        }
        int safePage = Math.max(0, page);
        int safeSize = size <= 0 ? DEFAULT_PAGE_SIZE : Math.min(size, MAX_PAGE_SIZE);
        Pageable pageable = PageRequest.of(safePage, safeSize, sortOf(sort));
        Page<Product> result = productRepository.findAll(spec, pageable);
        return new CategoryProductsPage(result.getContent(), result.getNumber(), result.getSize(),
                result.getTotalElements(), result.getTotalPages(), result.hasNext());
    }

    /** Sugestões de pesquisa por nome (categorias ativas). */
    public List<CategoryDto> search(String term) {
        if (term == null || term.isBlank()) {
            return List.of();
        }
        List<Category> matches = categoryRepository
                .findByNameContainingIgnoreCaseAndActiveTrueOrderByLevelAscDisplayOrderAscNameAsc(term.trim());
        List<Category> all = categoryRepository.findByActiveTrueOrderByLevelAscDisplayOrderAscNameAsc();
        Map<String, List<Category>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c);
        }
        Map<String, Long> counts = directCounts();
        return matches.stream()
                .map(c -> realDto(c, all, byParent, counts, new java.util.HashSet<>()))
                .toList();
    }

    public boolean isCollection(String slug) {
        return CollectionCatalog.contains(slug);
    }

    public Category resolveCategory(String idOrSlug) {
        if (idOrSlug == null || idOrSlug.isBlank()) {
            throw ApiException.notFound("Categoria não encontrada");
        }
        Category category = categoryRepository.findById(idOrSlug).orElse(null);
        if (category == null) {
            category = categoryRepository.findBySlugIgnoreCase(idOrSlug).orElse(null);
        }
        if (category == null) {
            try {
                UUID uuid = UUID.fromString(idOrSlug);
                category = categoryRepository.findByPublicId(uuid).orElse(null);
            } catch (IllegalArgumentException ignored) {
                // não é UUID
            }
        }
        if (category == null) {
            throw ApiException.notFound("Categoria não encontrada: " + idOrSlug);
        }
        return category;
    }

    // ── Construção de DTOs ──────────────────────────────────────────────────

    private Map<String, Long> directCounts() {
        Map<String, Long> counts = new HashMap<>();
        for (Object[] row : productRepository.countProductsGroupedByCategory()) {
            counts.put((String) row[0], ((Number) row[1]).longValue());
        }
        return counts;
    }

    private CategoryDto realDto(Category c, List<Category> all, Map<String, List<Category>> byParent,
            Map<String, Long> directCounts, java.util.Set<String> visiting) {
        if (!visiting.add(c.getSlug())) {
            // proteção defensiva contra dados cíclicos
            return baseDto(c, List.of(), 0, true);
        }
        List<Category> childEntities = byParent.getOrDefault(c.getSlug(), List.of()).stream()
                .sorted((a, b) -> {
                    int cmp = Integer.compare(a.getDisplayOrder(), b.getDisplayOrder());
                    return cmp != 0 ? cmp : a.getName().compareToIgnoreCase(b.getName());
                })
                .toList();
        List<CategoryDto> children = new ArrayList<>();
        long total = directCounts.getOrDefault(c.getSlug(), 0L);
        for (Category child : childEntities) {
            CategoryDto dto = realDto(child, all, byParent, directCounts, visiting);
            children.add(dto);
            total += dto.productCount();
        }
        visiting.remove(c.getSlug());
        List<CategoryRef> path = hierarchyResolver.ancestorsPath(c.getSlug(), all).stream()
                .map(a -> new CategoryRef(a.getSlug(), a.getName()))
                .toList();
        return new CategoryDto(
                c.getPublicId() != null ? c.getPublicId().toString() : c.getSlug(),
                c.getSlug(), c.getName(), c.getEmoji(), c.getImage(), c.getDescription(),
                c.getParentSlug(), c.getLevel(), c.getDisplayOrder(), c.isActive(), c.isFeatured(),
                c.isCollection(), total, c.getCreatedAt(), c.getUpdatedAt(), path, children,
                children.isEmpty());
    }

    private CategoryDto baseDto(Category c, List<CategoryRef> path, long count, boolean leaf) {
        return new CategoryDto(
                c.getPublicId() != null ? c.getPublicId().toString() : c.getSlug(),
                c.getSlug(), c.getName(), c.getEmoji(), c.getImage(), c.getDescription(),
                c.getParentSlug(), c.getLevel(), c.getDisplayOrder(), c.isActive(), c.isFeatured(),
                c.isCollection(), count, c.getCreatedAt(), c.getUpdatedAt(), path, List.of(), leaf);
    }

    private CategoryDto collectionRootDto(Category row, Map<String, Long> directCounts) {
        CollectionCatalog.Node node = CollectionCatalog.find(row.getSlug())
                .map(CollectionCatalog.Match::node)
                .orElse(null);
        if (node == null) {
            return baseDto(row, List.of(), 0, true);
        }
        List<CategoryRef> path = List.of(new CategoryRef(row.getSlug(), row.getName()));
        List<CategoryDto> children = node.children().stream()
                .map(child -> collectionChildDto(child, List.of(node), false))
                .toList();
        return new CategoryDto(
                row.getPublicId() != null ? row.getPublicId().toString() : row.getSlug(),
                row.getSlug(), row.getName(), row.getEmoji(), row.getImage(), row.getDescription(),
                null, 1, row.getDisplayOrder(), row.isActive(), row.isFeatured(), true,
                collectionService.count(row.getSlug()), row.getCreatedAt(), row.getUpdatedAt(),
                path, children, false);
    }

    private CategoryDto collectionNodeDto(String slug, boolean includeInactive) {
        CollectionCatalog.Match match = CollectionCatalog.find(slug).orElseThrow();
        if (match.path().size() == 1) {
            Category row = categoryRepository.findById(slug).orElse(null);
            if (row != null) {
                return collectionRootDto(row, directCounts());
            }
            return collectionChildDto(match.node(), List.of(), includeInactive);
        }
        Category row = categoryRepository.findById(match.path().get(0).slug()).orElse(null);
        if (row != null && !includeInactive && !row.isActive()) {
            throw ApiException.notFound("Categoria não encontrada: " + slug);
        }
        return collectionChildDto(match.node(), match.path().subList(0, match.path().size() - 1), includeInactive);
    }

    private CategoryDto collectionChildDto(CollectionCatalog.Node node, List<CollectionCatalog.Node> parents,
            boolean includeInactive) {
        List<CategoryRef> path = new ArrayList<>();
        for (CollectionCatalog.Node p : parents) {
            path.add(new CategoryRef(p.slug(), p.name()));
        }
        path.add(new CategoryRef(node.slug(), node.name()));
        String parentSlug = parents.isEmpty() ? null : parents.get(parents.size() - 1).slug();
        int level = parents.size() + 1;
        int order = parents.isEmpty() ? 0 : parents.get(parents.size() - 1).children().indexOf(node);
        // não há metadados por filho na tabela; herda a imagem/emoji do nó.
        List<CategoryDto> children = node.children().stream()
                .map(child -> collectionChildDto(child, append(parents, node), includeInactive))
                .toList();
        return new CategoryDto(
                "collection:" + node.slug(),
                node.slug(), node.name(), node.emoji(), node.image(), node.description(),
                parentSlug, Math.min(level, 3), Math.max(order, 0), true, false, true,
                collectionService.count(node.slug()),
                Instant.EPOCH, Instant.EPOCH, List.copyOf(path), children, children.isEmpty());
    }

    private static List<CollectionCatalog.Node> append(List<CollectionCatalog.Node> parents,
            CollectionCatalog.Node node) {
        List<CollectionCatalog.Node> out = new ArrayList<>(parents);
        out.add(node);
        return out;
    }

    private static Sort sortOf(String sort) {
        return switch (sort == null ? "relevance" : sort) {
            case "price-asc" -> Sort.by(Sort.Direction.ASC, "price");
            case "price-desc" -> Sort.by(Sort.Direction.DESC, "price");
            case "rating" -> Sort.by(Sort.Direction.DESC, "rating");
            case "sold" -> Sort.by(Sort.Direction.DESC, "sold");
            default -> Sort.by(Sort.Direction.DESC, "createdAt")
                    .and(Sort.by(Sort.Direction.ASC, "id"));
        };
    }

    /**
     * Cria o DTO de uma categoria real directamente (usado pelo admin após
     * criar/atualizar, sem esperar pela cache).
     */
    public CategoryDto dtoFor(Category category) {
        List<Category> all = categoryRepository.findAllByOrderByLevelAscDisplayOrderAscNameAsc();
        Map<String, List<Category>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c);
        }
        return realDto(category, all, byParent, directCounts(), new java.util.HashSet<>());
    }
}
