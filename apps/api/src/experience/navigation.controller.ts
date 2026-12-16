import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';
import { AdminGuard } from '../auth/admin.guard.js';
import { AppStateService } from './app-state.service.js';
import type { NavigationSettings } from './experience.types.js';
import { pruneSectionPages } from './library-shelf-sync.js';

class ShortcutDto {
  @IsBoolean()
  random!: boolean;

  @IsBoolean()
  recent!: boolean;

  @IsBoolean()
  calendar!: boolean;

  @IsOptional()
  @IsBoolean()
  party?: boolean;
}

class NavSectionDto {
  @IsString()
  id!: string;

  @IsString()
  name!: string;

  @IsString()
  slug!: string;

  @IsString()
  href!: string;

  @IsBoolean()
  enabled!: boolean;

  @IsNumber()
  position!: number;

  @IsBoolean()
  builtin!: boolean;
}

class UpdateNavigationDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => NavSectionDto)
  sections!: NavSectionDto[];

  @ValidateNested()
  @Type(() => ShortcutDto)
  shortcuts!: ShortcutDto;
}

@ApiTags('navigation')
@Controller('navigation')
export class NavigationController {
  constructor(private readonly appState: AppStateService) {}

  @Get()
  @ApiOperation({ summary: 'Seções e atalhos da barra superior' })
  async get() {
    return (await this.appState.getState()).navigation;
  }

  @Put()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Atualiza seções e atalhos sem apagar a configuração ao ocultar' })
  async save(@Body() body: UpdateNavigationDto) {
    const saved = await this.appState.patchState({ navigation: body as NavigationSettings });
    const shelves = pruneSectionPages(
      saved.shelves,
      (saved.navigation?.sections ?? body.sections).map((section) => section.id),
    );
    if (shelves.some((shelf, index) => shelf !== saved.shelves[index])) {
      await this.appState.patchState({ shelves });
    }
    return saved.navigation;
  }
}
