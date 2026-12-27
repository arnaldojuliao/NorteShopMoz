import { describe, expect, it } from "vitest";
import { categoryHref, findCategoryInTree, flattenCategoryTree } from "./categories";
import type { Category } from "./types";

const tree: Category[] = [
  {
    slug: "roupas-femininas",
    name: "Roupas femininas",
    emoji: "",
    image: "",
    description: "",
    path: [{ slug: "roupas-femininas", name: "Roupas femininas" }],
    children: [
      {
        slug: "vestidos",
        name: "Vestidos",
        emoji: "",
        image: "",
        description: "",
        path: [
          { slug: "roupas-femininas", name: "Roupas femininas" },
          { slug: "vestidos", name: "Vestidos" },
        ],
        children: [
          {
            slug: "vestidos-longos",
            name: "Vestidos longos",
            emoji: "",
            image: "",
            description: "",
            path: [
              { slug: "roupas-femininas", name: "Roupas femininas" },
              { slug: "vestidos", name: "Vestidos" },
              { slug: "vestidos-longos", name: "Vestidos longos" },
            ],
            children: [],
          },
        ],
      },
    ],
  },
];

describe("categories helpers", () => {
  it("flatten preserva a ordem hierárquica", () => {
    expect(flattenCategoryTree(tree).map((c) => c.slug)).toEqual([
      "roupas-femininas",
      "vestidos",
      "vestidos-longos",
    ]);
  });

  it("encontra categorias em qualquer nível", () => {
    expect(findCategoryInTree(tree, "vestidos-longos")?.name).toBe("Vestidos longos");
    expect(findCategoryInTree(tree, "inexistente")).toBeUndefined();
  });

  it("constrói URL canónica com o caminho completo", () => {
    const leaf = findCategoryInTree(tree, "vestidos-longos")!;
    expect(categoryHref(leaf)).toBe("/category/roupas-femininas/vestidos/vestidos-longos");
  });
});
