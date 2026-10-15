import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

describe('Catalog (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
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
        get: (key: string) => (key === 'TMDB_API_KEY' ? '' : undefined),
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

  it('GET /catalog/home sem chave retorna erro controlado', async () => {
    const response = await request(app.getHttpServer()).get('/catalog/home');

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      status: 'error',
      code: 'tmdb_not_configured',
    });
    expect(JSON.stringify(response.body)).not.toContain('themoviedb.org');
  });

  it('GET /catalog/movies/search sem termo retorna 400', async () => {
    await request(app.getHttpServer())
      .get('/catalog/movies/search')
      .expect(400);
  });
});
