"use client";

import { useSearchParams } from "next/navigation";
import { CatalogState } from "@/components/catalog-state";
import { Shelf } from "@/components/shelf";
import type { CatalogItem, CatalogList } from "@/lib/catalog";
import { useCatalog } from "@/lib/use-catalog";

type AddonSearchList = {
  items: CatalogItem[];
};

export function SearchPanel() {
  const searchParams = useSearchParams();
  const query = searchParams.get("q")?.trim() ?? "";
  const moviesPath = query
    ? `/catalog/movies/search?q=${encodeURIComponent(query)}`
    : null;
  const seriesPath = query
    ? `/catalog/series/search?q=${encodeURIComponent(query)}`
    : null;
  const addonsPath = query
    ? `/addons/search?q=${encodeURIComponent(query)}`
    : null;
  const movies = useCatalog<CatalogList>(moviesPath);
  const series = useCatalog<CatalogList>(seriesPath);
  const addons = useCatalog<AddonSearchList>(addonsPath);

  if (!query) {
    return (
      <section className="placeholder-panel">
        <h2>Nenhum termo informado</h2>
        <p className="empty-note">
          Digite um título na pesquisa para consultar filmes e séries no TMDB e nos
          addons instalados.
        </p>
      </section>
    );
  }

  const addonItems = (addons.data?.items ?? []).filter(
    (item) => Number.isFinite(item.tmdbId) && item.tmdbId > 0,
  );
  const movieIds = new Set((movies.data?.items ?? []).map((item) => item.tmdbId));
  const seriesIds = new Set((series.data?.items ?? []).map((item) => item.tmdbId));
  const addonOnly = addonItems.filter((item) => {
    if (item.type === "movie") {
      return !movieIds.has(item.tmdbId);
    }
    return !seriesIds.has(item.tmdbId);
  });

  const status =
    movies.status === "error" || series.status === "error"
      ? "error"
      : movies.status === "loading" || series.status === "loading"
        ? "loading"
        : "ok";
  const empty =
    status === "ok" &&
    (movies.data?.items.length ?? 0) === 0 &&
    (series.data?.items.length ?? 0) === 0 &&
    addonOnly.length === 0 &&
    addons.status !== "loading";

  return (
    <CatalogState
      status={status}
      message={movies.message ?? series.message}
      empty={empty}
      emptyMessage={`Nenhum filme ou série encontrado para “${query}”.`}
      onRetry={() => {
        movies.retry();
        series.retry();
        addons.retry();
      }}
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
          variant="vertical"
        />
        {addons.status === "loading" && addonOnly.length === 0 ? (
          <p className="empty-note">Consultando addons…</p>
        ) : null}
        {addons.status === "error" ? (
          <p className="empty-note">
            Não foi possível consultar os addons agora. A pesquisa local continua disponível.
          </p>
        ) : null}
        {addonOnly.length > 0 ? (
          <Shelf
            id="search-addons"
            title={`Nos addons para “${query}”`}
            items={addonOnly.map((item) => ({ ...item, origin: "addon" as const }))}
            variant="vertical"
          />
        ) : addons.status === "ok" && addonItems.length > 0 ? (
          <p className="empty-note">
            Addons consultados: {addonItems.length} título(s) já aparecem nos resultados do TMDB
            acima (sem duplicar).
          </p>
        ) : addons.status === "ok" ? (
          <p className="empty-note">Nenhum título adicional encontrado nos addons instalados.</p>
        ) : null}
      </div>
    </CatalogState>
  );
}
