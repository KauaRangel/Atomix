import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PreviewShelfDto } from './dto/update-settings.dto.js';
import { BrowseService } from './browse.service.js';
import type { CatalogArea, ShelfConfig } from './experience.types.js';

@ApiTags('browse')
@Controller('browse')
export class BrowseController {
  constructor(private readonly browseService: BrowseService) {}

  @Post('preview')
  @ApiOperation({ summary: 'Prévia de uma prateleira sem salvar as configurações' })
  preview(@Body() body: PreviewShelfDto) {
    return this.browseService.preview(body.area, body.shelf as ShelfConfig);
  }

  @Get('collection/:shelfId/:cardId')
  @ApiOperation({
    summary:
      'Página de um card de coleção: lista plana ou prateleiras derivadas automaticamente (TMDB/biblioteca/IPTV/add-ons conforme a fonte). phase=fast prioriza biblioteca/IPTV; phase=full completa com add-ons e hero.',
  })
  collection(
    @Param('shelfId') shelfId: string,
    @Param('cardId') cardId: string,
    @Query('phase') phase?: string,
  ) {
    const safePhase = phase === 'fast' || phase === 'full' ? phase : 'full';
    return this.browseService.collectionCard(shelfId, cardId, safePhase);
  }

  @Get('section/:sectionId')
  @ApiOperation({ summary: 'Prateleiras de uma seção criada pelo usuário' })
  section(@Param('sectionId') sectionId: string) {
    return this.browseService.getSection(sectionId);
  }

  @Get('kids')
  @ApiOperation({ summary: 'Prateleiras colocadas na página Infantil' })
  kids() {
    return this.browseService.getKidsShelves();
  }

  @Get('library/:libraryId')
  @ApiOperation({ summary: 'Prateleiras de uma biblioteca com página própria' })
  getLibraryPage(
    @Param('libraryId') libraryId: string,
    @Query('filterId') filterId?: string,
  ) {
    return this.browseService.getLibraryPage(libraryId, filterId);
  }

  @Get('shelf/:shelfId')
  @ApiOperation({
    summary: 'Renova a seleção de uma prateleira comum mantendo os filtros',
  })
  refreshShelf(
    @Param('shelfId') shelfId: string,
    @Query('area') area?: string,
    @Query('filterId') filterId?: string,
    @Query('genreId') genreId?: string,
    @Query('seed') seed?: string,
  ) {
    const areas: CatalogArea[] = ['home', 'movies', 'series', 'animes'];
    const safeArea: CatalogArea = areas.includes(area as CatalogArea)
      ? (area as CatalogArea)
      : 'home';
    const parsedGenre = Number(genreId);
    const parsedSeed = Number(seed);
    return this.browseService.refreshShelf(shelfId, safeArea, {
      filterId,
      genreId:
        Number.isInteger(parsedGenre) && parsedGenre > 0 ? parsedGenre : undefined,
      seed: Number.isFinite(parsedSeed) ? parsedSeed : Date.now(),
    });
  }

  @Get(':area')
  @ApiOperation({
    summary: 'Filtros e prateleiras configurados de uma área do aplicativo',
  })
  getArea(
    @Param('area') area: string,
    @Query('filterId') filterId?: string,
    @Query('genreId') genreId?: string,
  ) {
    const areas: CatalogArea[] = ['home', 'movies', 'series', 'animes'];
    const safeArea: CatalogArea = areas.includes(area as CatalogArea)
      ? (area as CatalogArea)
      : 'home';
    const parsedGenre = Number(genreId);
    return this.browseService.getArea(
      safeArea,
      filterId,
      Number.isInteger(parsedGenre) && parsedGenre > 0 ? parsedGenre : undefined,
    );
  }
}
