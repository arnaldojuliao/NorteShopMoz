package mz.norteshopmoz.api.service;

import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import mz.norteshopmoz.api.domain.Product;
import mz.norteshopmoz.api.repository.ProductRepository;
import mz.norteshopmoz.api.web.dto.CategoryDtos.CategoryProductsPage;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Resolve os produtos das coleções dinâmicas (`Só para você`, `Novidades`,
 * `Em promoção`) por regras — nunca por `products.category`.
 */
@Service
@Transactional(readOnly = true)
public class CollectionService {

    private static final int DEFAULT_PAGE_SIZE = 24;
    private static final int MAX_PAGE_SIZE = 100;

    private final ProductRepository productRepository;
    private final CategoryHierarchyResolver hierarchyResolver;
    private final int newDays;

    public CollectionService(ProductRepository productRepository,
            CategoryHierarchyResolver hierarchyResolver,
            @Value("${app.catalog.new-days:30}") int newDays) {
        this.productRepository = productRepository;
        this.hierarchyResolver = hierarchyResolver;
        this.newDays = Math.max(1, newDays);
    }

    public boolean isCollection(String slug) {
        return CollectionCatalog.contains(slug);
    }

    /** Produtos paginados de uma coleção (raiz ou subcoleção). */
    public CategoryProductsPage products(String slug, int page, int size, String sortOverride,
            BigDecimal minPrice, BigDecimal maxPrice, String brand) {
        CollectionCatalog.Match match = CollectionCatalog.find(slug)
                .orElseThrow(() -> mz.norteshopmoz.api.exception.ApiException
                        .notFound("Coleção não encontrada: " + slug));
        Specification<Product> spec = specification(match.node().rule(), minPrice, maxPrice, brand);
        int safePage = Math.max(0, page);
        int safeSize = size <= 0 ? DEFAULT_PAGE_SIZE : Math.min(size, MAX_PAGE_SIZE);
        String sortKey = sortOverride != null && !sortOverride.isBlank()
                ? sortOverride : match.node().rule().sort();
        Pageable pageable = PageRequest.of(safePage, safeSize, sortOf(sortKey));
        Page<Product> result = productRepository.findAll(spec, pageable);
        return new CategoryProductsPage(result.getContent(), result.getNumber(), result.getSize(),
                result.getTotalElements(), result.getTotalPages(), result.hasNext());
    }

    /** Contagem de produtos de uma coleção (para o produtoCount da árvore). */
    public long count(String slug) {
        return CollectionCatalog.find(slug)
                .map(m -> productRepository.count(specification(m.node().rule(), null, null, null)))
                .orElse(0L);
    }

    private Specification<Product> specification(CollectionCatalog.Rule rule,
            BigDecimal minPrice, BigDecimal maxPrice, String brand) {
        List<String> categorySlugs = rule.categorySlug() == null || rule.categorySlug().isBlank()
                ? null : hierarchyResolver.activeSubtreeSlugs(rule.categorySlug());
        Specification<Product> base = (root, cq, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (categorySlugs != null && !categorySlugs.isEmpty()) {
                predicates.add(root.get("category").in(categorySlugs));
            }
            if (rule.featured()) {
                predicates.add(cb.isTrue(root.get("featured")));
            }
            if (rule.flashDeal()) {
                predicates.add(cb.isTrue(root.get("dealOfDay")));
            }
            if (rule.newOnly()) {
                Instant cutoff = Instant.now().minus(Duration.ofDays(newDays));
                predicates.add(cb.or(
                        cb.isTrue(root.get("isNew")),
                        cb.greaterThanOrEqualTo(root.get("createdAt"), cutoff)));
            }
            if (rule.dealAny()) {
                predicates.add(dealPredicate(root, cb));
            }
            if (rule.discountAbove() != null || rule.discountUpTo() != null) {
                Expression<Number> pct = discountPercent(root, cb);
                if (pct != null) {
                    predicates.add(cb.isNotNull(root.get("oldPrice")));
                    predicates.add(cb.greaterThan(root.<BigDecimal>get("oldPrice"),
                            root.<BigDecimal>get("price")));
                    if (rule.discountAbove() != null) {
                        predicates.add(cb.gt(pct, rule.discountAbove()));
                    }
                    if (rule.discountUpTo() != null) {
                        predicates.add(cb.le(pct, rule.discountUpTo()));
                    }
                } else {
                    predicates.add(cb.disjunction());
                }
            }
            if (rule.maxStock() != null) {
                predicates.add(cb.lessThanOrEqualTo(root.get("stock"), rule.maxStock()));
                predicates.add(cb.greaterThan(root.get("stock"), 0));
            }
            if (rule.keyword() != null && !rule.keyword().isBlank()) {
                String like = "%" + rule.keyword().trim().toLowerCase(Locale.ROOT) + "%";
                String likeConjunto = "%conjunto%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("name")), like),
                        cb.like(cb.lower(root.get("name")), likeConjunto),
                        cb.like(cb.lower(root.get("shortDescription")), like)));
            }
            if (minPrice != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("price"), minPrice));
            }
            if (maxPrice != null) {
                predicates.add(cb.lessThanOrEqualTo(root.get("price"), maxPrice));
            }
            if (brand != null && !brand.isBlank()) {
                predicates.add(cb.equal(cb.lower(root.get("brand")), brand.trim().toLowerCase(Locale.ROOT)));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        return base;
    }

    private static Predicate dealPredicate(jakarta.persistence.criteria.Root<Product> root,
            jakarta.persistence.criteria.CriteriaBuilder cb) {
        Expression<BigDecimal> oldPrice = root.get("oldPrice");
        Expression<BigDecimal> price = root.get("price");
        return cb.or(
                cb.isTrue(root.get("dealOfDay")),
                cb.and(cb.isNotNull(oldPrice), cb.greaterThan(oldPrice, price)));
    }

    /** Percentagem de desconto: (oldPrice - price) / oldPrice * 100. */
    private static Expression<Number> discountPercent(jakarta.persistence.criteria.Root<Product> root,
            jakarta.persistence.criteria.CriteriaBuilder cb) {
        Expression<BigDecimal> oldPrice = root.get("oldPrice");
        Expression<BigDecimal> price = root.get("price");
        Expression<BigDecimal> diff = cb.diff(oldPrice, price);
        // oldPrice pode ser 0 num dado antigo: protege a divisão.
        Expression<BigDecimal> safeOld = cb.<BigDecimal>selectCase()
                .when(cb.greaterThan(oldPrice, BigDecimal.ZERO), oldPrice)
                .otherwise(BigDecimal.ONE);
        Expression<Number> ratio = cb.quot(diff, safeOld);
        return cb.prod(ratio, 100);
    }

    static Sort sortOf(String sort) {
        return switch (sort == null ? "newest" : sort) {
            case "price-asc" -> Sort.by(Sort.Direction.ASC, "price");
            case "price-desc" -> Sort.by(Sort.Direction.DESC, "price");
            case "rating" -> Sort.by(Sort.Direction.DESC, "rating");
            case "sold" -> Sort.by(Sort.Direction.DESC, "sold");
            case "newest", "relevance" -> Sort.by(Sort.Direction.DESC, "createdAt")
                    .and(Sort.by(Sort.Direction.ASC, "id"));
            default -> Sort.by(Sort.Direction.DESC, "createdAt")
                    .and(Sort.by(Sort.Direction.ASC, "id"));
        };
    }
}
