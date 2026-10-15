"use client";

import { useMemo, useState } from "react";
import { CatalogState } from "@/components/catalog-state";
import { GenreFilters } from "@/components/genre-filters";
import { Shelf } from "@/components/shelf";
import type { CatalogGenre, CatalogList } from "@/lib/catalog";
import { useCatalog } from "@/lib/use-catalog";

export function MoviesCatalog() {
  const popular = useCatalog<CatalogList>("/catalog/movies/popular");
  const releases = useCatalog<CatalogList>("/catalog/movies/now-playing");
  const genres = useCatalog<CatalogGenre[]>("/catalog/genres/movies");
  const [genreId, setGenreId] = useState<number | null>(null);

  const filteredPopular = useMemo(() => {
    const items = popular.data?.items ?? [];
    if (!genreId) {
      return items;
    }
    return items.filter((item) => item.genreIds.includes(genreId));
  }, [genreId, popular.data]);

  const status =
    popular.status === "error" || releases.status === "error"
      ? "error"
      : popular.status === "loading" || releases.status === "loading"
        ? "loading"
        : "ok";
  const message = popular.message ?? releases.message;
  const empty =
    status === "ok" &&
    filteredPopular.length === 0 &&
    (releases.data?.items.length ?? 0) === 0;

  return (
    <CatalogState
      status={status}
      message={message}
      empty={empty}
      emptyMessage="Nenhum filme encontrado para este filtro."
    >
      <div className="content-stack">
        <GenreFilters
          genres={genres.data ?? []}
          selectedId={genreId}
          onSelect={setGenreId}
        />
        <Shelf
          id="movies-popular"
          title="Filmes populares"
          items={filteredPopular}
          variant="vertical"
        />
        <Shelf
          id="movies-now-playing"
          title="Em cartaz"
          items={releases.data?.items ?? []}
          variant="horizontal"
        />
      </div>
    </CatalogState>
  );
}
