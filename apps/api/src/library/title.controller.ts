import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { TitleService } from './title.service.js';

@ApiTags('titles')
@Controller('titles')
export class TitleController {
  constructor(private readonly titles: TitleService) {}

  @Get('movie/:id/similar')
  @ApiOperation({
    summary:
      'Fase 1: filmes semelhantes já confirmados (biblioteca/IPTV). Sem probe de add-on.',
  })
  similarMovies(@Param('id', ParseIntPipe) id: number) {
    return this.titles.similar('movie', id);
  }

  @Get('movie/:id/similar/sources')
  @ApiOperation({
    summary:
      'Fase 2: completa similares com títulos confirmados nos add-ons (não bloqueia a fase 1).',
  })
  similarMovieSources(@Param('id', ParseIntPipe) id: number) {
    return this.titles.similarSources('movie', id);
  }

  @Get('movie/:id')
  @ApiOperation({ summary: 'Detalhes de um filme com arquivos locais, se existirem' })
  getMovie(@Param('id', ParseIntPipe) id: number) {
    return this.titles.get('movie', id);
  }

  @Get('series/:id/similar')
  @ApiOperation({
    summary:
      'Fase 1: séries semelhantes já confirmadas (biblioteca/IPTV). Sem probe de add-on.',
  })
  similarSeries(@Param('id', ParseIntPipe) id: number) {
    return this.titles.similar('series', id);
  }

  @Get('series/:id/similar/sources')
  @ApiOperation({
    summary:
      'Fase 2: completa similares de séries com títulos confirmados nos add-ons.',
  })
  similarSeriesSources(@Param('id', ParseIntPipe) id: number) {
    return this.titles.similarSources('series', id);
  }

  @Get('series/:id')
  @ApiOperation({ summary: 'Detalhes de uma série com episódios locais, se existirem' })
  getSeries(@Param('id', ParseIntPipe) id: number) {
    return this.titles.get('series', id);
  }

  @Get('series/:id/season/:season/sources')
  @ApiOperation({
    summary:
      'Fontes de add-on dos episódios (depois da grade). Não bloqueia a listagem inicial.',
  })
  getSeasonSources(
    @Param('id', ParseIntPipe) id: number,
    @Param('season', ParseIntPipe) season: number,
  ) {
    return this.titles.seasonSources(id, season);
  }

  @Get('series/:id/season/:season')
  @ApiOperation({
    summary:
      'Grade de episódios (TMDB + local/IPTV). Fontes de add-on vêm em /sources.',
  })
  getSeason(
    @Param('id', ParseIntPipe) id: number,
    @Param('season', ParseIntPipe) season: number,
  ) {
    return this.titles.season(id, season);
  }
}
