const PREFIX = 'addon:';

export type AddonContentRef = {
  type: 'movie' | 'series';
  tmdbId: number;
  season: number | null;
  episode: number | null;
  cacheId: string;
};

/** ID de reprodução com identidade do título (sobrevive à expiração do UUID). */
export function addonPlayItemId(entry: {
  id: string;
  type: 'movie' | 'series';
  tmdbId: number;
  season: number | null;
  episode: number | null;
}) {
  const season = entry.season == null ? '-' : String(entry.season);
  const episode = entry.episode == null ? '-' : String(entry.episode);
  return `${PREFIX}${entry.type}:${entry.tmdbId}:${season}:${episode}:${entry.id}`;
}

/** Compatível com `addon:<uuid>` legado e com o formato rico. */
export function parseAddonPlayItemId(itemId: string | null | undefined) {
  const parsed = parseAddonPlayItem(itemId);
  return parsed?.cacheId ?? null;
}

export function parseAddonPlayItem(itemId: string | null | undefined): AddonContentRef | null {
  if (!itemId?.startsWith(PREFIX)) {
    return null;
  }
  const rest = itemId.slice(PREFIX.length).trim();
  if (!rest) {
    return null;
  }
  const rich = rest.match(/^(movie|series):(\d+):([^:]+):([^:]+):(.+)$/);
  if (rich) {
    const seasonRaw = rich[3]!;
    const episodeRaw = rich[4]!;
    return {
      type: rich[1] as 'movie' | 'series',
      tmdbId: Number(rich[2]),
      season: seasonRaw === '-' ? null : Number(seasonRaw),
      episode: episodeRaw === '-' ? null : Number(episodeRaw),
      cacheId: rich[5]!,
    };
  }
  // Legado: só o UUID do cache.
  return {
    type: 'movie',
    tmdbId: 0,
    season: null,
    episode: null,
    cacheId: rest,
  };
}

export function isAddonPlayItemId(itemId: string | null | undefined) {
  return Boolean(parseAddonPlayItemId(itemId));
}
