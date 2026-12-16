"use client";

import { CatalogState } from "@/components/catalog-state";
import { ShelfSkeleton } from "@/components/catalog-skeleton";
import { PageIntro } from "@/components/page-intro";
import { Filter } from "@/components/filter";
import { Shelf, ShelfSlot } from "@/components/shelf";
import type { BrowsePage } from "@/lib/catalog";
import { getLibraryBySlug } from "@/lib/libraries";
import { useCatalog } from "@/lib/use-catalog";
import { useEffect, useState } from "react";

export function LibraryCatalog({ slug }: { slug: string }) {
  const [libraryId, setLibraryId] = useState<string | null>(null);
  const [filterId, setFilterId] = useState<string | null>(null);
  const [title, setTitle] = useState("Biblioteca");
  const [loadError, setLoadError] = useState<string | null>(null);
  const path = libraryId
    ? `/browse/library/${libraryId}${filterId ? `?filterId=${encodeURIComponent(filterId)}` : ""}`
    : null;
  const { status, data, message, retry } = useCatalog<BrowsePage>(path);

  useEffect(() => {
    let cancelled = false;
    getLibraryBySlug(slug)
      .then((library) => {
        if (cancelled) {
          return;
        }
        setTitle(library.name);
        setLibraryId(library.id);
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setLoadError(
            reason instanceof Error
              ? reason.message
              : "Esta seção não está disponível.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const empty =
    status === "ok" &&
    (data?.shelves.every((shelf) => shelf.items.length === 0) ?? true);

  return (
    <div className="content-stack">
      <PageIntro
        title={title}
        description="Somente os títulos desta biblioteca."
      />
      {loadError ? (
        <CatalogState status="error" message={loadError} empty={false} />
      ) : !libraryId || (status === "loading" && !data) ? (
        <div aria-busy="true">
          <p className="sr-only">Carregando biblioteca</p>
          <ShelfSkeleton />
        </div>
      ) : (
        <CatalogState
          status={status}
          message={message}
          empty={empty}
          emptyMessage="Nenhum título identificado nesta biblioteca."
          onRetry={retry}
        >
          {data?.filters?.some((filter) => filter.imageUrl) ? (
            <div className="filter-row" role="group" aria-label="Filtros">
              {data.filters
                .filter((filter) => filter.imageUrl)
                .map((filter) => (
                <Filter
                  key={filter.id}
                  label={filter.name}
                  variant={filter.format}
                  imageUrl={filter.imageUrl}
                  selected={filterId === filter.id}
                  onSelect={() =>
                    setFilterId((current) => (current === filter.id ? null : filter.id))
                  }
                />
              ))}
            </div>
          ) : null}
          {data?.filterNotice ? <p className="empty-note">{data.filterNotice}</p> : null}
          {data?.shelves.map((shelf, index) => (
            <ShelfSlot key={shelf.id} index={index}>
              <Shelf
                id={shelf.id}
                title={shelf.name}
                collectionFormat={shelf.collectionFormat}
                items={shelf.items}
                variant={shelf.cardLayout}
                mode={shelf.mode}
                cards={shelf.cards}
              />
            </ShelfSlot>
          ))}
        </CatalogState>
      )}
    </div>
  );
}
