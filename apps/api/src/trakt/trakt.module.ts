import { Module } from '@nestjs/common';
import { TraktClientService } from './trakt-client.service.js';
import { TraktController } from './trakt.controller.js';
import { TraktListCacheService } from './trakt-list-cache.service.js';
import { TraktService } from './trakt.service.js';

@Module({
  controllers: [TraktController],
  providers: [TraktClientService, TraktListCacheService, TraktService],
  exports: [TraktService, TraktClientService],
})
export class TraktModule {}
