"use client";

import { CatalogState } from "@/components/catalog-state";
import { ShelfSkeleton } from "@/components/catalog-skeleton";
import { Filter } from "@/components/filter";
import { GenreMenu } from "@/components/genre-menu";
import { Hero } from "@/components/hero";
import { Shelf, ShelfSlot } from "@/components/shelf";
import type {
  BrowsePage,
  CatalogArea,
  FilterCardConfig,
  ResolvedShelf,
} from "@/lib/catalog";
import { apiFetch } from "@/lib/http";
import { useCatalog } from "@/lib/use-catalog";
import { useEffect, useState } from "react";

type AreaCatalogProps = {
  area: CatalogArea;
  heading?: string;
};

export function AreaCatalog({ area, heading }: AreaCatalogProps) {
  const [filterId, setFilterId] = useState<string | null>(null);
  const [genreId, setGenreId] = useState<number | null>(null);
  const [shelfOverrides, setShelfOverrides] = useState<
    Record<string, ResolvedShelf["items"]>
  >({});
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const params = new URLSearchParams();
  if (filterId) {
    params.set("filterId", filterId);
  }
  if (genreId) {
    params.set("genreId", String(genreId));
  }
  const query = params.toString();
  const path = query ? `/browse/${area}?${query}` : `/browse/${area}`;
  const { status, data, message, retry } = useCatalog<BrowsePage>(path);

  useEffect(() => {
    setShelfOverrides({});
    setRefreshingId(null);
  }, [path]);
  const empty =
    status === "ok" &&
    (data?.shelves.every((shelf) => shelf.items.length === 0) ?? true);
  const showGenreMenu = area === "movies" || area === "series";

  function selectGenre(id: number | null) {
    setGenreId(id);
    setFilterId(null);
  }

  function selectFilter(filter: FilterCardConfig) {
    const hasCriteria =
      (filter.watchProviderIds?.length ?? 0) > 0 ||
      (filter.companyIds?.length ?? 0) > 0 ||
      (filter.characterIds?.length ?? 0) > 0;
    const genre = filter.action?.kind === "genre" ? filter.action.genreId : null;
    if (!hasCriteria && genre) {
      setFilterId(null);
      setGenreId((current) => (current === genre ? null : genre));
      return;
    }
    setGenreId(null);
    setFilterId((current) => (current === filter.id ? null : filter.id));
  }

  async function refreshShelf(shelf: ResolvedShelf) {
    if (refreshingId || !shelf.refreshable) {
      return;
    }
    setRefreshingId(shelf.id);
    try {
      const refreshParams = new URLSearchParams();
      refreshParams.set("area", area);
      refreshParams.set("seed", String(Date.now()));
      if (filterId) {
        refreshParams.set("filterId", filterId);
      }
      if (genreId) {
        refreshParams.set("genreId", String(genreId));
      }
      const response = await apiFetch(
        `/browse/shelf/${encodeURIComponent(shelf.id)}?${refreshParams.toString()}`,
      );
      if (!response.ok) {
        return;
      }
      const next = (await response.json()) as ResolvedShelf;
      if (Array.isArray(next.items)) {
        setShelfOverrides((current) => ({ ...current, [shelf.id]: next.items }));
      }
    } finally {
      setRefreshingId(null);
    }
  }

  return (
    <div className="content-stack">
      {heading ? (
        <header className="page-heading">
          <h1>{heading}</h1>
          {showGenreMenu ? (
            <GenreMenu
              area={area}
              selectedId={genreId}
              onSelect={selectGenre}
            />
          ) : null}
        </header>
      ) : null}
      <Hero area={area} headingLevel={heading ? 2 : 1} />
      {status === "loading" && !data ? (
        <div aria-busy="true">
          <p className="sr-only">Carregando catálogo</p>
          <ShelfSkeleton />
          <ShelfSkeleton orientation="horizontal" count={4} />
        </div>
      ) : (
      <CatalogState
        status={status}
        message={message}
        empty={empty}
        emptyMessage="Nenhum título encontrado para este recorte."
        onRetry={retry}
      >
        {data ? (
          <>
            {data.filters.some((filter) => filter.imageUrl) ? (
              <div className="filter-row" role="group" aria-label="Filtros">
                {data.filters
                  .filter((filter) => filter.imageUrl)
                  .map((filter) => {
                  const hasCriteria =
                    (filter.watchProviderIds?.length ?? 0) > 0 ||
                    (filter.companyIds?.length ?? 0) > 0 ||
                    (filter.characterIds?.length ?? 0) > 0;
                  const genre =
                    filter.action?.kind === "genre" ? filter.action.genreId : null;
                  const selected = !hasCriteria && genre
                    ? genreId === genre
                    : filterId === filter.id;
                  return (
                    <Filter
                      key={filter.id}
                      label={filter.name}
                      variant={filter.format}
                      imageUrl={filter.imageUrl}
                      selected={selected}
                      onSelect={() => selectFilter(filter)}
                    />
                  );
                })}
              </div>
            ) : null}
            {data.filterNotice ? <p className="empty-note">{data.filterNotice}</p> : null}
            {data.shelves.map((shelf, index) => (
              <ShelfSlot key={shelf.id} index={index}>
                <Shelf
                  id={shelf.id}
                  title={shelf.name}
                  collectionFormat={shelf.collectionFormat}
                  items={shelfOverrides[shelf.id] ?? shelf.items}
                  variant={shelf.cardLayout}
                  mode={shelf.mode}
                  cards={shelf.cards}
                  refreshable={Boolean(shelf.refreshable)}
                  refreshing={refreshingId === shelf.id}
                  onRefresh={() => void refreshShelf(shelf)}
                />
              </ShelfSlot>
            ))}
          </>
        ) : null}
        </CatalogState>
      )}
    </div>
  );
}
