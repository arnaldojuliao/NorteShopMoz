package mz.norteshopmoz.api.web.dto;

import jakarta.validation.constraints.Size;

/**
 * Payload de criação/edição de categoria (admin).
 *
 * <p>O slug é opcional na criação (gerado do nome); na edição é ignorado (a
 * chave natural é imutável para não deixar produtos órfãos). `parentSlug`
 * define a hierarquia (nível calculado pelo servidor, máximo 3).</p>
 */
public record CategoryRequest(
        @Size(max = 60, message = "Slug demasiado longo") String slug,
        @Size(max = 80, message = "Nome demasiado longo") String name,
        @Size(max = 8, message = "Emoji demasiado longo") String emoji,
        @Size(max = 8, message = "Ícone demasiado longo") String icon,
        @Size(max = 500, message = "URL de imagem demasiado longo") String image,
        @Size(max = 300, message = "Descrição demasiado longa") String description,
        @Size(max = 60, message = "Categoria superior inválida") String parentSlug,
        Integer displayOrder,
        Boolean active,
        Boolean featured) {}
