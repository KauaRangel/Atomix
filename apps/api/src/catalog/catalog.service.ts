import { Injectable } from '@nestjs/common';
import {
  CatalogGenre,
  CatalogHome,
  CatalogItem,
  CatalogList,
  CatalogMediaType,
} from './catalog.types.js';
import { TmdbService } from './tmdb.service.js';

type TmdbListResponse = {
  page?: number;
  total_pages?: number;
  total_results?: number;
  results?: TmdbMedia[];
};

type TmdbMedia = {
  id?: number;
  title?: string;
  name?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  poster_path?: string | null;
  backdrop_path?: string | null;
  original_language?: string;
  genre_ids?: number[];
  genres?: { id?: number }[];
};

type TmdbGenreList = {
  genres?: { id?: number; name?: string }[];
};

type TmdbImageConfig = {
  images?: {
    secure_base_url?: string;
    poster_sizes?: string[];
    backdrop_sizes?: string[];
  };
};

@Injectable()
export class CatalogService {
  constructor(private readonly tmdbService: TmdbService) {}

  async getHome(): Promise<CatalogHome> {
    const [movies, series, releases] = await Promise.all([
      this.mapList(this.tmdbService.getMoviePopular(1), 'movie'),
      this.mapList(this.tmdbService.getTvPopular(1), 'series'),
      this.mapList(this.tmdbService.getMovieNowPlaying(1), 'movie'),
    ]);

    const featuredCandidate =
      releases.items.find((item) => item.backdropPath) ??
      movies.items.find((item) => item.backdropPath) ??
      movies.items[0] ??
      null;

    return this.attachImages({
      featured: featuredCandidate,
      popularMovies: movies.items.slice(0, 12),
      popularSeries: series.items.slice(0, 12),
      nowPlaying: releases.items.slice(0, 12),
    });
  }

  async getPopularMovies(page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.getMoviePopular(page), 'movie'),
    );
  }

  async getNowPlayingMovies(page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.getMovieNowPlaying(page), 'movie'),
    );
  }

  async searchMovies(query: string, page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.searchMovies(query, page), 'movie'),
    );
  }

  async getMovie(id: number) {
    const payload = (await this.tmdbService.getMovie(id)) as TmdbMedia;
    const item = this.mapItem(payload, 'movie');
    return item ? this.attachImages(item) : null;
  }

  async getPopularSeries(page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.getTvPopular(page), 'series'),
    );
  }

  async searchSeries(query: string, page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.searchTv(query, page), 'series'),
    );
  }

  async getSeries(id: number) {
    const payload = (await this.tmdbService.getTv(id)) as TmdbMedia;
    const item = this.mapItem(payload, 'series');
    return item ? this.attachImages(item) : null;
  }

  async getPopularAnimes(page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.discoverAnime(page), 'series'),
    );
  }

  async getGenres(type: CatalogMediaType): Promise<CatalogGenre[]> {
    const payload = (await (type === 'movie'
      ? this.tmdbService.getMovieGenres()
      : this.tmdbService.getTvGenres())) as TmdbGenreList;

    return (payload.genres ?? [])
      .filter((genre) => typeof genre.id === 'number' && genre.name)
      .map((genre) => ({ id: genre.id as number, name: genre.name as string }));
  }

  private async mapList(
    request: Promise<unknown>,
    type: CatalogMediaType,
  ): Promise<CatalogList> {
    const payload = (await request) as TmdbListResponse;
    const items = (payload.results ?? [])
      .map((item) => this.mapItem(item, type))
      .filter((item): item is CatalogItem => item !== null);

    return {
      page: payload.page ?? 1,
      totalPages: payload.total_pages ?? 1,
      totalResults: payload.total_results ?? items.length,
      items,
    };
  }

  private async imageBase(): Promise<{
    base: string;
    posterSize: string;
    backdropSize: string;
    landscapeSize: string;
  }> {
    try {
      const config = (await this.tmdbService.getConfiguration()) as TmdbImageConfig;
      const base =
        config.images?.secure_base_url ?? 'https://image.tmdb.org/t/p/';
      return {
        base,
        posterSize: this.pickSize(config.images?.poster_sizes, 'w342'),
        landscapeSize: this.pickSize(config.images?.backdrop_sizes, 'w780'),
        backdropSize: this.pickSize(config.images?.backdrop_sizes, 'w1280'),
      };
    } catch {
      return {
        base: 'https://image.tmdb.org/t/p/',
        posterSize: 'w342',
        landscapeSize: 'w780',
        backdropSize: 'w1280',
      };
    }
  }

  private pickSize(sizes: string[] | undefined, preferred: string) {
    if (sizes?.includes(preferred)) {
      return preferred;
    }

    return sizes?.[0] ?? preferred;
  }

  private mapItem(
    item: TmdbMedia,
    type: CatalogMediaType,
  ): CatalogItem | null {
    if (typeof item.id !== 'number') {
      return null;
    }

    const title = (type === 'movie' ? item.title : item.name)?.trim();

    if (!title) {
      return null;
    }

    const releaseDate =
      (type === 'movie' ? item.release_date : item.first_air_date) || null;

    return {
      tmdbId: item.id,
      type,
      title,
      overview: item.overview?.trim() ?? '',
      releaseDate,
      year: releaseDate ? releaseDate.slice(0, 4) : null,
      rating:
        typeof item.vote_average === 'number'
          ? Math.round(item.vote_average * 10) / 10
          : null,
      posterPath: item.poster_path ?? null,
      backdropPath: item.backdrop_path ?? null,
      posterUrl: null,
      backdropUrl: null,
      landscapeUrl: null,
      originalLanguage: item.original_language ?? null,
      genreIds:
        item.genre_ids ??
        (item.genres ?? [])
          .map((genre) => genre.id)
          .filter((id): id is number => typeof id === 'number'),
    };
  }

  async attachImages<T extends CatalogItem | CatalogList | CatalogHome>(
    value: T,
  ): Promise<T> {
    const images = await this.imageBase();

    const withUrls = (item: CatalogItem | null): CatalogItem | null => {
      if (!item) {
        return null;
      }

      return {
        ...item,
        posterUrl: this.buildImageUrl(images.base, images.posterSize, item.posterPath),
        landscapeUrl: this.buildImageUrl(
          images.base,
          images.landscapeSize,
          item.backdropPath,
        ),
        backdropUrl: this.buildImageUrl(
          images.base,
          images.backdropSize,
          item.backdropPath,
        ),
      };
    };

    if ('items' in (value as CatalogList)) {
      const list = value as CatalogList;
      return {
        ...list,
        items: list.items
          .map((item) => withUrls(item))
          .filter((item): item is CatalogItem => item !== null),
      } as T;
    }

    if ('popularMovies' in (value as CatalogHome)) {
      const home = value as CatalogHome;
      return {
        featured: withUrls(home.featured),
        popularMovies: home.popularMovies
          .map((item) => withUrls(item))
          .filter((item): item is CatalogItem => item !== null),
        popularSeries: home.popularSeries
          .map((item) => withUrls(item))
          .filter((item): item is CatalogItem => item !== null),
        nowPlaying: home.nowPlaying
          .map((item) => withUrls(item))
          .filter((item): item is CatalogItem => item !== null),
      } as T;
    }

    return withUrls(value as CatalogItem) as T;
  }

  private buildImageUrl(
    base: string,
    size: string,
    path: string | null,
  ): string | null {
    if (!path) {
      return null;
    }

    return `${base}${size}${path}`;
  }
}
