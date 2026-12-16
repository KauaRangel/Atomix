import {
  BadRequestException,
  Controller,
  Get,
  Head,
  NotFoundException,
  Param,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { Request, Response } from 'express';
import { currentAccountId } from '../auth/request-context.js';
import { AddonPlaybackService } from '../addons/addon-playback.service.js';
import { isAddonPlayItemId } from '../addons/addon-ids.js';
import { LibraryService } from './library.service.js';
import { FfmpegService } from './ffmpeg.service.js';
import { contentDispositionAttachment, downloadFileName } from './download-name.js';
import { playbackItemId } from './playback-id.js';
import { parseByteRange } from './playback-range.js';

@ApiTags('playback')
@Controller('playback')
export class PlaybackController {
  constructor(
    private readonly libraries: LibraryService,
    private readonly ffmpeg: FfmpegService,
    private readonly addonPlayback: AddonPlaybackService,
  ) {}

  @Head()
  @ApiOperation({ summary: 'Metadados do arquivo via query item' })
  async headQuery(@Req() request: Request, @Res() response: Response) {
    return this.sendHead(request, response);
  }

  @Get('download/sources')
  @ApiOperation({
    summary: 'Lista fontes baixáveis (local + addons progressive) para um título/episódio',
  })
  async downloadSources(@Req() request: Request, @Query('item') item?: string) {
    this.requireAccount();
    const itemId = playbackItemId(
      request.originalUrl || request.url,
      undefined,
      item,
    );
    if (!itemId) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe o título ou arquivo para listar fontes de download.',
      });
    }
    return this.libraries.downloadableSources(itemId);
  }

  @Head('download')
  @ApiOperation({ summary: 'Confere se um arquivo (local ou addon progressive) pode ser baixado' })
  async headDownload(@Req() request: Request, @Res() response: Response) {
    this.requireAccount();
    const itemId = this.downloadItemId(request);
    if (isAddonPlayItemId(itemId)) {
      return this.addonPlayback.downloadHead(itemId, request, response);
    }
    const file = await this.resolveLocalFile(itemId);
    const info = await stat(file.path);
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('Content-Type', file.contentType);
    response.setHeader('Content-Length', String(info.size));
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Disposition', this.attachmentName(request, file));
    response.status(200).end();
  }

  @Head(':itemId')
  @ApiOperation({ summary: 'Metadados do arquivo via identificador simples' })
  async headParam(
    @Req() request: Request,
    @Res() response: Response,
    @Param('itemId') itemId: string,
  ) {
    return this.sendHead(request, response, itemId);
  }

  @Get()
  @ApiOperation({ summary: 'Transmite um arquivo da biblioteca (query item)' })
  async streamQuery(@Req() request: Request, @Res() response: Response) {
    return this.sendStream(request, response);
  }

  @Get('preview')
  @ApiOperation({
    summary: 'Trecho curto (biblioteca local ou fonte de addon) para a área de destaque',
  })
  async preview(@Req() request: Request, @Res() response: Response) {
    const seconds = Number(request.query.seconds);
    const windowSeconds = Number.isFinite(seconds) ? seconds : 25;
    const itemId = playbackItemId(
      request.originalUrl || request.url,
      undefined,
      request.query.item as string | string[] | undefined,
    );
    let clip: string | null = null;
    if (itemId && isAddonPlayItemId(itemId)) {
      clip = await this.addonPlayback.prepareHeroPreview(itemId, windowSeconds);
    } else {
      const file = await this.resolveFile(request);
      clip = await this.ffmpeg.previewFile(file.path, windowSeconds);
    }
    if (!clip) {
      response.status(404).json({
        status: 'error',
        message: 'Não foi possível preparar um trecho deste arquivo.',
      });
      return;
    }
    const info = await stat(clip);
    const rangeHeader = request.headers.range;
    const range = parseByteRange(
      Array.isArray(rangeHeader) ? rangeHeader[0] : rangeHeader,
      info.size,
    );
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('Content-Type', 'video/mp4');
    response.setHeader('Cache-Control', 'private, max-age=86400');
    if (!range) {
      response.setHeader('Content-Length', String(info.size));
      response.status(200);
      pipeMedia(clip, response);
      return;
    }
    response.status(206);
    response.setHeader('Content-Length', String(range.end - range.start + 1));
    response.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${info.size}`);
    pipeMedia(clip, response, range.start, range.end);
  }

  @Get('download')
  @ApiOperation({
    summary: 'Baixa um arquivo local ou stream progressive de addon sem expor a URL',
  })
  async download(@Req() request: Request, @Res() response: Response) {
    this.requireAccount();
    const itemId = this.downloadItemId(request);
    if (isAddonPlayItemId(itemId)) {
      return this.addonPlayback.downloadStream(itemId, request, response);
    }
    const file = await this.resolveLocalFile(itemId);
    return this.writeStream(request, response, file, this.attachmentName(request, file));
  }

  @Get(':itemId')
  @ApiOperation({ summary: 'Transmite um arquivo com identificador sem barras' })
  async streamParam(
    @Param('itemId') itemId: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return this.sendStream(request, response, itemId);
  }

  private requireAccount() {
    if (!currentAccountId()) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para baixar este título.',
      });
    }
  }

  private downloadItemId(request: Request) {
    const itemId = playbackItemId(
      request.originalUrl || request.url,
      undefined,
      request.query.item as string | string[] | undefined,
    );
    if (!itemId) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe o arquivo que deve ser baixado.',
      });
    }
    return itemId;
  }

  private async sendHead(
    request: Request,
    response: Response,
    param?: string,
  ) {
    const file = await this.resolveFile(request, param);
    const info = await stat(file.path);
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('Content-Type', file.contentType);
    response.setHeader('Content-Length', String(info.size));
    response.setHeader('Cache-Control', 'private, no-store');
    response.status(200).end();
  }

  private attachmentName(
    request: Request,
    file: { fileName: string; title: string; season: number | null; episode: number | null },
  ) {
    const episodeTitle = queryText(request.query.episodeTitle);
    return contentDispositionAttachment(
      downloadFileName({
        fileName: file.fileName,
        title: file.title,
        season: file.season,
        episode: file.episode,
        episodeTitle,
      }),
    );
  }

  private async sendStream(
    request: Request,
    response: Response,
    param?: string,
  ) {
    const file = await this.resolveFile(request, param);
    return this.writeStream(request, response, file);
  }

  private async writeStream(
    request: Request,
    response: Response,
    file: { path: string; contentType: string; fileName: string },
    attachment?: string,
  ) {
    const info = await stat(file.path);
    const rangeHeader = request.headers.range;
    const range = parseByteRange(
      Array.isArray(rangeHeader) ? rangeHeader[0] : rangeHeader,
      info.size,
    );
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('Content-Type', file.contentType);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader(
      'Content-Disposition',
      attachment ?? `inline; filename="${encodeURIComponent(file.fileName)}"`,
    );
    if (attachment) {
      response.setHeader('X-Content-Type-Options', 'nosniff');
    }

    if (rangeHeader && !range) {
      response.status(416);
      response.setHeader('Content-Range', `bytes */${info.size}`);
      response.end();
      return;
    }

    if (!range) {
      response.setHeader('Content-Length', String(info.size));
      response.status(200);
      pipeMedia(file.path, response);
      return;
    }

    const chunk = range.end - range.start + 1;
    response.status(206);
    response.setHeader('Content-Length', String(chunk));
    response.setHeader(
      'Content-Range',
      `bytes ${range.start}-${range.end}/${info.size}`,
    );
    pipeMedia(file.path, response, range.start, range.end);
  }

  private async resolveLocalFile(itemId: string) {
    try {
      return await this.libraries.resolvePlayback(itemId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new NotFoundException({
          status: 'error',
          message: 'Arquivo de download não encontrado.',
        });
      }
      throw error;
    }
  }

  private async resolveFile(request: Request, param?: string) {
    const itemId = playbackItemId(
      request.originalUrl || request.url,
      param,
      request.query.item as string | string[] | undefined,
    );
    if (!itemId) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe o arquivo que deve ser reproduzido.',
      });
    }
    try {
      return await this.libraries.resolvePlayback(itemId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new NotFoundException({
          status: 'error',
          message: 'Arquivo de reprodução não encontrado.',
        });
      }
      throw error;
    }
  }
}

function queryText(value: unknown) {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === 'string' ? raw.slice(0, 120) : '';
}

function pipeMedia(
  filePath: string,
  response: Response,
  start?: number,
  end?: number,
) {
  const stream = createReadStream(filePath, start == null ? undefined : { start, end });
  const stop = () => stream.destroy();
  response.on('close', stop);
  stream.on('close', () => response.removeListener('close', stop));
  stream.pipe(response);
}
