import { Body, Controller, Delete, Get, Param, ParseIntPipe, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsString, MaxLength, Min } from 'class-validator';
import { currentProfileId } from '../auth/request-context.js';
import { BadRequestException } from '@nestjs/common';
import { FavoritesService } from './favorites.service.js';

class FavoriteDto {
  @IsIn(['movie', 'series'])
  type!: 'movie' | 'series';

  @IsInt()
  @Min(1)
  tmdbId!: number;

  @IsString()
  @MaxLength(200)
  title!: string;
}

@ApiTags('favorites')
@Controller('favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  @Get()
  @ApiOperation({ summary: 'Favoritos do perfil ativo' })
  list() {
    return this.favorites.list(this.profile());
  }

  @Put()
  @ApiOperation({ summary: 'Salva um título da biblioteca nos favoritos do perfil' })
  add(@Body() body: FavoriteDto) {
    return this.favorites.add(this.profile(), body);
  }

  @Delete(':type/:tmdbId')
  @ApiOperation({ summary: 'Remove um favorito do perfil' })
  remove(
    @Param('type') type: string,
    @Param('tmdbId', ParseIntPipe) tmdbId: number,
  ) {
    return this.favorites.remove(this.profile(), type, tmdbId);
  }

  private profile() {
    const profileId = currentProfileId();
    if (!profileId) {
      throw new BadRequestException({
        status: 'error',
        message: 'Escolha um perfil para usar os favoritos.',
      });
    }
    return profileId;
  }
}
