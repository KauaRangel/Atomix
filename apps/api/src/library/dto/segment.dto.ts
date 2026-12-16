import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';

export class AnalyzeItemDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  itemId!: string;
}

export class AnalyzeSeriesDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  libraryId!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  seriesKey!: string;
}

export class CreateSegmentDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  itemId!: string;

  @ApiProperty({ enum: ['intro', 'credits', 'recap'] })
  @IsIn(['intro', 'credits', 'recap'])
  type!: 'intro' | 'credits' | 'recap';

  @ApiProperty()
  @IsInt()
  @Min(0)
  startMs!: number;

  @ApiProperty()
  @IsInt()
  @Min(1)
  endMs!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taskId?: string;
}

export class UpdateSegmentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  startMs?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  endMs?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  rejected?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  locked?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taskId?: string;
}

export class SegmentSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoAnalyze?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2)
  concurrency?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  analyzeIntro?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  analyzeCredits?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['manual', 'immediate', 'countdown'])
  introSkip?: 'manual' | 'immediate' | 'countdown';

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  introSkipSeconds?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['manual', 'immediate', 'countdown'])
  creditsSkip?: 'manual' | 'immediate' | 'countdown';

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  creditsSkipSeconds?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoSkipIntro?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoSkipCredits?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  historyDays?: number;
}
