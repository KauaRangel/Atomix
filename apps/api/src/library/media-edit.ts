import type { LibraryFileRecord } from './library.types.js';

export const MANUAL_FIELDS = [
  'title',
  'overview',
  'year',
  'releaseDate',
  'rating',
  'certification',
  'originalLanguage',
  'genreIds',
  'tmdbId',
] as const;

export type ManualField = (typeof MANUAL_FIELDS)[number];

export const IMAGE_KINDS = [
  'poster',
  'backdrop',
  'logo',
  'banner',
  'landscape',
  'still',
  'seasonPoster',
] as const;

export type ImageKind = (typeof IMAGE_KINDS)[number];

export function lockedFields(file: {
  manualFields?: string[];
  manualTitle?: boolean;
  manualOverview?: boolean;
}) {
  const fields = new Set<ManualField>();
  for (const field of file.manualFields ?? []) {
    if ((MANUAL_FIELDS as readonly string[]).includes(field)) {
      fields.add(field as ManualField);
    }
  }
  if (file.manualTitle) {
    fields.add('title');
  }
  if (file.manualOverview) {
    fields.add('overview');
  }
  return fields;
}

export function tagKey(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}

export function imageKindsFor(file: { season: number | null; episode: number | null }) {
  if (file.episode != null) {
    return ['still'] as ImageKind[];
  }
  if (file.season != null) {
    return ['seasonPoster'] as ImageKind[];
  }
  return ['poster', 'backdrop', 'logo', 'banner', 'landscape'] as ImageKind[];
}

export function seasonImageKinds() {
  return ['seasonPoster'] as ImageKind[];
}

export function isTmdbImagePath(value: string) {
  return /^\/[A-Za-z0-9._~-]+$/.test(value);
}

/** Alvo de arte sem arquivo local (add-on / Discover): `tmdb:movie:123`. */
export function parseCatalogArtworkTarget(
  itemId: string,
): { type: 'movie' | 'series'; tmdbId: number } | null {
  const match = /^tmdb:(movie|series):(\d+)$/.exec(itemId.trim());
  if (!match) {
    return null;
  }
  const tmdbId = Number(match[2]);
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
    return null;
  }
  return { type: match[1] as 'movie' | 'series', tmdbId };
}

export function catalogArtworkItemId(type: 'movie' | 'series', tmdbId: number) {
  return `tmdb:${type}:${tmdbId}`;
}

export type MetadataInput = {
  title?: string;
  overview?: string;
  year?: number | null;
  releaseDate?: string | null;
  rating?: number | null;
  certification?: string | null;
  originalLanguage?: string | null;
  genreIds?: number[];
  tmdbId?: number;
  tagIds?: string[];
};

export function applyMetadataEdit(current: LibraryFileRecord, input: MetadataInput) {
  const next: LibraryFileRecord = { ...current };
  const locked = lockedFields(current);
  if (input.title !== undefined) {
    const title = input.title.trim();
    if (!title || title.length > 200) {
      return { error: 'Informe um título de até 200 caracteres.' };
    }
    next.title = title;
    locked.add('title');
  }
  if (input.overview !== undefined) {
    if (input.overview.length > 4000) {
      return { error: 'A sinopse pode ter no máximo 4000 caracteres.' };
    }
    next.overview = input.overview.trim();
    locked.add('overview');
  }
  if (input.year !== undefined) {
    if (input.year != null && (!Number.isInteger(input.year) || input.year < 1870 || input.year > 2100)) {
      return { error: 'O ano precisa estar entre 1870 e 2100.' };
    }
    next.year = input.year;
    locked.add('year');
  }
  if (input.releaseDate !== undefined) {
    if (input.releaseDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(input.releaseDate)) {
      return { error: 'A data precisa usar o formato AAAA-MM-DD.' };
    }
    next.releaseDate = input.releaseDate;
    next.releaseDateExact = Boolean(input.releaseDate);
    locked.add('releaseDate');
  }
  if (input.rating !== undefined) {
    if (input.rating != null && (input.rating < 0 || input.rating > 10)) {
      return { error: 'A nota precisa estar entre 0 e 10.' };
    }
    next.rating = input.rating;
    locked.add('rating');
  }
  if (input.certification !== undefined) {
    const value = input.certification?.trim() || null;
    if (value && value.length > 20) {
      return { error: 'A classificação pode ter no máximo 20 caracteres.' };
    }
    next.certification = value;
    next.certificationKnown = true;
    locked.add('certification');
  }
  if (input.originalLanguage !== undefined) {
    const value = input.originalLanguage?.trim().toLowerCase() || null;
    if (value && !/^[a-z]{2}$/.test(value)) {
      return { error: 'O idioma original precisa ter duas letras, como pt ou en.' };
    }
    next.originalLanguage = value;
    locked.add('originalLanguage');
  }
  if (input.genreIds !== undefined) {
    if (input.genreIds.some((id) => !Number.isInteger(id) || id <= 0) || input.genreIds.length > 12) {
      return { error: 'Escolha até 12 gêneros válidos.' };
    }
    next.genreIds = input.genreIds;
    locked.add('genreIds');
  }
  if (input.tagIds !== undefined) {
    next.tagIds = [...new Set(input.tagIds.map((id) => id.trim()).filter(Boolean))].slice(0, 24);
  }
  next.manualFields = [...locked];
  next.manualTitle = locked.has('title');
  next.manualOverview = locked.has('overview');
  return { item: next };
}

export function applyRemoteIdentity(
  current: LibraryFileRecord,
  remote: {
    tmdbId: number;
    title: string;
    overview: string;
    year: number | null;
    releaseDate: string | null;
    rating: number | null;
    certification: string | null;
    originalLanguage: string | null;
    genreIds: number[];
    posterPath: string | null;
    backdropPath: string | null;
    voteCount: number | null;
    popularity: number | null;
    companyIds: number[];
    personIds: number[];
    collectionId: number | null;
  },
  episode?: { title: string; overview: string } | null,
) {
  const locked = lockedFields(current);
  const next: LibraryFileRecord = {
    ...current,
    identified: true,
    tmdbId: locked.has('tmdbId') && current.tmdbId ? current.tmdbId : remote.tmdbId,
    posterPath: remote.posterPath,
    backdropPath: remote.backdropPath,
    voteCount: remote.voteCount,
    popularity: remote.popularity,
    companyIds: remote.companyIds,
    personIds: remote.personIds,
    collectionId: remote.collectionId,
    collectionKnown: true,
    certificationKnown: true,
  };
  const title = episode?.title || remote.title;
  const overview = episode?.overview || remote.overview;
  if (!locked.has('title')) {
    next.title = title;
  }
  if (!locked.has('overview')) {
    next.overview = overview;
  }
  if (!locked.has('year')) {
    next.year = remote.year;
  }
  if (!locked.has('releaseDate')) {
    next.releaseDate = remote.releaseDate;
    next.releaseDateExact = Boolean(remote.releaseDate && /^\d{4}-\d{2}-\d{2}$/.test(remote.releaseDate));
  }
  if (!locked.has('rating')) {
    next.rating = remote.rating;
  }
  if (!locked.has('certification')) {
    next.certification = remote.certification;
  }
  if (!locked.has('originalLanguage')) {
    next.originalLanguage = remote.originalLanguage;
  }
  if (!locked.has('genreIds')) {
    next.genreIds = remote.genreIds;
  }
  next.manualFields = [...locked];
  next.manualTitle = locked.has('title');
  next.manualOverview = locked.has('overview');
  return next;
}

const SERIES_ART = ['poster', 'backdrop', 'logo', 'banner', 'landscape', 'seasonPoster'] as const;

export function clearSeriesArtwork(item: LibraryFileRecord): LibraryFileRecord {
  const preferred = { ...(item.localArtwork?.preferred ?? {}) };
  for (const key of SERIES_ART) {
    delete preferred[key];
  }
  return {
    ...item,
    localArtwork: {
      ...item.localArtwork,
      poster: null,
      backdrop: null,
      logo: null,
      banner: null,
      landscape: null,
      seasonPoster: null,
      preferred,
    },
  };
}
