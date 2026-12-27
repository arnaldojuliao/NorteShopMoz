package mz.norteshopmoz.api.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * Categoria de produtos com suporte a hierarquia de 3 níveis
 * ({@code level} 1 = raiz, 2 = subcategoria, 3 = categoria específica).
 *
 * <p>O {@code slug} continua a ser a chave natural (chave primária) porque
 * {@code products.category} o referencia e o frontend usa-o nos URLs; o
 * {@code publicId} (UUID) é o identificador público estável exigido pela API
 * (`GET /api/categories/{id}`) e aceita-se qualquer um dos dois na resolução.
 * A auto-referência é feita por {@code parentSlug} (FK em V17).</p>
 */
@Entity
@Table(name = "categories")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Category {

    @Id
    @Column(length = 60)
    private String slug;

    /** Identificador público UUID (coluna `public_id`, única). */
    @Column(name = "public_id", nullable = false, unique = true, updatable = false)
    private UUID publicId;

    @Column(nullable = false, length = 80)
    private String name;

    @Column(length = 8)
    private String emoji;

    @Column(length = 500)
    private String image;

    @Column(length = 300)
    private String description;

    /** Slug da categoria superior (null nas raízes). */
    @Column(name = "parent_slug", length = 60)
    private String parentSlug;

    /** 1 = raiz, 2 = subcategoria, 3 = categoria específica. */
    @Column(nullable = false)
    @Builder.Default
    private int level = 1;

    @Column(name = "display_order", nullable = false)
    @Builder.Default
    private int displayOrder = 0;

    @Column(nullable = false)
    @Builder.Default
    private boolean active = true;

    @Column(nullable = false)
    @Builder.Default
    private boolean featured = false;

    /** Coleção dinâmica (Só para você / Novidades / Em promoção) — não é categoria tradicional. */
    @Column(nullable = false)
    @Builder.Default
    private boolean collection = false;

    @Column(name = "created_at", nullable = false, updatable = false)
    @Builder.Default
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at", nullable = false)
    @Builder.Default
    private Instant updatedAt = Instant.now();

    @PrePersist
    void prePersist() {
        if (publicId == null) {
            publicId = UUID.randomUUID();
        }
        Instant now = Instant.now();
        if (createdAt == null) {
            createdAt = now;
        }
        if (updatedAt == null) {
            updatedAt = now;
        }
        if (level < 1) {
            level = 1;
        }
    }

    @PreUpdate
    void preUpdate() {
        updatedAt = Instant.now();
    }
}
