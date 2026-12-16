import { Module, forwardRef } from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { LibraryModule } from '../library/library.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AddonCatalogService } from './addon-catalog.service.js';
import { AddonPlaybackController } from './addon-playback.controller.js';
import { AddonPlaybackService } from './addon-playback.service.js';
import { AddonStoreService } from './addon-store.service.js';
import { AddonStreamService } from './addon-stream.service.js';
import { AddonsController } from './addons.controller.js';
import { StremioProtocolClient } from './stremio-protocol.client.js';

@Module({
  imports: [
    PrismaModule,
    CatalogModule,
    forwardRef(() => AuthModule),
    forwardRef(() => LibraryModule),
  ],
  controllers: [AddonsController, AddonPlaybackController],
  providers: [
    AdminGuard,
    StremioProtocolClient,
    AddonStoreService,
    AddonStreamService,
    AddonPlaybackService,
    AddonCatalogService,
  ],
  exports: [AddonStoreService, AddonStreamService, AddonPlaybackService, AddonCatalogService],
})
export class AddonsModule {}
