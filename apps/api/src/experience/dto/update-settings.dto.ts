import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

class HeroSettingsDto {
  @IsOptional()
  @IsInt()
  @Min(8)
  @Max(180)
  playSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(60)
  clipSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  gapSeconds?: number;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(['movie', 'series'], { each: true })
  mediaTypes?: Array<'movie' | 'series'>;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @Matches(/^(?:\*|home|movies|series|section:[a-z0-9-]{1,80})$/, { each: true })
  sectionIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(['comedy', 'action', 'anime'], { each: true })
  genreKeys?: Array<'comedy' | 'action' | 'anime'>;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  volume?: number;

  @IsOptional()
  @IsBoolean()
  audioEnabled?: boolean;

  @IsOptional()
  @IsIn(['image', 'excerpt'])
  titlePresentation?: 'image' | 'excerpt';

  @IsOptional()
  @IsIn(['clip', 'trailer'])
  playbackMode?: 'clip' | 'trailer';
}

class FeatureSettingsDto {
  @IsOptional()
  @IsBoolean()
  watchParty?: boolean;
}

class ImageSettingsDto {
  @IsOptional()
  @IsIn(['tmdb'])
  source?: 'tmdb';

  @IsOptional()
  @IsBoolean()
  downloadArtwork?: boolean;

  @IsOptional()
  @IsBoolean()
  saveArtworkToFolder?: boolean;
}

class FilterActionDto {
  @IsIn(['genre'])
  kind!: 'genre';

  @IsInt()
  genreId!: number;

  @IsOptional()
  @IsIn(['movie', 'series'])
  mediaType?: 'movie' | 'series';
}

class FilterCardDto {
  @IsString()
  id!: string;

  @IsString()
  name!: string;

  @IsIn(['rectangle', 'circle'])
  format!: 'rectangle' | 'circle';

  @IsIn([
    'genre',
    'platform',
    'director',
    'producer',
    'studio',
    'award',
    'character',
    'custom',
  ])
  purpose!: string;

  @IsArray()
  @IsIn(['home', 'movies', 'series', 'animes'], { each: true })
  areas!: Array<'home' | 'movies' | 'series' | 'animes'>;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  pageIds?: string[];

  @IsOptional()
  @IsString()
  imageUrl?: string | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  watchProviderIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  companyIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  characterIds?: number[];

  @IsOptional()
  @ValidateNested()
  @Type(() => FilterActionDto)
  action?: FilterActionDto | null;

  @IsString()
  group!: string;

  @IsInt()
  position!: number;
}


export class ShelfCriteriaDto {
  @IsArray()
  @IsInt({ each: true })
  genreIds!: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  excludeGenreIds?: number[];

  @IsOptional()
  @IsInt()
  yearFrom?: number | null;

  @IsOptional()
  @IsInt()
  yearTo?: number | null;

  @IsOptional()
  @IsNumber()
  minRating?: number | null;

  @IsOptional()
  @IsNumber()
  maxRating?: number | null;

  @IsOptional()
  @IsBoolean()
  includeUnrated?: boolean;

  @IsOptional()
  @IsInt()
  minVotes?: number | null;

  @IsOptional()
  @IsInt()
  maxVotes?: number | null;

  @IsOptional()
  @IsString()
  originalLanguage?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  originalLanguages?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludeLanguages?: string[];

  @IsOptional()
  @IsString()
  originCountry?: string | null;

  @IsOptional()
  @IsString()
  certification?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  certifications?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludeCertifications?: string[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  personIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  excludePersonIds?: number[];

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  personDepartment?: string | null;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  watchProviderIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  excludeWatchProviderIds?: number[];

  @IsOptional()
  @IsString()
  watchRegion?: string | null;

  @IsOptional()
  @IsInt()
  collectionId?: number | null;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  companyIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  excludeCompanyIds?: number[];

  @IsOptional()
  @IsString()
  addedFrom?: string | null;

  @IsOptional()
  @IsString()
  addedTo?: string | null;

  @IsOptional()
  @IsIn(['any', 'released', 'upcoming'])
  releaseWindow?: 'any' | 'released' | 'upcoming';

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  awardIds?: string[];

  @IsOptional()
  @IsIn(['any', 'nominated', 'won'])
  awardMatch?: 'any' | 'nominated' | 'won';

  @IsOptional()
  @IsBoolean()
  requirePoster?: boolean;

  @IsOptional()
  @IsBoolean()
  excludeUnmatched?: boolean;

  @IsBoolean()
  localLibraryOnly!: boolean;
}

class ShelfOptionalFiltersDto {
  @IsOptional()
  @IsBoolean()
  genres?: boolean;

  @IsOptional()
  @IsBoolean()
  platforms?: boolean;

  @IsOptional()
  @IsBoolean()
  year?: boolean;

  @IsOptional()
  @IsBoolean()
  rating?: boolean;

  @IsOptional()
  @IsBoolean()
  votes?: boolean;

  @IsOptional()
  @IsBoolean()
  language?: boolean;

  @IsOptional()
  @IsBoolean()
  country?: boolean;

  @IsOptional()
  @IsBoolean()
  certification?: boolean;

  @IsOptional()
  @IsBoolean()
  people?: boolean;

  @IsOptional()
  @IsBoolean()
  collection?: boolean;

  @IsOptional()
  @IsBoolean()
  studios?: boolean;

  @IsOptional()
  @IsBoolean()
  libraryDate?: boolean;

  @IsOptional()
  @IsBoolean()
  releaseWindow?: boolean;

  @IsOptional()
  @IsBoolean()
  awards?: boolean;
}

export class CollectionCardDto {
  @IsString()
  id!: string;

  @IsString()
  name!: string;

  @IsIn(['rectangle', 'circle'])
  format!: 'rectangle' | 'circle';

  @IsOptional()
  @IsString()
  imageUrl?: string | null;

  @IsArray()
  @IsIn(['movie', 'series'], { each: true })
  mediaTypes!: Array<'movie' | 'series'>;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  genreIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  companyIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  watchProviderIds?: number[];

  @IsOptional()
  @IsBoolean()
  matchAll?: boolean;

  @IsOptional()
  @IsBoolean()
  autoShelves?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => ShelfCriteriaDto)
  criteria?: ShelfCriteriaDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ShelfOptionalFiltersDto)
  optionalFilters?: ShelfOptionalFiltersDto;
}

export class ShelfExternalSourceDto {
  @IsIn(['trakt'])
  provider!: 'trakt';

  @IsString()
  listUrl!: string;

  @IsIn(['user', 'official', 'smart-official', 'smart-user'])
  listKind!: 'user' | 'official' | 'smart-official' | 'smart-user';

  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  username?: string | null;

  @IsString()
  listId!: string;

  @IsString()
  listName!: string;

  @IsBoolean()
  nameEditedByUser!: boolean;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  itemCount?: number | null;

  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  lastSyncedAt?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  availableCount?: number | null;
}

export class ShelfDto {
  @IsString()
  id!: string;

  @IsString()
  name!: string;

  @IsArray()
  @IsIn(['home', 'movies', 'series', 'animes'], { each: true })
  areas!: Array<'home' | 'movies' | 'series' | 'animes'>;

  @IsArray()
  @IsIn(['movie', 'series'], { each: true })
  mediaTypes!: Array<'movie' | 'series'>;

  @IsIn(['vertical', 'horizontal', 'top10-vertical', 'top10-horizontal'])
  cardLayout!: string;

  @IsIn([
    'popularity',
    'popularity-asc',
    'rating',
    'rating-asc',
    'release',
    'release-asc',
    'title',
    'title-desc',
    'votes',
    'votes-asc',
    'random',
    'trakt',
  ])
  sort!: string;

  @IsInt()
  @Min(1)
  @Max(100)
  limit!: number;

  @IsBoolean()
  matchAll!: boolean;

  @ValidateNested()
  @Type(() => ShelfCriteriaDto)
  criteria!: ShelfCriteriaDto;

  @IsIn(['tmdb', 'local', 'both'])
  source!: 'tmdb' | 'local' | 'both';

  @IsOptional()
  @IsIn(['tmdb', 'local', 'local-then-tmdb'])
  imageSource?: 'tmdb' | 'local' | 'local-then-tmdb';

  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  libraryId?: string | null;

  @IsOptional()
  @IsBoolean()
  ownPage?: boolean;

  @IsOptional()
  @IsBoolean()
  hidden?: boolean;

  @IsOptional()
  @IsIn(['catalog', 'recent', 'continue', 'favorites', 'collection'])
  mode?: 'catalog' | 'recent' | 'continue' | 'favorites' | 'collection';

  @IsOptional()
  @IsIn(['rectangle', 'circle'])
  collectionFormat?: 'rectangle' | 'circle';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CollectionCardDto)
  cards?: CollectionCardDto[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  pageIds?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => ShelfExternalSourceDto)
  externalSource?: ShelfExternalSourceDto | null;

  @IsInt()
  position!: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  disabledAreas?: string[];

  @IsOptional()
  @IsObject()
  areaPositions?: Record<string, number>;

  @IsOptional()
  @ValidateNested()
  @Type(() => ShelfOptionalFiltersDto)
  optionalFilters?: ShelfOptionalFiltersDto;
}

class CardFieldConfigDto {
  @IsIn([
    'title',
    'year',
    'rating',
    'voteCount',
    'genres',
    'runtime',
    'certification',
    'quality',
    'seasons',
    'providers',
  ])
  id!: string;

  @IsBoolean()
  visible!: boolean;

  @IsIn(['top', 'bottom', 'below'])
  zone!: 'top' | 'bottom' | 'below';

  @IsInt()
  @Min(0)
  @Max(40)
  order!: number;
}

class CardTitleStyleDto {
  @IsOptional()
  @IsString()
  @Matches(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
  color?: string;

  @IsOptional()
  @IsIn(['outfit', 'system', 'serif', 'mono'])
  fontFamily?: 'outfit' | 'system' | 'serif' | 'mono';

  @IsOptional()
  @IsIn(['sm', 'md', 'lg', 'xl'])
  fontSize?: 'sm' | 'md' | 'lg' | 'xl';

  @IsOptional()
  @IsIn(['400', '500', '600', '700'])
  fontWeight?: '400' | '500' | '600' | '700';
}

class CardAppearanceDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CardFieldConfigDto)
  fields?: CardFieldConfigDto[];

  @IsOptional()
  @IsIn(['left', 'center'])
  titleAlign?: 'left' | 'center';

  @IsOptional()
  @IsIn(['left', 'center'])
  metaAlign?: 'left' | 'center';

  @IsOptional()
  @IsIn(['sm', 'md', 'lg'])
  textSize?: 'sm' | 'md' | 'lg';

  @IsOptional()
  @IsIn(['plain', 'star'])
  ratingStyle?: 'plain' | 'star';

  @IsOptional()
  @IsIn(['text', 'badges'])
  genreStyle?: 'text' | 'badges';

  @IsOptional()
  @IsIn(['badges', 'icons', 'names'])
  providerStyle?: 'badges' | 'icons' | 'names';

  @IsOptional()
  @IsBoolean()
  providerShowName?: boolean;

  @IsOptional()
  @IsIn(['stack', 'inline'])
  metaLayout?: 'stack' | 'inline';

  @IsOptional()
  @IsIn(['tight', 'normal', 'roomy'])
  gap?: 'tight' | 'normal' | 'roomy';

  @IsOptional()
  @IsBoolean()
  showLogo?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => CardTitleStyleDto)
  titleStyle?: CardTitleStyleDto;
}

class PictoriumSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  templateUrl?: string;
}

export class UpdateSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => HeroSettingsDto)
  hero?: HeroSettingsDto;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => FeatureSettingsDto)
  features?: FeatureSettingsDto;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => ImageSettingsDto)
  images?: ImageSettingsDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FilterCardDto)
  filters?: FilterCardDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ShelfDto)
  shelves?: ShelfDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => CardAppearanceDto)
  cardAppearance?: CardAppearanceDto;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => PictoriumSettingsDto)
  pictorium?: PictoriumSettingsDto;
}

export class PreviewShelfDto {
  @IsIn(['home', 'movies', 'series', 'animes'])
  area!: 'home' | 'movies' | 'series' | 'animes';

  @ValidateNested()
  @Type(() => ShelfDto)
  shelf!: ShelfDto;
}
