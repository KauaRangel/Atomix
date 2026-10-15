import { Test, TestingModule } from '@nestjs/testing';
import { HealthService } from './health.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('HealthService', () => {
  let healthService: HealthService;
  let queryRawUnsafe: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    queryRawUnsafe = vi.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HealthService,
        {
          provide: PrismaService,
          useValue: { $queryRawUnsafe: queryRawUnsafe },
        },
      ],
    }).compile();

    healthService = module.get(HealthService);
  });

  it('retorna true quando o banco responde', async () => {
    queryRawUnsafe.mockResolvedValue([{ '?column?': 1 }]);

    await expect(healthService.pingDatabase()).resolves.toBe(true);
  });

  it('retorna false quando o banco falha', async () => {
    queryRawUnsafe.mockRejectedValue(new Error('connection refused'));

    await expect(healthService.pingDatabase()).resolves.toBe(false);
  });
});
