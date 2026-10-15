"use client";

import { CatalogState } from "@/components/catalog-state";
import { Shelf } from "@/components/shelf";
import type { CatalogList } from "@/lib/catalog";
import { useCatalog } from "@/lib/use-catalog";

export function AnimesCatalog() {
  const catalog = useCatalog<CatalogList>("/catalog/animes/popular");

  return (
    <CatalogState
      status={catalog.status}
      message={catalog.message}
      empty={catalog.status === "ok" && (catalog.data?.items.length ?? 0) === 0}
      emptyMessage="Nenhum anime encontrado com o critério atual (animação em japonês)."
    >
      <Shelf
        id="animes-popular"
        title="Animes populares"
        description="Somente séries de animação com idioma original em japonês."
        items={catalog.data?.items ?? []}
        variant="vertical"
      />
    </CatalogState>
  );
}
