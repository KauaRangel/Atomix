import { ShelfSkeleton } from "@/components/catalog-skeleton";
import type { CatalogMediaType } from "@/lib/catalog";

/**
 * Skeleton da ficha: espelha o layout real (billboard + corpo)
 * sem alterar a lógica de carregamento.
 */
export function TitleDetailsSkeleton({ type }: { type: CatalogMediaType }) {
  const label =
    type === "series" ? "Carregando série" : "Carregando filme";

  return (
    <article
      className="movie-details title-skeleton"
      role="status"
      aria-label={label}
    >
      <TitleSkeletonBillboard series={type === "series"} />
      <div className="movie-details-body">
        <TitleSkeletonCast />
        {type === "series" ? (
          <TitleSkeletonEpisodes />
        ) : (
          <section className="movie-similar" aria-hidden="true">
            <ShelfSkeleton orientation="vertical" count={6} />
          </section>
        )}
      </div>
    </article>
  );
}

function TitleSkeletonBillboard({ series }: { series: boolean }) {
  return (
    <section className="movie-billboard title-skeleton-billboard" aria-hidden="true">
      <div className="skeleton title-skeleton-billboard-fill" />
      <div className="movie-billboard-shade" />
      <div className="movie-billboard-content">
        <span className="skeleton title-skeleton-logo" />
        <div className="title-skeleton-meta">
          <span className="skeleton title-skeleton-chip" />
          <span className="skeleton title-skeleton-chip title-skeleton-chip-sm" />
          <span className="skeleton title-skeleton-chip title-skeleton-chip-xs" />
          {series ? (
            <span className="skeleton title-skeleton-chip title-skeleton-chip-md" />
          ) : null}
        </div>
        <span className="skeleton title-skeleton-genres" />
        <div className="title-skeleton-overview">
          <span className="skeleton title-skeleton-line title-skeleton-line-full" />
          <span className="skeleton title-skeleton-line title-skeleton-line-92" />
          <span className="skeleton title-skeleton-line title-skeleton-line-70" />
        </div>
        <div className="hero-actions movie-billboard-actions title-skeleton-actions">
          <span className="skeleton title-skeleton-play" />
          <span className="skeleton title-skeleton-icon" />
          <span className="skeleton title-skeleton-icon" />
          {!series ? <span className="skeleton title-skeleton-icon" /> : null}
        </div>
      </div>
    </section>
  );
}

function TitleSkeletonCast() {
  return (
    <section className="movie-cast title-skeleton-cast" aria-hidden="true">
      <div className="movie-cast-head">
        <span className="skeleton title-skeleton-section-title" />
      </div>
      <ul className="movie-cast-list">
        {Array.from({ length: 7 }, (_, index) => (
          <li key={index}>
            <div className="cast-person">
              <span
                className="skeleton cast-photo title-skeleton-cast-photo"
                style={{ animationDelay: `${index * 70}ms` }}
              />
              <span
                className="skeleton title-skeleton-line title-skeleton-cast-name"
                style={{ animationDelay: `${index * 70 + 40}ms` }}
              />
              <span
                className="skeleton title-skeleton-line title-skeleton-cast-role"
                style={{ animationDelay: `${index * 70 + 80}ms` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TitleSkeletonEpisodes() {
  return (
    <section className="series-episodes title-skeleton-episodes" aria-hidden="true">
      <div className="series-episodes-head">
        <span className="skeleton title-skeleton-section-title" />
        <span className="skeleton title-skeleton-season" />
      </div>
      <ul className="episode-list">
        {Array.from({ length: 5 }, (_, index) => (
          <li key={index}>
            <div
              className="episode-card title-skeleton-episode"
              style={{ animationDelay: `${index * 90}ms` }}
            >
              <span className="skeleton title-skeleton-still" />
              <div className="title-skeleton-episode-copy">
                <span className="skeleton title-skeleton-line title-skeleton-line-md" />
                <span className="skeleton title-skeleton-line title-skeleton-line-full" />
                <span className="skeleton title-skeleton-line title-skeleton-line-80" />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
