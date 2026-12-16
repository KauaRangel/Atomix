import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AreaQueryDto } from './dto/area-query.dto.js';
import { HeroService } from './hero.service.js';

@ApiTags('hero')
@Controller('hero')
export class HeroController {
  constructor(private readonly heroService: HeroService) {}

  @Get('options')
  @ApiOperation({ summary: 'Modo de reprodução usado na Hero e nas páginas de detalhes' })
  options() {
    return this.heroService.options();
  }

  @Get('playlist')
  @ApiOperation({
    summary:
      'Trailers dublados em português do Brasil para a hero, com cache local de até 5 itens',
  })
  getPlaylist(@Query() query: AreaQueryDto) {
    return this.heroService.getPlaylist(query.area ?? 'home', query.section);
  }
}
