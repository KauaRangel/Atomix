import { createHash } from 'node:crypto';
import { cleanTitle, normalizeTitle } from '../library/filename-parse.js';
import { catalogLocalId } from '../library/library-id.js';

const SEASON_ONLY_RE =
  /\b(?:temporada|season|saison|staffel)\s*(?:n[ºo°.]?\s*)?(\d{1,2})\b/i;
/** 1ª Temporada / 1a temporada / 2º season */
const ORDINAL_SEASON_RE =
  /\b(\d{1,2})\s*(?:ª|º|a|o)?\s*(?:temporada|season|saison|staffel)\b/i;
const EPISODE_ONLY_RE =
  /\b(?:epis[oó]dio|episode|ep\.?)\s*(?:n[ºo°.]?\s*)?(\d{1,3})\b/i;
/** S01E01, S01.E01, S01-E01, S01_E01, S01 E02 */
const SXXEXX_RE = /\bS(\d{1,2})\s*[.\-_ ]?\s*E(\d{1,3})\b/i;
/** T01EP02, T01 E02, T01-EP02 */
const TXXEPXX_RE = /\bT(\d{1,2})\s*[.\-_ ]?\s*E(?:P)?\.?\s*(\d{1,3})\b/i;
const NXNN_RE = /\b(\d{1,2})x(\d{1,3})\b/i;
const TRAILING_SEASON_PACK =
  /\s*[-–—:|]\s*(?:temporada|season)\s*(?:n[ºo°.]?\s*)?\d{1,2}\s*$/i;

export type ParsedSeriesMarks = {
  season: number | null;
  episode: number | null;
};

/** Extrai S/E de padrões comuns (S01E01, 1x01, T01EP02, Temporada N Episódio M, só temporada). */
export function parseSeriesMarks(...values: Array<string | null | undefined>): ParsedSeriesMarks {
  for (const value of values) {
    const text = value?.trim();
    if (!text) {
      continue;
    }
    const sxx = SXXEXX_RE.exec(text);
    if (sxx) {
      return { season: Number(sxx[1]), episode: Number(sxx[2]) };
    }
    const txx = TXXEPXX_RE.exec(text);
    if (txx) {
      return { season: Number(txx[1]), episode: Number(txx[2]) };
    }
    const nxn = NXNN_RE.exec(text);
    if (nxn) {
      return { season: Number(nxn[1]), episode: Number(nxn[2]) };
    }
    const episodeMatch = EPISODE_ONLY_RE.exec(text);
    const seasonMatch = SEASON_ONLY_RE.exec(text) ?? ORDINAL_SEASON_RE.exec(text);
    if (seasonMatch && episodeMatch) {
      return { season: Number(seasonMatch[1]), episode: Number(episodeMatch[1]) };
    }
    if (seasonMatch) {
      return { season: Number(seasonMatch[1]), episode: null };
    }
  }
  return { season: null, episode: null };
}

/**
 * Nome da série para card/detalhe — remove SxxExx, “Temporada N”, anos soltos etc.
 * Ex.: "Shameless S01E01" → "Shameless"
 * Se o nome limpo for só o resto do episódio (curto), usa o group-title.
 */
export function seriesDisplayTitle(
  name: string,
  groupTitle?: string | null,
): string {
  const fromName = stripSeriesNoise(name);
  const fromGroup = usefulGroupTitle(groupTitle);

  // Nome virou só o título do episódio ("Piloto") após tirar S/E — preferir o grupo.
  if (fromGroup && looksLikeEpisodeLeftover(fromName, name)) {
    return fromGroup;
  }
  if (fromName.length >= 2) {
    return fromName;
  }
  if (fromGroup) {
    return fromGroup;
  }
  return cleanTitle(name) || name.trim() || 'Série';
}

/** Chave estável para agrupar episódios da mesma série (sem TMDB). */
export function seriesGroupKey(name: string, groupTitle?: string | null): string {
  return normalizeTitle(seriesDisplayTitle(name, groupTitle));
}

/** ID sintético negativo compartilhado por todos os episódios da série. */
export function seriesCatalogId(name: string, groupTitle?: string | null): number {
  const key = seriesGroupKey(name, groupTitle);
  return catalogLocalId(`iptv:series:${key}`);
}

/** Hash curto opcional para logs/cache. */
export function seriesGroupHash(name: string, groupTitle?: string | null): string {
  return createHash('sha1').update(seriesGroupKey(name, groupTitle)).digest('hex').slice(0, 16);
}

function stripSeriesNoise(value: string): string {
  return cleanTitle(
    value
      .replace(SXXEXX_RE, ' ')
      .replace(TXXEPXX_RE, ' ')
      .replace(NXNN_RE, ' ')
      .replace(TRAILING_SEASON_PACK, ' ')
      .replace(ORDINAL_SEASON_RE, ' ')
      .replace(SEASON_ONLY_RE, ' ')
      .replace(EPISODE_ONLY_RE, ' ')
      .replace(/\b(?:completa|complete|pack)\b/gi, ' '),
  );
}

function usefulGroupTitle(groupTitle: string | null | undefined) {
  const raw = groupTitle?.trim();
  if (!raw) {
    return null;
  }
  const segments = raw
    .split(/[|/·•]/)
    .map((part) => stripSeriesNoise(part))
    .filter((part) => part.length >= 2 && !looksLikeGenreBucket(part));
  if (segments.length > 0) {
    return segments[segments.length - 1] ?? null;
  }
  const cleaned = stripSeriesNoise(raw);
  if (cleaned.length >= 2 && !looksLikeGenreBucket(cleaned)) {
    return cleaned;
  }
  return null;
}

function looksLikeGenreBucket(value: string) {
  const trimmed = value.trim();
  if (
    /^(series?|séries?|tv shows?|filmes?|movies?|animes?|novelas?|canais?|live)$/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  // Provedores / qualidade sozinhos não são nome de série.
  return /^(netflix|prime|amazon|disney|hbo|max|paramount|apple|globo|band|sky|4k|fhd|hd)$/i.test(
    trimmed,
  );
}

/** Restos curtos após remover S/E — típico de "S01E01 - Piloto". */
function looksLikeEpisodeLeftover(cleaned: string, original: string) {
  if (!cleaned || cleaned.length < 2) {
    return true;
  }
  if (cleaned.length > 40) {
    return false;
  }
  const hadMarks =
    SXXEXX_RE.test(original) ||
    TXXEPXX_RE.test(original) ||
    NXNN_RE.test(original) ||
    ((SEASON_ONLY_RE.test(original) || ORDINAL_SEASON_RE.test(original)) &&
      EPISODE_ONLY_RE.test(original));
  if (!hadMarks) {
    return false;
  }
  const originalClean = cleanTitle(original);
  // Se quase tudo que sobrou era marcação S/E, o "título" restante é o episódio.
  return cleaned.length <= Math.max(12, Math.floor(originalClean.length * 0.45));
}
