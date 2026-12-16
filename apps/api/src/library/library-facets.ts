import type { LibraryKind } from './library.types.js';

export type FacetMedia = 'movie' | 'series';

export type FacetItem = {
  season: number | null;
  tmdbId: number | null;
  genreIds?: number[];
  originalLanguage?: string | null;
  companyIds?: number[];
  watchProviderIds?: number[];
  personIds?: number[];
  collectionId?: number | null;
  certification?: string | null;
  year?: number | null;
  rating?: number | null;
  voteCount?: number | null;
};

export type FacetLibrary = {
  kind: LibraryKind;
  items: FacetItem[];
};

export type FacetNameMap = Record<string, string>;

export type FacetLabels = {
  genres: FacetNameMap;
  languages: FacetNameMap;
  companies: FacetNameMap;
  companyLogos: FacetNameMap;
  providers: FacetNameMap;
  providerLogos: FacetNameMap;
  people: FacetNameMap;
  peoplePhotos: FacetNameMap;
  collections: FacetNameMap;
  collectionPosters: FacetNameMap;
  resolved: Record<string, true>;
};

export type FacetOption = { id: number; name: string; logoUrl?: string | null };
export type FacetLanguage = { id: string; name: string };

export type CollectedFacets = {
  genreIds: number[];
  languages: string[];
  certifications: string[];
  companyIds: number[];
  providerIds: number[];
  personIds: number[];
  collectionIds: number[];
  ranges: {
    yearMin: number | null;
    yearMax: number | null;
    ratingMin: number | null;
    ratingMax: number | null;
    voteMin: number | null;
    voteMax: number | null;
  };
  titles: Array<{
    type: FacetMedia;
    tmdbId: number;
    key: string;
    companyIds: number[];
    personIds: number[];
    watchProviderIds: number[];
    providersKnown: boolean;
    collectionId: number | null;
  }>;
};

export type LibraryFacetPayload = {
  genres: FacetOption[];
  languages: FacetLanguage[];
  certifications: string[];
  companies: FacetOption[];
  providers: FacetOption[];
  people: FacetOption[];
  collections: FacetOption[];
  ranges: CollectedFacets['ranges'];
  pending: boolean;
  awards: Array<{ id: string; name: string; group: string; media: 'movie' | 'series' }>;
  awardsPending: boolean;
};

const CERT_ORDER = ['L', '10', '12', '14', '16', '18'];

export function parseFacetMedia(value?: string): FacetMedia[] {
  const parts = (value ?? 'movie,series')
    .split(',')
    .map((item) => item.trim())
    .filter((item): item is FacetMedia => item === 'movie' || item === 'series');
  const unique = [...new Set(parts)];
  return unique.length > 0 ? unique : ['movie', 'series'];
}

export function libraryItemType(kind: LibraryKind, item: FacetItem): FacetMedia {
  if (kind === 'movie') {
    return 'movie';
  }
  if (kind === 'series') {
    return 'series';
  }
  return item.season != null ? 'series' : 'movie';
}

export function collectFacetValues(
  libraries: FacetLibrary[],
  media: FacetMedia[],
): CollectedFacets {
  const genreIds = new Set<number>();
  const languages = new Set<string>();
  const certifications = new Set<string>();
  const companyIds = new Set<number>();
  const providerIds = new Set<number>();
  const personIds = new Set<number>();
  const collectionIds = new Set<number>();
  const titles = new Map<string, CollectedFacets['titles'][number]>();
  const years: number[] = [];
  const ratings: number[] = [];
  const votes: number[] = [];
  const wanted = new Set(media);

  for (const library of libraries) {
    for (const item of library.items) {
      const type = libraryItemType(library.kind, item);
      if (!wanted.has(type)) {
        continue;
      }
      for (const id of item.genreIds ?? []) {
        if (Number.isInteger(id) && id > 0) {
          genreIds.add(id);
        }
      }
      const language = item.originalLanguage?.trim().toLowerCase();
      if (language) {
        languages.add(language);
      }
      const certification = item.certification?.trim();
      if (certification) {
        certifications.add(certification);
      }
      for (const id of item.companyIds ?? []) {
        if (Number.isInteger(id) && id > 0) {
          companyIds.add(id);
        }
      }
      for (const id of item.watchProviderIds ?? []) {
        if (Number.isInteger(id) && id > 0) {
          providerIds.add(id);
        }
      }
      for (const id of item.personIds ?? []) {
        if (Number.isInteger(id) && id > 0) {
          personIds.add(id);
        }
      }
      if (Number.isInteger(item.collectionId) && (item.collectionId ?? 0) > 0) {
        collectionIds.add(item.collectionId as number);
      }
      if (Number.isInteger(item.year) && (item.year ?? 0) > 1800) {
        years.push(item.year as number);
      }
      if (typeof item.rating === 'number' && Number.isFinite(item.rating)) {
        ratings.push(item.rating);
      }
      if (typeof item.voteCount === 'number' && Number.isFinite(item.voteCount)) {
        votes.push(item.voteCount);
      }
      if (Number.isInteger(item.tmdbId) && (item.tmdbId ?? 0) > 0) {
        const key = `${type}:${item.tmdbId}`;
        const current = titles.get(key);
        const companyIds = uniqueIds([...(current?.companyIds ?? []), ...(item.companyIds ?? [])]);
        const personIds = uniqueIds([...(current?.personIds ?? []), ...(item.personIds ?? [])]);
        const watchProviderIds = uniqueIds([
          ...(current?.watchProviderIds ?? []),
          ...(item.watchProviderIds ?? []),
        ]);
        const collectionId = item.collectionId ?? current?.collectionId ?? null;
        titles.set(key, {
          type,
          tmdbId: item.tmdbId as number,
          key,
          companyIds,
          personIds,
          watchProviderIds,
          providersKnown: current?.providersKnown === true || Array.isArray(item.watchProviderIds),
          collectionId: Number.isInteger(collectionId) && (collectionId ?? 0) > 0 ? collectionId : null,
        });
      }
    }
  }

  return {
    genreIds: [...genreIds],
    languages: [...languages],
    certifications: [...certifications].sort(compareCertifications),
    companyIds: [...companyIds],
    providerIds: [...providerIds],
    personIds: [...personIds],
    collectionIds: [...collectionIds],
    ranges: {
      yearMin: bounds(years).min,
      yearMax: bounds(years).max,
      ratingMin: bounds(ratings).min,
      ratingMax: bounds(ratings).max,
      voteMin: bounds(votes).min,
      voteMax: bounds(votes).max,
    },
    titles: [...titles.values()],
  };
}

export function titlesNeedingLabels(collected: CollectedFacets, labels: FacetLabels) {
  return collected.titles.filter((title) => {
    if (labels.resolved[title.key]) {
      const missingLogo = title.companyIds.some((id) => labels.companyLogos[String(id)] == null);
      const missingProvider = title.watchProviderIds.some((id) => !labels.providers[String(id)]);
      const missingPersonPhoto = title.personIds.some((id) => labels.peoplePhotos[String(id)] == null);
      const missingCollectionPoster =
        title.collectionId != null && labels.collectionPosters[String(title.collectionId)] == null;
      return (
        !title.providersKnown ||
        missingLogo ||
        missingProvider ||
        missingPersonPhoto ||
        missingCollectionPoster
      );
    }
    const needsCompany = title.companyIds.some((id) => !labels.companies[String(id)]);
    const needsPerson = title.personIds.some((id) => !labels.people[String(id)]);
    const needsCollection =
      title.collectionId != null && !labels.collections[String(title.collectionId)];
    return needsCompany || needsPerson || needsCollection;
  });
}

export function projectLibraryFacets(
  collected: CollectedFacets,
  labels: FacetLabels,
  pending: boolean,
): LibraryFacetPayload {
  return {
    genres: namedOptions(collected.genreIds, labels.genres, (id) => `Gênero ${id}`),
    languages: collected.languages
      .map((id) => ({ id, name: labels.languages[id] || id }))
      .sort((left, right) => left.name.localeCompare(right.name, 'pt-BR')),
    certifications: collected.certifications,
    companies: namedOptions(collected.companyIds, labels.companies).map((item) => ({
      ...item,
      logoUrl: labels.companyLogos[String(item.id)] || null,
    })),
    providers: namedOptions(collected.providerIds, labels.providers).map((item) => ({
      ...item,
      logoUrl: labels.providerLogos[String(item.id)] || null,
    })),
    people: namedOptions(collected.personIds, labels.people).map((item) => ({
      ...item,
      logoUrl: labels.peoplePhotos[String(item.id)] || null,
    })),
    collections: namedOptions(collected.collectionIds, labels.collections).map((item) => ({
      ...item,
      logoUrl: labels.collectionPosters[String(item.id)] || null,
    })),
    ranges: collected.ranges,
    pending,
    awards: [],
    awardsPending: false,
  };
}

function namedOptions(
  ids: number[],
  names: FacetNameMap,
  fallback?: (id: number) => string,
): FacetOption[] {
  return ids
    .map((id) => {
      const name = names[String(id)] || (fallback ? fallback(id) : '');
      return name ? { id, name } : null;
    })
    .filter((item): item is FacetOption => item != null)
    .sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'));
}

function bounds(values: number[]) {
  if (values.length === 0) {
    return { min: null, max: null };
  }
  return { min: Math.min(...values), max: Math.max(...values) };
}

function uniqueIds(values: number[]) {
  return [...new Set(values.filter((id) => Number.isInteger(id) && id > 0))];
}

function compareCertifications(left: string, right: string) {
  const leftIndex = CERT_ORDER.indexOf(left.toUpperCase() === 'LIVRE' ? 'L' : left.toUpperCase());
  const rightIndex = CERT_ORDER.indexOf(right.toUpperCase() === 'LIVRE' ? 'L' : right.toUpperCase());
  if (leftIndex >= 0 || rightIndex >= 0) {
    return (leftIndex < 0 ? 99 : leftIndex) - (rightIndex < 0 ? 99 : rightIndex);
  }
  return left.localeCompare(right, 'pt-BR');
}
