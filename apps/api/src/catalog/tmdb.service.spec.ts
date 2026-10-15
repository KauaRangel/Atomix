import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import { TmdbService } from './tmdb.service.js';

describe('TmdbService', () => {
  it('recusa consulta sem TMDB_API_KEY', async () => {
    const service = new TmdbService({
      get: (key: string) => (key === 'TMDB_API_KEY' ? '   ' : undefined),
    } as unknown as ConfigService);

    await expect(service.getMoviePopular(1)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
