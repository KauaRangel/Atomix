"use client";

import { useSearchParams } from "next/navigation";
import { CatalogState } from "@/components/catalog-state";
import { Shelf } from "@/components/shelf";
import type { CatalogList } from "@/lib/catalog";
import { useCatalog } from "@/lib/use-catalog";

export function SearchPanel() {
  const searchParams = useSearchParams();
  const query = searchParams.get("q")?.trim() ?? "";
  const moviesPath = query
    ? `/catalog/movies/search?q=${encodeURIComponent(query)}`
    : null;
  const seriesPath = query
    ? `/catalog/series/search?q=${encodeURIComponent(query)}`
    : null;
  const movies = useCatalog<CatalogList>(moviesPath);
  const series = useCatalog<CatalogList>(seriesPath);

  if (!query) {
    return (
      <section className="placeholder-panel">
        <h2>Nenhum termo informado</h2>
        <p className="empty-note">
          Digite um título na pesquisa para consultar filmes e séries no TMDB.
        </p>
      </section>
    );
  }

  const status =
    movies.status === "error" || series.status === "error"
      ? "error"
      : movies.status === "loading" || series.status === "loading"
        ? "loading"
        : "ok";
  const empty =
    status === "ok" &&
    (movies.data?.items.length ?? 0) === 0 &&
    (series.data?.items.length ?? 0) === 0;

  return (
    <CatalogState
      status={status}
      message={movies.message ?? series.message}
      empty={empty}
      emptyMessage={`Nenhum filme ou série encontrado para “${query}”.`}
    >
      <div className="content-stack">
        <Shelf
          id="search-movies"
          title={`Filmes para “${query}”`}
          items={movies.data?.items ?? []}
          variant="vertical"
        />
        <Shelf
          id="search-series"
          title={`Séries para “${query}”`}
          items={series.data?.items ?? []}
          variant="horizontal"
        />
      </div>
    </CatalogState>
  );
}
