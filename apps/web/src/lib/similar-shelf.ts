import type { CatalogList } from "@/lib/catalog";
import { apiFetch } from "@/lib/http";
import { mergeSimilarItems } from "@/lib/similar-merge";

export { mergeSimilarItems } from "@/lib/similar-merge";

export type SimilarQuickList = CatalogList & {
  pendingSources?: boolean;
};

type CacheEntry = {
  at: number;
  data: SimilarQuickList;
};

const QUICK_TTL_MS = 5 * 60 * 1000;
const quickCache = new Map<string, CacheEntry>();
const quickInflight = new Map<string, Promise<SimilarQuickList>>();
const sourcesInflight = new Map<string, Promise<CatalogList>>();

function cacheKey(type: "movie" | "series", id: number) {
  return `${type}:${id}`;
}

export function peekSimilarQuick(
  type: "movie" | "series",
  id: number,
): SimilarQuickList | null {
  const hit = quickCache.get(cacheKey(type, id));
  if (!hit || Date.now() - hit.at >= QUICK_TTL_MS) {
    return null;
  }
  return hit.data;
}

/** Fase 1: biblioteca/IPTV. Deduplica e cacheia por alguns minutos. */
export function loadSimilarQuick(
  type: "movie" | "series",
  id: number,
  signal?: AbortSignal,
): Promise<SimilarQuickList> {
  const key = cacheKey(type, id);
  const cached = peekSimilarQuick(type, id);
  if (cached) {
    return Promise.resolve(cached);
  }

  let pending = quickInflight.get(key);
  if (!pending) {
    pending = (async () => {
      const response = await apiFetch(`/titles/${type}/${id}/similar`);
      if (!response.ok) {
        throw new Error("Não foi possível carregar os títulos semelhantes.");
      }
      const payload = (await response.json()) as SimilarQuickList;
      const data: SimilarQuickList = {
        page: payload.page || 1,
        totalPages: payload.totalPages || 1,
        totalResults: payload.totalResults ?? payload.items?.length ?? 0,
        items: Array.isArray(payload.items) ? payload.items : [],
        pendingSources: Boolean(payload.pendingSources),
      };
      quickCache.set(key, { at: Date.now(), data });
      return data;
    })().finally(() => {
      if (quickInflight.get(key) === pending) {
        quickInflight.delete(key);
      }
    });
    quickInflight.set(key, pending);
  }

  return bindAbort(pending, signal);
}

/** Fase 2: complementos confirmados nos add-ons. */
export function loadSimilarSources(
  type: "movie" | "series",
  id: number,
  signal?: AbortSignal,
): Promise<CatalogList> {
  const key = cacheKey(type, id);
  let pending = sourcesInflight.get(key);
  if (!pending) {
    pending = (async () => {
      const response = await apiFetch(`/titles/${type}/${id}/similar/sources`);
      if (!response.ok) {
        throw new Error("Não foi possível completar os títulos semelhantes.");
      }
      const payload = (await response.json()) as CatalogList;
      return {
        page: payload.page || 1,
        totalPages: payload.totalPages || 1,
        totalResults: payload.totalResults ?? payload.items?.length ?? 0,
        items: Array.isArray(payload.items) ? payload.items : [],
      };
    })().finally(() => {
      if (sourcesInflight.get(key) === pending) {
        sourcesInflight.delete(key);
      }
    });
    sourcesInflight.set(key, pending);
  }
  return bindAbort(pending, signal);
}

/** Prefetch da fase 1 sem bloquear a UI (dispara ao abrir a ficha). */
export function prefetchSimilarQuick(type: "movie" | "series", id: number) {
  if (!(id > 0)) {
    return;
  }
  void loadSimilarQuick(type, id).catch(() => undefined);
}

function bindAbort<T>(pending: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return pending;
  }
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const onAbort = () => {
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    pending
      .then((value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      })
      .catch((error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      });
  });
}
