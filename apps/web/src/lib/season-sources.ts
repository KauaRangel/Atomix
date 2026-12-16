import type { EpisodePlaybackSource, SeasonEpisode } from "./catalog";
import { apiFetch } from "./http";

export type SeasonSourcePatch = {
  episode: number;
  itemId: string | null;
  sources?: EpisodePlaybackSource[];
  progress?: number | null;
  resumeSeconds?: number | null;
};

export type SeasonSourcesPayload = {
  season: number;
  episodes: SeasonSourcePatch[];
};

const inflight = new Map<string, Promise<SeasonSourcesPayload>>();

/** Deduplica Assistir + grade de episódios na mesma temporada. */
export function loadSeasonSources(
  tmdbId: number,
  season: number,
  signal?: AbortSignal,
): Promise<SeasonSourcesPayload> {
  const key = `${tmdbId}:${season}`;
  let pending = inflight.get(key);
  if (!pending) {
    // Request compartilhada: abort de um waiter não cancela o outro.
    pending = (async () => {
      const response = await apiFetch(`/titles/series/${tmdbId}/season/${season}/sources`);
      if (!response.ok) {
        throw new Error("Não foi possível carregar as fontes da temporada.");
      }
      return (await response.json()) as SeasonSourcesPayload;
    })().finally(() => {
      if (inflight.get(key) === pending) {
        inflight.delete(key);
      }
    });
    inflight.set(key, pending);
  }

  if (!signal) {
    return pending;
  }
  return new Promise<SeasonSourcesPayload>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const onAbort = () => {
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    pending!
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

/** Funde fontes de add-on na grade já pintada (TMDB/local). */
export function mergeSeasonSourcePatches(
  episodes: SeasonEpisode[],
  patches: SeasonSourcePatch[],
): SeasonEpisode[] {
  if (patches.length === 0) {
    return episodes;
  }
  const byEpisode = new Map(patches.map((patch) => [patch.episode, patch]));
  return episodes.map((episode) => {
    const patch = byEpisode.get(episode.episode);
    if (!patch) {
      return episode;
    }
    const sources = mergeSources(episode.sources, patch.sources);
    const itemId = patch.itemId || episode.itemId;
    return {
      ...episode,
      itemId,
      sources,
      progress:
        typeof patch.progress === "number"
          ? Math.max(episode.progress ?? 0, patch.progress)
          : episode.progress,
      resumeSeconds:
        typeof patch.resumeSeconds === "number"
          ? Math.max(episode.resumeSeconds ?? 0, patch.resumeSeconds)
          : episode.resumeSeconds,
    };
  });
}

function mergeSources(
  current: EpisodePlaybackSource[] | undefined,
  incoming: EpisodePlaybackSource[] | undefined,
): EpisodePlaybackSource[] | undefined {
  if (!incoming?.length) {
    return current;
  }
  if (!current?.length) {
    return incoming;
  }
  const out = [...current];
  for (const source of incoming) {
    if (out.some((item) => item.itemId === source.itemId)) {
      continue;
    }
    out.push(source);
  }
  return out;
}
