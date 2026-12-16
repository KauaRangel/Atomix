import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
  forwardRef,
} from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { LibraryModule } from '../library/library.module.js';
import { AppStateService } from './app-state.service.js';
import { BrowseController } from './browse.controller.js';
import { BrowseService } from './browse.service.js';
import { HeroCacheService } from './hero-cache.service.js';
import { HeroController } from './hero.controller.js';
import { HeroService } from './hero.service.js';
import { MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';
import { PeopleController } from './people.controller.js';
import { PeopleService } from './people.service.js';
import { ProfileController } from './profile.controller.js';
import { FilterArtworkService } from './filter-artwork.service.js';
import { PartyController } from './party.controller.js';
import { PartyGateway } from './party.gateway.js';
import { PartyService } from './party.service.js';
import { ProfileService } from './profile.service.js';
import { NavigationController } from './navigation.controller.js';
import { SettingsController } from './settings.controller.js';
import { StripSettingsMiddleware } from './strip-settings.middleware.js';
import { PlaybackAvailabilityService } from './playback-availability.service.js';
import { PictoriumService } from './pictorium.service.js';
import { TraktModule } from '../trakt/trakt.module.js';
import { AddonsModule } from '../addons/addons.module.js';

@Module({
  imports: [
    CatalogModule,
    forwardRef(() => LibraryModule),
    forwardRef(() => AuthModule),
    forwardRef(() => AddonsModule),
    TraktModule,
  ],
  controllers: [
    HeroController,
    BrowseController,
    SettingsController,
    NavigationController,
    MediaController,
    ProfileController,
    PartyController,
    PeopleController,
  ],
  providers: [
    AdminGuard,
    AppStateService,
    HeroCacheService,
    PictoriumService,
    MediaService,
    HeroService,
    PlaybackAvailabilityService,
    BrowseService,
    StripSettingsMiddleware,
    ProfileService,
    PartyService,
    PartyGateway,
    PeopleService,
    FilterArtworkService,
  ],
  exports: [AppStateService, ProfileService, PlaybackAvailabilityService],
})
export class ExperienceModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(StripSettingsMiddleware).forRoutes({
      path: 'settings',
      method: RequestMethod.PATCH,
    });
  }
}
