import { createHash } from 'node:crypto';
import type { ParsedM3uEntry } from './m3u-parser.js';
import { parseSeriesMarks } from './iptv-series-title.js';
import {
  looksLikeBrowserDirect,
  looksLikeHls,
  looksLikeMpegTs,
} from './iptv-stream-format.js';
import { movieYearFromM3uName } from './tmdb-logo-path.js';

export type IptvContentType = 'live' | 'movie' | 'series' | 'unknown';

export type ClassifiedM3uEntry = ParsedM3uEntry & {
  contentType: IptvContentType;
  season: number | null;
  episode: number | null;
  year: number | null;
  catalogKey: string;
};

const SERIES_HINT =
  /\b(series|série|séries|tv shows?|epis[oó]dios?|temporadas?|novelas?|animes?)\b/i;
const MOVIE_HINT = /\b(movies?|filmes?|cinema|vod(?!\s*live)|on[\s-]?demand)\b/i;
const LIVE_HINT =
  /\b(live|ao vivo|channels?|canais?|news|esporte|sports?|24\/7)\b/i;
/** “tv” / “iptv” sozinhos no texto são fracos demais para forçar live. */
const WEAK_LIVE_HINT = /\b(tv|iptv)\b/i;
const VOLATILE_QUERY =
  /^(token|auth|password|pwd|pass|user|username|exp|expires|expiry|signature|sig|hash|key|access_token|jwt|play_token)$/i;

export function classifyM3uEntry(entry: ParsedM3uEntry): ClassifiedM3uEntry {
  const haystack = `${entry.groupTitle ?? ''} ${entry.name}`.trim();
  // S/E só no nome / tvg-name — group-title “16x9” ou “Temporada” não vira série sozinho.
  const marks = parseSeriesMarks(entry.name, entry.attrs['tvg-name']);
  const year = movieYearFromM3uName(entry.name);
  const urlKind = classifyStreamUrl(entry.streamUrl);
  const durationLooksVod = entry.duration != null && entry.duration > 0;

  let contentType: IptvContentType = 'unknown';

  if (urlKind === 'live-path') {
    contentType = 'live';
  } else if (marks.season != null || marks.episode != null) {
    contentType = 'series';
  } else if (urlKind === 'series-path' || SERIES_HINT.test(haystack)) {
    contentType = 'series';
  } else if (
    urlKind === 'movie-path' ||
    urlKind === 'file' ||
    MOVIE_HINT.test(haystack)
  ) {
    contentType = 'movie';
  } else if (LIVE_HINT.test(haystack)) {
    contentType = 'live';
  } else if (durationLooksVod) {
    contentType = 'movie';
  } else if (urlKind === 'hls' || urlKind === 'mpegts') {
    // Stream contínuo sem dica de filme/série: canal, salvo grupo claramente VOD.
    contentType = MOVIE_HINT.test(haystack) || SERIES_HINT.test(haystack)
      ? MOVIE_HINT.test(haystack)
        ? 'movie'
        : 'series'
      : 'live';
  } else if (WEAK_LIVE_HINT.test(haystack) && !MOVIE_HINT.test(haystack)) {
    contentType = 'live';
  }

  if (contentType === 'unknown' && durationLooksVod) {
    contentType = 'movie';
  }
  if (contentType === 'unknown') {
    // Path Xtream /movie/user/pass/id sem extensão: ainda é filme.
    contentType = urlKind === 'movie-path' ? 'movie' : 'live';
  }

  return {
    ...entry,
    contentType,
    season: marks.season,
    episode: marks.episode,
    year,
    catalogKey: buildCatalogKey(entry, contentType, marks.season, marks.episode),
  };
}

export function buildCatalogKey(
  entry: ParsedM3uEntry,
  contentType: IptvContentType,
  season: number | null,
  episode: number | null,
) {
  const base = [
    contentType,
    normalizeKeyPart(entry.tvgId || ''),
    normalizeKeyPart(entry.name),
    season != null ? `s${season}` : '',
    episode != null ? `e${episode}` : '',
    normalizeKeyPart(stableStreamKey(entry.streamUrl)),
  ]
    .filter(Boolean)
    .join('|');
  return createHash('sha1').update(base).digest('hex').slice(0, 32);
}

/** Remove query volátil para o mesmo filme não virar linha nova a cada token. */
export function stableStreamKey(streamUrl: string) {
  try {
    const url = new URL(streamUrl);
    for (const key of [...url.searchParams.keys()]) {
      if (VOLATILE_QUERY.test(key)) {
        url.searchParams.delete(key);
      }
    }
    url.searchParams.sort();
    return url.toString();
  } catch {
    const [pathOnly] = streamUrl.split('?');
    return pathOnly || streamUrl;
  }
}

function classifyStreamUrl(streamUrl: string):
  | 'movie-path'
  | 'series-path'
  | 'live-path'
  | 'file'
  | 'hls'
  | 'mpegts'
  | 'other' {
  const lower = streamUrl.toLowerCase();
  if (/\/movie\//i.test(lower) || /\/movies?\//i.test(lower)) {
    return 'movie-path';
  }
  if (/\/series\//i.test(lower) || /\/shows?\//i.test(lower)) {
    return 'series-path';
  }
  if (/\/live\//i.test(lower) || /\/channel\//i.test(lower)) {
    return 'live-path';
  }
  if (looksLikeBrowserDirect(streamUrl) || /\.(mkv|avi|mov)(\?|$)/i.test(streamUrl)) {
    return 'file';
  }
  if (looksLikeHls(streamUrl)) {
    return 'hls';
  }
  if (looksLikeMpegTs(streamUrl)) {
    return 'mpegts';
  }
  return 'other';
}

function normalizeKeyPart(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}
