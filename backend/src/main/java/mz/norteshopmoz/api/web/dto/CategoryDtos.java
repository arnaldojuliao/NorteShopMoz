package mz.norteshopmoz.api.web.dto;

import java.time.Instant;
import java.util.List;
import mz.norteshopmoz.api.domain.Product;

/** DTOs públicos/administrativos do sistema de categorias. */
public final class CategoryDtos {

    private CategoryDtos() {}

    /** Referência curta para breadcrumbs (slug + nome). */
    public record CategoryRef(String slug, String name) {}

    /**
     * Categoria completa: campos de contrato do frontend + hierarquia/estado.
     * `id` é o UUID público; `slug` continua a ser o identificador amigável
     * usado nos URLs e em `products.category`.
     */
    public record CategoryDto(
            String id,
            String slug,
            String name,
            String emoji,
            String image,
            String description,
            String parentSlug,
            int level,
            int displayOrder,
            boolean active,
            boolean featured,
            boolean collection,
            long productCount,
            Instant createdAt,
            Instant updatedAt,
            List<CategoryRef> path,
            List<CategoryDto> children,
            boolean leaf) {}

    /** Página de produtos de uma categoria/coleção. */
    public record CategoryProductsPage(
            List<Product> items,
            int page,
            int size,
            long totalItems,
            int totalPages,
            boolean hasNext) {}

    /** PATCH /api/admin/categories/{id}/status */
    public record CategoryStatusRequest(Boolean active) {}

    /** PATCH /api/admin/categories/reorder */
    public record CategoryReorderRequest(List<ReorderItem> items) {
        public record ReorderItem(String slug, Integer displayOrder) {}
    }
}
