"use client";

import { useEffect, useRef, useState } from "react";
import { readSession } from "@/lib/auth-session";
import { CatalogRequestError, fetchCatalog } from "@/lib/catalog";
import {
  cacheFreshMs,
  cacheableCatalogPath,
  catalogCacheOwnerId,
  clearBrowseCatalogCaches,
  clearPersonalCatalogCaches,
  deleteCatalogCachePath,
  getCatalogCacheEpoch,
  isSeasonPath,
  loadCatalogShared,
  readCatalogCache,
  resetCatalogCacheState,
} from "@/lib/catalog-cache";
import { reusableCatalogPath } from "@/lib/catalog-reuse";
import {
  deleteHeroOptionsCache,
  heroOptionsIsFresh,
  isHeroOptionsPath,
  readHeroOptionsCache,
  writeHeroOptionsCache,
} from "@/lib/hero-options-cache";
import { applyMediaPatch, type MediaPatch } from "@/lib/media-patch";
import { prefetchCatalog, scheduleCatalogPrefetch } from "@/lib/catalog-prefetch";

export { prefetchCatalog, scheduleCatalogPrefetch };

type CatalogState<T> = {
  status: "loading" | "ok" | "error";
  data: T | null;
  message: string | null;
};

const REQUEST_TIMEOUT_MS = 20_000;
/** Similares consultam add-on título a título — precisa de folga. */
const SIMILAR_REQUEST_TIMEOUT_MS = 60_000;

type UseCatalogOptions = {
  timeoutMessage?: string;
};

function initialCatalogState<T>(
  path: string | null,
  ownerId: string,
): CatalogState<T> {
  if (path && isHeroOptionsPath(path)) {
    const cached = readHeroOptionsCache<T>(ownerId);
    return cached
      ? { status: "ok", data: cached.data, message: null }
      : { status: "loading", data: null, message: null };
  }
  const cached =
    path && reusableCatalogPath(path) ? readCatalogCache<T>(path, ownerId) : null;
  return cached
    ? { status: "ok", data: cached.data, message: null }
    : { status: "loading", data: null, message: null };
}

export function useCatalog<T>(
  path: string | null,
  options?: UseCatalogOptions,
): CatalogState<T> & {
  retry: () => void;
} {
  const [attempt, setAttempt] = useState(0);
  const [ownerId, setOwnerId] = useState(() => catalogCacheOwnerId());
  const generationRef = useRef(0);

  const [state, setState] = useState<CatalogState<T>>(() =>
    initialCatalogState<T>(path, ownerId),
  );
  const [seenPath, setSeenPath] = useState(path);

  if (seenPath !== path) {
    setSeenPath(path);
    setState(initialCatalogState<T>(path, ownerId));
  }

  useEffect(() => {
    function syncOwner() {
      const nextOwner = catalogCacheOwnerId(readSession()?.activeProfileId);
      setOwnerId((current) => {
        if (current === nextOwner) {
          return current;
        }
        resetCatalogCacheState();
        return nextOwner;
      });
    }
    syncOwner();
    window.addEventListener("focus", syncOwner);
    window.addEventListener("storage", syncOwner);
    return () => {
      window.removeEventListener("focus", syncOwner);
      window.removeEventListener("storage", syncOwner);
    };
  }, []);

  useEffect(() => {
    if (!path) {
      return;
    }

    const controller = new AbortController();
    const requestTimeoutMs = path.endsWith("/similar")
      ? SIMILAR_REQUEST_TIMEOUT_MS
      : REQUEST_TIMEOUT_MS;
    const timer = window.setTimeout(() => controller.abort(), requestTimeoutMs);
    const generation = ++generationRef.current;
    const epochAtStart = getCatalogCacheEpoch();
    let cancelled = false;

    if (isHeroOptionsPath(path)) {
      const cached = readHeroOptionsCache<T>(ownerId);
      if (cached) {
        setState({ status: "ok", data: cached.data, message: null });
      }
      const skipNetwork =
        Boolean(cached) && heroOptionsIsFresh(cached!.at) && attempt === 0;
      if (skipNetwork) {
        return () => {
          cancelled = true;
          window.clearTimeout(timer);
          controller.abort();
        };
      }

      loadCatalogShared<T>(path, fetchCatalog, controller.signal, ownerId)
        .then((data) => {
          if (cancelled || generation !== generationRef.current) {
            return;
          }
          if (getCatalogCacheEpoch() !== epochAtStart) {
            return;
          }
          writeHeroOptionsCache(data, ownerId);
          setState({ status: "ok", data, message: null });
        })
        .catch((error: unknown) => {
          if (cancelled || generation !== generationRef.current) {
            return;
          }
          if (controller.signal.aborted) {
            setState((current) => ({
              status: current.data ? "ok" : "error",
              data: current.data,
              message: current.data
                ? null
                : (options?.timeoutMessage ??
                  "A busca demorou demais. Tente novamente."),
            }));
            return;
          }
          const message =
            error instanceof CatalogRequestError
              ? error.message
              : "Não foi possível conectar à API do Atomix.";
          setState((current) => ({
            status: current.data ? "ok" : "error",
            data: current.data,
            message: current.data ? null : message,
          }));
        });

      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        controller.abort();
      };
    }

    const cached = reusableCatalogPath(path)
      ? readCatalogCache<T>(path, ownerId)
      : null;
    const isFresh = Boolean(cached && Date.now() - cached.at < cacheFreshMs(path));

    if (cached) {
      setState({ status: "ok", data: cached.data, message: null });
    }

    // Grade de temporada é cacheável (TMDB+local). Fontes de add-on vêm em /sources.
    const skipNetwork = Boolean(cached) && isFresh && attempt === 0;

    if (skipNetwork) {
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        controller.abort();
      };
    }

    loadCatalogShared<T>(path, fetchCatalog, controller.signal, ownerId)
      .then((data) => {
        if (cancelled || generation !== generationRef.current) {
          return;
        }
        if (getCatalogCacheEpoch() !== epochAtStart) {
          // Invalidação (progresso/perfil) enquanto a request voava: não pintar.
          return;
        }
        if (isSeasonPath(path) && data && typeof data === "object") {
          const wanted = Number(path.split("/season/")[1]?.split(/[/?#]/)[0]);
          const got = Number((data as { season?: number }).season);
          if (Number.isFinite(wanted) && Number.isFinite(got) && wanted !== got) {
            return;
          }
        }
        // Estado vivo (com fontes atuais); o cache em disco/RAM já foi
        // gravado sanitizado dentro de loadCatalogShared.
        setState({ status: "ok", data, message: null });
      })
      .catch((error: unknown) => {
        if (cancelled || generation !== generationRef.current) {
          return;
        }

        if (controller.signal.aborted) {
          setState((current) => ({
            status: current.data ? "ok" : "error",
            data: current.data,
            message: current.data
              ? null
              : (options?.timeoutMessage ??
                "A busca demorou demais. Tente novamente."),
          }));
          return;
        }

        const message =
          error instanceof CatalogRequestError
            ? error.message
            : "Não foi possível conectar à API do Atomix.";
        setState((current) => ({
          status: current.data ? "ok" : "error",
          data: current.data,
          message: current.data ? null : message,
        }));
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [path, attempt, options?.timeoutMessage, ownerId]);

  useEffect(() => {
    if (!path) {
      return;
    }
    function refresh() {
      if (isHeroOptionsPath(path)) {
        deleteHeroOptionsCache(ownerId);
      } else if (path) {
        deleteCatalogCachePath(path, ownerId);
      }
      setAttempt((current) => current + 1);
    }
    function refreshPersonal() {
      if (path?.startsWith("/hero/playlist")) {
        return;
      }
      clearPersonalCatalogCaches(ownerId);
      if (path?.startsWith("/titles/") || !cacheableCatalogPath(path)) {
        if (!isHeroOptionsPath(path)) {
          refresh();
        }
      }
    }
    function onCatalogChanged() {
      deleteHeroOptionsCache(ownerId);
      // Addon on/off: apaga browse na sessão senão a home reaparece com a lista antiga.
      clearBrowseCatalogCaches(ownerId);
      if (path?.startsWith("/browse/")) {
        setState({ status: "loading", data: null, message: null });
      }
      refresh();
    }
    function onPatch(event: Event) {
      const detail = (event as CustomEvent<MediaPatch>).detail;
      if (!detail?.itemId) {
        return;
      }
      if (path) {
        deleteCatalogCachePath(path, ownerId);
      }
      setState((current) => {
        if (!current.data) {
          return current;
        }
        const data = applyMediaPatch(current.data, detail);
        return data === current.data ? current : { ...current, data };
      });
    }
    window.addEventListener("atomix-progress", refreshPersonal);
    window.addEventListener("atomix-favorites", refreshPersonal);
    window.addEventListener("atomix-catalog-changed", onCatalogChanged);
    window.addEventListener("atomix-navigation-changed", refresh);
    window.addEventListener("atomix-libraries-changed", refresh);
    window.addEventListener("atomix-media-updated", onPatch);
    return () => {
      window.removeEventListener("atomix-progress", refreshPersonal);
      window.removeEventListener("atomix-favorites", refreshPersonal);
      window.removeEventListener("atomix-libraries-changed", refresh);
      window.removeEventListener("atomix-navigation-changed", refresh);
      window.removeEventListener("atomix-catalog-changed", onCatalogChanged);
      window.removeEventListener("atomix-media-updated", onPatch);
    };
  }, [path, ownerId]);

  if (!path) {
    return {
      status: "ok",
      data: null,
      message: null,
      retry: () => undefined,
    };
  }

  return {
    ...state,
    retry: () => {
      setState((current) => ({
        status: current.data ? "ok" : "loading",
        data: current.data,
        message: null,
      }));
      setAttempt((current) => current + 1);
    },
  };
}
