import type { CatalogItem, CatalogMediaType } from '../catalog/catalog.types.js';
import { imdbIdFrom } from './filename-parse.js';
import { catalogLocalId } from './library-id.js';
import type { LibraryFileRecord, LibraryKind } from './library.types.js';

const KIDS = new Set(['l', 'livre', 'g', 'pg', 'tv-y', 'tv-y7', 'tv-g']);
const CALENDAR_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function fileStillArriving(
  size: number,
  mtimeMs: number,
  now = Date.now(),
  quietMs = 15_000,
) {
  return size <= 0 || now - mtimeMs < quietMs;
}

export function fileUnchanged(
  existing: { identified?: boolean; fileSize?: number | null; fileModifiedAt?: string | null } | undefined,
  size: number,
  modifiedAt: string,
) {
  return Boolean(
    existing?.identified &&
      existing.fileSize === size &&
      existing.fileModifiedAt === modifiedAt,
  );
}

/** Já identificado: só size/mtime mudaram — não precisa reconsultar metadados. */
export function onlyFileBytesChanged(
  existing:
    | {
        identified?: boolean;
        tmdbId?: number | null;
        fileSize?: number | null;
        fileModifiedAt?: string | null;
      }
    | undefined,
  size: number,
  modifiedAt: string,
) {
  return Boolean(
    existing?.identified &&
      existing.tmdbId &&
      (existing.fileSize !== size || existing.fileModifiedAt !== modifiedAt),
  );
}

export function isCalendarDate(value: string | null | undefined) {
  return Boolean(value && CALENDAR_DATE.test(value));
}

export function isKidsCertification(value: string | null | undefined) {
  if (!value?.trim()) {
    return false;
  }
  return KIDS.has(value.trim().toLowerCase());
}

export function readNfoFields(xml: string) {
  const pick = (tag: string) => {
    const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
    return match?.[1]?.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() || null;
  };
  const tmdb = Number(pick('tmdbid'));
  const year = Number(pick('year'));
  const imdbTag = pick('imdbid');
  const imdbAttribute = xml.match(
    /<uniqueid[^>]*type=["']imdb["'][^>]*>([^<]+)<\/uniqueid>/i,
  )?.[1];
  return {
    tmdbId: Number.isInteger(tmdb) && tmdb > 0 ? tmdb : null,
    imdbId: imdbIdFrom(imdbTag ?? imdbAttribute ?? ''),
    title: pick('title'),
    plot: pick('plot') ?? pick('overview'),
    year: Number.isInteger(year) && year > 1800 ? year : null,
  };
}

export function factsFromCatalogItem(item: CatalogItem) {
  return {
    genreIds: item.genreIds ?? [],
    rating: item.rating,
    voteCount: item.voteCount,
    popularity: item.popularity,
    originalLanguage: item.originalLanguage,
    releaseDate: isCalendarDate(item.releaseDate) ? item.releaseDate : null,
    releaseDateExact: isCalendarDate(item.releaseDate),
  };
}

export function laterAddedAt(
  current: string | null | undefined,
  incoming: string | null | undefined,
) {
  if (!incoming) {
    return current ?? null;
  }
  if (!current || incoming > current) {
    return incoming;
  }
  return current;
}

export function catalogItemFromFile(file: LibraryFileRecord, kind: LibraryKind): CatalogItem {
  const type: CatalogMediaType =
    kind === 'both' ? (file.season != null ? 'series' : 'movie') : kind === 'series' ? 'series' : 'movie';
  const exact = file.releaseDateExact === true && isCalendarDate(file.releaseDate);
  return {
    tmdbId: file.tmdbId ?? catalogLocalId(file.id),
    type,
    title: file.title,
    overview: file.overview,
    releaseDate: exact ? (file.releaseDate ?? null) : null,
    year: file.year ? String(file.year) : null,
    rating: typeof file.rating === 'number' ? file.rating : null,
    voteCount: typeof file.voteCount === 'number' ? file.voteCount : null,
    popularity: typeof file.popularity === 'number' ? file.popularity : null,
    posterPath: file.posterPath,
    backdropPath: file.backdropPath,
    posterUrl: null,
    backdropUrl: null,
    landscapeUrl: null,
    originalLanguage: file.originalLanguage ?? null,
    genreIds: file.genreIds ?? [],
    availableLocally: true,
    localOnly: !file.identified,
    origin: 'local',
    libraryItemId: file.id,
    playItemId: file.id,
    genreIdsKnown: Array.isArray(file.genreIds),
    companiesKnown: Array.isArray(file.companyIds),
    peopleKnown: Array.isArray(file.personIds),
    collectionKnown: file.collectionKnown === true,
    certificationKnown: file.certificationKnown === true || typeof file.certification === 'string',
    companyIds: file.companyIds ?? [],
    watchProviderIds: file.watchProviderIds ?? [],
    watchProvidersKnown: Array.isArray(file.watchProviderIds),
    personIds: file.personIds ?? [],
    collectionId: file.collectionId ?? null,
    certification: file.certification ?? null,
    addedAt: file.addedAt ?? null,
    releaseDateExact: exact,
    tags: file.tags ?? [],
    versions: [{ itemId: file.id, label: file.fileName }],
  };
}
