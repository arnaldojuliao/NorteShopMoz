package mz.norteshopmoz.api.service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import mz.norteshopmoz.api.domain.Category;
import mz.norteshopmoz.api.domain.Product;
import mz.norteshopmoz.api.domain.ProductSpec;
import mz.norteshopmoz.api.domain.ProductVariant;
import mz.norteshopmoz.api.domain.Review;
import mz.norteshopmoz.api.domain.VariantOption;
import mz.norteshopmoz.api.exception.ApiException;
import mz.norteshopmoz.api.repository.CategoryRepository;
import mz.norteshopmoz.api.repository.OrderRepository;
import mz.norteshopmoz.api.repository.ProductRepository;
import mz.norteshopmoz.api.repository.ReviewRepository;
import mz.norteshopmoz.api.web.dto.ProductRequest;
import mz.norteshopmoz.api.web.dto.ReviewRequest;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.cache.annotation.Caching;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Catálogo (leitura pesada e estável) — resultados em cache no Redis
 * com TTL de 15 minutos.
 */
@Service
@Transactional(readOnly = true)
public class CatalogService {

    /** Teto do parâmetro `?limit=` — evita pedidos de catálogo inteiro em memória. */
    private static final int MAX_LIMIT = 200;

    /** Paginação da moderação de avaliações (espelha OrderService). */
    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int MAX_PAGE_SIZE = 100;

    private final ProductRepository productRepository;
    private final CategoryRepository categoryRepository;
    private final ReviewRepository reviewRepository;
    private final OrderRepository orderRepository;
    private final CategoryHierarchyResolver categoryHierarchy;

    public CatalogService(
            ProductRepository productRepository,
            CategoryRepository categoryRepository,
            ReviewRepository reviewRepository,
            OrderRepository orderRepository,
            CategoryHierarchyResolver categoryHierarchy) {
        this.productRepository = productRepository;
        this.categoryRepository = categoryRepository;
        this.reviewRepository = reviewRepository;
        this.orderRepository = orderRepository;
        this.categoryHierarchy = categoryHierarchy;
    }

    /**
     * Cria um produto (apenas admin) — gera id/slug únicos e aplica defaults
     * para os campos que o formulário não pede. Invalida o cache do catálogo.
     */
    @Transactional
    @CacheEvict(cacheNames = {"products", "product", "categories"}, allEntries = true)
    public Product createProduct(ProductRequest req) {
        validateAssignableCategory(req.category());
        String slug = uniqueSlug(slugify(req.name()), null);

        List<String> images = req.images() == null || req.images().isEmpty()
                ? List.of()
                : req.images().stream().filter(s -> s != null && !s.isBlank()).toList();
        List<String> description = req.description() == null || req.description().isEmpty()
                ? List.of(req.shortDescription())
                : req.description();
        List<String> badges = req.badges() == null ? List.of() : req.badges();
        List<String> tags = req.tags() == null ? List.of() : req.tags();
        List<Integer> deliveryDays = req.deliveryDays() == null || req.deliveryDays().size() != 2
                ? List.of(3, 7)
                : req.deliveryDays();

        Product product = Product.builder()
                .id("p-" + UUID.randomUUID().toString().substring(0, 8))
                .createdAt(Instant.now())
                .slug(slug)
                .name(req.name().trim())
                .brand(req.brand() == null || req.brand().isBlank() ? null : req.brand().trim())
                .category(req.category())
                .price(req.price())
                .oldPrice(req.oldPrice())
                .rating(0)
                .ratingCount(0)
                .sold(0)
                .stock(req.stock())
                .images(images)
                .shortDescription(req.shortDescription().trim())
                .description(description)
                .specs(req.specs() == null ? new ArrayList<>()
                        : req.specs().stream()
                                .map(s -> new ProductSpec(s.label(), s.value()))
                                .toList())
                .badges(badges)
                .featured(Boolean.TRUE.equals(req.featured()))
                .bestseller(Boolean.TRUE.equals(req.bestseller()))
                .isNew(Boolean.TRUE.equals(req.isNew()))
                .dealOfDay(Boolean.TRUE.equals(req.dealOfDay()))
                .variants(req.variants() == null ? new ArrayList<>()
                        : req.variants().stream()
                                .map(v -> new ProductVariant(v.type(),
                                        v.options() == null ? new ArrayList<>()
                                                : v.options().stream()
                                                        .map(o -> new VariantOption(o.name(), o.hex()))
                                                        .toList()))
                                .toList())
                .deliveryDays(deliveryDays)
                .freeShipping(Boolean.TRUE.equals(req.freeShipping()))
                .tags(tags)
                .build();

        return productRepository.save(product);
    }

    /** Slug amigável a partir do nome (minúsculas, sem acentos, hífens). */
    private static String slugify(String name) {
        String normalized = java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFD)
                .replaceAll("[\\p{InCombiningDiacriticalMarks}]", "")
                .toLowerCase(Locale.ROOT);
        String slug = normalized.replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        return slug.isBlank() ? "produto" : slug;
    }

    /**
     * Slug único: acrescenta um sufixo curto se já existir. `excludeId`
     * ignora o próprio produto (usado ao renomear sem colidir consigo).
     */
    private String uniqueSlug(String base, String excludeId) {
        String candidate = base;
        int i = 2;
        while (productRepository.findBySlug(candidate)
                .map(p -> !p.getId().equals(excludeId))
                .orElse(false)) {
            candidate = base + "-" + i++;
        }
        return candidate;
    }

    /**
     * Atualiza um produto existente (apenas admin). Se o nome mudar, o slug é
     * regenerado (mantendo unicidade); os restantes campos são substituídos na
     * íntegra pelo payload. Invalida o cache do catálogo.
     */
    @Transactional
    @CacheEvict(cacheNames = {"products", "product", "categories"}, allEntries = true)
    public Product updateProduct(String id, ProductRequest req) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Produto não encontrado"));
        validateAssignableCategory(req.category());

        List<String> images = req.images() == null ? List.of()
                : req.images().stream().filter(s -> s != null && !s.isBlank()).toList();
        List<String> description = req.description() == null || req.description().isEmpty()
                ? List.of(req.shortDescription())
                : req.description();

        String newName = req.name().trim();
        boolean nameChanged = !newName.equals(product.getName());
        product.setName(newName);
        // Slug só muda se o nome mudar (URLs estáveis para produtos já partilhados).
        if (nameChanged) {
            product.setSlug(uniqueSlug(slugify(newName), id));
        }
        product.setBrand(req.brand() == null || req.brand().isBlank() ? null : req.brand().trim());
        product.setCategory(req.category());
        product.setPrice(req.price());
        product.setOldPrice(req.oldPrice());
        product.setStock(req.stock());
        product.setImages(images);
        product.setShortDescription(req.shortDescription().trim());
        product.setDescription(description);
        product.setSpecs(req.specs() == null ? new ArrayList<>()
                : req.specs().stream()
                        .map(s -> new ProductSpec(s.label(), s.value()))
                        .toList());
        product.setBadges(req.badges() == null ? List.of() : req.badges());
        product.setFeatured(Boolean.TRUE.equals(req.featured()));
        product.setBestseller(Boolean.TRUE.equals(req.bestseller()));
        product.setNew(Boolean.TRUE.equals(req.isNew()));
        product.setDealOfDay(Boolean.TRUE.equals(req.dealOfDay()));
        product.setVariants(req.variants() == null ? new ArrayList<>()
                : req.variants().stream()
                        .map(v -> new ProductVariant(v.type(),
                                v.options() == null ? new ArrayList<>()
                                        : v.options().stream()
                                                .map(o -> new VariantOption(o.name(), o.hex()))
                                                .toList()))
                        .toList());
        product.setDeliveryDays(req.deliveryDays() == null || req.deliveryDays().size() != 2
                ? List.of(3, 7)
                : req.deliveryDays());
        product.setFreeShipping(Boolean.TRUE.equals(req.freeShipping()));
        product.setTags(req.tags() == null ? List.of() : req.tags());

        return productRepository.save(product);
    }

    /** Remove um produto (apenas admin). Avaliações do produto são apagadas em cascata lógica. */
    @Transactional
    @CacheEvict(cacheNames = {"products", "product", "categories", "reviews"}, allEntries = true)
    public void deleteProduct(String id) {
        if (!productRepository.existsById(id)) {
            throw ApiException.notFound("Produto não encontrado");
        }
        productRepository.deleteById(id);
    }

    /**
     * Lista o catálogo com filtros/ordenação.
     *
     * <p>Com {@code limit}, o corte é feito na própria query ({@link PageRequest}) —
     * antes trazia o catálogo inteiro para memória e só depois aplicava
     * {@code subList}, pelo que {@code ?limit=N} não reduzia nada e um N arbitrário
     * carregava a tabela toda. Sem {@code limit}, devolve o catálogo completo
     * (usado pelo SSG, sitemap e contagens do frontend).
     */
    @Cacheable(cacheNames = "products", key = "#query")
    public List<Product> getProducts(ProductQuery query) {
        List<String> categorySlugs = resolveCategoryFilter(query.category());
        Specification<Product> spec = ProductSpecifications.from(query, categorySlugs);
        Sort sort = toSort(query.sort());
        Integer limit = query.limit();
        if (limit != null && limit > 0) {
            int size = Math.min(limit, MAX_LIMIT);
            return productRepository.findAll(spec, PageRequest.of(0, size, sort)).getContent();
        }
        return productRepository.findAll(spec, sort);
    }

    /** Nº total de correspondências (para o meta.total do contrato, mesmo com limit). */
    public long countProducts(ProductQuery query) {
        return productRepository.count(ProductSpecifications.from(query, resolveCategoryFilter(query.category())));
    }

    /** Resolve o filtro de categoria para a subárvore ativa (qualquer nível). */
    private List<String> resolveCategoryFilter(String category) {
        if (category == null || category.isBlank()) {
            return null;
        }
        return categoryHierarchy.activeSubtreeSlugs(category);
    }

    /**
     * Garante que o produto só é associado a uma categoria real, ativa e que
     * não é uma coleção dinâmica; os antepassados também têm de estar ativos.
     */
    private void validateAssignableCategory(String slug) {
        if (slug == null || slug.isBlank()) {
            throw ApiException.badRequest("Categoria é obrigatória");
        }
        Category category = categoryRepository.findById(slug)
                .orElseThrow(() -> ApiException.badRequest("Categoria inválida: " + slug));
        if (category.isCollection()) {
            throw ApiException.badRequest("A categoria " + slug + " é uma coleção dinâmica e não pode ter produtos associados diretamente");
        }
        if (!category.isActive()) {
            throw ApiException.badRequest("Categoria inativa: " + slug);
        }
        String parent = category.getParentSlug();
        int guard = 0;
        while (parent != null && guard++ < 5) {
            Category p = categoryRepository.findById(parent).orElse(null);
            if (p == null || !p.isActive()) {
                throw ApiException.badRequest("Categoria superior inativa ou inexistente: " + parent);
            }
            parent = p.getParentSlug();
        }
    }

    @Cacheable(cacheNames = "product", key = "#slug")
    public Product getProduct(String slug) {
        return productRepository.findBySlug(slug)
                .orElseThrow(() -> ApiException.notFound("Produto não encontrado"));
    }

    /**
     * Categorias com contagem de produtos — uma única query GROUP BY
     * (evita N+1) e o resultado completo fica em cache.
     */
    @Cacheable(cacheNames = "categories", key = "'all'")
    public List<CategorySummary> getCategorySummaries() {
        List<Category> categories = categoryRepository.findAll(Sort.by(Sort.Direction.ASC, "slug"));
        Map<String, Long> counts = productRepository.countProductsGroupedByCategory().stream()
                .collect(Collectors.toMap(row -> (String) row[0], row -> (Long) row[1]));
        return categories.stream()
                .map(c -> new CategorySummary(
                        c.getSlug(),
                        c.getName(),
                        c.getEmoji(),
                        c.getImage(),
                        c.getDescription(),
                        counts.getOrDefault(c.getSlug(), 0L)))
                .toList();
    }

    @Cacheable(cacheNames = "reviews", key = "#productId")
    public List<Review> getReviews(String productId) {
        return reviewRepository.findByProductIdOrderByDateDesc(productId);
    }

    /**
     * Regista uma avaliação (cliente autenticado). O selo "Compra verificada" é
     * atribuído se o utilizador já comprou este produto. Invalida o cache de
     * reviews e do produto (rating atualizado).
     */
    @Transactional
    @Caching(evict = {
            @CacheEvict(cacheNames = "reviews", key = "#productId"),
            @CacheEvict(cacheNames = "product", key = "#slug")
    })
    public Review addReview(String slug, String productId, String userId, String author, ReviewRequest req) {
        Product product = productRepository.findById(productId)
                .orElseThrow(() -> ApiException.notFound("Produto não encontrado"));
        boolean verified = userId != null && orderRepository.hasOrderedProduct(userId, productId);

        Review review = Review.builder()
                .product(product)
                .author(author == null || author.isBlank() ? "Cliente" : author)
                .rating(req.rating())
                .date(Instant.now())
                .title(req.title())
                .comment(req.comment().trim())
                .verified(verified)
                .build();
        Review saved = reviewRepository.save(review);

        // Atualiza a média do produto (ratingCount + 1).
        int count = product.getRatingCount() + 1;
        double avg = (product.getRating() * product.getRatingCount() + req.rating()) / (double) count;
        product.setRatingCount(count);
        product.setRating(Math.round(avg * 10.0) / 10.0);
        productRepository.save(product);

        return saved;
    }

    /**
     * Avaliação para a moderação no painel admin — acrescenta o produto
     * (id/nome/slug) à review pública, para a lista ser legível sem N+1.
     */
    public record AdminReviewView(
            Long id,
            String productId,
            String productName,
            String productSlug,
            String author,
            int rating,
            Instant date,
            String title,
            String comment,
            boolean verified) {}

    /**
     * Lista TODAS as avaliações da loja (paginado no SQL) — apenas admin.
     *
     * <p>O nome/slug do produto é resolvido numa única query ({@code findAllById})
     * em vez de deixar o acesso lazy disparar uma consulta por avaliação.</p>
     */
    @Transactional(readOnly = true)
    public Map<String, Object> listAllReviews(int page, int size) {
        int safeSize = size <= 0 ? DEFAULT_PAGE_SIZE : Math.min(size, MAX_PAGE_SIZE);
        // Desempate por id (como na lista de pedidos): datas iguais não trocam
        // de posição entre páginas.
        Pageable pageable = PageRequest.of(
                Math.max(page, 0),
                safeSize,
                Sort.by(Sort.Order.desc("date"), Sort.Order.desc("id")));

        Page<Review> result = reviewRepository.findAll(pageable);

        List<String> productIds = result.getContent().stream()
                .map(r -> r.getProduct().getId())
                .distinct()
                .toList();
        Map<String, Product> products = productRepository.findAllById(productIds).stream()
                .collect(Collectors.toMap(Product::getId, p -> p));

        List<AdminReviewView> items = result.getContent().stream().map(r -> {
            Product p = products.get(r.getProduct().getId());
            return new AdminReviewView(
                    r.getId(),
                    r.getProduct().getId(),
                    p == null ? null : p.getName(),
                    p == null ? null : p.getSlug(),
                    r.getAuthor(),
                    r.getRating(),
                    r.getDate(),
                    r.getTitle(),
                    r.getComment(),
                    r.isVerified());
        }).toList();

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("page", result.getNumber());
        out.put("size", result.getSize());
        out.put("totalItems", result.getTotalElements());
        out.put("totalPages", result.getTotalPages());
        return out;
    }

    /**
     * Remove uma avaliação (apenas admin) e recalcula a média do produto.
     *
     * <p>O rating é desfeito com o valor original da avaliação — sem isto, a
     * média do produto ficava a incluir uma nota que já não existe.</p>
     */
    @Transactional
    @Caching(evict = {
            @CacheEvict(cacheNames = "reviews", allEntries = true),
            @CacheEvict(cacheNames = "product", allEntries = true)
    })
    public void deleteReview(Long id) {
        Review review = reviewRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Avaliação não encontrada"));

        Product product = review.getProduct();
        int newCount = Math.max(0, product.getRatingCount() - 1);
        double newAvg = newCount == 0
                ? 0.0
                : Math.max(0, (product.getRating() * product.getRatingCount() - review.getRating()) / newCount);
        product.setRatingCount(newCount);
        product.setRating(Math.round(newAvg * 10.0) / 10.0);
        productRepository.save(product);

        reviewRepository.delete(review);
    }

    /** Contrato de categoria do frontend + productCount. */
    public record CategorySummary(
            String slug,
            String name,
            String emoji,
            String image,
            String description,
            long productCount) {}

    /**
     * Ordenação pedida pelo frontend. Por omissão ("relevância") o catálogo é
     * apresentado do mais recente para o mais antigo — o último produto
     * publicado fica em cima e os antigos em baixo. O `id` é apenas o critério
     * de desempate (carimbos iguais ao milissegundo), não a ordem principal.
     */
    private Sort toSort(String sort) {
        return switch (sort == null ? "relevance" : sort) {
            case "price-asc" -> Sort.by(Sort.Direction.ASC, "price");
            case "price-desc" -> Sort.by(Sort.Direction.DESC, "price");
            case "rating" -> Sort.by(Sort.Direction.DESC, "rating");
            case "sold" -> Sort.by(Sort.Direction.DESC, "sold");
            default -> Sort.by(Sort.Direction.DESC, "createdAt")
                    .and(Sort.by(Sort.Direction.ASC, "id"));
        };
    }
}
