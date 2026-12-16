import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';

export class AreaQueryDto {
  @ApiPropertyOptional({ enum: ['home', 'movies', 'series', 'animes'] })
  @IsOptional()
  @IsIn(['home', 'movies', 'series', 'animes'])
  area?: 'home' | 'movies' | 'series' | 'animes' = 'home';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  filterId?: string;

  @ApiPropertyOptional({ description: 'Seção personalizada da navegação' })
  @IsOptional()
  @Matches(/^[a-z0-9-]{1,80}$/)
  section?: string;
}
