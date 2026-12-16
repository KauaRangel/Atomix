import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateLibraryDto {
  @ApiProperty({ example: 'Meus filmes' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ enum: ['movie', 'series', 'both'] })
  @IsIn(['movie', 'series', 'both'])
  kind!: 'movie' | 'series' | 'both';

  @ApiProperty({ example: 'C:\\\\Media\\\\Filmes' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  rootPath!: string;

  @ApiProperty({ example: 'home' })
  @IsOptional()
  @IsString()
  @Matches(/^(home|movies|series|own|section:[a-z0-9-]{1,40})$/)
  displayTarget?: 'home' | 'movies' | 'series' | 'own' | `section:${string}`;

  @ApiProperty({ isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^(home|movies|series|own|section:[a-z0-9-]{1,40})$/, { each: true })
  displayTargets?: Array<'home' | 'movies' | 'series' | 'own' | `section:${string}`>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdateLibraryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  rootPath?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^(home|movies|series|own|section:[a-z0-9-]{1,40})$/)
  displayTarget?: 'home' | 'movies' | 'series' | 'own' | `section:${string}`;

  @ApiPropertyOptional({ isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^(home|movies|series|own|section:[a-z0-9-]{1,40})$/, { each: true })
  displayTargets?: Array<'home' | 'movies' | 'series' | 'own' | `section:${string}`>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class FolderQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  path?: string;
}

export class ItemMetadataDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  tmdbId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  overview?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1870)
  @Max(2100)
  year?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10)
  releaseDate?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10)
  rating?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  certification?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2)
  originalLanguage?: string | null;

  @ApiPropertyOptional({ type: [Number] })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  genreIds?: number[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tagIds?: string[];

  @ApiPropertyOptional({ enum: ['movie', 'series', 'episode', 'season'] })
  @IsOptional()
  @IsIn(['movie', 'series', 'episode', 'season'])
  scope?: 'movie' | 'series' | 'episode' | 'season';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  refresh?: boolean;
}

export class ImageAssignDto {
  @ApiProperty({ enum: ['poster', 'backdrop', 'logo', 'banner', 'landscape', 'still', 'seasonPoster'] })
  @IsIn(['poster', 'backdrop', 'logo', 'banner', 'landscape', 'still', 'seasonPoster'])
  kind!: 'poster' | 'backdrop' | 'logo' | 'banner' | 'landscape' | 'still' | 'seasonPoster';

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  filePath!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['movie', 'series', 'episode', 'season'])
  scope?: 'movie' | 'series' | 'episode' | 'season';
}

export class TagNameDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name!: string;
}

export class AuthorizeRootDto {
  @ApiProperty({ example: 'D:\\\\Midia' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  path!: string;
}
