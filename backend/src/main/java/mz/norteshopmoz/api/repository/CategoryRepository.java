package mz.norteshopmoz.api.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import mz.norteshopmoz.api.domain.Category;
import org.springframework.data.jpa.repository.JpaRepository;

/** Repositório de categorias — consultas hierárquicas e por slug/UUID. */
public interface CategoryRepository extends JpaRepository<Category, String> {

    Optional<Category> findByPublicId(UUID publicId);

    Optional<Category> findBySlugIgnoreCase(String slug);

    List<Category> findAllByOrderByLevelAscDisplayOrderAscNameAsc();

    List<Category> findByActiveTrueOrderByLevelAscDisplayOrderAscNameAsc();

    List<Category> findByParentSlugOrderByDisplayOrderAscNameAsc(String parentSlug);

    List<Category> findByParentSlugAndActiveTrueOrderByDisplayOrderAscNameAsc(String parentSlug);

    List<Category> findByParentSlugIsNullOrderByDisplayOrderAscNameAsc();

    List<Category> findByParentSlugIsNullAndActiveTrueOrderByDisplayOrderAscNameAsc();

    List<Category> findByParentSlugIsNullAndCollectionFalseOrderByDisplayOrderAscNameAsc();

    boolean existsByParentSlug(String parentSlug);

    boolean existsByParentSlugAndActiveTrue(String parentSlug);

    List<Category> findByNameContainingIgnoreCaseAndActiveTrueOrderByLevelAscDisplayOrderAscNameAsc(String name);
}
