import { Module, forwardRef } from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { ExperienceModule } from '../experience/experience.module.js';
import { AddonsModule } from '../addons/addons.module.js';
import { IptvModule } from '../iptv/iptv.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { LibraryController } from './library.controller.js';
import { ActivityController, SegmentController } from './segment.controller.js';
import { LibraryActivity } from './library-activity.js';
import { LibraryScanService } from './library-scan.service.js';
import { LibraryWatchService } from './library-watch.service.js';
import { SegmentStoreService } from './segment-store.service.js';
import { SegmentTaskService } from './segment-task.service.js';
import { HostSampler } from './host-sampler.service.js';
import { LibraryService } from './library.service.js';
import { ServerLiveGateway } from './server-live.gateway.js';
import { FacetLabelStore } from './facet-label-store.js';
import { LibraryFacetService } from './library-facet.service.js';
import { AwardIndexService } from './award-index.service.js';
import { LibraryStoreService } from './library-store.service.js';
import { FfmpegService } from './ffmpeg.service.js';
import { MediaInfoService } from './media-info.service.js';
import { MovieRemovalService } from './movie-removal.service.js';
import { ArtworkService } from './artwork.service.js';
import { PlaybackController } from './playback.controller.js';
import { TrickplayController } from './trickplay.controller.js';
import { TrickplayAdminController } from './trickplay-admin.controller.js';
import { TrickplayService } from './trickplay.service.js';
import { TrickplaySettingsService } from './trickplay-settings.service.js';
import { PlaybackHlsController } from './playback-hls.controller.js';
import { PlaybackPlanController } from './playback-plan.controller.js';
import { PlaybackProgressController } from './playback-progress.controller.js';
import { FavoritesController } from './favorites.controller.js';
import { FavoritesService } from './favorites.service.js';
import { TagsService } from './tags.service.js';
import { PlaybackProgressService } from './playback-progress.service.js';
import { TitleController } from './title.controller.js';
import { TitleService } from './title.service.js';

@Module({
  imports: [
    CatalogModule,
    PrismaModule,
    forwardRef(() => ExperienceModule),
    forwardRef(() => AuthModule),
    forwardRef(() => IptvModule),
    forwardRef(() => AddonsModule),
  ],
  controllers: [
    LibraryController,
    SegmentController,
    ActivityController,
    TitleController,
    PlaybackProgressController,
    FavoritesController,
    PlaybackPlanController,
    PlaybackHlsController,
    PlaybackController,
    TrickplayController,
    TrickplayAdminController,
  ],
  providers: [
    AdminGuard,
    AwardIndexService,
    LibraryStoreService,
    FacetLabelStore,
    LibraryFacetService,
    LibraryScanService,
    LibraryActivity,
    SegmentStoreService,
    SegmentTaskService,
    LibraryWatchService,
    HostSampler,
    LibraryService,
    ServerLiveGateway,
    PlaybackProgressService,
    FavoritesService,
    TagsService,
    TitleService,
    FfmpegService,
    TrickplayService,
    TrickplaySettingsService,
    MediaInfoService,
    MovieRemovalService,
    ArtworkService,
  ],
  exports: [
    LibraryService,
    PlaybackProgressService,
    FavoritesService,
    FacetLabelStore,
    AwardIndexService,
    FfmpegService,
    SegmentStoreService,
    SegmentTaskService,
    LibraryActivity,
  ],
})
export class LibraryModule {}
