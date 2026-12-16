import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { currentAccountId } from '../auth/request-context.js';
import { AddonPlaybackService } from '../addons/addon-playback.service.js';
import { AddonStreamService } from '../addons/addon-stream.service.js';
import { parseAddonPlayItemId } from '../addons/addon-ids.js';
import { IptvPlaybackService } from '../iptv/iptv-playback.service.js';
import { parseIptvPlayItemId } from '../iptv/iptv-ids.js';
import { FfmpegService } from './ffmpeg.service.js';
import { LibraryService } from './library.service.js';
import { playbackItemId } from './playback-id.js';

@ApiTags('playback')
@Controller('playback/plan')
export class PlaybackPlanController {
  constructor(
    private readonly libraries: LibraryService,
    private readonly ffmpeg: FfmpegService,
    private readonly iptvPlayback: IptvPlaybackService,
    private readonly addonPlayback: AddonPlaybackService,
    private readonly addonStreams: AddonStreamService,
  ) {}

  @Get('sources')
  @ApiOperation({
    summary: 'Lista fontes alternativas do mesmo título/episódio para o player',
  })
  async sources(@Req() request: Request, @Query('item') item?: string) {
    const accountId = currentAccountId();
    if (!accountId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para reproduzir este título.',
      });
    }
    const itemId = playbackItemId(
      request.originalUrl || request.url,
      undefined,
      item,
    );
    if (!itemId) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe o arquivo que está em reprodução.',
      });
    }
    return this.libraries.playbackAlternatives(itemId);
  }

  @Post('sources/check')
  @ApiOperation({
    summary: 'Verifica disponibilidade das fontes do seletor (addons via probe curto)',
  })
  async checkSources(
    @Body()
    body: {
      items?: Array<{ itemId: string; origin?: string }>;
      itemIds?: string[];
    },
  ) {
    const accountId = currentAccountId();
    if (!accountId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para reproduzir este título.',
      });
    }
    const entries =
      Array.isArray(body?.items) && body.items.length > 0
        ? body.items
        : (body?.itemIds ?? []).map((itemId) => ({ itemId, origin: undefined }));
    if (entries.length === 0) {
      return { results: [] as Array<{ itemId: string; status: string; reason: string }> };
    }
    if (entries.length > 40) {
      throw new BadRequestException({
        status: 'error',
        message: 'Muitas fontes para verificar de uma vez.',
      });
    }

    const addonIds: string[] = [];
    const results: Array<{
      itemId: string;
      status: 'available' | 'unavailable' | 'inconclusive';
      reason: string;
    }> = [];

    for (const entry of entries) {
      const itemId = typeof entry.itemId === 'string' ? entry.itemId.trim() : '';
      if (!itemId) {
        continue;
      }
      const origin =
        entry.origin === 'local' || entry.origin === 'iptv' || entry.origin === 'addon'
          ? entry.origin
          : itemId.startsWith('addon:')
            ? 'addon'
            : itemId.startsWith('iptv:')
              ? 'iptv'
              : 'local';
      if (origin === 'local' || origin === 'iptv') {
        results.push({
          itemId,
          status: 'available',
          reason: origin === 'local' ? 'local_library' : 'iptv_assumed',
        });
        continue;
      }
      const cacheId = parseAddonPlayItemId(itemId);
      if (!cacheId) {
        results.push({ itemId, status: 'inconclusive', reason: 'bad_item_id' });
        continue;
      }
      addonIds.push(cacheId);
    }

    const health = await this.addonStreams.checkHealth(addonIds);
    const byCache = new Map(health.map((item) => [item.cacheId, item]));
    for (const entry of entries) {
      const itemId = typeof entry.itemId === 'string' ? entry.itemId.trim() : '';
      if (!itemId || results.some((item) => item.itemId === itemId)) {
        continue;
      }
      const cacheId = parseAddonPlayItemId(itemId);
      const probed = cacheId ? byCache.get(cacheId) : null;
      results.push({
        itemId,
        status: probed?.status ?? 'inconclusive',
        reason: probed?.reason ?? 'missing',
      });
    }
    return { results };
  }

  @Post('sources/health')
  @ApiOperation({
    summary: 'Atualiza o estado de uma fonte a partir do resultado real da reprodução',
  })
  async reportSourceHealth(
    @Body()
    body: {
      itemId?: string;
      status?: 'available' | 'unavailable';
    },
  ) {
    const accountId = currentAccountId();
    if (!accountId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para reproduzir este título.',
      });
    }
    const itemId = body?.itemId?.trim();
    const status = body?.status;
    if (!itemId || (status !== 'available' && status !== 'unavailable')) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe itemId e status (available|unavailable).',
      });
    }
    if (!itemId.startsWith('addon:')) {
      return { ok: true, ignored: true };
    }
    const cacheId = parseAddonPlayItemId(itemId);
    if (!cacheId) {
      throw new BadRequestException({
        status: 'error',
        message: 'Fonte de addon inválida.',
      });
    }
    this.addonStreams.markHealthFromPlayback(cacheId, status);
    return { ok: true };
  }

  @Get()
  @ApiOperation({ summary: 'Escolhe reprodução direta, remux ou transcodificação' })
  async plan(
    @Req() request: Request,
    @Query('item') item?: string,
    @Query('entryId') entryId?: string,
    @Query('audio') audio?: string,
    @Query('start') start?: string,
    @Query('play') play?: string,
    @Query('seek') seek?: string,
  ) {
    const accountId = currentAccountId();
    if (!accountId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para reproduzir este título.',
      });
    }
    const itemId = playbackItemId(
      request.originalUrl || request.url,
      undefined,
      item,
    );
    const addonItem = itemId?.startsWith('addon:')
      ? itemId
      : item?.startsWith('addon:')
        ? item
        : null;
    const addonId = parseAddonPlayItemId(itemId) ?? parseAddonPlayItemId(item);
    if (addonItem || addonId) {
      // Passa o ID completo (com título/episódio) para poder recuperar cache expirado.
      return this.addonPlayback.buildPlan(addonItem ?? addonId!, numberOrNull(start) ?? 0);
    }
    const iptvId = parseIptvPlayItemId(itemId) ?? parseIptvPlayItemId(item) ?? entryId?.trim() ?? null;
    if (iptvId) {
      return this.iptvPlayback.buildPlan(iptvId, numberOrNull(start) ?? 0, accountId);
    }
    if (!itemId) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe o arquivo que deve ser reproduzido.',
      });
    }
    const file = await this.libraries.resolvePlayback(itemId);
    const canDirectByType =
      file.contentType === 'video/mp4' ||
      file.contentType === 'video/webm' ||
      file.contentType === 'video/ogg';
    if (!this.ffmpeg.available()) {
      if (canDirectByType) {
        return {
          mode: 'direct',
          strategy: 'direct',
          sessionId: null,
          durationSeconds: null,
          videoCodec: null,
          audioCodec: null,
          container: file.contentType,
          ffmpegAvailable: false,
          subtitleUrl: null,
          audioTracks: [],
          audioIndex: null,
          subtitles: [],
          preferredSubtitleId: null,
          startSeconds: Math.max(0, numberOrNull(start) ?? 0),
          videoWidth: null,
          videoHeight: null,
        };
      }
      throw new BadRequestException({
        status: 'error',
        message:
          'Este formato precisa do FFmpeg no servidor para ser convertido. Instale o FFmpeg ou use um MP4 compatível.',
      });
    }
    return this.ffmpeg.openSession({
      accountId,
      itemId,
      filePath: file.path,
      audioIndex: numberOrNull(audio),
      startSeconds: numberOrNull(start),
      playId: play?.trim() || null,
      seekToken: numberOrNull(seek),
    });
  }

  @Get('audio')
  @ApiOperation({ summary: 'Troca a faixa de áudio mantendo a posição' })
  async audio(
    @Query('session') session?: string,
    @Query('index') index?: string,
    @Query('position') position?: string,
    @Query('play') play?: string,
    @Query('seek') seek?: string,
  ) {
    const accountId = currentAccountId();
    if (!accountId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para reproduzir este título.',
      });
    }
    const audioIndex = numberOrNull(index);
    if (!session || audioIndex == null) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe a sessão e a faixa de áudio.',
      });
    }
    const plan = await this.ffmpeg.selectAudio(
      session,
      accountId,
      audioIndex,
      numberOrNull(position) ?? 0,
      play?.trim() || null,
      numberOrNull(seek),
    );
    if (!plan) {
      throw new BadRequestException({
        status: 'error',
        message: 'A sessão de reprodução expirou. Abra o filme novamente.',
      });
    }
    return plan;
  }

  @Get('subtitle')
  @Header('Content-Type', 'text/vtt; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Extrai uma legenda de texto para o reprodutor' })
  async subtitle(
    @Req() request: Request,
    @Query('item') item?: string,
    @Query('track') track?: string,
  ) {
    const accountId = currentAccountId();
    if (!accountId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para reproduzir este título.',
      });
    }
    const itemId = playbackItemId(request.originalUrl || request.url, undefined, item);
    if (!itemId || !track) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe o arquivo e a faixa de legenda.',
      });
    }
    const file = await this.libraries.resolvePlayback(itemId);
    const body = await this.ffmpeg.readDirectSubtitle(file.path, track);
    if (!body) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esta legenda não pode ser exibida no navegador.',
      });
    }
    return body.toString('utf8');
  }
}

function numberOrNull(value?: string) {
  if (value == null || value.trim() === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
