import { Module, forwardRef } from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { ExperienceModule } from '../experience/experience.module.js';
import { LibraryModule } from '../library/library.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { IptvCatalogService } from './iptv-catalog.service.js';
import { IptvController } from './iptv.controller.js';
import { IptvIdentifyService } from './iptv-identify.service.js';
import { IptvImportService } from './iptv-import.service.js';
import { IptvIntegrityService } from './iptv-integrity.service.js';
import { IptvPlaybackController } from './iptv-playback.controller.js';
import { IptvPlaybackService } from './iptv-playback.service.js';
import { IptvService } from './iptv.service.js';
import { IptvSyncService } from './iptv-sync.service.js';

@Module({
  imports: [
    PrismaModule,
    CatalogModule,
    forwardRef(() => ExperienceModule),
    forwardRef(() => AuthModule),
    forwardRef(() => LibraryModule),
  ],
  controllers: [IptvController, IptvPlaybackController],
  providers: [
    AdminGuard,
    IptvService,
    IptvSyncService,
    IptvCatalogService,
    IptvIdentifyService,
    IptvImportService,
    IptvIntegrityService,
    IptvPlaybackService,
  ],
  exports: [
    IptvService,
    IptvCatalogService,
    IptvPlaybackService,
    IptvIdentifyService,
    IptvImportService,
    IptvIntegrityService,
  ],
})
export class IptvModule {}
