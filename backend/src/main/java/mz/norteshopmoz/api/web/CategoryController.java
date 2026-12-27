package mz.norteshopmoz.api.web;

import java.math.BigDecimal;
import mz.norteshopmoz.api.service.CategoryService;
import mz.norteshopmoz.api.web.dto.ApiResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * API pública de categorias (sistema hierárquico de 3 níveis + coleções
 * dinâmicas). Todos os endpoints são só de leitura e devolvem DTOs (nunca
 * entidades JPA).
 */
@RestController
@RequestMapping("/api/categories")
public class CategoryController {

    private final CategoryService categoryService;

    public CategoryController(CategoryService categoryService) {
        this.categoryService = categoryService;
    }

    /** Raízes ativas (contrato retrocompatível de GET /api/categories). */
    @GetMapping
    public ResponseEntity<?> listRoots() {
        return ResponseEntity.ok(ApiResponse.data(categoryService.listActiveRoots()));
    }

    /** Árvore completa: categorias principais → subcategorias → 3.º nível. */
    @GetMapping("/tree")
    public ResponseEntity<?> tree() {
        return ResponseEntity.ok(ApiResponse.data(categoryService.getTree()));
    }

    /** Categoria por slug (inclui nós de coleções dinâmicas). */
    @GetMapping("/slug/{slug}")
    public ResponseEntity<?> bySlug(@PathVariable String slug) {
        return ResponseEntity.ok(ApiResponse.data(categoryService.getBySlug(slug)));
    }

    /** Subcategorias/filhos diretos. */
    @GetMapping("/{idOrSlug}/children")
    public ResponseEntity<?> children(@PathVariable String idOrSlug) {
        return ResponseEntity.ok(ApiResponse.data(categoryService.getChildren(idOrSlug, false)));
    }

    /** Produtos da categoria (subárvore) ou coleção, paginados e filtráveis. */
    @GetMapping("/{idOrSlug}/products")
    public ResponseEntity<?> products(
            @PathVariable String idOrSlug,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "24") int size,
            @RequestParam(name = "sort", required = false) String sort,
            @RequestParam(name = "minPrice", required = false) BigDecimal minPrice,
            @RequestParam(name = "maxPrice", required = false) BigDecimal maxPrice,
            @RequestParam(name = "brand", required = false) String brand,
            @RequestParam(name = "q", required = false) String q) {
        return ResponseEntity.ok(ApiResponse.data(
                categoryService.getCategoryProducts(idOrSlug, page, size, sort,
                        minPrice, maxPrice, brand, q)));
    }

    /** Categoria por UUID público ou slug. */
    @GetMapping("/{idOrSlug}")
    public ResponseEntity<?> byIdOrSlug(@PathVariable String idOrSlug) {
        return ResponseEntity.ok(ApiResponse.data(categoryService.getByIdOrSlug(idOrSlug, false)));
    }

    /** Pesquisa de categorias por nome (sugestões). */
    @GetMapping("/search")
    public ResponseEntity<?> search(@RequestParam(name = "q", required = false) String q) {
        return ResponseEntity.ok(ApiResponse.data(categoryService.search(q)));
    }
}
