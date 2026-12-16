"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { HeroPlaylist } from "@/lib/catalog";
import { currentAcrylicBackground } from "@/lib/acrylic-client";
import {
  createFrostedArtFromHeroDom,
  createFrostedArtUrl,
  releaseFrostedUrl,
  retainFrostedUrl,
} from "@/lib/acrylic-frost";
import { mediaSrc } from "@/lib/http";
import { useCatalog } from "@/lib/use-catalog";

const HERO_ART_EVENT = "atomix-hero-art";
const ACRYLIC_RESTORE_EVENT = "atomix-acrylic-restore";
const CACHED_ART_KEY = "atomix.acrylicHeroArt";

type HeroArtDetail = {
  url: string | null;
};

/** Sobrevive a remount do Suspense/layout — evita fundo sumir na navegação SPA. */
const backdropMemory = {
  frostedUrl: null as string | null,
  cachedUrl: null as string | null,
  liveUrl: null as string | null,
};

function isPersistableArtUrl(url: string) {
  return url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/");
}

function readCachedArt() {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage.getItem(CACHED_ART_KEY);
  } catch {
    return null;
  }
}

function writeCachedArt(url: string | null) {
  if (typeof window === "undefined" || !url || !isPersistableArtUrl(url)) {
    return;
  }
  try {
    window.sessionStorage.setItem(CACHED_ART_KEY, url);
  } catch {
    /* ignore quota */
  }
}

/**
 * Publica só a arte estática da Hero (backdrop).
 * Não usar frame de vídeo — o trailer troca de cena e polui o fundo.
 */
export function publishHeroArt(url: string | null) {
  if (typeof window === "undefined") {
    return;
  }
  if (url && isPersistableArtUrl(url)) {
    writeCachedArt(url);
  }
  window.dispatchEvent(
    new CustomEvent<HeroArtDetail>(HERO_ART_EVENT, { detail: { url } }),
  );
}

/** Saiu da ficha de título — pede ao fundo global para reaparecer. */
export function restoreAcrylicBackdrop() {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new Event(ACRYLIC_RESTORE_EVENT));
}

function heroSized(url: string | null | undefined) {
  if (!url) {
    return null;
  }
  return mediaSrc(url, "hero") ?? url;
}

export function PageAcrylicBackdrop() {
  const [enabled, setEnabled] = useState(false);
  const [liveUrl, setLiveUrl] = useState<string | null>(
    () => backdropMemory.liveUrl,
  );
  const [cachedUrl, setCachedUrl] = useState<string | null>(
    () => backdropMemory.cachedUrl ?? null,
  );
  const [frostedUrl, setFrostedUrl] = useState<string | null>(
    () => backdropMemory.frostedUrl,
  );
  const [domTick, setDomTick] = useState(0);
  const resolveEpochRef = useRef(0);
  const { data } = useCatalog<HeroPlaylist>(
    enabled ? "/hero/playlist?area=home" : null,
  );

  const playlistUrls = useMemo(
    () =>
      (data?.items ?? [])
        .map((item) => heroSized(item.backdropUrl))
        .filter((url): url is string => Boolean(url)),
    [data?.items],
  );

  function commitLiveUrl(next: string | null) {
    backdropMemory.liveUrl = next;
    setLiveUrl(next);
  }

  function commitCachedUrl(next: string | null) {
    backdropMemory.cachedUrl = next;
    setCachedUrl(next);
  }

  function commitFrostedUrl(next: string | null) {
    backdropMemory.frostedUrl = next;
    setFrostedUrl(next);
  }

  useEffect(() => {
    function refresh() {
      setEnabled(currentAcrylicBackground());
      const cached = readCachedArt();
      if (cached) {
        commitCachedUrl(cached);
      }
    }
    refresh();
    window.addEventListener("atomix-acrylic", refresh);
    window.addEventListener("atomix-profile-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("atomix-acrylic", refresh);
      window.removeEventListener("atomix-profile-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  useEffect(() => {
    function onHeroArt(event: Event) {
      const detail = (event as CustomEvent<HeroArtDetail>).detail;
      const next = detail?.url ?? null;
      if (next && isPersistableArtUrl(next)) {
        writeCachedArt(next);
        if (backdropMemory.cachedUrl !== next) {
          commitCachedUrl(next);
        }
        if (backdropMemory.liveUrl !== next) {
          commitLiveUrl(next);
        }
        setDomTick((value) => value + 1);
        return;
      }
      // null = Hero desmontou; mantém cachedUrl / frostedUrl (sticky).
      commitLiveUrl(null);
    }

    function onRestore() {
      const cached = readCachedArt();
      if (cached && backdropMemory.cachedUrl !== cached) {
        commitCachedUrl(cached);
      }
      // Reaplica blob em memória se o React remountou sem state.
      if (backdropMemory.frostedUrl) {
        setFrostedUrl(backdropMemory.frostedUrl);
      }
      setDomTick((value) => value + 1);
    }

    window.addEventListener(HERO_ART_EVENT, onHeroArt);
    window.addEventListener(ACRYLIC_RESTORE_EVENT, onRestore);
    return () => {
      window.removeEventListener(HERO_ART_EVENT, onHeroArt);
      window.removeEventListener(ACRYLIC_RESTORE_EVENT, onRestore);
    };
  }, []);

  // Mantém o blob exibido vivo — evita revoke prematuro no frost cache.
  useEffect(() => {
    if (!frostedUrl) {
      return;
    }
    retainFrostedUrl(frostedUrl);
    return () => {
      releaseFrostedUrl(frostedUrl);
    };
  }, [frostedUrl]);

  // A imagem da Hero carrega depois do mount — tenta de novo um pouco.
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const timers = [400, 1200, 2800].map((ms) =>
      window.setTimeout(() => setDomTick((value) => value + 1), ms),
    );
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [enabled, liveUrl]);

  useEffect(() => {
    if (!enabled) {
      commitFrostedUrl(null);
      return;
    }

    const epoch = ++resolveEpochRef.current;
    let cancelled = false;

    async function resolveFrost() {
      const candidates = [liveUrl, cachedUrl, ...playlistUrls].filter(
        (url, index, list): url is string =>
          typeof url === "string" &&
          isPersistableArtUrl(url) &&
          list.indexOf(url) === index,
      );

      for (const candidate of candidates) {
        const frosted = await createFrostedArtUrl(candidate);
        if (cancelled || epoch !== resolveEpochRef.current) {
          return;
        }
        if (frosted) {
          if (backdropMemory.frostedUrl !== frosted) {
            commitFrostedUrl(frosted);
          } else {
            setFrostedUrl(frosted);
          }
          writeCachedArt(candidate);
          if (backdropMemory.cachedUrl !== candidate) {
            commitCachedUrl(candidate);
          }
          return;
        }
      }

      const fromDom = await createFrostedArtFromHeroDom();
      if (cancelled || epoch !== resolveEpochRef.current) {
        return;
      }
      if (fromDom) {
        if (backdropMemory.frostedUrl !== fromDom) {
          commitFrostedUrl(fromDom);
        } else {
          setFrostedUrl(fromDom);
        }
      }
    }

    void resolveFrost();
    return () => {
      cancelled = true;
    };
  }, [enabled, liveUrl, cachedUrl, playlistUrls, domTick]);

  if (!enabled) {
    return null;
  }

  return (
    <div className="page-backdrop" aria-hidden="true">
      {frostedUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="page-backdrop__image"
          src={frostedUrl}
          alt=""
          decoding="async"
          loading="eager"
          fetchPriority="low"
          onError={() => {
            // Blob quebrado: tenta regenerar sem apagar a memória até ter substituto.
            setDomTick((value) => value + 1);
          }}
        />
      ) : null}
      <div className="page-backdrop__veil" />
    </div>
  );
}
