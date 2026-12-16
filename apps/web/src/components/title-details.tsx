"use client";

import { AcrylicDetailsMark } from "@/components/acrylic-details-mark";
import { CatalogState } from "@/components/catalog-state";
import { CertificationBadge } from "@/components/certification-badge";
import { DetailTrailer } from "@/components/detail-trailer";
import { publishHeroArt } from "@/components/page-acrylic-backdrop";
import { Shelf } from "@/components/shelf";
import { DownloadButton } from "@/components/download-button";
import { PlayIcon, PlusIcon, SpeakerIcon, SpeakerMutedIcon } from "@/components/icons";
import { WatchButton, usePlayback } from "@/components/playback-provider";
import { SeriesEpisodes } from "@/components/series-episodes";
import { TechnicalInfoButton } from "@/components/technical-info";
import { TitleDetailsSkeleton } from "@/components/title-details-skeleton";
import type {
  CatalogItem,
  CatalogMediaType,
  TitleCastMember,
  TitleDetails,
} from "@/lib/catalog";
import { previewClipUrl, clampClipSeconds, clipSourceIds } from "@/lib/catalog";
import {
  LiveContentClip,
  prefersLiveContentClip,
} from "@/components/live-content-clip";
import { currentAcrylicBackground } from "@/lib/acrylic-client";
import {
  extractAmbientPalette,
  extractAmbientPaletteFromBillboardDom,
  type AmbientPalette,
} from "@/lib/acrylic-frost";
import { defaultSeasonNumber, nextSeasonWhen } from "@/lib/season-availability";
import { loadSeasonSources } from "@/lib/season-sources";
import {
  loadSimilarQuick,
  loadSimilarSources,
  mergeSimilarItems,
  peekSimilarQuick,
  prefetchSimilarQuick,
} from "@/lib/similar-shelf";
import { apiFetch, mediaSrc } from "@/lib/http";
import { imageAlreadyLoaded, rememberImage } from "@/lib/known-image";
import { useCatalog } from "@/lib/use-catalog";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";

function useAcrylicOn() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    function sync() {
      setOn(currentAcrylicBackground());
    }
    sync();
    window.addEventListener("atomix-acrylic", sync);
    window.addEventListener("atomix-profile-changed", sync);
    return () => {
      window.removeEventListener("atomix-acrylic", sync);
      window.removeEventListener("atomix-profile-changed", sync);
    };
  }, []);
  return on;
}

/** Publica a arte deste título para o fundo acrílico global (sem limpar no unmount — evita bug do F5). */
function usePublishTitleAcrylicArt(imageUrl: string | null) {
  useEffect(() => {
    if (!imageUrl) {
      return;
    }
    publishHeroArt(imageUrl);
  }, [imageUrl]);
}

/**
 * Fonte bem pequena da arte (TMDB w185 / artwork w=160).
 * No CSS ela vira 16×9 e estica — só sobra mancha de cor (sem logo/rosto).
 */
function ambientArtSrc(url: string) {
  return url
    .replace(/\/t\/p\/w\d+\//, "/t/p/w185/")
    .replace(/\/t\/p\/original\//, "/t/p/w185/")
    .replace(/([?&])w=\d+/i, "$1w=160");
}

/**
 * Paleta ambient no artigo (herdada pelo glow sobre o trailer).
 * Wash fica atrás; o glow CSS sobe para cima do vídeo.
 */
function useTitleAmbientPalette(imageUrl: string | null) {
  const acrylicOn = useAcrylicOn();
  const [palette, setPalette] = useState<AmbientPalette | null>(null);

  useEffect(() => {
    if (!acrylicOn || !imageUrl) {
      setPalette(null);
      return;
    }
    // Evita reutilizar cores do título anterior na navegação SPA.
    setPalette(null);
    let cancelled = false;
    void (async () => {
      const fromUrl =
        (await extractAmbientPalette(imageUrl)) ??
        (await extractAmbientPalette(ambientArtSrc(imageUrl)));
      if (cancelled) {
        return;
      }
      if (fromUrl) {
        setPalette(fromUrl);
        return;
      }
      // Aguarda o billboard pintar e reamostra com CORS (cache-bust).
      await new Promise((resolve) => window.setTimeout(resolve, 120));
      if (cancelled) {
        return;
      }
      const fromDom = await extractAmbientPaletteFromBillboardDom();
      if (!cancelled) {
        setPalette(fromDom);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [acrylicOn, imageUrl]);

  const style = (
    acrylicOn && palette
      ? {
          "--ambient-left": palette.left,
          "--ambient-right": palette.right,
          "--ambient-mid": palette.mid,
          "--ambient-deep": palette.deep,
        }
      : undefined
  ) as CSSProperties | undefined;

  // Com paleta aplicada, força promoção da camada ambient antes da 1ª rolagem.
  useEffect(() => {
    if (!style) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const node = document.querySelector(".movie-ambient");
      if (node instanceof HTMLElement) {
        void node.offsetHeight;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [style]);

  return {
    acrylicOn,
    active: Boolean(acrylicOn && imageUrl),
    imageUrl: acrylicOn ? imageUrl : null,
    style,
  };
}

/**
 * Iluminação da página (atrás de tudo): wash + glow + scrim.
 * Com paleta pronta, o wash com blur CSS some — ele é a maior causa
 * da trava na primeira rolagem (filter + scale enorme).
 */
function TitleAmbientBackdrop({
  imageUrl,
  paletteReady,
}: {
  imageUrl: string;
  paletteReady: boolean;
}) {
  return (
    <div className="movie-ambient" aria-hidden="true" data-palette={paletteReady ? "ready" : "pending"}>
      {!paletteReady ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="movie-ambient-wash"
          src={ambientArtSrc(imageUrl)}
          alt=""
          width={16}
          height={9}
          decoding="async"
        />
      ) : null}
      <div className="movie-ambient-glow" />
      <div className="movie-ambient-scrim" />
    </div>
  );
}

/** Ponte hero→elenco: entre billboard e body (acima do vídeo na junção). */
function TitleAmbientBridge() {
  return <div className="movie-ambient-bridge" aria-hidden="true" />;
}

/** Overlay suave só no billboard (acima do vídeo) — sem wash/imagem. */
function TitleAmbientGlowOverlay() {
  return (
    <div className="movie-ambient-glow movie-ambient-glow--hero" aria-hidden="true" />
  );
}

export function TitleDetailsView({
  type,
  id,
}: {
  type: CatalogMediaType;
  id: number;
}) {
  const valid = Number.isFinite(id);
  const remote = useCatalog<TitleDetails>(
    valid ? `/titles/${type}/${id}` : null,
  );
  const title = remote.data;

  // Dispara a fase 1 de similares junto com a ficha (não espera a ficha terminar).
  useEffect(() => {
    if (!valid || type !== "movie" || !(id > 0)) {
      return;
    }
    prefetchSimilarQuick("movie", id);
  }, [valid, type, id]);

  if (remote.status === "loading" && !title) {
    return <TitleDetailsSkeleton type={type} />;
  }

  if (!valid) {
    return (
      <CatalogState
        status="error"
        message="Identificador de título inválido."
        empty={false}
        emptyMessage="Este título não foi encontrado."
      >
        {null}
      </CatalogState>
    );
  }

  return (
    <CatalogState
      status={remote.status}
      message={remote.message}
      empty={remote.status === "ok" && !title}
      emptyMessage="Este título não foi encontrado."
      onRetry={remote.retry}
    >
      {title ? (
        title.type === "movie" ? (
          <MovieDetails title={title} />
        ) : (
          <SeriesDetails title={title} />
        )
      ) : null}
    </CatalogState>
  );
}

function MovieDetails({ title }: { title: TitleDetails }) {
  const backdrop = title.backdropUrl ?? title.landscapeUrl;
  const itemId =
    title.playable
      ? title.preferredItemId ?? preferredSourceId(title.sources)
      : null;
  // Trecho: progressive-first (como a Hero). Assistir continua em preferredItemId.
  const rankedClipIds = clipSourceIds(title.sources);
  const highlightClipIds = title.playable
    ? rankedClipIds.length > 0
      ? rankedClipIds
      : itemId
        ? [itemId]
        : []
    : [];
  const logo = mediaSrc(title.logoUrl, "detail") ?? title.logoUrl;
  const poster = mediaSrc(backdrop, "hero") ?? backdrop;
  const meta = [...title.genres.slice(0, 2).map((genre) => genre.name), title.year]
    .filter(Boolean)
    .join(" • ");
  const cast = title.cast ?? [];
  const reduceMotion = usePrefersReducedMotion();
  const highlight = useHighlightMode();
  const ambient = useTitleAmbientPalette(poster);
  usePublishTitleAcrylicArt(poster);

  return (
    <article className="movie-details is-ready" style={ambient.style}>
      <AcrylicDetailsMark />
      {ambient.imageUrl ? (
        <TitleAmbientBackdrop
          imageUrl={ambient.imageUrl}
          paletteReady={Boolean(ambient.style)}
        />
      ) : null}
      <section className="movie-billboard" aria-label={title.title}>
        <BillboardBackground
          image={poster}
          mode={highlightMotion(highlight, reduceMotion)}
          startWithSound={highlight.audioEnabled}
          clipIds={highlightClipIds}
          playSeconds={highlight.clipSeconds}
          volume={highlight.volume}
          videoId={reduceMotion || highlight.titlePresentation === "image" ? null : title.youtubeKey}
          videoTitle={title.trailerName || `Trailer de ${title.title}`}
        />
        {ambient.active ? <TitleAmbientGlowOverlay /> : null}
        <div className="movie-billboard-shade" />
        <div className="movie-billboard-content">
          <TitleMark title={title.title} logo={logo} />
          <p className="movie-meta">
            {title.year ? <span>{title.year}</span> : null}
            {title.runtimeMinutes ? (
              <span>{formatRuntime(title.runtimeMinutes)}</span>
            ) : null}
            {title.certification ? <CertificationBadge value={title.certification} /> : null}
            {title.availabilityLabel ? (
              <span className="series-status">{title.availabilityLabel}</span>
            ) : null}
          </p>
          {title.genres.length > 0 ? (
            <p className="movie-genres">
              {title.genres.map((genre) => genre.name).join(", ")}
            </p>
          ) : null}
          <p className="movie-overview">{briefOverview(title.overview)}</p>
          <div className="hero-actions movie-billboard-actions">
            {itemId ? (
              <WatchButton
                className="button button-play"
                itemId={itemId}
                title={title.title}
                meta={meta}
              >
                <PlayIcon />
                Assistir
              </WatchButton>
            ) : (
              <span className="empty-note">
                Nenhuma fonte de reprodução disponível agora (biblioteca, IPTV ou addons).
              </span>
            )}
            <TechnicalInfoButton files={localFiles(title)} />
            <FavoriteButton type="movie" tmdbId={title.tmdbId} title={title.title} />
            {itemId ? <DownloadButton itemId={itemId} kind="movie" /> : null}
          </div>
        </div>
      </section>
      {ambient.active ? <TitleAmbientBridge /> : null}
      <section className="movie-details-body">
        {cast.length > 0 ? <CastRow people={cast} /> : null}
        <SimilarShelf
          href={title.tmdbId > 0 ? `/titles/movie/${title.tmdbId}/similar` : null}
          title="Filmes similares"
          currentId={title.tmdbId}
          type="movie"
        />
      </section>
    </article>
  );
}

function CastPhoto({ person }: { person: TitleCastMember }) {
  const [failed, setFailed] = useState(false);
  const src = mediaSrc(person.photoUrl, "thumb") ?? person.photoUrl;
  if (!src || failed) {
    return (
      <span className="cast-photo cast-photo-fallback" aria-hidden="true">
        {person.name.slice(0, 1)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="cast-photo" src={src} alt="" onError={() => setFailed(true)} />
  );
}

function CastPerson({ person }: { person: TitleCastMember }) {
  return (
    <div className="cast-person">
      <CastPhoto person={person} />
      <strong>{person.name}</strong>
      {person.character ? <em className="cast-character">{person.character}</em> : null}
    </div>
  );
}

function CastRow({ people }: { people: TitleCastMember[] }) {
  const listRef = useRef<HTMLUListElement>(null);
  const drag = useRef({ active: false, startX: 0, scroll: 0, moved: false });
  const [full, setFull] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!full) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setFull(false);
      }
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [full]);

  function onPointerDown(event: ReactPointerEvent<HTMLUListElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest("a, button")) {
      return;
    }
    const list = listRef.current;
    if (!list) {
      return;
    }
    drag.current = {
      active: true,
      startX: event.clientX,
      scroll: list.scrollLeft,
      moved: false,
    };
    list.setPointerCapture(event.pointerId);
    list.classList.add("is-dragging");
  }

  function onPointerMove(event: ReactPointerEvent<HTMLUListElement>) {
    const list = listRef.current;
    if (!drag.current.active || !list) {
      return;
    }
    const delta = event.clientX - drag.current.startX;
    if (Math.abs(delta) > 4) {
      drag.current.moved = true;
    }
    list.scrollLeft = drag.current.scroll - delta;
  }

  function endDrag(event: ReactPointerEvent<HTMLUListElement>) {
    const list = listRef.current;
    drag.current.active = false;
    list?.classList.remove("is-dragging");
    if (list?.hasPointerCapture(event.pointerId)) {
      list.releasePointerCapture(event.pointerId);
    }
  }

  return (
    <section className="movie-cast" aria-label="Elenco">
      <div className="movie-cast-head">
        <h2>Elenco</h2>
        {people.length > 1 ? (
          <button type="button" className="cast-more" onClick={() => setFull(true)}>
            Elenco completo
          </button>
        ) : null}
      </div>
      <ul
        ref={listRef}
        className="movie-cast-list"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(event) => {
          if (!drag.current.moved) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          drag.current.moved = false;
        }}
      >
        {people.map((person) => (
          <li key={person.id}>
            <CastPerson person={person} />
          </li>
        ))}
      </ul>
      {full && mounted
        ? createPortal(
            <div className="cast-dialog" role="presentation">
              <button
                type="button"
                className="cast-dialog-backdrop"
                aria-label="Fechar elenco"
                onClick={() => setFull(false)}
              />
              <div
                className="cast-dialog-panel"
                role="dialog"
                aria-modal="true"
                aria-label="Elenco completo"
              >
                <div className="movie-cast-head">
                  <h2>Elenco</h2>
                  <button type="button" className="cast-more" onClick={() => setFull(false)}>
                    Fechar
                  </button>
                </div>
                <ul className="cast-dialog-list">
                  {people.map((person) => (
                    <li key={person.id}>
                      <CastPerson person={person} />
                    </li>
                  ))}
                </ul>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}

function SeriesDetails({ title }: { title: TitleDetails }) {
  const backdrop = title.backdropUrl ?? title.landscapeUrl;
  const art = mediaSrc(backdrop, "hero") ?? backdrop;
  const logo = mediaSrc(title.logoUrl, "detail") ?? title.logoUrl;
  const cast = title.cast ?? [];
  const watchTarget = useSeriesWatchTarget(title);
  const rankedClipIds = clipSourceIds(title.sources);
  const highlightClipIds =
    rankedClipIds.length > 0
      ? rankedClipIds
      : watchTarget.itemId
        ? [watchTarget.itemId]
        : [];
  const reduceMotion = usePrefersReducedMotion();
  const highlight = useHighlightMode();
  const ambient = useTitleAmbientPalette(art);
  usePublishTitleAcrylicArt(art);
  const seasonCount =
    title.seasonCount ??
    title.seasonSummaries?.length ??
    (title.seasons.length > 0 ? title.seasons.length : null);

  return (
    <article className="movie-details is-ready" style={ambient.style}>
      <AcrylicDetailsMark />
      {ambient.imageUrl ? (
        <TitleAmbientBackdrop
          imageUrl={ambient.imageUrl}
          paletteReady={Boolean(ambient.style)}
        />
      ) : null}
      <section className="movie-billboard" aria-label={title.title}>
        <BillboardBackground
          image={art}
          mode={highlightMotion(highlight, reduceMotion)}
          startWithSound={highlight.audioEnabled}
          clipIds={highlightClipIds}
          playSeconds={highlight.clipSeconds}
          volume={highlight.volume}
          videoId={reduceMotion || highlight.titlePresentation === "image" ? null : title.youtubeKey}
          videoTitle={title.trailerName || `Trailer de ${title.title}`}
        />
        {ambient.active ? <TitleAmbientGlowOverlay /> : null}
        <div className="movie-billboard-shade" />
        <div className="movie-billboard-content">
          <TitleMark title={title.title} logo={logo} />
          <p className="movie-meta">
            {title.year ? <span>{title.year}</span> : null}
            {seasonCount ? (
              <span>
                {seasonCount === 1 ? "1 temporada" : `${seasonCount} temporadas`}
              </span>
            ) : null}
            {title.certification ? <CertificationBadge value={title.certification} /> : null}
            {title.seriesStatus ? <span className="series-status">{title.seriesStatus}</span> : null}
            {title.availabilityLabel ? (
              <span className="series-status">{title.availabilityLabel}</span>
            ) : null}
          </p>
          {title.nextSeason ? (
            <p className="next-season">
              <span>Próxima temporada</span>
              <strong>{title.nextSeason.season}ª temporada</strong>
              <span>{nextSeasonWhen(title.nextSeason)}</span>
            </p>
          ) : null}
          {title.genres.length > 0 ? (
            <p className="movie-genres">
              {title.genres.map((genre) => genre.name).join(", ")}
            </p>
          ) : null}
          <p className="movie-overview">{briefOverview(title.overview)}</p>
          <div className="hero-actions movie-billboard-actions">
            {watchTarget.itemId ? (
              <WatchButton
                className="button button-play"
                itemId={watchTarget.itemId}
                title={title.title}
                meta={episodeMeta(watchTarget.season ?? 1, watchTarget.episode)}
              >
                <PlayIcon />
                Assistir
              </WatchButton>
            ) : watchTarget.status === "loading" ? (
              <button type="button" className="button button-play" disabled aria-busy="true">
                <PlayIcon />
                Preparando…
              </button>
            ) : (
              <span className="empty-note">
                Esta série ainda não tem episódios disponíveis na biblioteca nem em fontes externas.
              </span>
            )}
            <TechnicalInfoButton files={localFiles(title)} />
            <FavoriteButton type="series" tmdbId={title.tmdbId} title={title.title} />
          </div>
        </div>
      </section>
      {ambient.active ? <TitleAmbientBridge /> : null}
      <section className="movie-details-body">
        {cast.length > 0 ? <CastRow people={cast} /> : null}
        <SeriesEpisodes title={title} />
      </section>
    </article>
  );
}

/**
 * Assistir na ficha: local na hora; addon resolve o 1º episódio via /sources
 * sem depender da grade completa nem travar a abertura da página.
 */
function useSeriesWatchTarget(title: TitleDetails): {
  itemId: string | null;
  season: number | null;
  episode: number | null;
  status: "ready" | "loading" | "empty";
} {
  const immediate = firstPlayableEpisode(title);
  const needsRemote =
    !immediate?.itemId && title.hasExternalSource === true && title.tmdbId > 0;
  const [remote, setRemote] = useState<{
    itemId: string;
    season: number;
    episode: number | null;
  } | null>(null);
  const [loading, setLoading] = useState(needsRemote);

  useEffect(() => {
    setRemote(null);
    setLoading(needsRemote);
  }, [title.tmdbId, needsRemote]);

  useEffect(() => {
    if (!needsRemote) {
      setLoading(false);
      return;
    }
    const season = defaultSeasonNumber(title);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 90_000);
    setLoading(true);
    void (async () => {
      try {
        const payload = await loadSeasonSources(title.tmdbId, season, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        const first = [...(payload.episodes ?? [])]
          .filter((episode) => episode.itemId)
          .sort((left, right) => left.episode - right.episode)[0];
        if (first?.itemId) {
          setRemote({
            itemId: first.itemId,
            season: payload.season || season,
            episode: first.episode,
          });
        }
      } catch {
        /* addon offline / abort */
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [needsRemote, title]);

  if (immediate?.itemId) {
    return {
      itemId: immediate.itemId,
      season: immediate.season ?? 1,
      episode: immediate.episode ?? null,
      status: "ready",
    };
  }
  if (remote?.itemId) {
    return {
      itemId: remote.itemId,
      season: remote.season,
      episode: remote.episode,
      status: "ready",
    };
  }
  if (loading) {
    return { itemId: null, season: null, episode: null, status: "loading" };
  }
  return { itemId: null, season: null, episode: null, status: "empty" };
}

function TitleMark({ title, logo }: { title: string; logo?: string | null }) {
  const [logoLoaded, setLogoLoaded] = useState(false);

  useEffect(() => {
    setLogoLoaded(false);
  }, [logo]);

  return (
    <div className="movie-title-mark">
      <h1 className={logo && logoLoaded ? "sr-only" : "movie-title-fallback"}>
        {title}
      </h1>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={`movie-logo${logoLoaded ? " is-loaded" : ""}`}
          src={logo}
          alt=""
          onLoad={() => setLogoLoaded(true)}
          onError={() => setLogoLoaded(false)}
        />
      ) : null}
    </div>
  );
}

function SimilarShelf({
  href,
  title,
  currentId,
  type,
}: {
  href: string | null;
  title: string;
  currentId: number;
  type: "movie" | "series";
}) {
  const requestGen = useRef(0);
  const cached = href ? peekSimilarQuick(type, currentId) : null;
  const [items, setItems] = useState<CatalogItem[]>(() =>
    cached
      ? mergeSimilarItems([], cached.items, { type, currentId })
      : [],
  );
  const [status, setStatus] = useState<"loading" | "ok" | "error">(() =>
    cached ? "ok" : href ? "loading" : "ok",
  );
  const [enriching, setEnriching] = useState(false);

  useEffect(() => {
    if (!href || !(currentId > 0)) {
      setItems([]);
      setStatus("ok");
      setEnriching(false);
      return;
    }

    const generation = ++requestGen.current;
    const controller = new AbortController();
    const peek = peekSimilarQuick(type, currentId);
    if (peek) {
      setItems(mergeSimilarItems([], peek.items, { type, currentId }));
      setStatus("ok");
    } else {
      setItems([]);
      setStatus("loading");
    }
    setEnriching(false);

    void (async () => {
      try {
        const quick = await loadSimilarQuick(type, currentId, controller.signal);
        if (generation !== requestGen.current) {
          return;
        }
        const next = mergeSimilarItems([], quick.items, { type, currentId });
        setItems(next);
        setStatus("ok");

        if (!quick.pendingSources) {
          setEnriching(false);
          return;
        }

        setEnriching(true);
        try {
          const sources = await loadSimilarSources(
            type,
            currentId,
            controller.signal,
          );
          if (generation !== requestGen.current) {
            return;
          }
          setItems((current) =>
            mergeSimilarItems(current, sources.items, { type, currentId }),
          );
        } catch (error) {
          if (controller.signal.aborted) {
            return;
          }
          // Complemento falhou: mantém a fase 1 já exibida.
        } finally {
          if (generation === requestGen.current) {
            setEnriching(false);
          }
        }
      } catch (error) {
        if (controller.signal.aborted || generation !== requestGen.current) {
          return;
        }
        setStatus("error");
        setEnriching(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [href, currentId, type]);

  const loading = Boolean(href) && status === "loading" && items.length === 0;

  return (
    <div className="movie-similar">
      {items.length > 0 ? (
        <>
          <Shelf id={`similares-${currentId}`} title={title} items={items} />
          {enriching ? (
            <p className="empty-note movie-similar-enriching">
              Procurando mais títulos semelhantes disponíveis…
            </p>
          ) : null}
        </>
      ) : (
        <section>
          <h2>{title}</h2>
          <p className="empty-note">
            {status === "error"
              ? "Não foi possível carregar os títulos semelhantes."
              : loading
                ? "Buscando títulos semelhantes disponíveis…"
                : "Nenhum título semelhante disponível para assistir agora."}
          </p>
        </section>
      )}
    </div>
  );
}

function briefOverview(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) {
    return "Sinopse indisponível para este título.";
  }
  const limit = 280;
  if (clean.length <= limit) {
    return clean;
  }
  const slice = clean.slice(0, limit + 1);
  const sentenceEnd = Math.max(
    slice.lastIndexOf("."),
    slice.lastIndexOf("!"),
    slice.lastIndexOf("?"),
  );
  if (sentenceEnd >= 80) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }
  const wordEnd = slice.lastIndexOf(" ");
  if (wordEnd >= 80) {
    return slice.slice(0, wordEnd).trim();
  }
  return clean;
}

function highlightMotion(
  highlight: { mode: "clip" | "trailer" | null; titlePresentation: "image" | "excerpt" },
  reduceMotion: boolean,
) {
  if (reduceMotion || highlight.titlePresentation === "image") {
    return null;
  }
  return highlight.mode;
}

function BillboardBackground({
  image,
  mode,
  startWithSound,
  clipIds,
  playSeconds,
  volume,
  videoId,
  videoTitle,
}: {
  image: string | null;
  mode: "clip" | "trailer" | null;
  startWithSound: boolean;
  clipIds?: string[];
  playSeconds: number;
  volume: number;
  videoId?: string | null;
  videoTitle: string;
}) {
  const ids = (clipIds ?? []).filter(Boolean);
  if (mode === "clip" && ids.length > 0) {
    return (
      <DetailClip
        key={`${ids.join("|")}-${playSeconds}`}
        clipIds={ids}
        seconds={playSeconds}
        volume={volume}
        startWithSound={startWithSound}
        image={image}
      />
    );
  }
  if (mode === "trailer" && videoId) {
    return <DetailTrailer videoId={videoId} title={videoTitle} image={image} startWithSound={startWithSound} />;
  }
  return <BillboardStill image={image} />;
}

function BillboardStill({ image }: { image?: string | null }) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(() =>
    Boolean(image && imageAlreadyLoaded(image)),
  );

  useEffect(() => {
    if (!image) {
      setLoaded(false);
      return;
    }
    if (imageAlreadyLoaded(image)) {
      setLoaded(true);
      publishHeroArt(image);
      return;
    }
    setLoaded(false);
    const node = imageRef.current;
    if (node?.complete && node.naturalWidth > 0) {
      rememberImage(image);
      setLoaded(true);
      publishHeroArt(image);
    }
  }, [image]);

  if (!image) {
    return <div className="movie-billboard-image" />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={image}
      ref={imageRef}
      className={`movie-billboard-image${loaded ? " is-loaded" : " is-pending"}`}
      src={image}
      alt=""
      onLoad={() => {
        rememberImage(image);
        setLoaded(true);
        publishHeroArt(image);
      }}
      onError={() => setLoaded(false)}
    />
  );
}

function useHighlightMode(): {
  mode: "clip" | "trailer" | null;
  playSeconds: number;
  clipSeconds: number;
  volume: number;
  audioEnabled: boolean;
  titlePresentation: "image" | "excerpt";
} {
  const remote = useCatalog<{
    playbackMode?: "clip" | "trailer";
    playSeconds?: number;
    clipSeconds?: number;
    volume?: number;
    audioEnabled?: boolean;
    titlePresentation?: "image" | "excerpt";
  }>("/hero/options");
  return {
    mode: remote.data?.playbackMode === "clip" ? "clip" : remote.data ? "trailer" : null,
    playSeconds: remote.data?.playSeconds ?? 25,
    clipSeconds: clampClipSeconds(remote.data?.clipSeconds),
    volume: remote.data?.volume ?? 35,
    audioEnabled: remote.data?.audioEnabled !== false,
    titlePresentation: remote.data?.titlePresentation === "image" ? "image" : "excerpt",
  };
}

function DetailClip({
  clipIds,
  seconds,
  volume,
  startWithSound,
  image,
}: {
  clipIds: string[];
  seconds: number;
  volume: number;
  startWithSound: boolean;
  image?: string | null;
}) {
  const [index, setIndex] = useState(0);
  const failedIds = useRef(new Set<string>());
  const itemId = clipIds[Math.min(index, clipIds.length - 1)] ?? null;
  const [phase, setPhase] = useState<"preview" | "live">(() =>
    itemId && prefersLiveContentClip(itemId) ? "live" : "preview",
  );
  const src = itemId && phase === "preview" ? previewClipUrl(itemId, seconds) : "";
  const videoRef = useRef<HTMLVideoElement>(null);
  const activeRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const [finished, setFinished] = useState(false);
  const [muted, setMuted] = useState(true);
  /** Still some só com frame real (playing + tempo avançado). */
  const [frameReady, setFrameReady] = useState(false);
  const { active: featureOn } = usePlayback();

  useEffect(() => {
    setIndex(0);
    failedIds.current = new Set();
    setFailed(false);
    setFinished(false);
  }, [clipIds.join("|"), seconds]);

  useEffect(() => {
    if (!itemId) {
      return;
    }
    setPhase(prefersLiveContentClip(itemId) ? "live" : "preview");
    setFrameReady(false);
    setFinished(false);
  }, [itemId]);

  useEffect(() => {
    if (phase !== "preview" || !src) {
      return;
    }
    const timer = window.setTimeout(() => setFinished(true), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [seconds, src, phase]);

  const advanceAfterFailure = () => {
    if (!itemId) {
      setFailed(true);
      setFrameReady(false);
      return;
    }
    // Preview local falhou: tenta o stream ao vivo da mesma fonte.
    if (phase === "preview") {
      setPhase("live");
      setFrameReady(false);
      return;
    }
    failedIds.current.add(itemId);
    const next = clipIds.findIndex(
      (id, position) => position > index && !failedIds.current.has(id),
    );
    if (next >= 0) {
      setIndex(next);
      setFrameReady(false);
      return;
    }
    setFailed(true);
    setFrameReady(false);
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video || failed || phase !== "preview" || !src) {
      return;
    }
    let active = true;
    activeRef.current = true;
    setFrameReady(false);
    video.src = src;
    video.muted = true;
    if (featureOn) {
      video.pause();
    } else {
      void video
        .play()
        .then(() => {
          if (!active) {
            return;
          }
          if (!startWithSound) {
            setMuted(true);
            return;
          }
          video.muted = false;
          video.volume = Math.min(1, Math.max(0, volume / 100));
          setMuted(video.muted);
        })
        .catch((error: unknown) => {
          if (!active) {
            return;
          }
          if (error instanceof DOMException && error.name === "AbortError") {
            return;
          }
          advanceAfterFailure();
        });
    }
    return () => {
      active = false;
      activeRef.current = false;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [failed, featureOn, src, startWithSound, volume, index, phase]);

  if (failed || finished || !itemId) {
    return image ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className="movie-billboard-image"
        src={image}
        alt=""
        onLoad={() => publishHeroArt(image)}
      />
    ) : (
      <div className="movie-billboard-image" />
    );
  }

  return (
    <div className="detail-trailer">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={`detail-trailer-still${frameReady ? " is-covered" : ""}`}
          src={image}
          alt=""
        />
      ) : null}
      {phase === "live" ? (
        <LiveContentClip
          key={`live-${itemId}`}
          itemId={itemId}
          seconds={seconds}
          volume={volume}
          startWithSound={startWithSound}
          className="movie-billboard-video"
          videoRef={videoRef}
          paused={featureOn}
          onMutedChange={setMuted}
          onFrameReady={() => setFrameReady(true)}
          onError={advanceAfterFailure}
          onFinished={() => setFinished(true)}
        />
      ) : (
        <video
          ref={videoRef}
          className="movie-billboard-video"
          autoPlay
          muted={muted}
          loop
          playsInline
          controls={false}
          onPlaying={(event) => {
            if (event.currentTarget.currentTime > 0) {
              setFrameReady(true);
            }
          }}
          onTimeUpdate={(event) => {
            if (frameReady) {
              return;
            }
            if (event.currentTarget.currentTime > 0) {
              setFrameReady(true);
            }
          }}
          onError={() => {
            if (!activeRef.current) {
              return;
            }
            advanceAfterFailure();
          }}
        />
      )}
      <div className="detail-trailer-controls">
        <button
          type="button"
          className="detail-trailer-sound"
          aria-pressed={!muted}
          aria-label={muted ? "Ativar som do trecho" : "Silenciar trecho"}
          onClick={() => {
            const video = videoRef.current;
            if (!video) {
              return;
            }
            video.muted = !video.muted;
            if (!video.muted) {
              video.volume = Math.min(1, Math.max(0, volume / 100));
            }
            setMuted(video.muted);
          }}
        >
          {muted ? <SpeakerMutedIcon /> : <SpeakerIcon />}
        </button>
      </div>
    </div>
  );
}

function FavoriteButton({
  type,
  tmdbId,
  title,
}: {
  type: CatalogMediaType;
  tmdbId: number;
  title: string;
}) {
  const [saved, setSaved] = useState(false);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    void apiFetch("/favorites")
      .then(async (response) => {
        if (!response.ok) {
          return [];
        }
        return (await response.json()) as Array<{ type: string; tmdbId: number }>;
      })
      .then((items) => {
        if (!cancelled) {
          setSaved(items.some((item) => item.type === type && item.tmdbId === tmdbId));
          setReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tmdbId, type]);

  async function toggle() {
    if (!ready || pending || tmdbId <= 0) {
      return;
    }
    const next = !saved;
    setPending(true);
    setSaved(next);
    setNotice("");
    try {
      const response = next
        ? await apiFetch("/favorites", {
            method: "PUT",
            body: JSON.stringify({ type, tmdbId, title }),
          })
        : await apiFetch(`/favorites/${type}/${tmdbId}`, { method: "DELETE" });
      if (!response.ok) {
        throw new Error("Não foi possível atualizar os favoritos.");
      }
      setNotice(next ? "Adicionado aos favoritos." : "Removido dos favoritos.");
      window.dispatchEvent(new Event("atomix-favorites"));
    } catch {
      setSaved(!next);
      setNotice("Não foi possível atualizar os favoritos.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={`favorite-button${saved ? " is-saved" : ""}`}
        aria-pressed={saved}
        aria-label={saved ? "Remover dos favoritos" : "Adicionar aos favoritos"}
        title={saved ? "Remover dos favoritos" : "Adicionar aos favoritos"}
        disabled={!ready || pending}
        onClick={() => void toggle()}
      >
        <PlusIcon />
      </button>
      <span className="sr-only" role="status">
        {notice}
      </span>
    </>
  );
}

function usePrefersReducedMotion() {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduceMotion(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  return reduceMotion;
}

function sourcePriority(source: { origin?: string; itemId: string }) {
  const origin =
    source.origin ??
    (source.itemId.startsWith("addon:")
      ? "addon"
      : source.itemId.startsWith("iptv:")
        ? "iptv"
        : "local");
  if (origin === "local") {
    return 0;
  }
  if (origin === "addon") {
    return 1;
  }
  return 2;
}

function firstPlayableEpisode(title: TitleDetails) {
  // Preferir episódio com fonte local; depois addon; entre iguais, menor temporada/episódio.
  const ranked = [...title.sources]
    .filter((source) => Boolean(source.itemId))
    .sort((left, right) => {
      const byOrigin = sourcePriority(left) - sourcePriority(right);
      if (byOrigin !== 0) {
        return byOrigin;
      }
      const season = (left.season ?? 1) - (right.season ?? 1);
      if (season !== 0) {
        return season;
      }
      return (left.episode ?? 0) - (right.episode ?? 0);
    });
  const preferred = ranked[0];
  if (preferred) {
    return {
      itemId: preferred.itemId,
      episode: preferred.episode,
      fileName: preferred.fileName,
      title: preferred.title,
      season: preferred.season ?? 1,
    };
  }
  for (const season of title.seasons) {
    const episode = [...season.episodes].sort(
      (left, right) => (left.episode ?? 0) - (right.episode ?? 0),
    )[0];
    if (episode?.itemId) {
      return { ...episode, season: season.season };
    }
  }
  if (title.preferredItemId) {
    return {
      itemId: title.preferredItemId,
      episode: 1,
      fileName: "",
      title: title.title,
      season: 1,
    };
  }
  return null;
}

function preferredSourceId(sources: TitleDetails["sources"]) {
  const ranked = [...sources].sort(
    (left, right) => sourcePriority(left) - sourcePriority(right),
  );
  return ranked[0]?.itemId ?? null;
}

function localFiles(title: TitleDetails) {
  const files: Array<{ itemId: string; label: string }> = [];
  for (const season of title.seasons) {
    for (const episode of season.episodes) {
      files.push({
        itemId: episode.itemId,
        label: episode.episode
          ? `Temporada ${season.season}, episódio ${episode.episode}`
          : episode.fileName,
      });
    }
  }
  for (const source of title.sources) {
    if (files.some((file) => file.itemId === source.itemId)) {
      continue;
    }
    files.push({
      itemId: source.itemId,
      label: source.episode
        ? `Temporada ${source.season ?? "?"}, episódio ${source.episode}`
        : source.fileName,
    });
  }
  return files;
}

function episodeMeta(season: number, episode: number | null) {
  if (!episode) {
    return `Temporada ${season}`;
  }
  return `Temporada ${season} • Episódio ${episode}`;
}

function formatRuntime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) {
    return `${rest} min`;
  }
  return rest ? `${hours}h ${rest}min` : `${hours}h`;
}
