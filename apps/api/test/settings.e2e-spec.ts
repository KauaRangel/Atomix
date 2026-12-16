import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { authHeader, withAuth } from './auth-header.js';

describe('Settings (e2e)', () => {
  let app: INestApplication<App>;
  let dataDir: string;
  let auth: { Authorization: string };

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'atomix-settings-e2e-'));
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
          return undefined;
        },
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
    auth = await authHeader(app.getHttpServer());
  });

  afterEach(async () => {
    await app.close();
  });

  it('PATCH /settings ignora options e persiste a hero', async () => {
    const response = await withAuth(app.getHttpServer(), auth)
      .patch('/settings')
      .send({
        hero: {
          playSeconds: 33,
          gapSeconds: 6,
          mediaTypes: ['movie'],
          genreKeys: ['comedy'],
        },
        options: { heroGenres: [{ key: 'comedy', label: 'Comédia' }] },
      });

    expect(response.status).toBe(200);
    expect(response.body.hero).toMatchObject({
      playSeconds: 33,
      gapSeconds: 6,
      mediaTypes: ['movie'],
      genreKeys: ['comedy'],
    });

    const stored = await withAuth(app.getHttpServer(), auth).get('/settings');
    expect(stored.body.hero.playSeconds).toBe(33);
    expect(stored.body.hero.genreKeys).toEqual(['comedy']);
  });

  it('PATCH /settings persiste ordem e desativação por página', async () => {
    const current = await withAuth(app.getHttpServer(), auth).get('/settings');
    const shelves = current.body.shelves as Array<{
      id: string;
      areas: string[];
      areaPositions?: Record<string, number>;
      disabledAreas?: string[];
    }>;
    const home = shelves.filter((shelf) => shelf.areas.includes('home'));
    const first = home[0];
    const second = home[1];
    expect(first && second).toBeTruthy();

    const next = shelves.map((shelf) => {
      if (shelf.id === first.id) {
        return {
          ...shelf,
          disabledAreas: ['home'],
          areaPositions: { ...shelf.areaPositions, home: 1 },
        };
      }
      if (shelf.id === second.id) {
        return {
          ...shelf,
          disabledAreas: [],
          areaPositions: { ...shelf.areaPositions, home: 0 },
        };
      }
      return shelf;
    });

    const response = await withAuth(app.getHttpServer(), auth)
      .patch('/settings')
      .send({ shelves: next });

    expect(response.status).toBe(200);
    const savedFirst = response.body.shelves.find(
      (shelf: { id: string }) => shelf.id === first.id,
    );
    const savedSecond = response.body.shelves.find(
      (shelf: { id: string }) => shelf.id === second.id,
    );
    expect(savedFirst.disabledAreas).toEqual(['home']);
    expect(savedSecond.areaPositions.home).toBe(0);
    expect(savedFirst.areaPositions.home).toBe(1);
  });

  it('PATCH /settings persiste gênero e ordenação da prateleira', async () => {
    const current = await withAuth(app.getHttpServer(), auth).get('/settings');
    const shelves = current.body.shelves as Array<Record<string, unknown>>;
    const first = {
      ...shelves[0],
      sort: 'rating',
      matchAll: false,
    } as Record<string, unknown>;
    first.criteria = {
      ...(first.criteria as object),
      genreIds: [27],
      yearFrom: 1990,
      minRating: 7,
      originalLanguage: 'en',
    };
    const response = await withAuth(app.getHttpServer(), auth)
      .patch('/settings')
      .send({ shelves: shelves.map((shelf, index) => (index === 0 ? first : shelf)) });
    expect(response.status).toBe(200);
    expect(response.body.shelves[0].sort).toBe('rating');
    expect(response.body.shelves[0].criteria.genreIds).toEqual([27]);
    expect(response.body.shelves[0].criteria.originalLanguage).toBe('en');
  });

  it('PATCH /settings aceita imageSource, libraryId nulo e ignora library extra', async () => {
    const current = await withAuth(app.getHttpServer(), auth).get('/settings');
    const shelves = current.body.shelves as Array<Record<string, unknown>>;
    const first = {
      ...shelves[0],
      imageSource: 'tmdb',
      libraryId: null,
      hidden: false,
      ownPage: false,
      library: { name: 'não deveria existir' },
    };

    const response = await withAuth(app.getHttpServer(), auth)
      .patch('/settings')
      .send({
        shelves: shelves.map((shelf, index) => (index === 0 ? first : shelf)),
      });

    expect(response.status).toBe(200);
    expect(response.body.shelves[0].imageSource).toBe('tmdb');
    expect(response.body.shelves[0].libraryId).toBeNull();
    expect(response.body.shelves[0].hidden).toBe(false);
    expect(response.body.shelves[0].library).toBeUndefined();
  });

  it('GET e POST /profile salvam avatar por URL', async () => {
    const missing = await withAuth(app.getHttpServer(), auth).get('/profile');
    expect(missing.status).toBe(200);
    expect(missing.body.avatarUrl).toBeNull();

    const invalid = await withAuth(app.getHttpServer(), auth)
      .post('/profile/avatar/url')
      .send({ url: 'not-a-url' });
    expect(invalid.status).toBe(400);

    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const saved = await withAuth(app.getHttpServer(), auth)
      .post('/profile/avatar')
      .attach('file', png, { filename: 'avatar.png', contentType: 'image/png' });
    expect(saved.status).toBe(200);
    expect(saved.body.avatarUrl).toEqual(expect.stringContaining('/media/profile/avatar'));

    const after = await withAuth(app.getHttpServer(), auth).get('/profile');
    expect(after.body.avatarUrl).toEqual(expect.stringContaining('/media/profile/avatar'));

    const parsed = new URL(saved.body.avatarUrl as string);
    const image = await request(app.getHttpServer()).get(
      `${parsed.pathname}${parsed.search}`,
    );
    expect(image.status).toBe(200);
    expect(String(image.headers['content-type'])).toMatch(/image\//);
  });
});
