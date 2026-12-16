import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsArray } from 'class-validator';
import { AdminGuard } from '../auth/admin.guard.js';
import { DiscoveryService } from './discovery.service.js';
import { ListImportService } from './list-import.service.js';
import type {
  DiscoverCategory,
  ListContentKind,
  ListProviderId,
} from './providers/list-provider.js';

class ImportListDto {
  @IsIn(['trakt', 'mdblist', 'anilist', 'myanimelist', 'simkl', 'letterboxd'])
  provider!: ListProviderId;

  @IsOptional()
  @IsString()
  listUrl?: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsArray()
  @IsIn(['home', 'movies', 'series', 'animes'], { each: true })
  areas?: Array<'home' | 'movies' | 'series' | 'animes'>;
}

@ApiTags('lists')
@Controller('lists')
export class ListsController {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly imports: ListImportService,
  ) {}

  @Get('discovery')
  @ApiOperation({
    summary:
      'Visão geral da descoberta de listas (fontes, categorias, seções e IA)',
  })
  overview() {
    return this.discovery.overview();
  }

  @Get('discovery/search')
  @ApiOperation({ summary: 'Pesquisa listas nas fontes disponíveis' })
  search(
    @Query('q') q?: string,
    @Query('category') category?: string,
    @Query('contentKind') contentKind?: string,
    @Query('provider') provider?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = Number(limit);
    return this.discovery.search({
      query: q,
      category: category as DiscoverCategory | undefined,
      contentKind: contentKind as ListContentKind | undefined,
      provider: provider as ListProviderId | undefined,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    });
  }

  @Get('discovery/browse')
  @ApiOperation({
    summary: 'Lista paginada de descoberta (popular / trending)',
  })
  browse(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('sort') sort?: string,
    @Query('provider') provider?: string,
  ) {
    const parsedPage = Number(page);
    const parsedLimit = Number(limit);
    return this.discovery.browse({
      page: Number.isFinite(parsedPage) ? parsedPage : 1,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : 30,
      sort: sort === 'trending' ? 'trending' : 'popular',
      provider: provider as ListProviderId | undefined,
    });
  }

  @Get('discovery/detail')
  @ApiOperation({
    summary: 'Detalhe de uma lista (metadados + itens com pôster)',
  })
  detail(
    @Query('provider') provider?: string,
    @Query('externalId') externalId?: string,
  ) {
    return this.discovery.getDetail(
      (provider || 'trakt') as ListProviderId,
      externalId || '',
    );
  }

  @Post('discovery/import')
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: 'Importa uma lista externa como prateleira do Atomix',
  })
  importList(@Body() body: ImportListDto) {
    return this.imports.importList(body);
  }
}
