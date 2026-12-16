import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

type CacheEntry = {
  expiresAt: number;
  payload: unknown;
};

@Injectable()
export class TmdbService {
  private readonly logger = new Logger(TmdbService.name);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly listTtlMs = 5 * 60 * 1000;
  private readonly configTtlMs = 60 * 60 * 1000;

  constructor(private readonly configService: ConfigService) {}

  async getMoviePopular(page: number) {
    return this.getJson('/movie/popular', { page: String(page) });
  }

  async getMovieNowPlaying(page: number) {
    return this.getJson('/movie/now_playing', { page: String(page) });
  }

  async searchMovies(query: string, page: number, year?: number | null) {
    return this.getJson('/search/movie', searchParams(query, page, year, 'year'));
  }

  async getMovie(id: number) {
    return this.getJson(
      `/movie/${id}`,
      {
        append_to_response: 'release_dates,images,credits,videos,watch/providers,external_ids',
        include_image_language: 'pt,pt-BR,en,null',
        include_video_language: 'pt-BR,pt,en,null',
      },
      6 * 60 * 60 * 1000,
    );
  }

  async getTvPopular(page: number) {
    return this.getJson('/tv/popular', { page: String(page) });
  }

  async searchTv(query: string, page: number, year?: number | null) {
    return this.getJson('/search/tv', searchParams(query, page, year, 'first_air_date_year'));
  }

  async findByImdb(imdbId: string) {
    return this.getJson(`/find/${imdbId}`, { external_source: 'imdb_id' });
  }

  async getTvSeason(id: number, season: number) {
    return this.getJson(`/tv/${id}/season/${season}`, {});
  }

  async getTvAggregateCredits(id: number) {
    return this.getJson(`/tv/${id}/aggregate_credits`, {}, 6 * 60 * 60 * 1000);
  }

  async getTvSummary(id: number) {
    return this.getJson(`/tv/${id}`, {}, 12 * 60 * 60 * 1000);
  }

  async getTv(id: number) {
    return this.getJson(
      `/tv/${id}`,
      {
        append_to_response: 'content_ratings,images,credits,videos,watch/providers,external_ids',
        include_image_language: 'pt,pt-BR,en,null',
        include_video_language: 'pt-BR,pt,en,null',
      },
      6 * 60 * 60 * 1000,
    );
  }

  async getMovieImages(id: number) {
    return this.getJson(`/movie/${id}/images`, {
      include_image_language: 'pt,pt-BR,en,null',
    });
  }

  async getMovieAlternativeTitles(id: number) {
    return this.getJson(`/movie/${id}/alternative_titles`, {}, 6 * 60 * 60 * 1000);
  }

  async getTvImages(id: number) {
    return this.getJson(`/tv/${id}/images`, {
      include_image_language: 'pt,pt-BR,en,null',
    });
  }

  async getTvSeasonImages(id: number, season: number) {
    return this.getJson(`/tv/${id}/season/${season}/images`, {
      include_image_language: 'pt,pt-BR,en,null',
    });
  }

  async getTvEpisodeImages(id: number, season: number, episode: number) {
    return this.getJson(`/tv/${id}/season/${season}/episode/${episode}/images`, {
      include_image_language: 'pt,pt-BR,en,null',
    });
  }

  async discoverAnime(page: number) {
    return this.getJson('/discover/tv', {
      page: String(page),
      with_genres: '16',
      with_original_language: 'ja',
      sort_by: 'popularity.desc',
    });
  }

  async getMovieGenres() {
    return this.getJson('/genre/movie/list', {});
  }

  async getTvGenres() {
    return this.getJson('/genre/tv/list', {});
  }

  async getConfiguration() {
    return this.getJson(
      '/configuration',
      {},
      this.configTtlMs,
    ) as Promise<Record<string, unknown>>;
  }

  async getMovieVideos(id: number) {
    return this.getJson(
      `/movie/${id}/videos`,
      { include_video_language: 'pt-BR,pt,en,null' },
      this.configTtlMs,
    );
  }

  async getTvVideos(id: number) {
    return this.getJson(
      `/tv/${id}/videos`,
      { include_video_language: 'pt-BR,pt,en,null' },
      this.configTtlMs,
    );
  }

  async getTvSimilar(id: number) {
    return this.getJson(`/tv/${id}/similar`, { page: '1' });
  }

  async getTvRecommendations(id: number) {
    return this.getJson(`/tv/${id}/recommendations`, { page: '1' });
  }

  async getMovieSimilar(id: number) {
    return this.getJson(`/movie/${id}/similar`, { page: '1' });
  }

  async getMovieRecommendations(id: number) {
    return this.getJson(`/movie/${id}/recommendations`, { page: '1' });
  }

  async discoverMovies(params: Record<string, string>) {
    return this.getJson('/discover/movie', params);
  }

  async discoverTv(params: Record<string, string>) {
    return this.getJson('/discover/tv', params);
  }

  async searchPeople(query: string) {
    return this.getJson('/search/person', { query, page: '1' });
  }

  async searchCollections(query: string) {
    return this.getJson('/search/collection', { query, page: '1' });
  }

  async searchCompanies(query: string) {
    return this.getJson('/search/company', { query, page: '1' });
  }

  async getCompany(id: number) {
    return this.getJson(`/company/${id}`, {});
  }

  async getCollection(id: number) {
    return this.getJson(`/collection/${id}`, {});
  }

  async getPerson(id: number) {
    return this.getJson(`/person/${id}`, {});
  }

  async getPersonMovieCredits(id: number) {
    return this.getJson(`/person/${id}/movie_credits`, {});
  }

  async getPersonTvCredits(id: number) {
    return this.getJson(`/person/${id}/tv_credits`, {});
  }

  async getWatchProviders(type: 'movie' | 'tv', region: string) {
    return this.getJson(`/watch/providers/${type}`, { watch_region: region });
  }

  async getLanguages() {
    return this.getJson('/configuration/languages', {}, this.configTtlMs);
  }

  isConfigured() {
    return Boolean(this.configService.get<string>('TMDB_API_KEY')?.trim());
  }

  private getApiKey(): string {
    const apiKey = this.configService.get<string>('TMDB_API_KEY')?.trim();

    if (!apiKey) {
      this.logger.error(
        'Catálogo TMDB indisponível: TMDB_API_KEY não está configurada.',
      );
      throw new ServiceUnavailableException({
        status: 'error',
        code: 'tmdb_not_configured',
        message:
          'O catálogo está indisponível. Configure TMDB_API_KEY no backend.',
      });
    }

    return apiKey;
  }

  private async getJson(
    path: string,
    params: Record<string, string>,
    ttlMs = this.listTtlMs,
  ): Promise<unknown> {
    const cacheKey = `${path}?${new URLSearchParams(params).toString()}`;
    const cached = this.cache.get(cacheKey);

    if (cached && cached.expiresAt > Date.now()) {
      return cached.payload;
    }

    const apiKey = this.getApiKey();
    const url = new URL(`https://api.themoviedb.org/3${path}`);

    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }

    url.searchParams.set('api_key', apiKey);
    url.searchParams.set('language', 'pt-BR');
    url.searchParams.set('include_adult', 'false');

    let response: Response;

    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(12_000),
      });
    } catch (error) {
      this.logger.error(`Falha de conexão com o TMDB em ${path}`);
      this.logger.debug(error instanceof Error ? error.message : 'unknown');
      throw new ServiceUnavailableException({
        status: 'error',
        code: 'tmdb_unreachable',
        message: 'Não foi possível conectar ao catálogo agora.',
      });
    }

    if (response.status === 429) {
      this.logger.warn(`Limite de requisições do TMDB atingido em ${path}`);
      throw new HttpException(
        {
          status: 'error',
          code: 'tmdb_rate_limited',
          message: 'O catálogo está temporariamente ocupado. Tente de novo em instantes.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (response.status === 404) {
      throw new HttpException(
        {
          status: 'error',
          code: 'tmdb_not_found',
          message: 'Conteúdo não encontrado no catálogo.',
        },
        HttpStatus.NOT_FOUND,
      );
    }

    if (!response.ok) {
      this.logger.error(
        `TMDB respondeu ${response.status} para ${path}`,
      );
      throw new ServiceUnavailableException({
        status: 'error',
        code: 'tmdb_error',
        message: 'O catálogo não pôde ser carregado.',
      });
    }

    try {
      const payload: unknown = await response.json();
      this.cache.set(cacheKey, {
        expiresAt: Date.now() + ttlMs,
        payload,
      });
      return payload;
    } catch {
      this.logger.error(`Resposta inválida do TMDB em ${path}`);
      throw new ServiceUnavailableException({
        status: 'error',
        code: 'tmdb_invalid_response',
        message: 'O catálogo retornou uma resposta inválida.',
      });
    }
  }
}

function searchParams(
  query: string,
  page: number,
  year: number | null | undefined,
  yearKey: 'year' | 'first_air_date_year',
): Record<string, string> {
  const params: Record<string, string> = { query, page: String(page) };
  if (year != null && year >= 1888 && year <= 2100) {
    params[yearKey] = String(year);
  }
  return params;
}
