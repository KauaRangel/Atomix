import { awardFactMatches } from '../library/award-catalog.js';
import { CatalogArea, MediaKind, ShelfConfig, ShelfSort } from './experience.types.js';

const MOVIE_SORT: Record<Exclude<ShelfSort, 'random' | 'trakt'>, string> = {
  popularity: 'popularity.desc',
  'popularity-asc': 'popularity.asc',
  rating: 'vote_average.desc',
  'rating-asc': 'vote_average.asc',
  release: 'primary_release_date.desc',
  'release-asc': 'primary_release_date.asc',
  title: 'original_title.asc',
  'title-desc': 'original_title.desc',
  votes: 'vote_count.desc',
  'votes-asc': 'vote_count.asc',
};

const SERIES_SORT: Record<Exclude<ShelfSort, 'random' | 'trakt'>, string> = {
  ...MOVIE_SORT,
  release: 'first_air_date.desc',
  'release-asc': 'first_air_date.asc',
  title: 'name.asc',
  'title-desc': 'name.desc',
};

export function tmdbDiscoverParams(
  type: MediaKind,
  shelf: ShelfConfig,
  genreIds: number[],
): Record<string, string> {
  const criteria = shelf.criteria;
  const sortMap = type === 'movie' ? MOVIE_SORT : SERIES_SORT;
  const params: Record<string, string> = {
    page: '1',
    sort_by:
      shelf.sort === 'random' || shelf.sort === 'trakt'
        ? 'popularity.desc'
        : (sortMap[shelf.sort as Exclude<ShelfSort, 'random' | 'trakt'>] ??
          'popularity.desc'),
  };

  if (genreIds.length > 0) {
    params.with_genres = genreIds.join(shelf.matchAll ? ',' : '|');
  }
  if (criteria.yearFrom) {
    const key = type === 'movie' ? 'primary_release_date.gte' : 'first_air_date.gte';
    params[key] = `${criteria.yearFrom}-01-01`;
  }
  if (criteria.yearTo) {
    const key = type === 'movie' ? 'primary_release_date.lte' : 'first_air_date.lte';
    params[key] = `${criteria.yearTo}-12-31`;
  }
  if (criteria.minRating != null) {
    params['vote_average.gte'] = String(criteria.minRating);
  }
  if (criteria.maxRating != null) {
    params['vote_average.lte'] = String(criteria.maxRating);
  }
  if (criteria.minVotes != null) {
    params['vote_count.gte'] = String(criteria.minVotes);
  }
  if (criteria.maxVotes != null) {
    params['vote_count.lte'] = String(criteria.maxVotes);
  }
  const languages =
    (criteria.originalLanguages ?? []).length > 0
      ? criteria.originalLanguages
      : criteria.originalLanguage
        ? [criteria.originalLanguage]
        : [];
  if (languages.length === 1) {
    params.with_original_language = languages[0];
  }
  if (criteria.originCountry) {
    params.with_origin_country = criteria.originCountry;
  }
  if ((criteria.personIds ?? []).length > 0) {
    const department = criteria.personDepartment;
    const joined = criteria.personIds.join(',');
    if (department === 'Directing' || department === 'Production' || department === 'Writing') {
      params.with_crew = joined;
    } else if (department === 'Acting') {
      params.with_cast = joined;
    } else {
      params.with_people = joined;
    }
  }
  if ((criteria.watchProviderIds ?? []).length > 0) {
    params.with_watch_providers = criteria.watchProviderIds.join('|');
    params.watch_region = criteria.watchRegion || 'BR';
    params.with_watch_monetization_types = 'flatrate|free|ads|rent|buy';
  }
  if ((criteria.companyIds ?? []).length > 0) {
    params.with_companies = criteria.companyIds.join('|');
  }
  const certifications =
    (criteria.certifications ?? []).length > 0
      ? criteria.certifications
      : criteria.certification
        ? [criteria.certification]
        : [];
  if (type === 'movie' && certifications.length > 0) {
    params.certification_country = 'BR';
    params.certification = certifications.join('|');
  }
  return params;
}

export type ShelfMatchItem = {
  type: string;
  year: string | null;
  rating: number | null;
  voteCount?: number | null;
  originalLanguage?: string | null;
  genreIds: number[];
  genreIdsKnown?: boolean;
  addedAt?: string | null;
  releaseDate?: string | null;
  releaseDateExact?: boolean;
  companiesKnown?: boolean;
  companyIds?: number[];
  watchProvidersKnown?: boolean;
  watchProviderIds?: number[];
  peopleKnown?: boolean;
  personIds?: number[];
  collectionKnown?: boolean;
  collectionId?: number | null;
  certificationKnown?: boolean;
  certification?: string | null;
  awardsKnown?: boolean;
  awards?: Array<{ id: string; won: boolean }>;
  posterPath?: string | null;
  posterUrl?: string | null;
  localOnly?: boolean;
};

export function itemMatchesShelf(
  item: ShelfMatchItem,
  shelf: Pick<ShelfConfig, 'matchAll' | 'criteria'>,
  filter: {
    action: { kind: string; genreId: number; mediaType?: string } | null;
  } | null,
  extraGenreId: number | null = null,
) {
  const year = Number(item.year);
  if (
    shelf.criteria.yearFrom != null &&
    (!Number.isFinite(year) || year < shelf.criteria.yearFrom)
  ) {
    return false;
  }
  if (
    shelf.criteria.yearTo != null &&
    (!Number.isFinite(year) || year > shelf.criteria.yearTo)
  ) {
    return false;
  }
  if (shelf.criteria.requirePoster && !item.posterPath && !item.posterUrl) {
    return false;
  }
  if (shelf.criteria.excludeUnmatched && item.localOnly) {
    return false;
  }
  if (item.rating == null) {
    if (
      !shelf.criteria.includeUnrated &&
      (shelf.criteria.minRating != null || shelf.criteria.maxRating != null)
    ) {
      return false;
    }
  } else {
    if (shelf.criteria.minRating != null && item.rating < shelf.criteria.minRating) {
      return false;
    }
    if (shelf.criteria.maxRating != null && item.rating > shelf.criteria.maxRating) {
      return false;
    }
  }
  if (
    shelf.criteria.minVotes != null &&
    (item.voteCount == null || item.voteCount < shelf.criteria.minVotes)
  ) {
    return false;
  }
  if (
    shelf.criteria.maxVotes != null &&
    (item.voteCount == null || item.voteCount > shelf.criteria.maxVotes)
  ) {
    return false;
  }
  const languages =
    (shelf.criteria.originalLanguages ?? []).length > 0
      ? shelf.criteria.originalLanguages
      : shelf.criteria.originalLanguage
        ? [shelf.criteria.originalLanguage]
        : [];
  if (
    languages.length > 0 &&
    (!item.originalLanguage || !languages.includes(item.originalLanguage))
  ) {
    return false;
  }
  const excludedLanguages = shelf.criteria.excludeLanguages ?? [];
  if (
    excludedLanguages.length > 0 &&
    item.originalLanguage &&
    excludedLanguages.includes(item.originalLanguage)
  ) {
    return false;
  }
  if (!matchesAddedRange(item.addedAt, shelf.criteria.addedFrom, shelf.criteria.addedTo)) {
    return false;
  }
  if (shelf.criteria.watchProviderIds.length > 0) {
    if (!item.watchProvidersKnown || !overlaps(shelf.criteria.watchProviderIds, item.watchProviderIds)) {
      return false;
    }
  }
  if (
    listed(item.watchProvidersKnown, item.watchProviderIds) &&
    overlaps(shelf.criteria.excludeWatchProviderIds, item.watchProviderIds)
  ) {
    return false;
  }
  if (shelf.criteria.companyIds.length > 0 && item.companiesKnown) {
    const ids = item.companyIds ?? [];
    if (!shelf.criteria.companyIds.some((id) => ids.includes(id))) {
      return false;
    }
  }
  if (listed(item.companiesKnown, item.companyIds) && overlaps(shelf.criteria.excludeCompanyIds, item.companyIds)) {
    return false;
  }
  if (shelf.criteria.personIds.length > 0 && item.peopleKnown) {
    const ids = item.personIds ?? [];
    if (!shelf.criteria.personIds.some((id) => ids.includes(id))) {
      return false;
    }
  }
  if (listed(item.peopleKnown, item.personIds) && overlaps(shelf.criteria.excludePersonIds, item.personIds)) {
    return false;
  }
  if (
    shelf.criteria.collectionId != null &&
    item.collectionKnown &&
    item.collectionId !== shelf.criteria.collectionId
  ) {
    return false;
  }
  const certifications =
    (shelf.criteria.certifications ?? []).length > 0
      ? shelf.criteria.certifications
      : shelf.criteria.certification
        ? [shelf.criteria.certification]
        : [];
  if (certifications.length > 0 && item.certificationKnown) {
    if (!item.certification || !certifications.includes(item.certification)) {
      return false;
    }
  }
  const excludedCertifications = shelf.criteria.excludeCertifications ?? [];
  if (
    excludedCertifications.length > 0 &&
    item.certificationKnown &&
    item.certification &&
    excludedCertifications.includes(item.certification)
  ) {
    return false;
  }
  const awardIds = shelf.criteria.awardIds ?? [];
  if (awardIds.length > 0) {
    if (!item.awardsKnown) {
      return false;
    }
    const mode = shelf.criteria.awardMatch ?? 'any';
    const hits = awardIds.map((id) =>
      awardFactMatches(
        (item.awards ?? []).find((award) => award.id === id),
        mode,
      ),
    );
    if (shelf.matchAll ? hits.some((hit) => !hit) : hits.every((hit) => !hit)) {
      return false;
    }
  }
  if (shelf.criteria.genreIds.length > 0) {
    const hit = shelf.matchAll
      ? shelf.criteria.genreIds.every((id) => item.genreIds.includes(id))
      : shelf.criteria.genreIds.some((id) => item.genreIds.includes(id));
    if (!hit) {
      return false;
    }
  }
  if (
    listed(item.genreIdsKnown, item.genreIds) &&
    overlaps(shelf.criteria.excludeGenreIds, item.genreIds)
  ) {
    return false;
  }
  if (filter?.action?.kind === 'genre') {
    if (filter.action.mediaType && filter.action.mediaType !== item.type) {
      return false;
    }
    return item.genreIds.includes(filter.action.genreId);
  }
  if (extraGenreId && !item.genreIds.includes(extraGenreId)) {
    return false;
  }
  return true;
}

function listed(known: boolean | undefined, ids: number[] | undefined) {
  if (known === false) {
    return false;
  }
  if (known === true) {
    return true;
  }
  return (ids ?? []).length > 0;
}

function overlaps(wanted: number[] | undefined, ids: number[] | undefined) {
  if (!wanted?.length) {
    return false;
  }
  const present = ids ?? [];
  return wanted.some((id) => present.includes(id));
}

function matchesAddedRange(addedAt: string | null | undefined, from: string | null, to: string | null) {
  if (!from && !to) {
    return true;
  }
  const day = addedAt?.slice(0, 10) ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return false;
  }
  if (from && day < from) {
    return false;
  }
  if (to && day > to) {
    return false;
  }
  return true;
}

export function combineShelfSources<T>(
  source: 'local' | 'tmdb' | 'both',
  localItems: T[],
  remoteItems: T[],
) {
  if (source === 'local') {
    return localItems;
  }
  if (source === 'tmdb') {
    return remoteItems;
  }
  return [...localItems, ...remoteItems];
}

export function compareShelfItems(
  left: {
    title: string;
    year: string | null;
    rating: number | null;
    voteCount?: number | null;
    popularity?: number | null;
  },
  right: {
    title: string;
    year: string | null;
    rating: number | null;
    voteCount?: number | null;
    popularity?: number | null;
  },
  sort: ShelfSort,
) {
  if (sort === 'title' || sort === 'title-desc') {
    return left.title.localeCompare(right.title, 'pt-BR') * (sort === 'title' ? 1 : -1);
  }
  if (sort.startsWith('release')) {
    return (Number(left.year) - Number(right.year)) * (sort === 'release-asc' ? 1 : -1);
  }
  if (sort.startsWith('rating')) {
    return ((left.rating ?? 0) - (right.rating ?? 0)) * (sort === 'rating-asc' ? 1 : -1);
  }
  if (sort.startsWith('votes')) {
    return ((left.voteCount ?? 0) - (right.voteCount ?? 0)) * (sort === 'votes-asc' ? 1 : -1);
  }
  if (sort.startsWith('popularity')) {
    const leftScore = left.popularity ?? left.rating ?? 0;
    const rightScore = right.popularity ?? right.rating ?? 0;
    return (leftScore - rightScore) * (sort === 'popularity-asc' ? 1 : -1);
  }
  return left.title.localeCompare(right.title, 'pt-BR');
}

export function shelfMediaTypes(area: CatalogArea, types: MediaKind[]): MediaKind[] {
  if (types.includes('movie') && types.includes('series')) {
    return ['movie', 'series'];
  }
  if (types.length === 1) {
    return types;
  }
  if (area === 'movies') {
    return ['movie'];
  }
  if (area === 'series' || area === 'animes') {
    return ['series'];
  }
  return types;
}

const CATALOG_PAGES = new Set<string>(['home', 'movies', 'series', 'animes']);

export function shelfVisibleOnPage(
  shelf: {
    hidden?: boolean;
    pageIds?: string[];
    areas: string[];
    disabledAreas?: string[];
  },
  pageId: string,
) {
  if (shelf.hidden) {
    return false;
  }
  if ((shelf.pageIds ?? []).includes(pageId)) {
    return !(shelf.disabledAreas ?? []).includes(pageId);
  }
  if (!CATALOG_PAGES.has(pageId)) {
    return false;
  }
  const explicitAreas = (shelf.pageIds ?? []).filter((id) => CATALOG_PAGES.has(id));
  if (explicitAreas.length > 0) {
    return false;
  }
  if (!shelf.areas.includes(pageId)) {
    return false;
  }
  return !(shelf.disabledAreas ?? []).includes(pageId);
}

export function compareByLibraryAddition(
  left: { addedAt?: string | null; title: string },
  right: { addedAt?: string | null; title: string },
) {
  const leftAt = left.addedAt ?? '';
  const rightAt = right.addedAt ?? '';
  if (leftAt !== rightAt) {
    return rightAt.localeCompare(leftAt);
  }
  return left.title.localeCompare(right.title, 'pt-BR');
}
