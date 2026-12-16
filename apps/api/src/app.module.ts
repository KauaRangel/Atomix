import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AddonsModule } from './addons/addons.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ExperienceModule } from './experience/experience.module.js';
import { HealthModule } from './health/health.module.js';
import { IptvModule } from './iptv/iptv.module.js';
import { LibraryModule } from './library/library.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ListsModule } from './lists/lists.module.js';
import { TraktModule } from './trakt/trakt.module.js';

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(apiDir, '..', '..');

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.join(apiDir, '.env'),
        path.join(repoRoot, '.env'),
        path.join(process.cwd(), '.env'),
      ],
    }),
    PrismaModule,
    AuthModule,
    HealthModule,
    CatalogModule,
    LibraryModule,
    IptvModule,
    AddonsModule,
    TraktModule,
    ListsModule,
    ExperienceModule,
  ],
})
export class AppModule {}
