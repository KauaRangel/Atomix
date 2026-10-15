import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';
import { TmdbService } from './tmdb.service.js';

@Module({
  controllers: [CatalogController],
  providers: [TmdbService, CatalogService],
})
export class CatalogModule {}
