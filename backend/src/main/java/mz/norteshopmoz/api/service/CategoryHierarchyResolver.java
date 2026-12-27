package mz.norteshopmoz.api.service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import mz.norteshopmoz.api.domain.Category;
import mz.norteshopmoz.api.repository.CategoryRepository;
import org.springframework.stereotype.Component;

/**
 * Resolve relações da árvore de categorias a partir da tabela plana:
 * descendentes (para filtrar produtos por qualquer nível), ascendentes/path
 * (breadcrumbs) e profundidade máxima de um subárvore (para impedir nível 4).
 */
@Component
public class CategoryHierarchyResolver {

    private final CategoryRepository categoryRepository;

    public CategoryHierarchyResolver(CategoryRepository categoryRepository) {
        this.categoryRepository = categoryRepository;
    }

    /** Todos os slugs descendentes (inclui o próprio). */
    public List<String> subtreeSlugs(String rootSlug) {
        if (rootSlug == null || rootSlug.isBlank()) {
            return List.of();
        }
        List<Category> all = categoryRepository.findAll();
        Map<String, List<String>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c.getSlug());
        }
        List<String> out = new ArrayList<>();
        collect(rootSlug, byParent, out);
        return out;
    }

    /** Slugs descendentes ativos (inclui o próprio se estiver ativo). */
    public List<String> activeSubtreeSlugs(String rootSlug) {
        if (rootSlug == null || rootSlug.isBlank()) {
            return List.of();
        }
        List<Category> all = categoryRepository.findAll();
        Category root = all.stream()
                .filter(c -> c.getSlug().equals(rootSlug))
                .findFirst()
                .orElse(null);
        if (root == null || !root.isActive()) {
            return List.of();
        }
        Map<String, List<Category>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c);
        }
        List<String> out = new ArrayList<>();
        collectActive(rootSlug, byParent, out);
        return out;
    }

    private void collect(String slug, Map<String, List<String>> byParent, List<String> out) {
        if (out.contains(slug)) {
            return; // proteção contra ciclos em dados antigos
        }
        out.add(slug);
        for (String child : byParent.getOrDefault(slug, List.of())) {
            collect(child, byParent, out);
        }
    }

    private void collectActive(String slug, Map<String, List<Category>> byParent, List<String> out) {
        if (out.contains(slug)) {
            return;
        }
        out.add(slug);
        for (Category child : byParent.getOrDefault(slug, List.of())) {
            if (child.isActive()) {
                collectActive(child.getSlug(), byParent, out);
            }
        }
    }

    /** Caminho da raiz até à categoria (inclusive), usando o mapa de todas as categorias. */
    public List<Category> ancestorsPath(String slug, List<Category> all) {
        Map<String, Category> bySlug = new LinkedHashMap<>();
        for (Category c : all) {
            bySlug.put(c.getSlug(), c);
        }
        List<Category> path = new ArrayList<>();
        Category current = bySlug.get(slug);
        int guard = 0;
        while (current != null && guard++ < 10) {
            path.add(0, current);
            current = current.getParentSlug() == null ? null : bySlug.get(current.getParentSlug());
        }
        return path;
    }

    /** Profundidade máxima abaixo de um nó (0 = sem filhos, 1 = tem filhos, 2 = netos). */
    public int maxDepthBelow(String slug) {
        List<Category> all = categoryRepository.findAll();
        Map<String, List<String>> byParent = new LinkedHashMap<>();
        for (Category c : all) {
            byParent.computeIfAbsent(c.getParentSlug(), k -> new ArrayList<>()).add(c.getSlug());
        }
        return depth(slug, byParent, 0);
    }

    private int depth(String slug, Map<String, List<String>> byParent, int guard) {
        if (guard > 5) {
            return 0;
        }
        int max = 0;
        for (String child : byParent.getOrDefault(slug, List.of())) {
            max = Math.max(max, 1 + depth(child, byParent, guard + 1));
        }
        return max;
    }

    /** true se `candidateDescendant` é descendente de `ancestorSlug`. */
    public boolean isDescendant(String candidateDescendant, String ancestorSlug) {
        return subtreeSlugs(ancestorSlug).contains(candidateDescendant);
    }
}
