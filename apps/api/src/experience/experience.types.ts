import { awardIdsFrom, awardMatchFrom, type AwardId, type AwardMatch } from '../library/award-catalog.js';
import type { CardAppearanceSettings } from './card-appearance.js';
import type { PictoriumSettings } from './pictorium.js';

export type { CardAppearanceSettings } from './card-appearance.js';
export type { PictoriumSettings } from './pictorium.js';

export type CatalogArea = 'home' | 'movies' | 'series' | 'animes';

export type MediaKind = 'movie' | 'series';

export type CardLayout =
  | 'vertical'
  | 'horizontal'
  | 'top10-vertical'
  | 'top10-horizontal';

export type ImageSource = 'tmdb' | 'local' | 'local-then-tmdb';

export type ShelfSort =
  | 'popularity'
  | 'popularity-asc'
  | 'rating'
  | 'rating-asc'
  | 'release'
  | 'release-asc'
  | 'title'
  | 'title-desc'
  | 'votes'
  | 'votes-asc'
  | 'random'
  | 'trakt';

export type ShelfSource = 'tmdb' | 'local' | 'both';

export type ShelfExternalSource = {
  provider: 'trakt';
  listUrl: string;
  listKind: 'user' | 'official' | 'smart-official' | 'smart-user';
  username: string | null;
  listId: string;
  listName: string;
  nameEditedByUser: boolean;
  itemCount: number | null;
  lastSyncedAt: string | null;
  availableCount?: number | null;
};

export type FilterFormat = 'rectangle' | 'circle';

export type FilterPurpose =
  | 'genre'
  | 'platform'
  | 'director'
  | 'producer'
  | 'studio'
  | 'award'
  | 'character'
  | 'custom';

export type HeroGenreKey = 'comedy' | 'action' | 'anime';

export type HeroPlaybackMode = 'clip' | 'trailer';

export type HeroTitlePresentation = 'image' | 'excerpt';

export type HeroSettings = {
  playSeconds: number;
  clipSeconds: number;
  gapSeconds: number;
  volume: number;
  audioEnabled: boolean;
  titlePresentation: HeroTitlePresentation;
  mediaTypes: MediaKind[];
  sectionIds: string[];
  genreKeys: HeroGenreKey[];
  playbackMode: HeroPlaybackMode;
};

export type FeatureSettings = {
  watchParty: boolean;
  /** Preferências usadas no ranking de streams de addons (opcional). */
  streamPrefs?: {
    preferredQuality?: 'auto' | '4K' | '1080p' | '720p' | '480p' | null;
    preferredAudioLanguage?: string | null;
    preferSubtitles?: boolean;
    preferProgressive?: boolean;
  };
};

export const HERO_ALL_SECTIONS = '*';

export function heroPageId(section: NavSection): string | null {
  if (!section.enabled || section.id === 'kids') {
    return null;
  }
  if (section.builtin) {
    return section.id === 'home' || section.id === 'movies' || section.id === 'series'
      ? section.id
      : null;
  }
  return /^[a-z0-9-]{1,80}$/.test(section.id) ? `section:${section.id}` : null;
}

export function eligibleHeroPageIds(navigation: NavigationSettings | undefined) {
  const sections = navigation?.sections ?? defaultNavigation().sections;
  return sections
    .map((section) => heroPageId(section))
    .filter((pageId): pageId is string => Boolean(pageId));
}

export function normalizeHeroSections(value: unknown, fallback: string[] = [HERO_ALL_SECTIONS]) {
  const source = Array.isArray(value) ? value : fallback;
  const ids = source.filter(
    (item): item is string =>
      item === HERO_ALL_SECTIONS ||
      item === 'home' ||
      item === 'movies' ||
      item === 'series' ||
      (typeof item === 'string' && /^section:[a-z0-9-]{1,80}$/.test(item)),
  );
  if (ids.length === 0 || ids.includes(HERO_ALL_SECTIONS)) {
    return [HERO_ALL_SECTIONS];
  }
  return [...new Set(ids)];
}

export function heroServesPage(sectionIds: string[], pageId: string, eligible: string[]) {
  if (!eligible.includes(pageId)) {
    return false;
  }
  return sectionIds.includes(HERO_ALL_SECTIONS) || sectionIds.includes(pageId);
}

export type ImageSettings = {
  source: ImageSource;
  downloadArtwork: boolean;
  saveArtworkToFolder: boolean;
};

export type FilterAction = {
  kind: 'genre';
  genreId: number;
  mediaType?: MediaKind;
};

export type FilterCardConfig = {
  id: string;
  name: string;
  format: FilterFormat;
  purpose: FilterPurpose;
  areas: CatalogArea[];
  pageIds: string[];
  imageUrl: string | null;
  action: FilterAction | null;
  enabled: boolean;
  watchProviderIds: number[];
  companyIds: number[];
  characterIds: number[];
  group: string;
  position: number;
};

export type ShelfCriteria = {
  genreIds: number[];
  excludeGenreIds: number[];
  yearFrom: number | null;
  yearTo: number | null;
  minRating: number | null;
  maxRating: number | null;
  minVotes: number | null;
  maxVotes: number | null;
  originalLanguage: string | null;
  originalLanguages: string[];
  excludeLanguages: string[];
  originCountry: string | null;
  certification: string | null;
  certifications: string[];
  excludeCertifications: string[];
  personIds: number[];
  excludePersonIds: number[];
  personDepartment: string | null;
  watchProviderIds: number[];
  excludeWatchProviderIds: number[];
  watchRegion: string | null;
  collectionId: number | null;
  companyIds: number[];
  excludeCompanyIds: number[];
  includeUnrated: boolean;
  addedFrom: string | null;
  addedTo: string | null;
  releaseWindow: 'any' | 'released' | 'upcoming';
  awardIds: AwardId[];
  awardMatch: AwardMatch;
  requirePoster: boolean;
  excludeUnmatched: boolean;
  localLibraryOnly: boolean;
};

function numberList(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is number => typeof item === 'number' && Number.isFinite(item),
  );
}

function dateOrNull(value: unknown) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0,
  );
}

export function defaultShelfCriteria(
  partial: Partial<ShelfCriteria> = {},
): ShelfCriteria {
  const certifications = normalizedCertifications(partial);
  return {
    genreIds: numberList(partial.genreIds),
    excludeGenreIds: numberList(partial.excludeGenreIds),
    yearFrom: partial.yearFrom ?? null,
    yearTo: partial.yearTo ?? null,
    minRating: partial.minRating ?? null,
    maxRating: partial.maxRating ?? null,
    minVotes: partial.minVotes ?? null,
    maxVotes: partial.maxVotes ?? null,
    originalLanguage: partial.originalLanguage ?? null,
    originalLanguages: stringList(partial.originalLanguages),
    excludeLanguages: stringList(partial.excludeLanguages),
    originCountry: partial.originCountry ?? null,
    certification: certifications[0] ?? null,
    certifications,
    excludeCertifications: stringList(partial.excludeCertifications),
    personIds: numberList(partial.personIds),
    excludePersonIds: numberList(partial.excludePersonIds),
    personDepartment: partial.personDepartment ?? null,
    watchProviderIds: numberList(partial.watchProviderIds),
    excludeWatchProviderIds: numberList(partial.excludeWatchProviderIds),
    watchRegion: partial.watchRegion || 'BR',
    collectionId: partial.collectionId ?? null,
    companyIds: numberList(partial.companyIds),
    excludeCompanyIds: numberList(partial.excludeCompanyIds),
    includeUnrated: Boolean(partial.includeUnrated),
    addedFrom: dateOrNull(partial.addedFrom),
    addedTo: dateOrNull(partial.addedTo),
    releaseWindow:
      partial.releaseWindow === 'released' || partial.releaseWindow === 'upcoming'
        ? partial.releaseWindow
        : 'any',
    awardIds: awardIdsFrom(partial.awardIds),
    awardMatch: awardMatchFrom(partial.awardMatch),
    requirePoster: Boolean(partial.requirePoster),
    excludeUnmatched: Boolean(partial.excludeUnmatched),
    localLibraryOnly: Boolean(partial.localLibraryOnly),
  };
}

export function normalizedCertifications(criteria: Partial<ShelfCriteria>) {
  const fromList = (criteria.certifications ?? []).filter(
    (item) => typeof item === 'string' && item.trim().length > 0,
  );
  if (fromList.length > 0) {
    return [...new Set(fromList)];
  }
  const single = criteria.certification?.trim();
  return single ? [single] : [];
}

export type ShelfOptionalFilters = {
  genres: boolean;
  platforms: boolean;
  year: boolean;
  rating: boolean;
  votes: boolean;
  language: boolean;
  country: boolean;
  certification: boolean;
  people: boolean;
  collection: boolean;
  studios?: boolean;
  libraryDate?: boolean;
  releaseWindow?: boolean;
  awards?: boolean;
};

export type CollectionCardConfig = {
  id: string;
  name: string;
  format: 'rectangle' | 'circle';
  imageUrl: string | null;
  mediaTypes: MediaKind[];
  genreIds: number[];
  companyIds: number[];
  watchProviderIds: number[];
  matchAll?: boolean;
  /** Página do card em várias prateleiras derivadas (padrão: ligado). */
  autoShelves?: boolean;
  criteria?: ShelfCriteria;
  optionalFilters?: ShelfOptionalFilters;
};

export type NavSection = {
  id: string;
  name: string;
  slug: string;
  href: string;
  enabled: boolean;
  position: number;
  builtin: boolean;
};

export type ShortcutSettings = {
  random: boolean;
  recent: boolean;
  calendar: boolean;
  party: boolean;
};

export type NavigationSettings = {
  sections: NavSection[];
  shortcuts: ShortcutSettings;
};

export function defaultNavigation(): NavigationSettings {
  return {
    sections: [
      { id: 'home', name: 'Início', slug: 'inicio', href: '/', enabled: true, position: 0, builtin: true },
      { id: 'series', name: 'Séries', slug: 'series', href: '/series', enabled: true, position: 1, builtin: true },
      { id: 'movies', name: 'Filmes', slug: 'filmes', href: '/filmes', enabled: true, position: 2, builtin: true },
      { id: 'tv', name: 'TV ao Vivo', slug: 'tv', href: '/tv', enabled: true, position: 3, builtin: true },
      { id: 'kids', name: 'Infantil', slug: 'infantil', href: '/infantil', enabled: false, position: 4, builtin: true },
    ],
    shortcuts: { random: true, recent: true, calendar: true, party: true },
  };
}

export type ShelfConfig = {
  id: string;
  name: string;
  areas: CatalogArea[];
  mediaTypes: MediaKind[];
  cardLayout: CardLayout;
  sort: ShelfSort;
  limit: number;
  matchAll: boolean;
  criteria: ShelfCriteria;
  source: ShelfSource;
  imageSource: ImageSource;
  libraryId: string | null;
  ownPage: boolean;
  hidden: boolean;
  position: number;
  disabledAreas: string[];
  areaPositions: Record<string, number>;
  optionalFilters: ShelfOptionalFilters;
  mode?: 'catalog' | 'recent' | 'continue' | 'favorites' | 'collection';
  collectionFormat?: 'rectangle' | 'circle';
  pageIds?: string[];
  cards?: CollectionCardConfig[];
  /** Lista externa (Trakt) como conjunto de títulos; disponibilidade vem de `source`. */
  externalSource?: ShelfExternalSource | null;
};

export function resolveOptionalFilters(shelf: {
  criteria?: Partial<ShelfCriteria>;
  optionalFilters?: Partial<ShelfOptionalFilters>;
}): ShelfOptionalFilters {
  const criteria = defaultShelfCriteria(shelf.criteria);
  const saved = shelf.optionalFilters ?? {};
  return {
    genres: saved.genres ?? (criteria.genreIds.length > 0 || criteria.excludeGenreIds.length > 0),
    platforms:
      saved.platforms ??
      (criteria.watchProviderIds.length > 0 || criteria.excludeWatchProviderIds.length > 0),
    year: saved.year ?? (criteria.yearFrom != null || criteria.yearTo != null),
    rating:
      saved.rating ?? (criteria.minRating != null || criteria.maxRating != null),
    votes:
      saved.votes ??
      (criteria.minVotes != null || criteria.maxVotes != null),
    language:
      saved.language ??
      (Boolean(criteria.originalLanguage) ||
        criteria.originalLanguages.length > 0 ||
        criteria.excludeLanguages.length > 0),
    country: saved.country ?? Boolean(criteria.originCountry),
    certification:
      saved.certification ??
      (Boolean(criteria.certification) ||
        (criteria.certifications?.length ?? 0) > 0 ||
        criteria.excludeCertifications.length > 0),
    people: saved.people ?? (criteria.personIds.length > 0 || criteria.excludePersonIds.length > 0),
    collection: saved.collection ?? criteria.collectionId != null,
    studios: saved.studios ?? (criteria.companyIds.length > 0 || criteria.excludeCompanyIds.length > 0),
    libraryDate: saved.libraryDate ?? Boolean(criteria.addedFrom || criteria.addedTo),
    // Mantido no tipo por compatibilidade com prateleiras antigas; sempre desligado.
    releaseWindow: false,
    awards: saved.awards ?? criteria.awardIds.length > 0,
  };
}

export function appliedShelfCriteria(shelf: ShelfConfig): ShelfCriteria {
  const flags = resolveOptionalFilters(shelf);
  const criteria = defaultShelfCriteria(shelf.criteria);
  return {
    ...criteria,
    genreIds: flags.genres ? criteria.genreIds : [],
    excludeGenreIds: flags.genres ? criteria.excludeGenreIds : [],
    watchProviderIds: flags.platforms ? criteria.watchProviderIds : [],
    excludeWatchProviderIds: flags.platforms ? criteria.excludeWatchProviderIds : [],
    yearFrom: flags.year ? criteria.yearFrom : null,
    yearTo: flags.year ? criteria.yearTo : null,
    minRating: flags.rating ? criteria.minRating : null,
    maxRating: flags.rating ? criteria.maxRating : null,
    includeUnrated: flags.rating ? criteria.includeUnrated : false,
    minVotes: flags.votes ? criteria.minVotes : null,
    maxVotes: flags.votes ? criteria.maxVotes : null,
    originalLanguage: flags.language ? criteria.originalLanguage : null,
    originalLanguages: flags.language ? criteria.originalLanguages : [],
    excludeLanguages: flags.language ? criteria.excludeLanguages : [],
    originCountry: flags.country ? criteria.originCountry : null,
    certification: flags.certification ? criteria.certification : null,
    certifications: flags.certification
      ? normalizedCertifications(criteria)
      : [],
    excludeCertifications: flags.certification ? criteria.excludeCertifications : [],
    personIds: flags.people ? criteria.personIds : [],
    excludePersonIds: flags.people ? criteria.excludePersonIds : [],
    personDepartment: flags.people ? criteria.personDepartment : null,
    collectionId: flags.collection ? criteria.collectionId : null,
    companyIds: flags.studios ? criteria.companyIds : [],
    excludeCompanyIds: flags.studios ? criteria.excludeCompanyIds : [],
    addedFrom: flags.libraryDate ? criteria.addedFrom : null,
    addedTo: flags.libraryDate ? criteria.addedTo : null,
    releaseWindow: 'any',
    awardIds: flags.awards ? criteria.awardIds : [],
    awardMatch: flags.awards ? criteria.awardMatch : 'any',
  };
}

export type ProfileSettings = {
  avatarUpdatedAt: string | null;
};

export type AppState = {
  hero: HeroSettings;
  images: ImageSettings;
  profile: ProfileSettings;
  features: FeatureSettings;
  filters: FilterCardConfig[];
  shelves: ShelfConfig[];
  navigation?: NavigationSettings;
  cardAppearance?: CardAppearanceSettings;
  pictorium?: PictoriumSettings;
};

export type CachedTrailer = {
  tmdbId: number;
  mediaType: MediaKind;
  title: string;
  overview: string;
  youtubeKey: string;
  trailerName: string;
  backdropUrl: string | null;
  fingerprint: string;
  savedAt: string;
};

export const HERO_CACHE_LIMIT = 5;

export const HERO_GENRE_OPTIONS: {
  key: HeroGenreKey;
  label: string;
  movieGenreId: number;
  tvGenreId: number;
}[] = [
  { key: 'comedy', label: 'Comédia', movieGenreId: 35, tvGenreId: 35 },
  { key: 'action', label: 'Ação', movieGenreId: 28, tvGenreId: 10759 },
  { key: 'anime', label: 'Anime', movieGenreId: 16, tvGenreId: 16 },
];
