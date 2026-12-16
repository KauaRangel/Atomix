import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { CatalogService } from './../src/catalog/catalog.service.js';
import { AppModule } from './../src/app.module.js';
import { catalogLocalId } from './../src/library/library-id.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { authHeader, withAuth } from './auth-header.js';

const emptyList = {
  page: 1,
  totalPages: 1,
  totalResults: 0,
  items: [],
};

describe('Libraries (e2e)', () => {
  let app: INestApplication<App>;
  let dataDir: string;
  let mediaRoot: string;

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'atomix-lib-data-'));
    mediaRoot = await mkdtemp(path.join(os.tmpdir(), 'atomix-lib-media-'));
    await mkdir(path.join(mediaRoot, 'movies'), { recursive: true });
    await mkdir(path.join(mediaRoot, 'series', 'Dark', 'Season 01'), {
      recursive: true,
    });
    await writeFile(
      path.join(mediaRoot, 'movies', 'The Matrix (1999).mkv'),
      Buffer.alloc(2048, 1),
    );
    await writeFile(
      path.join(mediaRoot, 'series', 'Dark', 'Season 01', 'Dark.S01E01.mkv'),
      Buffer.alloc(2048, 1),
    );

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        $connect: vi.fn(),
        $disconnect: vi.fn(),
        $queryRawUnsafe: vi.fn(),
      })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => {
          if (key === 'TMDB_API_KEY') {
            return '';
          }
          if (key === 'ATOMIX_DATA_DIR') {
            return dataDir;
          }
          if (key === 'ATOMIX_LIBRARY_ROOTS') {
            return mediaRoot;
          }
          return undefined;
        },
      })
      .overrideProvider(CatalogService)
      .useValue({
        searchMovies: async () => emptyList,
        searchSeries: async () => emptyList,
        discoverMovies: async () => emptyList,
        discoverSeries: async () => emptyList,
        getNowPlayingMovies: async () => emptyList,
        getPopularAnimes: async () => emptyList,
        attachImages: async <T>(value: T) => value,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('cadastra bibliotecas, varre arquivos e persiste após nova leitura', async () => {
    const auth = await authHeader(app.getHttpServer());
    const api = withAuth(app.getHttpServer(), auth);
    const roots = await api.get('/libraries/roots');
    expect(roots.status).toBe(200);
    expect(
      (roots.body.directories as Array<{ path: string }>).some(
        (item) => path.resolve(item.path).toLowerCase() === path.resolve(mediaRoot).toLowerCase(),
      ),
    ).toBe(true);

    const locations = await api.get('/libraries/folders');
    expect(locations.status).toBe(200);
    expect(locations.body.locations).toBe(true);
    expect(locations.body.directories.length).toBeGreaterThan(0);

    const nested = await api
      .get('/libraries/folders')
      .query({ path: path.join(mediaRoot, 'movies') });
    expect(nested.status).toBe(200);
    expect(nested.body.locations).toBe(false);
    expect(String(nested.body.path).toLowerCase()).toContain('movies');

    const outside = await api.get('/libraries/folders').query({ path: os.tmpdir() });
    expect(outside.status).toBe(200);

    const extra = await mkdtemp(path.join(os.tmpdir(), 'atomix-lib-extra-'));
    const authorized = await api.post('/libraries/roots').send({ path: extra });
    expect([200, 201]).toContain(authorized.status);
    expect(
      (authorized.body.directories as Array<{ path: string }>).some(
        (item) => path.resolve(item.path).toLowerCase() === path.resolve(extra).toLowerCase(),
      ),
    ).toBe(true);

    const blocked = await api.post('/libraries').send({
      name: 'Inválida',
      kind: 'movie',
      rootPath: os.tmpdir(),
    });
    expect(blocked.status).toBe(400);

    const movies = await api.post('/libraries').send({
      name: 'Meus filmes',
      kind: 'movie',
      rootPath: path.join(mediaRoot, 'movies'),
      displayTarget: 'movies',
    });
    expect([200, 201]).toContain(movies.status);
    expect(movies.body.name).toBe('Meus filmes');

    const series = await api.post('/libraries').send({
      name: 'Séries dubladas',
      kind: 'series',
      rootPath: path.join(mediaRoot, 'series'),
      displayTarget: 'series',
    });
    expect([200, 201]).toContain(series.status);

    const movieReady = await waitReady(app, movies.body.id, auth);
    const seriesReady = await waitReady(app, series.body.id, auth);
    expect(movieReady.foundCount).toBe(1);
    expect(seriesReady.foundCount).toBe(1);
    expect(seriesReady.items[0].season).toBe(1);
    expect(seriesReady.items[0].episode).toBe(1);
    expect(movieReady.items[0]).not.toHaveProperty('absolutePath');

    const playItem = movieReady.items[0] as { id: string; tmdbId: number | null };
    const streamed = await api
      .get(`/playback/${playItem.id}`)
      .set('Range', 'bytes=0-15');
    expect(streamed.status).toBe(206);
    expect(String(streamed.headers['content-range'])).toMatch(/^bytes 0-15\//);
    expect(streamed.text ?? '').not.toContain(mediaRoot);

    const queryStreamed = await api
      .get('/playback')
      .query({ item: playItem.id })
      .set('Range', 'bytes=0-15');
    expect(queryStreamed.status).toBe(206);

    const invalidRange = await api
      .get(`/playback/${playItem.id}`)
      .set('Range', 'bytes=999999-9999999');
    expect(invalidRange.status).toBe(416);

    const unknownPlay = await api.get('/playback/item-inexistente');
    expect(unknownPlay.status).toBe(404);

    const titleId = playItem.tmdbId ?? catalogLocalId(playItem.id);
    const titlePage = await api.get(`/titles/movie/${titleId}`);
    expect(titlePage.status).toBe(200);
    expect(titlePage.body.playable).toBe(true);
    expect(titlePage.body.sources[0].itemId).toBe(playItem.id);
    expect(JSON.stringify(titlePage.body)).not.toContain('absolutePath');

    const listed = await api.get('/libraries');
    expect(listed.body).toHaveLength(2);

    const missing = await api.post(`/libraries/${movies.body.id}/scan`).send();
    expect([200, 201]).toContain(missing.status);

    const browseMovies = await api.get('/browse/movies');
    expect(browseMovies.status).toBe(200);
    const localShelf = browseMovies.body.shelves.find(
      (shelf: { id?: string; libraryId?: string }) =>
        shelf.libraryId === movies.body.id || shelf.id === `library:${movies.body.id}`,
    );
    expect(localShelf).toBeTruthy();
    expect(localShelf.items[0].availableLocally).toBe(true);
    expect(localShelf.items[0].title).toContain('Matrix');
  });
});

async function waitReady(
  app: INestApplication<App>,
  id: string,
  auth: { Authorization: string },
) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const response = await request(app.getHttpServer())
        .get(`/libraries/${id}`)
        .set(auth);
      if (response.body.status === 'ready' || response.body.status === 'error') {
        return response.body as {
          foundCount: number;
          status: string;
          items: Array<{
            id: string;
            tmdbId: number | null;
            season: number | null;
            episode: number | null;
            title: string;
          }>;
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  throw new Error('varredura não concluiu');
}
