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

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'atomix-auth-e2e-'));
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
        get: (key: string) =>
          key === 'ATOMIX_DATA_DIR' ? dataDir : undefined,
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

  it('cria conta, impede e-mail duplicado e limita a cinco perfis', async () => {
    const created = await request(app.getHttpServer()).post('/auth/register').send({
      name: 'Kaua',
      email: 'kaua@atomix.test',
      password: 'password1',
      confirmPassword: 'password1',
    });
    expect([200, 201]).toContain(created.status);
    expect(created.body.account.email).toBe('kaua@atomix.test');
    expect(created.body.profiles).toHaveLength(1);
    expect(created.body.profiles[0].isPrimary).toBe(true);
    expect(created.body.token).toBeTruthy();

    const duplicate = await request(app.getHttpServer()).post('/auth/register').send({
      name: 'Outro',
      email: 'kaua@atomix.test',
      password: 'password1',
      confirmPassword: 'password1',
    });
    expect(duplicate.status).toBe(409);

    const auth = { Authorization: `Bearer ${created.body.token}` };
    for (let index = 0; index < 4; index += 1) {
      const added = await request(app.getHttpServer())
        .post('/auth/profiles')
        .set(auth)
        .send({ name: `Perfil ${index + 2}` });
      expect([200, 201]).toContain(added.status);
    }
    const sixth = await request(app.getHttpServer())
      .post('/auth/profiles')
      .set(auth)
      .send({ name: 'Sexto' });
    expect(sixth.status).toBe(400);
  });
});
