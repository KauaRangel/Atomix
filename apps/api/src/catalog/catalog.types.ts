export type CatalogMediaType = 'movie' | 'series';

export type CatalogGenre = {
  id: number;
  name: string;
};

export type CatalogItem = {
  tmdbId: number;
  type: CatalogMediaType;
  title: string;
  overview: string;
  releaseDate: string | null;
  year: string | null;
  rating: number | null;
  voteCount: number | null;
  popularity: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  landscapeUrl: string | null;
  logoUrl?: string | null;
  originalTitle?: string | null;
  originalLanguage: string | null;
  genreIds: number[];
  availableLocally?: boolean;
  localOnly?: boolean;
  playItemId?: string | null;
  resumeSeconds?: number | null;
  progress?: number | null;
  libraryItemId?: string | null;
  genreIdsKnown?: boolean;
  companiesKnown?: boolean;
  peopleKnown?: boolean;
  collectionKnown?: boolean;
  certificationKnown?: boolean;
  companyIds?: number[];
  watchProviderIds?: number[];
  watchProvidersKnown?: boolean;
  personIds?: number[];
  collectionId?: number | null;
  certification?: string | null;
  awardsKnown?: boolean;
  awards?: Array<{ id: string; won: boolean }>;
  addedAt?: string | null;
  releaseDateExact?: boolean;
  kind?: 'movie' | 'series' | 'season' | 'episode';
  season?: number | null;
  label?: string | null;
  tags?: string[];
  versions?: Array<{ itemId: string; label: string }>;
  origin?: 'local' | 'iptv' | 'addon';
  iptvEntryId?: string | null;
  genres?: CatalogGenre[];
  runtimeMinutes?: number | null;
  seasonCount?: number | null;
  episodeCount?: number | null;
  qualityLabel?: string | null;
  watchProviders?: Array<{ id: number; name: string; logoUrl: string | null }>;
};

export type CatalogList = {
  page: number;
  totalPages: number;
  totalResults: number;
  items: CatalogItem[];
};

export type CatalogHome = {
  featured: CatalogItem | null;
  popularMovies: CatalogItem[];
  popularSeries: CatalogItem[];
  nowPlaying: CatalogItem[];
};

export type TitleCastMember = {
  id: number;
  name: string;
  character: string | null;
  photoUrl: string | null;
};

export type CatalogTitleRecord = CatalogItem & {
  runtimeMinutes: number | null;
  certification: string | null;
  genres: CatalogGenre[];
  logoUrl: string | null;
  seasonCount: number | null;
  youtubeKey: string | null;
  trailerName: string | null;
  cast: TitleCastMember[];
  creators?: Array<{ id: number; name: string }>;
  seasonSummaries?: TitleSeasonSummary[];
  seriesStatus?: string | null;
  nextSeason?: {
    season: number;
    name: string;
    airDate: string | null;
    confirmed: boolean;
  } | null;
  companyIds?: number[];
  companies?: Array<{ id: number; name: string; logoUrl?: string | null }>;
  watchProviderIds?: number[];
  watchProviders?: Array<{ id: number; name: string; logoUrl: string | null }>;
  personIds?: number[];
  collectionId?: number | null;
  collectionName?: string | null;
  collectionPosterUrl?: string | null;
};

export type TitleSeasonSummary = {
  season: number;
  name: string;
  episodeCount: number;
  airDate: string | null;
};
