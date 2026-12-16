"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useCardAppearance } from "@/components/card-appearance-provider";
import { CardMetaZone, cardHasVisibleMeta } from "@/components/card-meta";
import { CheckIcon, CloseIcon } from "@/components/icons";
import { MediaShell } from "@/components/media-context-menu";
import type { CatalogItem } from "@/lib/catalog";
import { titleHref, watchHref } from "@/lib/catalog";
import {
  cardAppearanceHasVisibleMeta,
  type CardAppearanceSettings,
} from "@/lib/card-appearance";
import { scheduleCatalogPrefetch } from "@/lib/use-catalog";
import { apiFetch, mediaSrc } from "@/lib/http";
import { imageAlreadyLoaded, rememberImage } from "@/lib/known-image";

export type CardProps = {
  item: CatalogItem;
  orientation?: "vertical" | "horizontal";
  preview?: boolean;
  continueWatching?: boolean;
  /** Sobrescreve a aparência global (Designer / prévia). */
  appearance?: CardAppearanceSettings;
};

async function dismissContinue(itemId: string, action: "reset" | "complete") {
  const path =
    action === "complete" ? "/playback/progress/complete" : "/playback/progress/hide";
  const response = await apiFetch(path, {
    method: "POST",
    body: JSON.stringify({ itemId }),
  });
  if (response.ok) {
    window.dispatchEvent(new Event("atomix-progress"));
  }
}

export function Card({
  item,
  orientation = "vertical",
  preview = false,
  continueWatching = false,
  appearance,
}: CardProps) {
  const globalAppearance = useCardAppearance();
  const settings = appearance ?? globalAppearance;
  const [failed, setFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const cancelPrefetchRef = useRef<(() => void) | null>(null);

  function armPrefetch() {
    cancelPrefetchRef.current?.();
    cancelPrefetchRef.current = scheduleCatalogPrefetch(item);
  }

  function disarmPrefetch() {
    cancelPrefetchRef.current?.();
    cancelPrefetchRef.current = null;
  }

  useEffect(
    () => () => {
      cancelPrefetchRef.current?.();
      cancelPrefetchRef.current = null;
    },
    [item.tmdbId, item.type],
  );
  const [busy, setBusy] = useState(false);
  const libraryId = item.libraryItemId ?? null;
  const catalogId =
    item.tmdbId > 0 ? `tmdb:${item.type}:${item.tmdbId}` : null;
  // Biblioteca local usa o arquivo; add-on/Discover usam id de catálogo pra editar arte.
  const itemId = libraryId ?? catalogId;
  const catalogOnly = !libraryId && Boolean(catalogId);
  const progressId = item.playItemId ?? item.libraryItemId;
  const iptvOnly = item.origin === "iptv" && !item.libraryItemId;
  const integrated = orientation === "horizontal" && Boolean(item.landscapeUrl);
  const raw =
    orientation === "horizontal"
      ? item.landscapeUrl ?? item.backdropUrl ?? item.posterUrl
      : item.posterUrl ?? item.landscapeUrl;
  const imageUrl = failed
    ? null
    : mediaSrc(raw, orientation === "horizontal" ? "shelf" : "card");
  const showLogo = settings.showLogo !== false;
  const logoSource =
    !showLogo || integrated || logoFailed || raw === item.posterUrl
      ? null
      : item.logoUrl;
  const logoUrl = logoSource ? mediaSrc(logoSource, "card") : null;
  const showMeta =
    cardAppearanceHasVisibleMeta(settings) && cardHasVisibleMeta(item, settings);
  useEffect(() => {
    setFailed(false);
  }, [raw]);
  useEffect(() => {
    setLogoFailed(false);
  }, [logoSource]);
  const className = `media-card media-card-${orientation}${
    continueWatching ? " is-continue" : ""
  }${preview ? " is-preview" : " media-card-link"}${showMeta ? " has-meta" : ""}`;

  function onDismiss(event: MouseEvent<HTMLButtonElement>, action: "reset" | "complete") {
    event.preventDefault();
    event.stopPropagation();
    if (!progressId || busy || preview) {
      return;
    }
    setBusy(true);
    void dismissContinue(progressId, action).finally(() => setBusy(false));
  }

  const metaTop = showMeta ? (
    <CardMetaZone item={item} settings={settings} zone="top" />
  ) : null;
  const metaBottom = showMeta ? (
    <CardMetaZone item={item} settings={settings} zone="bottom" />
  ) : null;
  const metaBelow = showMeta ? (
    <CardMetaZone item={item} settings={settings} zone="below" />
  ) : null;

  const image = (
    <div className="media-card-image">
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="media-card-photo"
          src={imageUrl}
          alt=""
          decoding="async"
          loading={imageAlreadyLoaded(imageUrl) ? "eager" : "lazy"}
          onLoad={() => rememberImage(imageUrl)}
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="media-card-fallback" aria-hidden="true" />
      )}
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="media-card-logo"
          src={logoUrl}
          alt=""
          decoding="async"
          onError={() => setLogoFailed(true)}
        />
      ) : null}
      {metaTop}
      {metaBottom}
      {continueWatching && !preview && progressId ? (
        <div className="continue-card-actions">
          <button
            type="button"
            className="continue-card-action"
            aria-label={`Marcar ${item.title} como assistido`}
            disabled={busy}
            onClick={(event) => onDismiss(event, "complete")}
          >
            <CheckIcon />
          </button>
          <button
            type="button"
            className="continue-card-action"
            aria-label={`Remover ${item.title} e recomeçar do início`}
            disabled={busy}
            onClick={(event) => onDismiss(event, "reset")}
          >
            <CloseIcon />
          </button>
        </div>
      ) : null}
      {typeof item.progress === "number" && item.progress > 0 ? (
        <span className="media-progress" aria-hidden="true">
          <span style={{ width: `${Math.round(item.progress * 100)}%` }} />
        </span>
      ) : null}
    </div>
  );

  if (preview) {
    return (
      <div className={className} aria-hidden="true">
        {image}
        {metaBelow}
      </div>
    );
  }

  // Continuar assistindo: clique abre a reprodução na hora (com retomada).
  // Nas demais prateleiras o card segue para a página do título.
  const href =
    continueWatching && progressId ? watchHref(progressId) : titleHref(item);
  const prefetchDetails = !(continueWatching && progressId);

  const body = (
    <Link
      href={href}
      className={className}
      title={item.title}
      onMouseEnter={prefetchDetails ? armPrefetch : undefined}
      onFocus={prefetchDetails ? armPrefetch : undefined}
      onMouseLeave={prefetchDetails ? disarmPrefetch : undefined}
      onBlur={prefetchDetails ? disarmPrefetch : undefined}
    >
      {image}
      {metaBelow}
      <span className="sr-only">{item.title}</span>
    </Link>
  );

  // Sem id editável (nem biblioteca nem TMDB): só o link do card.
  if (!itemId || preview) {
    return body;
  }

  return (
    <MediaShell
      target={{
        itemId,
        scope: item.type === "series" ? "series" : "movie",
        title: item.title,
        iptvOnly,
        catalogOnly,
      }}
      onRemoveContinue={
        continueWatching && progressId
          ? () => {
              void dismissContinue(progressId, "reset");
            }
          : undefined
      }
    >
      {body}
    </MediaShell>
  );
}
