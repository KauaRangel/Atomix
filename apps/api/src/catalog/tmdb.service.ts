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

  async searchMovies(query: string, page: number) {
    return this.getJson('/search/movie', { query, page: String(page) });
  }

  async getMovie(id: number) {
    return this.getJson(`/movie/${id}`, {});
  }

  async getTvPopular(page: number) {
    return this.getJson('/tv/popular', { page: String(page) });
  }

  async searchTv(query: string, page: number) {
    return this.getJson('/search/tv', { query, page: String(page) });
  }

  async getTv(id: number) {
    return this.getJson(`/tv/${id}`, {});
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
