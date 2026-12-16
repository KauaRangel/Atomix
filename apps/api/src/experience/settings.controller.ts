import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  InternalServerErrorException,
  Logger,
  Patch,
  Post,
  MaxFileSizeValidator,
  ParseFilePipe,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard.js';
import { LibraryService } from '../library/library.service.js';
import { AppStateService } from './app-state.service.js';
import { FilterArtworkService } from './filter-artwork.service.js';
import { UpdateSettingsDto } from './dto/update-settings.dto.js';
import {
  FilterCardConfig,
  HERO_GENRE_OPTIONS,
  ShelfConfig,
} from './experience.types.js';
import { normalizeCardAppearance } from './card-appearance.js';
import {
  normalizePictoriumSettings,
  validatePictoriumTemplate,
} from './pictorium.js';
import { PictoriumService } from './pictorium.service.js';
import { syncLibraryShelves } from './library-shelf-sync.js';

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  private readonly logger = new Logger(SettingsController.name);

  constructor(
    private readonly appState: AppStateService,
    private readonly libraries: LibraryService,
    private readonly artwork: FilterArtworkService,
    private readonly pictorium: PictoriumService,
  ) {}

  @Post('filter-artwork')
  @UseGuards(AdminGuard)
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 8 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: 'Envia a imagem ou GIF de um cartão de filtro' })
  uploadFilterArtwork(
    @UploadedFile(
      new ParseFilePipe({
        fileIsRequired: true,
        validators: [new MaxFileSizeValidator({ maxSize: 8 * 1024 * 1024 })],
      }),
    )
    file: { buffer: Buffer; mimetype: string },
  ) {
    return this.artwork.save(file.buffer, file.mimetype);
  }

  @Get()
  @ApiOperation({ summary: 'Configurações da hero, imagens, filtros e prateleiras' })
  async getSettings() {
    const state = await this.appState.getState();
    const options = settingsOptions();
    try {
      const libraries = await this.libraries.listPublic();
      const shelves = syncLibraryShelves(state.shelves, libraries);
      const aligned =
        JSON.stringify(shelves) === JSON.stringify(state.shelves)
          ? state
          : await this.appState.patchState({ shelves });
      return { ...aligned, options };
    } catch {
      return { ...state, options };
    }
  }

  @Patch()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Atualiza configurações da interface' })
  async patchSettings(@Body() body: UpdateSettingsDto) {
    try {
      let pictorium =
        body.pictorium !== undefined
          ? normalizePictoriumSettings(body.pictorium)
          : undefined;
      if (pictorium) {
        const validation = validatePictoriumTemplate(pictorium.templateUrl);
        if (!validation.ok) {
          throw new BadRequestException({
            status: 'error',
            message: validation.message,
          });
        }
      }
      await this.appState.patchState({
        hero: body.hero,
        images: body.images,
        features: body.features,
        filters: body.filters as FilterCardConfig[] | undefined,
        shelves: body.shelves as ShelfConfig[] | undefined,
        cardAppearance:
          body.cardAppearance !== undefined
            ? normalizeCardAppearance(
                body.cardAppearance as Parameters<typeof normalizeCardAppearance>[0],
              )
            : undefined,
        pictorium,
      });
      if (pictorium) {
        this.pictorium.forgetEnabledCache();
        await this.pictorium.clearCache();
      }
      if (body.shelves) {
        await this.libraries.applyShelfOverrides(body.shelves as ShelfConfig[]);
      }
      return await this.getSettings();
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'erro desconhecido';
      this.logger.error(`Falha ao salvar configurações: ${detail}`);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException({
        status: 'error',
        message: 'Não foi possível salvar a prateleira. Os dados não foram gravados.',
      });
    }
  }

  @Post('pictorium/test')
  @UseGuards(AdminGuard)
  @HttpCode(200)
  @ApiOperation({ summary: 'Testa a conexão com o Pictorium (Pulp Fiction / TMDB 680)' })
  async testPictorium(@Body() body: { templateUrl?: string } = {}) {
    const result = await this.pictorium.testConnection(body?.templateUrl);
    if (!result.ok) {
      throw new BadRequestException({
        status: 'error',
        message: result.message,
        code: 'pictorium_test_failed',
        httpStatus: result.status,
      });
    }
    return result;
  }
}

function settingsOptions() {
  return {
    heroGenres: HERO_GENRE_OPTIONS.map((item) => ({
      key: item.key,
      label: item.label,
    })),
    cardLayouts: [
      'vertical',
      'horizontal',
      'top10-vertical',
      'top10-horizontal',
    ],
    imageSources: ['local-then-tmdb', 'tmdb', 'local'],
  };
}
