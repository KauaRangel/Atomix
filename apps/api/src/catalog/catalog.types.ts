export type CatalogMediaType = 'movie' | 'series';

export type CatalogItem = {
  tmdbId: number;
  type: CatalogMediaType;
  title: string;
  overview: string;
  releaseDate: string | null;
  year: string | null;
  rating: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  landscapeUrl: string | null;
  originalLanguage: string | null;
  genreIds: number[];
};

export type CatalogList = {
  page: number;
  totalPages: number;
  totalResults: number;
  items: CatalogItem[];
};

export type CatalogGenre = {
  id: number;
  name: string;
};

export type CatalogHome = {
  featured: CatalogItem | null;
  popularMovies: CatalogItem[];
  popularSeries: CatalogItem[];
  nowPlaying: CatalogItem[];
};
