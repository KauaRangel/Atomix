import type { CatalogItem, TitleDetails } from "./catalog";
import { fetchCatalog } from "./catalog";
import {
  loadCatalogShared,
  readCatalogCache,
} from "./catalog-cache";
import { mediaSrc } from "./http";
import { preloadImage } from "./known-image";
import { defaultSeasonNumber } from "./season-availability";

export const CATALOG_PREFETCH_DELAY_MS = 150;
export const CATALOG_PREFETCH_MAX_INFLIGHT = 2;

type PrefetchJob = {
  run: () => Promise<void>;
  signal: AbortSignal;
};

const queue: PrefetchJob[] = [];
let inflight = 0;

function finePointerHover() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function lowFetch<T>(path: string, signal?: AbortSignal) {
  return fetchCatalog<T>(path, signal, { priority: "low" });
}

function drainPrefetchQueue() {
  while (inflight < CATALOG_PREFETCH_MAX_INFLIGHT && queue.length > 0) {
    const job = queue.shift();
    if (!job || job.signal.aborted) {
      continue;
    }
    inflight += 1;
    void job
      .run()
      .catch(() => undefined)
      .finally(() => {
        inflight -= 1;
        drainPrefetchQueue();
      });
  }
}

function enqueuePrefetch(run: () => Promise<void>, signal: AbortSignal) {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const wrapped = async () => {
      try {
        if (!signal.aborted) {
          await run();
        }
      } finally {
        resolve();
      }
    };
    queue.push({ run: wrapped, signal });
    const onAbort = () => {
      const index = queue.findIndex((job) => job.run === wrapped);
      if (index >= 0) {
        queue.splice(index, 1);
        resolve();
      }
    };
    signal.addEventListener("abort", onAbort, { once: true });
    drainPrefetchQueue();
  });
}

function titlePathFor(item: Pick<CatalogItem, "type" | "tmdbId">) {
  return `/titles/${item.type}/${item.tmdbId}`;
}

function preloadDetailArt(item: {
  backdropUrl?: string | null;
  landscapeUrl?: string | null;
  logoUrl?: string | null;
}) {
  preloadImage(mediaSrc(item.backdropUrl ?? item.landscapeUrl, "hero"));
  preloadImage(mediaSrc(item.logoUrl, "detail"));
}

async function prefetchTitleAndDefaultSeason(
  item: Pick<CatalogItem, "type" | "tmdbId"> & {
    backdropUrl?: string | null;
    landscapeUrl?: string | null;
    logoUrl?: string | null;
  },
  signal: AbortSignal,
) {
  preloadDetailArt(item);
  const path = titlePathFor(item);

  await enqueuePrefetch(async () => {
    if (signal.aborted) {
      return;
    }

    let title = readCatalogCache<TitleDetails>(path)?.data ?? null;
    if (!title) {
      title = await loadCatalogShared<TitleDetails>(path, lowFetch, signal);
    }
    if (signal.aborted || !title) {
      return;
    }

    preloadDetailArt(title);

    if (item.type !== "series") {
      return;
    }

    const season = defaultSeasonNumber(title);
    const seasonPath = `/titles/series/${item.tmdbId}/season/${season}`;
    if (!readCatalogCache(seasonPath)) {
      await loadCatalogShared(seasonPath, lowFetch, signal);
    }
    // Fontes de add-on em paralelo baixo: não bloqueia a grade no hover.
    if (title.hasExternalSource === true && !signal.aborted) {
      void lowFetch(`/titles/series/${item.tmdbId}/season/${season}/sources`, signal).catch(
        () => undefined,
      );
    }
  }, signal);
}

/**
 * Agenda prefetch após delay. Retorna cancel que aborta só este waiter
 * (loadCatalogShared preserva a request se a ficha aberta ainda usa waiters).
 */
export function scheduleCatalogPrefetch(
  item: Pick<CatalogItem, "type" | "tmdbId"> & {
    backdropUrl?: string | null;
    landscapeUrl?: string | null;
    logoUrl?: string | null;
  },
): () => void {
  if (!finePointerHover() || !item.tmdbId) {
    return () => undefined;
  }

  const controller = new AbortController();
  let settled = false;
  const timer = window.setTimeout(() => {
    if (settled || controller.signal.aborted) {
      return;
    }
    void prefetchTitleAndDefaultSeason(item, controller.signal);
  }, CATALOG_PREFETCH_DELAY_MS);

  return () => {
    settled = true;
    window.clearTimeout(timer);
    controller.abort();
  };
}

/** Prefetch imediato de um path (sem fila de hover) — mantido para usos simples. */
export function prefetchCatalog(path: string) {
  if (typeof window === "undefined") {
    return;
  }
  void enqueuePrefetch(async () => {
    if (readCatalogCache(path)) {
      return;
    }
    await loadCatalogShared(path, lowFetch);
  }, new AbortController().signal);
}

/** Helpers de teste. */
export function _catalogPrefetchTestUtils() {
  return {
    queue,
    get inflight() {
      return inflight;
    },
    reset() {
      queue.length = 0;
      inflight = 0;
    },
    enqueuePrefetch,
    finePointerHover,
  };
}
