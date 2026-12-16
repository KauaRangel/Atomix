import { mkdtemp, mkdir, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConfigService } from '@nestjs/config';
import { CatalogService } from '../catalog/catalog.service.js';
import type { CatalogItem } from '../catalog/catalog.types.js';
import { ArtworkService } from './artwork.service.js';
import { LibraryActivity } from './library-activity.js';
import { LibraryScanService } from './library-scan.service.js';
import { LibraryStoreService } from './library-store.service.js';
import { LibraryWatchService } from './library-watch.service.js';
import type { MediaLibraryRecord } from './library.types.js';
import { catalogItemFromFile } from './local-facts.js';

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

describe('monitoramento das bibliotecas', () => {
  let dataDir = '';
  let movieRoot = '';
  let seriesRoot = '';
  let extraRoot = '';
  let store: LibraryStoreService;
  let service: LibraryWatchService;
  let activity: LibraryActivity;
  let searches = 0;
  let down = false;
  const previousData = process.env.ATOMIX_DATA_DIR;

  async function plant(root: string, relative: string, bytes = 4096, aged = true) {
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
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('o monitoramento não concluiu a tempo');
  }

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'atomix-watch-data-'));
    movieRoot = await mkdtemp(path.join(os.tmpdir(), 'atomix-watch-movies-'));
    seriesRoot = await mkdtemp(path.join(os.tmpdir(), 'atomix-watch-series-'));
    extraRoot = await mkdtemp(path.join(os.tmpdir(), 'atomix-watch-extra-'));
    process.env.ATOMIX_DATA_DIR = dataDir;
    searches = 0;
    down = false;
    const config = {
      get: (key: string) => {
        if (key === 'ATOMIX_DATA_DIR') return dataDir;
        if (key === 'ATOMIX_LIBRARY_STABLE_MS') return '400';
        if (key === 'ATOMIX_LIBRARY_WATCH') return 'true';
        if (key === 'ATOMIX_LIBRARY_RECONCILE_MINUTES') return '15';
        return undefined;
      },
    } as ConfigService;
    const catalog = {
      searchMovies: async (title: string, _page?: number, year?: number | null) => {
        searches += 1;
        if (down) throw new Error('tmdb indisponível');
        return {
          page: 1,
          totalPages: 1,
          totalResults: 1,
          items: [catalogItem(title, year ?? null, 'movie')],
        };
      },
      searchSeries: async (title: string, _page?: number, year?: number | null) => {
        searches += 1;
        if (down) throw new Error('tmdb indisponível');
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
    activity = new LibraryActivity();
    service = new LibraryWatchService(
      config,
      store,
      new LibraryScanService(catalog),
      activity,
      { backfill() { return undefined; } } as unknown as ArtworkService,
    );
    await store.saveAll([
      record('filmes', 'Filmes', 'movie', movieRoot),
      record('series', 'Séries', 'series', seriesRoot),
      record('extra', 'Outros filmes', 'movie', extraRoot),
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
    await rm(dataDir, { recursive: true, force: true });
    await rm(movieRoot, { recursive: true, force: true });
    await rm(seriesRoot, { recursive: true, force: true });
    await rm(extraRoot, { recursive: true, force: true });
  });

  it('detecta um filme novo pelo observador da pasta', async () => {
    const events: string[] = [];
    const subscription = activity.stream().subscribe((event) => {
      const data = event.data as { type?: string };
      if (data.type === 'library') events.push(data.type);
    });
    await plant(movieRoot, 'The Matrix (1999).mkv');
    await waitFor(async () => {
      const current = await library('filmes');
      return current?.items.some((item) => item.tmdbId === 603 && item.identified) === true;
    });
    await waitFor(async () => events.length > 0);
    const saved = await library('filmes');
    expect(saved?.items).toHaveLength(1);
    expect(catalogItemFromFile(saved!.items[0], 'movie').title).toContain('Matrix');
    expect(saved?.status).toBe('ready');
    subscription.unsubscribe();
  }, slow);

  it('detecta uma série e um episódio novo em uma série já registrada', async () => {
    await plant(seriesRoot, 'Dark/Season 01/Dark.S01E01.mkv');
    await waitFor(async () => {
      const item = (await library('series'))?.items[0];
      return item?.identified === true && item.episode === 1;
    });

    await plant(seriesRoot, 'Dark/Season 01/Dark.S01E02.mkv');
    await waitFor(async () => (await library('series'))?.items.length === 2);
    const episodes = (await library('series'))?.items.map((item) => item.episode).sort();
    expect(episodes).toEqual([1, 2]);
  }, slow);

  it('não identifica um arquivo enquanto a cópia ainda altera o tamanho', async () => {
    const relative = 'Dune (2021).mkv';
    const absolute = path.join(movieRoot, relative);
    await writeFile(absolute, Buffer.alloc(2048, 1));
    service.notify('filmes', relative);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await writeFile(absolute, Buffer.alloc(8000, 1));
    service.notify('filmes', relative);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await writeFile(absolute, Buffer.alloc(16000, 1));
    service.notify('filmes', relative);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await library('filmes'))?.items.some((item) => item.fileName.includes('Dune'))).toBe(false);

    await waitFor(async () =>
      (await library('filmes'))?.items.some((item) => item.fileName.includes('Dune')) === true,
    );
    expect((await library('filmes'))?.items.filter((item) => item.fileName.includes('Dune'))).toHaveLength(1);
  }, slow);

  it('renomeia e move sem duplicar, e mantém duas versões diferentes', async () => {
    await plant(movieRoot, 'The Matrix (1999).mkv');
    await plant(movieRoot, 'The Matrix (1999) 2160p.mkv');
    await service.reconcileLibrary('filmes');
    const current = await library('filmes');
    expect(current?.items).toHaveLength(2);
    const original = current?.items.find((item) => item.fileName === 'The Matrix (1999).mkv');
    expect(original?.inode).toBeGreaterThan(0);
    const before = await stat(path.join(movieRoot, 'The Matrix (1999).mkv'));
    await rename(
      path.join(movieRoot, 'The Matrix (1999).mkv'),
      path.join(movieRoot, 'The Matrix (1999) 1080p.mkv'),
    );
    const old = new Date(Date.now() - 60_000);
    await utimes(path.join(movieRoot, 'The Matrix (1999) 1080p.mkv'), old, old);
    service.notify('filmes', 'The Matrix (1999).mkv');
    service.notify('filmes', 'The Matrix (1999) 1080p.mkv');
    await waitFor(async () => {
      const names = (await library('filmes'))?.items.map((item) => item.fileName) ?? [];
      return names.includes('The Matrix (1999) 1080p.mkv') && !names.includes('The Matrix (1999).mkv');
    });
    const renamed = (await library('filmes'))?.items ?? [];
    expect(renamed).toHaveLength(2);
    const moved = renamed.find((item) => item.fileName.includes('1080p'));
    if (before.ino > 0) {
      expect(moved?.id).toBe(original?.id);
    }

    await rename(
      path.join(movieRoot, 'The Matrix (1999) 2160p.mkv'),
      path.join(extraRoot, 'The Matrix (1999) 2160p.mkv'),
    );
    await utimes(path.join(extraRoot, 'The Matrix (1999) 2160p.mkv'), old, old);
    service.notify('filmes', 'The Matrix (1999) 2160p.mkv');
    service.notify('extra', 'The Matrix (1999) 2160p.mkv');
    await waitFor(async () => (await library('extra'))?.items.length === 1);
    expect((await library('filmes'))?.items.some((item) => item.fileName.includes('2160p'))).toBe(false);
    expect((await library('extra'))?.items).toHaveLength(1);
  }, slow);

  it('remove o arquivo da biblioteca e ignora temporários', async () => {
    await plant(movieRoot, 'Arrival (2016).mkv');
    await plant(movieRoot, 'Arrival.sample.mkv');
    await plant(movieRoot, 'Arrival.mkv.part');
    await writeFile(path.join(movieRoot, 'nota.txt'), 'nao é vídeo');
    service.notify('filmes', 'Arrival (2016).mkv');
    service.notify('filmes', 'Arrival.sample.mkv');
    service.notify('filmes', 'Arrival.mkv.part');
    service.notify('filmes', 'nota.txt');
    await waitFor(async () => (await library('filmes'))?.items.length === 1);
    await rm(path.join(movieRoot, 'Arrival (2016).mkv'));
    service.notify('filmes', 'Arrival (2016).mkv');
    await waitFor(async () => (await library('filmes'))?.items.length === 0);
  }, slow);

  it('processa vários arquivos e não duplica os que já estão estáveis', async () => {
    for (let index = 0; index < 8; index += 1) {
      await plant(movieRoot, `Filme ${index} (199${index}).mkv`);
      service.notify('filmes', `Filme ${index} (199${index}).mkv`);
    }
    await waitFor(async () => (await library('filmes'))?.items.length === 8);
    const calls = searches;
    await service.reconcileLibrary('filmes');
    expect((await library('filmes'))?.items).toHaveLength(8);
    expect(searches).toBe(calls);
  }, slow);

  it('recupera arquivo criado com o serviço parado e volta a observar depois', async () => {
    service.stop();
    await plant(movieRoot, 'Contact (1997).mkv');
    service.start({ automatic: false });
    await service.reconcileAll('reinício');
    expect((await library('filmes'))?.items.map((item) => item.fileName)).toContain('Contact (1997).mkv');
    await plant(movieRoot, 'Arrival (2016).mkv');
    await waitFor(async () => (await library('filmes'))?.items.length === 2);
  }, slow);

  it('preserva a biblioteca quando a pasta fica inacessível e recupera o que a verificação encontra', async () => {
    await plant(movieRoot, 'The Matrix (1999).mkv');
    await service.reconcileLibrary('filmes');
    const before = await library('filmes');
    expect(before?.items).toHaveLength(1);
    await store.update((libraries) =>
      libraries.map((item) =>
        item.id === 'filmes' ? { ...item, rootPath: path.join(movieRoot, 'sumiu') } : item,
      ),
    );
    await service.reconcileLibrary('filmes');
    const blocked = await library('filmes');
    expect(blocked?.items).toHaveLength(1);
    expect(blocked?.items[0].title).toContain('Matrix');
    expect(blocked?.status).toBe('error');
    expect((await store.list()).some((item) => item.id === 'filmes')).toBe(true);

    await store.update((libraries) =>
      libraries.map((item) => (item.id === 'filmes' ? { ...item, rootPath: movieRoot } : item)),
    );
    service.stop();
    await plant(movieRoot, 'Arrival (2016).mkv');
    service.start({ automatic: false });
    await service.reconcileAll('periódica');
    const restored = await library('filmes');
    expect(restored?.status).toBe('ready');
    expect(restored?.items.map((item) => item.fileName).sort()).toEqual([
      'Arrival (2016).mkv',
      'The Matrix (1999).mkv',
    ]);
  }, slow);

  it('guarda o arquivo quando o catálogo externo falha e retoma a identificação depois', async () => {
    down = true;
    await plant(movieRoot, 'Blade Runner (1982).mkv');
    service.notify('filmes', 'Blade Runner (1982).mkv');
    await waitFor(async () => Boolean((await library('filmes'))?.items[0]?.metadataRetryAt));
    const pending = (await library('filmes'))?.items[0];
    expect(pending?.identified).toBe(false);
    expect(pending?.metadataRetryAt).toBeTruthy();

    down = false;
    await store.update((libraries) =>
      libraries.map((item) =>
        item.id !== 'filmes'
          ? item
          : {
              ...item,
              items: item.items.map((file) => ({
                ...file,
                metadataRetryAt: new Date(Date.now() - 1_000).toISOString(),
              })),
            },
      ),
    );
    await service.reconcileLibrary('filmes');
    const ready = (await library('filmes'))?.items[0];
    expect(ready?.identified).toBe(true);
    expect(ready?.tmdbId).toBe(603);
    expect(ready?.metadataRetryAt).toBeNull();
  }, slow);
});
