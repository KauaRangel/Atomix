"use client";

import { CatalogState } from "@/components/catalog-state";
import { Hero } from "@/components/hero";
import { Shelf } from "@/components/shelf";
import type { CatalogHome } from "@/lib/catalog";
import { useCatalog } from "@/lib/use-catalog";

export function HomeCatalog() {
  const { status, data, message } = useCatalog<CatalogHome>("/catalog/home");
  const empty =
    !data ||
    (!data.featured &&
      data.popularMovies.length === 0 &&
      data.popularSeries.length === 0 &&
      data.nowPlaying.length === 0);

  return (
    <CatalogState status={status} message={message} empty={empty}>
      {data ? (
        <div className="content-stack">
          <Hero
            item={data.featured}
            primaryHref="/filmes"
            secondaryHref="/biblioteca"
          />
          <Shelf
            id="popular-movies"
            title="Filmes populares"
            items={data.popularMovies}
            variant="vertical"
          />
          <Shelf
            id="popular-series"
            title="Séries populares"
            items={data.popularSeries}
            variant="vertical"
          />
          <Shelf
            id="now-playing"
            title="Lançamentos"
            items={data.nowPlaying}
            variant="horizontal"
          />
          <Shelf
            id="top10-movies"
            title="Top 10 filmes"
            items={data.popularMovies.slice(0, 10)}
            variant="top10"
          />
        </div>
      ) : null}
    </CatalogState>
  );
}
