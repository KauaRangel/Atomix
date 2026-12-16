import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Response } from 'express';
import { LibraryService } from './library.service.js';
import { locateTrickplay } from './trickplay-files.js';
import { safeSpriteName, trickplayView } from './trickplay-plan.js';
import { TrickplaySettingsService } from './trickplay-settings.service.js';
import { sendImageFile } from '../http/image-response.js';

@ApiTags('playback')
@Controller('playback/trickplay')
export class TrickplayController {
  constructor(
    private readonly libraries: LibraryService,
    private readonly settings: TrickplaySettingsService,
  ) {}

  @Get('preferences')
  @ApiOperation({ summary: 'Informa se o player deve mostrar as prévias' })
  async preferences() {
    const settings = await this.settings.get();
    return { showPreviews: settings.showPreviews, previewWidth: settings.previewWidth };
  }

  @Get(':itemId')
  @ApiOperation({ summary: 'Índice das miniaturas de prévia de um item da biblioteca' })
  async index(@Param('itemId') itemId: string) {
    const file = await this.media(itemId);
    const saved = await this.saved(itemId, file);
    if (!saved) {
      throw new NotFoundException({
        status: 'error',
        message: 'Este título ainda não tem miniaturas de prévia.',
      });
    }
    return trickplayView(saved);
  }

  @Get(':itemId/:file')
  @ApiOperation({ summary: 'Uma folha de miniaturas de prévia' })
  async sprite(
    @Param('itemId') itemId: string,
    @Param('file') fileName: string,
    @Res() response: Response,
  ) {
    const media = await this.media(itemId);
    const name = safeSpriteName(fileName);
    const located = await locateTrickplay(this.settings.dataDir(), itemId, media);
    if (!name || !located?.index.sprites.some((sprite) => sprite.file === name)) {
      throw new NotFoundException({ status: 'error', message: 'Miniatura indisponível.' });
    }
    const folder = located.root;
    const target = path.resolve(folder, name);
    const root = path.resolve(folder);
    if (target !== path.join(root, name)) {
      throw new NotFoundException({ status: 'error', message: 'Miniatura indisponível.' });
    }
    const [realFile, realRoot] = await Promise.all([
      realpath(target).catch(() => null),
      realpath(root).catch(() => null),
    ]);
    if (!realFile || !realRoot || !realFile.startsWith(realRoot + path.sep)) {
      throw new NotFoundException({ status: 'error', message: 'Miniatura indisponível.' });
    }
    const info = await stat(realFile).catch(() => null);
    if (!info?.isFile()) {
      throw new NotFoundException({ status: 'error', message: 'Miniatura indisponível.' });
    }
    sendImageFile(response, realFile, 'image/jpeg', 'private');
  }

  private async saved(itemId: string, mediaPath: string) {
    return (await locateTrickplay(this.settings.dataDir(), itemId, mediaPath))?.index ?? null;
  }

  private async media(itemId: string) {
    const found = await this.libraries.findItem(itemId);
    if (!found) {
      throw new NotFoundException({ status: 'error', message: 'Mídia não encontrada.' });
    }
    return found.item.absolutePath;
  }
}
