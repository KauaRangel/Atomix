export type CatalogMediaType = "movie" | "series";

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

export class CatalogRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export async function fetchCatalog<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, { signal });
  const payload = (await response.json().catch(() => null)) as
    | { message?: string }
    | T
    | null;

  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "message" in payload
        ? String(payload.message)
        : "Não foi possível carregar o catálogo.";
    throw new CatalogRequestError(message, response.status);
  }

  return payload as T;
}
