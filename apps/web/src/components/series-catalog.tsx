"use client";

import { useMemo, useState } from "react";
import { CatalogState } from "@/components/catalog-state";
import { GenreFilters } from "@/components/genre-filters";
import { Shelf } from "@/components/shelf";
import type { CatalogGenre, CatalogList } from "@/lib/catalog";
import { useCatalog } from "@/lib/use-catalog";

export function SeriesCatalog() {
  const popular = useCatalog<CatalogList>("/catalog/series/popular");
  const genres = useCatalog<CatalogGenre[]>("/catalog/genres/series");
  const [genreId, setGenreId] = useState<number | null>(null);

  const items = useMemo(() => {
    const list = popular.data?.items ?? [];
    if (!genreId) {
      return list;
    }
    return list.filter((item) => item.genreIds.includes(genreId));
  }, [genreId, popular.data]);

  return (
    <CatalogState
      status={popular.status}
      message={popular.message}
      empty={popular.status === "ok" && items.length === 0}
      emptyMessage="Nenhuma série encontrada para este filtro."
    >
      <div className="content-stack">
        <GenreFilters
          genres={genres.data ?? []}
          selectedId={genreId}
          onSelect={setGenreId}
          variant="circle"
        />
        <Shelf
          id="series-popular"
          title="Séries populares"
          items={items}
          variant="vertical"
        />
      </div>
    </CatalogState>
  );
}
