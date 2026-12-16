import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { currentAccountId } from '../auth/request-context.js';
import { FfmpegService } from './ffmpeg.service.js';
import { isSafeHlsAsset, rewritePlaylist } from './ffmpeg-args.js';

@ApiTags('playback')
@Controller('playback/hls')
export class PlaybackHlsController {
  constructor(private readonly ffmpeg: FfmpegService) {}

  @Get(':sessionId/:asset')
  @ApiOperation({ summary: 'Entrega playlist ou segmento HLS da sessão' })
  async asset(
    @Param('sessionId') sessionId: string,
    @Param('asset') asset: string,
    @Query('token') token: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const accountId = currentAccountId();
    if (!accountId) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para reproduzir este título.',
      });
    }
    if (!isSafeHlsAsset(asset)) {
      throw new NotFoundException({ status: 'error', message: 'Trecho inválido.' });
    }
    const session = this.ffmpeg.getSession(sessionId, accountId);
    if (!session) {
      throw new NotFoundException({
        status: 'error',
        message: 'A sessão de reprodução expirou. Abra o filme novamente.',
      });
    }
    if (/^sub_[a-z0-9]+\.vtt$/i.test(asset)) {
      await this.ffmpeg.ensureSessionSubtitle(session, asset);
    }
    const body = await this.ffmpeg.readAsset(session, asset);
    if (!body) {
      throw new NotFoundException({
        status: 'error',
        message: 'Trecho ainda não disponível.',
      });
    }
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Type', contentType(asset));
    if (asset.endsWith('.m3u8')) {
      const queryToken =
        (Array.isArray(token) ? token[0] : token) ||
        queryTokenFromRequest(request);
      response.send(rewritePlaylist(body.toString('utf8'), queryToken));
      return;
    }
    response.send(body);
  }
}

function contentType(asset: string) {
  if (asset.endsWith('.m3u8')) {
    return 'application/vnd.apple.mpegurl';
  }
  if (asset.endsWith('.vtt')) {
    return 'text/vtt';
  }
  if (asset.endsWith('.mp4')) {
    return 'video/mp4';
  }
  if (asset.endsWith('.ts')) {
    return 'video/mp2t';
  }
  return 'video/iso.segment';
}

function queryTokenFromRequest(request: Request) {
  const value = request.query.token;
  return typeof value === 'string' ? value : '';
}
