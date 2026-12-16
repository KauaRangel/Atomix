export const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.m4v',
  '.mkv',
  '.avi',
  '.mov',
  '.webm',
  '.wmv',
  '.ts',
  '.m2ts',
  '.mpg',
  '.mpeg',
]);

export type ParsedMedia = {
  kind: 'movie' | 'episode';
  title: string;
  year: number | null;
  season: number | null;
  episode: number | null;
};

const SKIP_NAME =
  /(^|[._\-\s[])(sample|trailer|extras?|featurette)([.\-\s\]]|$)/i;
const GENERIC_FILE = /^(video|movie|full|filme|episodio|episode)$/i;
const SEASON_FOLDER = /season[\s._-]*(\d{1,2})|temporada[\s._-]*(\d{1,2})/i;
const SXXEXX = /s(\d{1,2})[.\-_ ]?e(\d{1,3})/i;
const NXNN = /(?:^|[.\-_ ])(\d{1,2})x(\d{1,3})(?:[.\-_ ]|$)/i;
const IMDB_ID = /tt\d{7,8}/i;

function yearMatches(value: string) {
  return [...value.matchAll(/(?:19|20)\d{2}/g)];
}

export function isVideoFile(fileName: string): boolean {
  const ext = extension(fileName);
  return VIDEO_EXTENSIONS.has(ext);
}

export function shouldSkipMediaName(name: string): boolean {
  return SKIP_NAME.test(name);
}

export function parseMediaFromPath(relativePath: string): ParsedMedia | null {
  const parts = relativePath.split(/[/\\]/).filter(Boolean);
  const fileName = parts[parts.length - 1];
  if (!fileName || !isVideoFile(fileName) || shouldSkipMediaName(relativePath)) {
    return null;
  }

  const stem = stripExtension(fileName);
  const parent = parts.length > 1 ? parts[parts.length - 2] : '';
  const source = GENERIC_FILE.test(cleanTitle(stem)) && parent ? parent : stem;
  const seasonFromFolder = seasonFromParts(parts);
  const episodeMatch = source.match(SXXEXX) ?? source.match(NXNN);

  if (episodeMatch) {
    const season = Number(episodeMatch[1]);
    const episode = Number(episodeMatch[2]);
    const title = cleanTitle(
      source.replace(SXXEXX, ' ').replace(NXNN, ' '),
    ) || cleanTitle(parts[0] ?? source);
    return {
      kind: 'episode',
      title: title || 'Série',
      year: yearFrom(source) ?? yearFrom(parts[0] ?? ''),
      season: Number.isFinite(season) ? season : seasonFromFolder,
      episode: Number.isFinite(episode) ? episode : null,
    };
  }

  if (seasonFromFolder !== null) {
    const show = cleanTitle(parts[0] ?? parent) || cleanTitle(source);
    return {
      kind: 'episode',
      title: show || 'Série',
      year: yearFrom(parts[0] ?? '') ?? yearFrom(source),
      season: seasonFromFolder,
      episode: episodeNumberFrom(source),
    };
  }

  const folderHint = parts.length > 1 ? parts[parts.length - 2] : '';
  const fileTitle = cleanTitle(source);
  const folderTitle = folderHint ? cleanTitle(folderHint) : '';

  return {
    kind: 'movie',
    title: fileTitle || folderTitle || stem,
    year: releaseYear(source) ?? releaseYear(folderHint),
    season: null,
    episode: null,
  };
}

export function normalizeTitle(value: string): string {
  return cleanTitle(value)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

export function titlesLikelyMatch(left: string, right: string): boolean {
  const a = normalizeTitle(left);
  const b = normalizeTitle(right);
  return a.length > 1 && (a === b || a.includes(b) || b.includes(a));
}

function extension(fileName: string): string {
  const index = fileName.lastIndexOf('.');
  return index >= 0 ? fileName.slice(index).toLowerCase() : '';
}

function stripExtension(fileName: string): string {
  const index = fileName.lastIndexOf('.');
  return index > 0 ? fileName.slice(0, index) : fileName;
}

export function releaseYear(value: string): number | null {
  const matches = yearMatches(value);
  const last = matches[matches.length - 1];
  if (!last) {
    return null;
  }
  const year = Number(last[0]);
  return year >= 1900 && year <= 2099 ? year : null;
}

export function imdbIdFrom(value: string): string | null {
  const match = value.match(IMDB_ID);
  return match ? match[0].toLowerCase() : null;
}

export function tmdbIdFrom(value: string): number | null {
  const match = value.match(TMDB_ID);
  if (!match) {
    return null;
  }
  const id = Number(match[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function yearFrom(value: string): number | null {
  return releaseYear(value);
}

function seasonFromParts(parts: string[]): number | null {
  for (const part of parts) {
    const match = part.match(SEASON_FOLDER);
    if (match) {
      const season = Number(match[1] ?? match[2]);
      if (Number.isFinite(season)) {
        return season;
      }
    }
  }
  return null;
}

function episodeNumberFrom(value: string): number | null {
  const match = value.match(/(?:e|ep|episodio|episode)[\s._-]*(\d{1,3})/i);
  if (!match) {
    return null;
  }
  const episode = Number(match[1]);
  return Number.isFinite(episode) ? episode : null;
}

const RELEASE_TOKEN =
  /\b(480p|576p|720p|1080p|2160p|\d{3,4}p|4k|uhd|10bit|8bit|bluray|blu-ray|bdrip|brrip|webrip|web-dl|webdl|hdtv|hdrip|dvdrip|remux|x264|x265|h[\s.]?264|h[\s.]?265|hevc|avc|aac|ac3|e-?ac3|ddp|dts|truehd|atmos|dual|dublado|dub|legendado|legendas|multi|hdr10|hdr|dolbyvision|proper|repack|amzn|nf|dsnp|atvp|hmax|nacional|national|remasterizado|remastered|extended|unrated|theatrical|imax|subbed|subtitled)\b/gi;
const EPISODE_MARKER = /\b(?:s\d{1,2}[.\-_ ]?e\d{1,3}|\d{1,2}x\d{1,3})\b/gi;
const TMDB_ID = /[\[{(]tmdb(?:id)?[\s._=-]*(\d{2,9})[\]})]/i;

export function cleanTitle(value: string): string {
  const withoutNoise = value
    .replace(/\[.*?]/g, ' ')
    .replace(/\((?!(?:19|20)\d{2}\))[^)]*\)/g, ' ')
    .replace(IMDB_ID, ' ')
    .replace(EPISODE_MARKER, ' ')
    .replace(/\bby[-_.\s]+[a-z0-9]{2,20}\b/gi, ' ')
    .replace(/\b(?:ddp|dd|dts|aac|ac3|eac3)?\d\.\d\b/gi, ' ')
    .replace(/\bch\b/gi, ' ')
    .replace(/[._]/g, ' ')
    .replace(/-([A-Za-z0-9]{2,15})$/g, (full, token: string) =>
      /[0-9]/.test(token) || token === token.toUpperCase() || /hd$/i.test(token)
        ? ' '
        : full,
    )
    .replace(/\b[a-z]{3,}hd\b/gi, ' ');
  const withoutYear = stripReleaseYear(withoutNoise);
  return withoutYear
    .replace(RELEASE_TOKEN, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripReleaseYear(value: string): string {
  const matches = yearMatches(value);
  const last = matches[matches.length - 1];
  if (!last || last.index == null) {
    return value;
  }
  const next = `${value.slice(0, last.index)} ${value.slice(last.index + last[0].length)}`;
  const words = next.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return words ? next : value;
}
