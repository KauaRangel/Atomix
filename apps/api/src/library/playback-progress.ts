export type ProgressState = 'ignore' | 'open' | 'done';

/** Chave estável por título/episódio — independente da URL ou do UUID do addon. */
export function contentProgressKey(input: {
  type: 'movie' | 'series';
  tmdbId: number;
  season?: number | null;
  episode?: number | null;
}): string | null {
  if (!Number.isFinite(input.tmdbId) || input.tmdbId <= 0) {
    return null;
  }
  if (input.type === 'series') {
    if (input.season == null || input.episode == null) {
      return null;
    }
    return `content:series:${input.tmdbId}:${input.season}:${input.episode}`;
  }
  return `content:movie:${input.tmdbId}`;
}

export function parseContentProgressKey(itemId: string | null | undefined): {
  type: 'movie' | 'series';
  tmdbId: number;
  season: number | null;
  episode: number | null;
} | null {
  if (!itemId?.startsWith('content:')) {
    return null;
  }
  const movie = itemId.match(/^content:movie:(\d+)$/);
  if (movie) {
    return {
      type: 'movie',
      tmdbId: Number(movie[1]),
      season: null,
      episode: null,
    };
  }
  const series = itemId.match(/^content:series:(\d+):(\d+):(\d+)$/);
  if (series) {
    return {
      type: 'series',
      tmdbId: Number(series[1]),
      season: Number(series[2]),
      episode: Number(series[3]),
    };
  }
  return null;
}

export function progressFraction(
  entry: { positionSeconds: number; durationSeconds: number; completed?: boolean } | null | undefined,
): number {
  if (!entry) {
    return 0;
  }
  if (entry.completed) {
    return 1;
  }
  if (!Number.isFinite(entry.durationSeconds) || entry.durationSeconds <= 0) {
    return 0;
  }
  const ratio = entry.positionSeconds / entry.durationSeconds;
  if (!Number.isFinite(ratio) || ratio <= 0) {
    return 0;
  }
  return Math.min(1, ratio);
}

export function continueResumeKey(input: {
  id: string;
  season: number | null;
  tmdbId: number | null;
  title: string;
}) {
  // Filme identificado: um card por título, independentemente da fonte.
  if (input.season == null) {
    if (input.tmdbId != null && input.tmdbId > 0) {
      return `movie:${input.tmdbId}`;
    }
    return `item:${input.id}`;
  }
  if (input.tmdbId != null && input.tmdbId > 0) {
    return `series:${input.tmdbId}`;
  }
  const title = input.title.trim().toLowerCase();
  return title ? `series-title:${title}` : `item:${input.id}`;
}

export function pickContinueEntries<T extends { key: string; updatedAt: string }>(entries: T[]) {
  const sorted = [...entries].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const seen = new Set<string>();
  const picked: T[] = [];
  for (const entry of sorted) {
    if (seen.has(entry.key)) {
      continue;
    }
    seen.add(entry.key);
    picked.push(entry);
  }
  return picked;
}

export function classifyProgress(positionSeconds: number, durationSeconds: number): ProgressState {
  if (!Number.isFinite(positionSeconds) || positionSeconds < 10) {
    return 'ignore';
  }
  if (
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0 &&
    positionSeconds / durationSeconds >= 0.9
  ) {
    return 'done';
  }
  return 'open';
}
