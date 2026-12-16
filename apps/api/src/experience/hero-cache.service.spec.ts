import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConfigService } from '@nestjs/config';
import { AppStateService } from './app-state.service.js';
import { CachedTrailer } from './experience.types.js';
import { HeroCacheService } from './hero-cache.service.js';

function trailer(id: number): CachedTrailer {
  return {
    tmdbId: id,
    mediaType: 'movie',
    title: `Titulo ${id}`,
    overview: '',
    youtubeKey: `key-${id}`,
    trailerName: 'Trailer dublado',
    backdropUrl: null,
    fingerprint: 'home|movie|',
    savedAt: new Date().toISOString(),
  };
}

describe('HeroCacheService', () => {
  it('mantém só os 5 trailers mais recentes', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-hero-'));
    const appState = new AppStateService({
      get: (key: string) => (key === 'ATOMIX_DATA_DIR' ? dir : undefined),
    } as unknown as ConfigService);
    const cache = new HeroCacheService(appState);

    await mkdir(cache.cacheDir(), { recursive: true });
    await writeFile(path.join(cache.cacheDir(), 'index.json'), '[]');

    for (let id = 1; id <= 6; id += 1) {
      await cache.remember(trailer(id));
    }

    const listed = await cache.list();
    expect(listed).toHaveLength(5);
    expect(listed.map((item) => item.tmdbId)).toEqual([6, 5, 4, 3, 2]);
  });
});
