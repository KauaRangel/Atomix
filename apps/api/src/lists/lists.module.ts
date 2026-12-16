import { Module, forwardRef } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ExperienceModule } from '../experience/experience.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { TraktModule } from '../trakt/trakt.module.js';
import { DiscoveryService } from './discovery.service.js';
import { ListImportService } from './list-import.service.js';
import { ListsController } from './lists.controller.js';
import { ListProviderRegistry } from './providers/provider-registry.js';
import { TraktListProvider } from './providers/trakt.list-provider.js';

@Module({
  imports: [
    PrismaModule,
    TraktModule,
    forwardRef(() => ExperienceModule),
    forwardRef(() => AuthModule),
  ],
  controllers: [ListsController],
  providers: [
    TraktListProvider,
    ListProviderRegistry,
    DiscoveryService,
    ListImportService,
  ],
  exports: [ListProviderRegistry, DiscoveryService, ListImportService],
})
export class ListsModule {}
