package mz.norteshopmoz.api.service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Definição estática das coleções dinâmicas (não são categorias tradicionais):
 * `so-para-voce`, `novidades` e `em-promocao`.
 *
 * <p>Cada nó tem uma regra de consulta ({@link Rule}) resolvida em tempo real
 * pelo {@link CollectionService} sobre os produtos — nunca por associação
 * direta `products.category`. A árvore é exposta em `/api/categories/tree`
 * (com `collection: true`) para o frontend reutilizar a mesma navegação e
 * páginas de categoria.</p>
 */
public final class CollectionCatalog {

    private CollectionCatalog() {}

    /**
     * Regra de seleção/ordenação de produtos de uma coleção.
     *
     * @param sort          ordenação preferida (newest/sold/rating/price-asc/price-desc)
     * @param categorySlug  categoria (subárvore) a filtrar, quando aplicável
     * @param featured      apenas produtos em destaque
     * @param newOnly       produtos marcados como novos ou criados nos últimos N dias
     * @param dealAny       produtos com preço promocional válido OU dealOfDay
     * @param flashDeal     apenas dealOfDay
     * @param discountAbove percentagem mínima de desconto (exclusivo)
     * @param discountUpTo  percentagem máxima de desconto (inclusivo)
     * @param maxStock      stock máximo (últimas unidades / liquidação)
     * @param keyword       termo no nome/descrição (combos e conjuntos)
     */
    public record Rule(
            String sort,
            String categorySlug,
            boolean featured,
            boolean newOnly,
            boolean dealAny,
            boolean flashDeal,
            Double discountAbove,
            Double discountUpTo,
            Integer maxStock,
            String keyword) {}

    public record Node(
            String slug,
            String name,
            String emoji,
            String image,
            String description,
            Rule rule,
            List<Node> children) {}

    private static final String IMG = "https://images.unsplash.com/%s?auto=format&fit=crop&w=800&q=70";

    private static final String SO_IMG = IMG.formatted("photo-1607082348824-0a96f2a4b9da");
    private static final String NEWS_IMG = IMG.formatted("photo-1607083206968-13611e3d76db");
    private static final String PROMO_IMG = IMG.formatted("photo-1607082349566-187342175e2f");

    private static Rule rule(String sort) {
        return new Rule(sort, null, false, false, false, false, null, null, null, null);
    }

    private static Rule newest() {
        return rule("newest");
    }

    private static Rule newOnly(String categorySlug) {
        return new Rule("newest", categorySlug, false, true, false, false, null, null, null, null);
    }

    private static Rule deal() {
        return new Rule("sold", null, false, false, true, false, null, null, null, null);
    }

    private static Rule discounts(Double above, Double upTo) {
        return new Rule("sold", null, false, false, false, false, above, upTo, null, null);
    }

    private static Rule maxStock(int max, String sort) {
        return new Rule(sort, null, false, false, false, false, null, null, max, null);
    }

    private static Rule keyword(String keyword) {
        return new Rule("newest", null, false, false, false, false, null, null, null, keyword);
    }

    private static Node node(String slug, String name, String image, Rule rule) {
        return new Node(slug, name, "", image, "Coleção dinâmica — " + name + ".", rule, List.of());
    }

    private static Node root(String slug, String name, String emoji, String image,
                             String description, Rule rule, List<Node> children) {
        List<Node> copy = List.copyOf(children);
        return new Node(slug, name, emoji, image, description, rule, copy);
    }

    /** Árvore das 3 coleções dinâmicas, na ordem em que aparecem no menu. */
    public static final List<Node> ROOTS = List.of(
            root("so-para-voce", "Só para você", "", SO_IMG,
                    "Seleção especial de produtos para você.", rule("sold"), List.of(
                            node("recomendados-para-voce", "Recomendados para você", SO_IMG, rule("sold")),
                            node("mais-vendidos", "Mais vendidos", SO_IMG, rule("sold")),
                            node("produtos-populares", "Produtos populares", SO_IMG, rule("rating")),
                            node("tendencias-do-momento", "Tendências do momento", SO_IMG, newest()),
                            node("vistos-recentemente", "Produtos vistos recentemente", SO_IMG, newest()),
                            node("recomendacoes-personalizadas", "Recomendações personalizadas", SO_IMG, rule("sold")),
                            node("produtos-exclusivos", "Produtos exclusivos", SO_IMG,
                                    new Rule("newest", null, true, false, false, false, null, null, null, null)),
                            node("escolhas-da-semana", "Escolhas da semana", SO_IMG, newest()))),
            root("novidades", "Novidades", "", NEWS_IMG,
                    "Produtos que acabaram de chegar à loja.", newOnly(null), List.of(
                            node("recem-chegados", "Recém-chegados", NEWS_IMG, newOnly(null)),
                            node("novidades-femininas", "Novidades femininas", NEWS_IMG, newOnly("roupas-femininas")),
                            node("novidades-masculinas", "Novidades masculinas", NEWS_IMG, newOnly("roupas-masculinas")),
                            node("novidades-infantis", "Novidades infantis", NEWS_IMG, newOnly("criancas")),
                            node("novidades-em-calcados", "Novidades em calçados", NEWS_IMG, newOnly("sapatos")),
                            node("novidades-em-acessorios", "Novidades em acessórios", NEWS_IMG, newOnly("joias-e-acessorios")),
                            node("novidades-em-eletronicos", "Novidades em eletrónicos", NEWS_IMG, newOnly("eletronicos")),
                            node("novidades-para-casa", "Novidades para casa", NEWS_IMG, newOnly("casa-e-decoracao")),
                            node("novidades-em-beleza", "Novidades em beleza", NEWS_IMG, newOnly("beleza-e-saude")))),
            root("em-promocao", "Em promoção", "", PROMO_IMG,
                    "Descontos imperdíveis por tempo limitado.", deal(), List.of(
                            node("todas-as-promocoes", "Todas as promoções", PROMO_IMG, deal()),
                            node("ofertas-relampago", "Ofertas relâmpago", PROMO_IMG,
                                    new Rule("sold", null, false, false, false, true, null, null, null, null)),
                            node("descontos-ate-20", "Descontos até 20%", PROMO_IMG, discounts(0.0, 20.0)),
                            node("descontos-de-20-a-50", "Descontos de 20% a 50%", PROMO_IMG, discounts(20.0, 50.0)),
                            node("descontos-acima-de-50", "Descontos acima de 50%", PROMO_IMG, discounts(50.0, null)),
                            node("liquidacao-de-stock", "Liquidação de stock", PROMO_IMG, maxStock(5, "price-asc")),
                            node("ofertas-especiais", "Ofertas especiais", PROMO_IMG,
                                    new Rule("rating", null, true, false, true, false, null, null, null, null)),
                            node("combos-e-conjuntos", "Combos e conjuntos", PROMO_IMG, keyword("conjunto")),
                            node("ultimas-unidades", "Últimas unidades", PROMO_IMG, maxStock(5, "newest"))))
    );

    /** Nó + caminho desde a raiz (inclusive) para breadcrumbs. */
    public record Match(Node node, List<Node> path) {}

    private static final Map<String, Match> INDEX = buildIndex();

    private static Map<String, Match> buildIndex() {
        Map<String, Match> map = new LinkedHashMap<>();
        for (Node rootNode : ROOTS) {
            map.put(rootNode.slug(), new Match(rootNode, List.of(rootNode)));
            for (Node child : rootNode.children()) {
                map.put(child.slug(), new Match(child, List.of(rootNode, child)));
            }
        }
        return Map.copyOf(map);
    }

    public static Optional<Match> find(String slug) {
        return Optional.ofNullable(INDEX.get(slug));
    }

    public static boolean contains(String slug) {
        return INDEX.containsKey(slug);
    }

    /** Todos os nós (raízes + filhos) para contagens/cache. */
    public static List<Match> all() {
        return new ArrayList<>(INDEX.values());
    }
}
