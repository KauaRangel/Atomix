import { mkdtemp, mkdir, rename, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CatalogService } from '../catalog/catalog.service.js';
import type { CatalogItem } from '../catalog/catalog.types.js';
import { ArtworkService } from './artwork.service.js';
import { LibraryActivity } from './library-activity.js';
import { LibraryScanService } from './library-scan.service.js';
import { LibraryStoreService } from './library-store.service.js';
import { LibraryWatchService } from './library-watch.service.js';
import type { MediaLibraryRecord } from './library.types.js';

const slow = 20_000;

function catalogItem(title: string, year: number | null, type: 'movie' | 'series'): CatalogItem {
  return {
    tmdbId: type === 'movie' ? 603 : 60708,
    type,
    title,
    overview: 'Sinopse de teste',
    releaseDate: year ? `${year}-01-01` : null,
    year: year ? String(year) : null,
    rating: 8,
    voteCount: 10,
    popularity: 10,
    posterPath: '/poster.jpg',
    backdropPath: '/backdrop.jpg',
    posterUrl: null,
    backdropUrl: null,
    landscapeUrl: null,
    originalLanguage: 'en',
    genreIds: [18],
  };
}

function record(
  id: string,
  name: string,
  kind: 'movie' | 'series',
  rootPath: string,
): MediaLibraryRecord {
  const now = new Date().toISOString();
  return {
    id,
    accountId: null,
    name,
    kind,
    rootPath,
    displayTarget: kind === 'series' ? 'series' : 'movies',
    displayTargets: [kind === 'series' ? 'series' : 'movies'],
    slug: id,
    enabled: true,
    status: 'ready',
    errorMessage: null,
    foundCount: 0,
    matchedCount: 0,
    pendingCount: 0,
    lastScanAt: null,
    createdAt: now,
    updatedAt: now,
    items: [],
  };
}

describe('Bloco 1 — ingestão provisional (incomplete media)', () => {
  let dataDir = '';
  let movieRoot = '';
  let seriesRoot = '';
  let store: LibraryStoreService;
  let service: LibraryWatchService;
  let searches = 0;
  let artworkCalls = 0;
  const previousData = process.env.ATOMIX_DATA_DIR;
  const previousFlag = process.env.ATOMIX_LIBRARY_INCOMPLETE_MEDIA;

  async function plant(root: string, relative: string, bytes = 4096, aged = false) {
    const absolute = path.join(root, relative);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, Buffer.alloc(bytes, 7));
    if (aged) {
      const old = new Date(Date.now() - 60_000);
      await utimes(absolute, old, old);
    }
    return absolute;
  }

  async function library(id: string) {
    return (await store.list()).find((item) => item.id === id);
  }

  async function waitFor(check: () => Promise<boolean>, timeout = 12_000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await check()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    throw new Error('condição não satisfeita a tempo');
  }

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'atomix-incomplete-data-'));
    movieRoot = await mkdtemp(path.join(os.tmpdir(), 'atomix-incomplete-movies-'));
    seriesRoot = await mkdtemp(path.join(os.tmpdir(), 'atomix-incomplete-series-'));
    process.env.ATOMIX_DATA_DIR = dataDir;
    process.env.ATOMIX_LIBRARY_INCOMPLETE_MEDIA = 'true';
    searches = 0;
    artworkCalls = 0;
    const config = {
      get: (key: string) => {
        if (key === 'ATOMIX_DATA_DIR') return dataDir;
        if (key === 'ATOMIX_LIBRARY_STABLE_MS') return '200';
        if (key === 'ATOMIX_LIBRARY_WATCH') return 'true';
        if (key === 'ATOMIX_LIBRARY_RECONCILE_MINUTES') return '15';
        if (key === 'ATOMIX_LIBRARY_INCOMPLETE_MEDIA') return 'true';
        return undefined;
      },
    } as ConfigService;
    const catalog = {
      searchMovies: async (title: string, _page?: number, year?: number | null) => {
        searches += 1;
        return {
          page: 1,
          totalPages: 1,
          totalResults: 1,
          items: [catalogItem(title, year ?? null, 'movie')],
        };
      },
      searchSeries: async (title: string, _page?: number, year?: number | null) => {
        searches += 1;
        return {
          page: 1,
          totalPages: 1,
          totalResults: 1,
          items: [catalogItem(title, year ?? null, 'series')],
        };
      },
      getMovie: async () => null,
      getSeries: async () => null,
      findByImdb: async () => null,
    } as unknown as CatalogService;
    store = new LibraryStoreService(config);
    service = new LibraryWatchService(
      config,
      store,
      new LibraryScanService(catalog),
      new LibraryActivity(),
      {
        backfill() {
          artworkCalls += 1;
          return undefined;
        },
      } as unknown as ArtworkService,
    );
    await store.saveAll([
      record('filmes', 'Filmes', 'movie', movieRoot),
      record('series', 'Séries', 'series', seriesRoot),
    ]);
    service.start({ automatic: false });
    await service.sync();
  });

  afterEach(async () => {
    service.stop();
    if (previousData === undefined) {
      delete process.env.ATOMIX_DATA_DIR;
    } else {
      process.env.ATOMIX_DATA_DIR = previousData;
    }
    if (previousFlag === undefined) {
      delete process.env.ATOMIX_LIBRARY_INCOMPLETE_MEDIA;
    } else {
      process.env.ATOMIX_LIBRARY_INCOMPLETE_MEDIA = previousFlag;
    }
    await rm(dataDir, { recursive: true, force: true });
    await rm(movieRoot, { recursive: true, force: true });
    await rm(seriesRoot, { recursive: true, force: true });
  });

  it('1. indexa MKV com .part como provisional', async () => {
    await plant(movieRoot, 'Arrival (2016).mkv.part', 8_192);
    service.notify('filmes', 'Arrival (2016).mkv.part');
    await waitFor(async () => (await library('filmes'))?.items.length === 1);
    const item = (await library('filmes'))!.items[0];
    expect(item.id).toBe('filmes:Arrival (2016).mkv');
    expect(item.relativePath).toBe('Arrival (2016).mkv');
    expect(item.sourceRelativePath).toBe('Arrival (2016).mkv.part');
    expect(item.arrivalState).toBe('arriving');
    expect(item.identified).toBe(true);
  }, slow);

  it('2. indexa MKV com .!qB como provisional', async () => {
    await plant(movieRoot, 'Dune (2021).mkv.!qB', 8_192);
    service.notify('filmes', 'Dune (2021).mkv.!qB');
    await waitFor(async () => (await library('filmes'))?.items.length === 1);
    const item = (await library('filmes'))!.items[0];
    expect(item.id).toBe('filmes:Dune (2021).mkv');
    expect(item.sourceRelativePath).toBe('Dune (2021).mkv.!qB');
    expect(item.arrivalState).toBe('arriving');
  }, slow);

  it('3. indexa MKV crescendo sem extensão temporária', async () => {
    const relative = 'Blade Runner (1982).mkv';
    const absolute = path.join(movieRoot, relative);
    await writeFile(absolute, Buffer.alloc(3_000, 1));
    service.notify('filmes', relative);
    await waitFor(async () => (await library('filmes'))?.items.length === 1);
    expect((await library('filmes'))!.items[0].arrivalState).toBe('arriving');

    await writeFile(absolute, Buffer.alloc(12_000, 1));
    service.notify('filmes', relative);
    await waitFor(async () => (await library('filmes'))!.items[0].fileSize === 12_000);
    expect((await library('filmes'))!.items).toHaveLength(1);
    expect((await library('filmes'))!.items[0].arrivalState).toBe('arriving');
  }, slow);

  it('4. identifica episódio S01E02 incompleto', async () => {
    await plant(seriesRoot, 'Dark/Season 01/Dark.S01E02.mkv.part', 8_192);
    service.notify('series', 'Dark/Season 01/Dark.S01E02.mkv.part');
    await waitFor(async () => (await library('series'))?.items.length === 1);
    const item = (await library('series'))!.items[0];
    expect(item.season).toBe(1);
    expect(item.episode).toBe(2);
    expect(item.relativePath).toBe('Dark/Season 01/Dark.S01E02.mkv');
    expect(item.arrivalState).toBe('arriving');
  }, slow);

  it('5. arquivo pausado permanece arriving e único', async () => {
    await plant(movieRoot, 'Paused (2020).mkv.part', 20_000);
    service.notify('filmes', 'Paused (2020).mkv.part');
    await waitFor(async () => (await library('filmes'))?.items.length === 1);
    const before = searches;
    await new Promise((resolve) => setTimeout(resolve, 400));
    service.notify('filmes', 'Paused (2020).mkv.part');
    await waitFor(async () => (await library('filmes'))!.items[0].fileSize === 20_000);
    expect((await library('filmes'))!.items).toHaveLength(1);
    expect((await library('filmes'))!.items[0].arrivalState).toBe('arriving');
    expect(searches).toBe(before);
  }, slow);

  it('6–7. rename temp→definitivo sem duplicar; permanece arriving (não promove)', async () => {
    await plant(movieRoot, 'Matrix (1999).mkv.part', 8_192);
    service.notify('filmes', 'Matrix (1999).mkv.part');
    await waitFor(async () => (await library('filmes'))?.items.length === 1);
    const originalId = (await library('filmes'))!.items[0].id;
    const beforeSearches = searches;

    await rename(
      path.join(movieRoot, 'Matrix (1999).mkv.part'),
      path.join(movieRoot, 'Matrix (1999).mkv'),
    );
    const aged = new Date(Date.now() - 60_000);
    await utimes(path.join(movieRoot, 'Matrix (1999).mkv'), aged, aged);
    service.notify('filmes', 'Matrix (1999).mkv.part');
    service.notify('filmes', 'Matrix (1999).mkv');
    await waitFor(async () => {
      const item = (await library('filmes'))?.items[0];
      return (
        item?.sourceRelativePath == null &&
        item?.relativePath === 'Matrix (1999).mkv' &&
        (await library('filmes'))?.items.length === 1
      );
    });
    const after = (await library('filmes'))!.items[0];
    expect(after.id).toBe(originalId);
    expect((await library('filmes'))!.items).toHaveLength(1);
    expect(after.arrivalState).toBe('arriving');
    expect(searches).toBe(beforeSearches);
  }, slow);

  it('8. não reconsulta TMDB só porque o tamanho mudou', async () => {
    const relative = 'Contact (1997).mkv.part';
    await plant(movieRoot, relative, 4_096);
    service.notify('filmes', relative);
    await waitFor(async () => (await library('filmes'))?.items[0]?.identified === true);
    const afterIdentify = searches;
    await writeFile(path.join(movieRoot, relative), Buffer.alloc(16_384, 2));
    service.notify('filmes', relative);
    await waitFor(async () => (await library('filmes'))!.items[0].fileSize === 16_384);
    expect(searches).toBe(afterIdentify);
    expect(artworkCalls).toBe(0);
  }, slow);

  it('9–10. flag desligada ignora temps (regressão)', async () => {
    service.stop();
    process.env.ATOMIX_LIBRARY_INCOMPLETE_MEDIA = 'false';
    const config = {
      get: (key: string) => {
        if (key === 'ATOMIX_DATA_DIR') return dataDir;
        if (key === 'ATOMIX_LIBRARY_STABLE_MS') return '200';
        if (key === 'ATOMIX_LIBRARY_WATCH') return 'true';
        if (key === 'ATOMIX_LIBRARY_INCOMPLETE_MEDIA') return 'false';
        return undefined;
      },
    } as ConfigService;
    const catalog = {
      searchMovies: async () => ({
        page: 1,
        totalPages: 1,
        totalResults: 0,
        items: [],
      }),
      searchSeries: async () => ({
        page: 1,
        totalPages: 1,
        totalResults: 0,
        items: [],
      }),
      getMovie: async () => null,
      getSeries: async () => null,
      findByImdb: async () => null,
    } as unknown as CatalogService;
    service = new LibraryWatchService(
      config,
      store,
      new LibraryScanService(catalog),
      new LibraryActivity(),
      { backfill() { return undefined; } } as unknown as ArtworkService,
    );
    await store.saveAll([record('filmes', 'Filmes', 'movie', movieRoot)]);
    service.start({ automatic: false });
    await service.sync();

    await plant(movieRoot, 'Legacy.mkv.part', 8_192);
    service.notify('filmes', 'Legacy.mkv.part');
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect((await library('filmes'))?.items ?? []).toHaveLength(0);

    await plant(movieRoot, 'Legacy Complete (1999).mkv', 8_192, true);
    service.notify('filmes', 'Legacy Complete (1999).mkv');
    await waitFor(async () => ((await library('filmes'))?.items.length ?? 0) >= 1);
    expect((await library('filmes'))!.items.every((item) => !item.sourceRelativePath)).toBe(
      true,
    );
  }, slow);
});
