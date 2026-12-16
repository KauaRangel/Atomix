import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
  Res,
} from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { LibraryService } from '../library/library.service.js';
import { HeroCacheService } from './hero-cache.service.js';
import { ImageKind, MediaService } from './media.service.js';
import { MediaKind } from './experience.types.js';
import { FilterArtworkService } from './filter-artwork.service.js';
import { ProfileService } from './profile.service.js';
import { PeopleImageService } from '../catalog/people-image.service.js';
import { AppStateService } from './app-state.service.js';
import { PictoriumService } from './pictorium.service.js';
import type { PictoriumShape } from './pictorium.js';
import { artworkCachePolicy, sendImageFile, sendOptimizedImageFile } from '../http/image-response.js';

@Public()
@ApiTags('media')
@Controller('media')
export class MediaController {
  constructor(
    private readonly mediaService: MediaService,
    private readonly heroCache: HeroCacheService,
    private readonly profile: ProfileService,
    private readonly peopleImages: PeopleImageService,
    private readonly libraries: LibraryService,
    private readonly filterArtwork: FilterArtworkService,
    private readonly appState: AppStateService,
    private readonly pictorium: PictoriumService,
  ) {}

  @Get('pictorium/:type/:id/:shape')
  @ApiOperation({
    summary: 'Poster personalizado via Pictorium, com fallback para a arte original',
  })
  async pictoriumImage(
    @Param('type') type: string,
    @Param('id', ParseIntPipe) id: number,
    @Param('shape') shape: string,
    @Res() response: Response,
  ) {
    const mediaType = type === 'series' ? 'series' : type === 'movie' ? 'movie' : null;
    const pictoriumShape: PictoriumShape =
      shape === 'landscape' ? 'landscape' : 'poster';
    if (!mediaType || id <= 0) {
      throw new NotFoundException({
        status: 'error',
        message: 'Imagem Pictorium indisponível.',
      });
    }

    const loaded = await this.pictorium.loadImage(mediaType, id, pictoriumShape);
    if (loaded) {
      response.setHeader('Content-Type', loaded.contentType);
      response.setHeader(
        'Cache-Control',
        'public, max-age=0, must-revalidate, stale-while-revalidate=86400',
      );
      if (loaded.etag) {
        response.setHeader('ETag', loaded.etag);
      }
      response.setHeader('X-Atomix-Image-Source', 'pictorium');
      response.send(loaded.buffer);
      return;
    }

    // Fallback: arte local/cache/TMDB do Atomix (não apaga nem substitui arquivos originais).
    const kind: ImageKind = pictoriumShape === 'landscape' ? 'landscape' : 'poster';
    try {
      const filePath = this.mediaService.resolveFile(mediaType, id, kind);
      response.setHeader('X-Atomix-Image-Source', 'fallback');
      await this.sendMedia(response, filePath, 'shared', undefined, undefined);
      return;
    } catch {
      const remote = await this.mediaService.originalRemoteUrl(mediaType, id, kind);
      if (remote) {
        response.setHeader('X-Atomix-Image-Source', 'fallback-redirect');
        response.redirect(302, remote);
        return;
      }
      throw new NotFoundException({
        status: 'error',
        message: 'Imagem indisponível.',
      });
    }
  }

  @Get('filter-art/:filename')
  @ApiOperation({ summary: 'Imagem ou GIF enviado para um cartão de filtro' })
  async filterArt(
    @Param('filename') filename: string,
    @Query('w') width: string | undefined,
    @Query('fm') format: string | undefined,
    @Res() response: Response,
  ) {
    const filePath = this.filterArtwork.filePath(filename);
    const extension = path.extname(filePath).toLowerCase();
    if (extension === '.gif') {
      sendImageFile(response, filePath, 'image/gif', 'shared');
      return;
    }
    await this.sendMedia(response, filePath, 'shared', width, format);
  }

  @Get('people/:id')
  @ApiOperation({ summary: 'Foto local reutilizável de uma pessoa do elenco' })
  async personImage(
    @Param('id') id: string,
    @Query('w') width: string | undefined,
    @Query('fm') format: string | undefined,
    @Res() response: Response,
  ) {
    const personId = Number(id);
    if (!Number.isInteger(personId) || personId <= 0) {
      throw new NotFoundException({ status: 'error', message: 'Imagem de elenco indisponível.' });
    }
    const filePath = await this.peopleImages.localFile(personId);
    if (!filePath || !existsSync(filePath)) {
      throw new NotFoundException({ status: 'error', message: 'Imagem de elenco indisponível.' });
    }
    await this.sendMedia(response, filePath, 'shared', width, format);
  }

  @Get('profile/avatar')
  @ApiOperation({ summary: 'Avatar circular salvo no servidor' })
  async getAvatar(
    @Query('profile') profileId: string | undefined,
    @Query('avatar') avatarId: string | undefined,
    @Query('w') width: string | undefined,
    @Query('fm') format: string | undefined,
    @Res() response: Response,
  ) {
    const filePath = avatarId
      ? this.profile.catalogFile(profileId, avatarId)
      : this.profile.avatarPath(profileId);
    if (!filePath || !existsSync(filePath)) {
      throw new NotFoundException({
        status: 'error',
        message: 'Nenhum avatar personalizado.',
      });
    }
    await this.sendMedia(response, filePath, 'private', width, format);
  }

  @Get('episode-still/:seriesId/:season/:episode')
  @ApiOperation({ summary: 'Miniatura de episódio guardada no cache' })
  async getEpisodeStill(
    @Param('seriesId', ParseIntPipe) seriesId: number,
    @Param('season', ParseIntPipe) season: number,
    @Param('episode', ParseIntPipe) episode: number,
    @Query('w') width: string | undefined,
    @Query('fm') format: string | undefined,
    @Res() response: Response,
  ) {
    const filePath = this.libraries.episodeStillCacheFile(seriesId, season, episode);
    if (!filePath) {
      throw new NotFoundException({
        status: 'error',
        message: 'Miniatura não encontrada.',
      });
    }
    await this.sendMedia(response, filePath, 'shared', width, format);
  }

  @Get('artwork')
  @ApiOperation({ summary: 'Arte local de um arquivo da biblioteca' })
  async getArtwork(
    @Query('item') item: string | undefined,
    @Query('kind') kind: string | undefined,
    @Query('v') version: string | undefined,
    @Query('w') width: string | undefined,
    @Query('fm') format: string | undefined,
    @Res() response: Response,
  ) {
    const itemId = decodeItem(item);
    const filePath = itemId
      ? await this.libraries.resolveArtworkPath(
          itemId,
          (kind ?? '') as 'poster' | 'backdrop' | 'logo' | 'banner' | 'landscape',
        )
      : null;
    if (!filePath) {
      throw new NotFoundException({
        status: 'error',
        message: 'Arte não encontrada.',
      });
    }
    const policy = artworkCachePolicy(version, statSync(filePath).mtimeMs);
    await this.sendMedia(response, filePath, policy, width, format);
  }

  @Get('images/:type/:id/:kind')
  @ApiOperation({ summary: 'Imagem local ou em cache de um título' })
  async getImage(
    @Param('type') type: string,
    @Param('id', ParseIntPipe) id: number,
    @Param('kind') kind: string,
    @Query('w') width: string | undefined,
    @Query('fm') format: string | undefined,
    @Res() response: Response,
  ) {
    const filePath = this.mediaService.resolveFile(
      type as MediaKind,
      id,
      kind as ImageKind,
    );
    await this.sendMedia(response, filePath, 'shared', width, format);
  }

  @Get('cache/hero/:file')
  @ApiOperation({ summary: 'Arquivo de trailer ou arte da hero em cache' })
  async getHeroCache(
    @Param('file') file: string,
    @Query('w') width: string | undefined,
    @Query('fm') format: string | undefined,
    @Res() response: Response,
  ) {
    const safe = path.basename(file);
    const absolute = path.join(this.heroCache.cacheDir(), safe);

    if (!existsSync(absolute)) {
      response.status(404).json({
        status: 'error',
        code: 'cache_not_found',
        message: 'Arquivo de cache não encontrado.',
      });
      return;
    }

    const ext = path.extname(safe).toLowerCase();
    if (ext === '.mp4' || ext === '.webm') {
      sendImageFile(response, absolute, ext === '.webm' ? 'video/webm' : 'video/mp4', 'shared');
      return;
    }
    await this.sendMedia(response, absolute, 'shared', width, format);
  }

  private derivativesDir() {
    return path.join(this.appState.dataDir(), 'cache', 'derivatives');
  }

  private sendMedia(
    response: Response,
    filePath: string,
    policy: 'versioned' | 'shared' | 'private',
    width?: string,
    format?: string,
  ) {
    return sendOptimizedImageFile(response, filePath, policy, this.derivativesDir(), {
      width,
      format,
    });
  }
}

function decodeItem(value?: string) {
  const trimmed = value?.trim();
  if (!trimmed) {
    return '';
  }
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}
