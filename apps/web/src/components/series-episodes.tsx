"use client";

import { useEffect, useId, useRef, useState } from "react";
import { DownloadButton } from "@/components/download-button";
import { PlayIcon } from "@/components/icons";
import { MediaShell } from "@/components/media-context-menu";
import { WatchButton } from "@/components/playback-provider";
import type { SeasonEpisode, TitleDetails } from "@/lib/catalog";
import { mediaSrc } from "@/lib/http";
import {
  buildSeasonChoices,
  defaultSeasonNumber,
  localSeasonCountsFromTitle,
  localToday,
  seasonChoiceLabel,
  seasonChoiceSelectable,
  type SeasonChoice,
} from "@/lib/season-availability";
import {
  loadSeasonSources,
  mergeSeasonSourcePatches,
  type SeasonSourcePatch,
} from "@/lib/season-sources";
import { useCatalog } from "@/lib/use-catalog";

type SeasonPayload = {
  season: number;
  episodes: SeasonEpisode[];
  expectedCount?: number | null;
  sourcesPending?: boolean;
};

export function SeriesEpisodes({ title }: { title: TitleDetails }) {
  const hasExternalSource = title.hasExternalSource === true;
  const seasons = buildSeasonChoices({
    local: localSeasonCountsFromTitle(title),
    official: title.seasonSummaries ?? [],
    today: localToday(),
    hasExternalSource,
  });
  const [season, setSeason] = useState(() => defaultSeasonNumber(title));
  const [open, setOpen] = useState(false);
  const [sourcePatches, setSourcePatches] = useState<SeasonSourcePatch[]>([]);
  const [sourcesStatus, setSourcesStatus] = useState<"idle" | "loading" | "ok" | "error">(
    "idle",
  );
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = seasons.find((item) => item.season === season) ?? seasons[0];
  // Com TMDB, sempre carrega a temporada. "Ausente" só descreve arquivos locais —
  // não pode bloquear a grade quando há add-on/IPTV ou metadados oficiais.
  const canBrowseOfficial = Boolean(selected && title.tmdbId > 0);
  const canOpenLocalOnly = Boolean(
    selected && title.tmdbId <= 0 && seasonChoiceSelectable(selected),
  );
  const canOpen = canBrowseOfficial || canOpenLocalOnly;
  const remote = useCatalog<SeasonPayload>(
    canBrowseOfficial ? `/titles/series/${title.tmdbId}/season/${season}` : null,
  );

  useEffect(() => {
    setSourcePatches([]);
    setSourcesStatus("idle");
  }, [season, title.tmdbId]);

  useEffect(() => {
    if (!canBrowseOfficial || !hasExternalSource) {
      return;
    }
    if (remote.status !== "ok" || remote.data?.season !== season) {
      return;
    }
    const pending =
      remote.data.sourcesPending === true ||
      remote.data.episodes.some((episode) => !episode.itemId);
    if (!pending) {
      setSourcesStatus("ok");
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 90_000);
    setSourcesStatus("loading");

    void (async () => {
      try {
        const payload = await loadSeasonSources(title.tmdbId, season, controller.signal);
        if (controller.signal.aborted || payload.season !== season) {
          return;
        }
        setSourcePatches(payload.episodes ?? []);
        setSourcesStatus("ok");
      } catch {
        if (controller.signal.aborted) {
          return;
        }
        setSourcesStatus("error");
      }
    })();

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    canBrowseOfficial,
    hasExternalSource,
    remote.status,
    remote.data,
    season,
    title.tmdbId,
  ]);

  const baseEpisodes = canOpen
    ? remote.data?.season === season
      ? remote.data.episodes
      : localEpisodes(title, season)
    : [];
  const episodes =
    sourcePatches.length > 0
      ? mergeSeasonSourcePatches(baseEpisodes, sourcePatches)
      : baseEpisodes;
  const seasonItemId = episodes.find((episode) => episode.itemId)?.itemId ?? null;
  const availableCount = episodes.filter((episode) => episode.itemId).length;
  const expectedCount =
    remote.data?.season === season && (remote.data.expectedCount ?? 0) > 0
      ? remote.data.expectedCount
      : selected?.expectedCount;
  const incomplete = expectedCount != null && expectedCount > availableCount;
  const seekingSources =
    hasExternalSource &&
    sourcesStatus === "loading" &&
    episodes.some((episode) => !episode.itemId);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (seasons.length === 0) {
    return null;
  }

  return (
    <section className="series-episodes" aria-label="Episódios">
      <div className="series-episodes-head">
        <div>
          <h2>Episódios</h2>
        </div>
        <div className="series-episodes-tools">
        <div className="season-picker" ref={rootRef}>
          <button
            type="button"
            className="season-picker-button"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen((value) => !value)}
          >
            {selected?.name ?? `Temporada ${season}`}
          </button>
          {open ? (
            <ul className="season-picker-menu" id={menuId} role="listbox">
              {seasons.map((item) => (
                <li key={item.season}>
                  <SeasonOption
                    item={item}
                    selected={item.season === season}
                    allowBrowse={title.tmdbId > 0 || hasExternalSource}
                    onSelect={() => {
                      setSeason(item.season);
                      setOpen(false);
                    }}
                  />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {seasonItemId ? (
          <MediaShell
            target={{
              itemId: seasonItemId,
              scope: "season",
              title: selected?.name ?? `Temporada ${season}`,
            }}
          >
            <span className="season-image-target">Imagem da temporada</span>
          </MediaShell>
        ) : null}
        </div>
      </div>
      {canOpen && incomplete && expectedCount ? (
        <p className="season-gap">
          Temporada incompleta · {availableCount} de {expectedCount}
        </p>
      ) : null}
      {canOpen && seekingSources ? (
        <p className="season-gap" role="status">
          Buscando fontes do addon…
        </p>
      ) : null}
      {canOpen && episodes.length > 0 ? (
        <ul className="episode-list">
          {episodes.map((episode) => (
            <li key={`${season}-${episode.episode}`}>
              <EpisodeCard
                episode={episode}
                seriesTitle={title.title}
                season={season}
                seekingSource={seekingSources && !episode.itemId}
              />
            </li>
          ))}
        </ul>
      ) : canOpen && remote.status === "loading" ? (
        <p className="empty-note">Carregando episódios…</p>
      ) : canOpen ? (
        <p className="empty-note">Nenhum episódio encontrado nesta temporada.</p>
      ) : null}
    </section>
  );
}

function EpisodeCard({
  episode,
  seriesTitle,
  season,
  seekingSource = false,
}: {
  episode: SeasonEpisode;
  seriesTitle: string;
  season: number;
  seekingSource?: boolean;
}) {
  const still = mediaSrc(episode.stillUrl, "card") ?? episode.stillUrl;
  const body = (
    <>
      <span className="episode-still-wrap">
        {still ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={still}
            className="episode-still"
            src={still}
            alt=""
            loading="lazy"
            decoding="async"
          />
        ) : (
          <span className="episode-still episode-still-empty" aria-hidden="true" />
        )}
        {episode.itemId ? (
          <span className="episode-play" aria-hidden="true">
            <PlayIcon />
          </span>
        ) : null}
        {typeof episode.progress === "number" && episode.progress > 0 ? (
          <span className="media-progress" aria-hidden="true">
            <span style={{ width: `${Math.round(episode.progress * 100)}%` }} />
          </span>
        ) : null}
      </span>
      <span className="episode-main">
        <span className="episode-heading">
          <span className="episode-title-group">
            <span className="episode-index">
              T{season} · E{episode.episode}
            </span>
            <strong className="episode-title">
              {episode.title || `Episódio ${episode.episode}`}
            </strong>
            {episode.itemId ? null : (
              <span className="episode-missing">
                {seekingSource ? "Buscando…" : "Ausente"}
              </span>
            )}
          </span>
          {episode.itemId || !episode.runtimeMinutes ? null : (
            <span className="episode-runtime">{episode.runtimeMinutes} min</span>
          )}
        </span>
        {episode.overview ? <span className="episode-overview">{episode.overview}</span> : null}
      </span>
    </>
  );

  if (!episode.itemId) {
    return <article className="episode-card is-missing">{body}</article>;
  }

  return (
    <MediaShell
      target={{
        itemId: episode.itemId,
        scope: "episode",
        title: episode.title || `Episódio ${episode.episode}`,
      }}
    >
      <article className="episode-card is-available">
        <WatchButton
          className="episode-card-play"
          itemId={episode.itemId}
          title={seriesTitle}
          meta={`Temporada ${season} • Episódio ${episode.episode}`}
          startSeconds={(episode.resumeSeconds ?? 0) > 1 ? episode.resumeSeconds ?? undefined : undefined}
        >
          {body}
        </WatchButton>
        <div className="episode-side">
          {episode.runtimeMinutes ? (
            <span className="episode-runtime">{episode.runtimeMinutes} min</span>
          ) : null}
          <DownloadButton
            itemId={episode.itemId}
            kind="episode"
            episodeTitle={episode.title}
          />
        </div>
      </article>
    </MediaShell>
  );
}

function SeasonOption({
  item,
  selected,
  allowBrowse,
  onSelect,
}: {
  item: SeasonChoice;
  selected: boolean;
  allowBrowse: boolean;
  onSelect: () => void;
}) {
  const locked = item.availability === "absent" && !allowBrowse;
  const tone =
    item.availability === "absent"
      ? "is-absent"
      : item.availability === "external"
        ? "is-external"
        : item.availability === "partial"
          ? "is-partial"
          : undefined;
  return (
    <button
      type="button"
      role="option"
      className={tone}
      aria-selected={selected}
      aria-disabled={locked}
      disabled={locked}
      onClick={() => {
        if (!locked) {
          onSelect();
        }
      }}
    >
      <span>{item.name}</span>
      <span>{seasonChoiceLabel(item)}</span>
    </button>
  );
}

function localEpisodes(title: TitleDetails, season: number): SeasonEpisode[] {
  const found = title.seasons.find((item) => item.season === season);
  return (found?.episodes ?? [])
    .filter((episode) => episode.episode != null)
    .map((episode) => ({
      episode: episode.episode as number,
      title: episode.title,
      overview: "",
      runtimeMinutes: null,
      stillUrl: null,
      itemId: episode.itemId,
      progress: 0,
      resumeSeconds: 0,
    }))
    .sort((left, right) => left.episode - right.episode);
}
