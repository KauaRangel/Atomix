import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CatalogService } from './catalog.service.js';
import { PaginationQueryDto } from './dto/pagination-query.dto.js';
import { SearchQueryDto } from './dto/search-query.dto.js';

@ApiTags('catalog')
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('home')
  @ApiOperation({ summary: 'Destaque e prateleiras iniciais do catálogo' })
  getHome() {
    return this.catalogService.getHome();
  }

  @Get('movies/popular')
  @ApiOperation({ summary: 'Filmes populares no TMDB' })
  getPopularMovies(@Query() query: PaginationQueryDto) {
    return this.catalogService.getPopularMovies(query.page ?? 1);
  }

  @Get('movies/now-playing')
  @ApiOperation({ summary: 'Filmes em cartaz / lançamentos no TMDB' })
  getNowPlaying(@Query() query: PaginationQueryDto) {
    return this.catalogService.getNowPlayingMovies(query.page ?? 1);
  }

  @Get('movies/search')
  @ApiOperation({ summary: 'Busca filmes no TMDB' })
  searchMovies(@Query() query: SearchQueryDto) {
    return this.catalogService.searchMovies(query.q, query.page ?? 1);
  }

  @Get('movies/:id')
  @ApiOperation({ summary: 'Detalhes de um filme no TMDB' })
  async getMovie(@Param('id', ParseIntPipe) id: number) {
    const item = await this.catalogService.getMovie(id);

    if (!item) {
      throw new NotFoundException({
        status: 'error',
        code: 'tmdb_not_found',
        message: 'Filme não encontrado.',
      });
    }

    return item;
  }

  @Get('series/popular')
  @ApiOperation({ summary: 'Séries populares no TMDB' })
  getPopularSeries(@Query() query: PaginationQueryDto) {
    return this.catalogService.getPopularSeries(query.page ?? 1);
  }

  @Get('series/search')
  @ApiOperation({ summary: 'Busca séries no TMDB' })
  searchSeries(@Query() query: SearchQueryDto) {
    return this.catalogService.searchSeries(query.q, query.page ?? 1);
  }

  @Get('series/:id')
  @ApiOperation({ summary: 'Detalhes de uma série no TMDB' })
  async getSeries(@Param('id', ParseIntPipe) id: number) {
    const item = await this.catalogService.getSeries(id);

    if (!item) {
      throw new NotFoundException({
        status: 'error',
        code: 'tmdb_not_found',
        message: 'Série não encontrada.',
      });
    }

    return item;
  }

  @Get('animes/popular')
  @ApiOperation({
    summary: 'Animações japonesas populares (gênero animação e idioma original japonês)',
  })
  getPopularAnimes(@Query() query: PaginationQueryDto) {
    return this.catalogService.getPopularAnimes(query.page ?? 1);
  }

  @Get('genres/movies')
  @ApiOperation({ summary: 'Gêneros de filmes no TMDB' })
  getMovieGenres() {
    return this.catalogService.getGenres('movie');
  }

  @Get('genres/series')
  @ApiOperation({ summary: 'Gêneros de séries no TMDB' })
  getSeriesGenres() {
    return this.catalogService.getGenres('series');
  }
}
