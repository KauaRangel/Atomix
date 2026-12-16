import {
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  forwardRef,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { FfmpegService, type PlaybackPlan } from '../library/ffmpeg.service.js';
import { iptvPlayItemId } from './iptv-ids.js';
import { assertPublicHttp, redactUrlForLog } from './public-http.js';
import {
  looksLikeBrowserDirect,
  looksLikeHls,
  looksLikeMpegTs,
  needsRemoteRemux,
} from './iptv-stream-format.js';
import { IptvService } from './iptv.service.js';

const CONNECT_TIMEOUT_MS = 20_000;

export type RemotePlaybackPlan = {
  mode: 'remote-hls' | 'remote-direct' | 'hls';
  strategy: 'remote' | PlaybackPlan['strategy'];
  sessionId: string | null;
  durationSeconds: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  container: string;
  ffmpegAvailable: boolean;
  subtitleUrl: string | null;
  audioTracks: PlaybackPlan['audioTracks'];
  audioIndex: number | null;
  subtitles: PlaybackPlan['subtitles'];
  preferredSubtitleId: string | null;
  startSeconds: number;
  videoWidth: number | null;
  videoHeight: number | null;
  streamUrl?: string;
  live: boolean;
  iptvEntryId: string;
  title: string;
};

@Injectable()
export class IptvPlaybackService {
  constructor(
    private readonly iptv: IptvService,
    @Inject(forwardRef(() => FfmpegService))
    private readonly ffmpeg: FfmpegService,
  ) {}

  async buildPlan(
    entryId: string,
    startSeconds = 0,
    accountId?: string,
  ): Promise<RemotePlaybackPlan> {
    const entry = await this.iptv.getEntry(entryId);
    const streamUrl = entry.streamUrl;
    const live = entry.contentType === 'live';

    // Playlist HLS (.m3u8): proxy + hls.js no cliente.
    if (looksLikeHls(streamUrl)) {
      return {
        mode: 'remote-hls',
        strategy: 'remote',
        sessionId: null,
        durationSeconds: null,
        videoCodec: null,
        audioCodec: null,
        container: 'application/vnd.apple.mpegurl',
        ffmpegAvailable: this.ffmpeg.available(),
        subtitleUrl: null,
        audioTracks: [],
        audioIndex: null,
        subtitles: [],
        preferredSubtitleId: null,
        startSeconds: Math.max(0, startSeconds),
        videoWidth: null,
        videoHeight: null,
        streamUrl: `/playback/iptv/${entry.id}`,
        live,
        iptvEntryId: entry.id,
        title: entry.name,
      };
    }

    // MPEG-TS (.ts / .m2ts): navegador não demuxa — transmux FFmpeg → HLS.
    if (needsRemoteRemux(streamUrl)) {
      if (!accountId) {
        throw new ServiceUnavailableException({
          status: 'error',
          message: 'Entre na sua conta para reproduzir este stream.',
        });
      }
      try {
        await assertPublicHttp(new URL(streamUrl));
      } catch {
        throw new NotFoundException({
          status: 'error',
          message: 'Este stream não pode ser aberto pelo Atomix.',
        });
      }
      if (!this.ffmpeg.available()) {
        throw new ServiceUnavailableException({
          status: 'error',
          message:
            'Este conteúdo .ts (MPEG-TS) precisa de conversão no servidor, mas o FFmpeg não está disponível na API.',
        });
      }
      const plan = await this.ffmpeg.openRemoteUrlSession({
        accountId,
        itemId: iptvPlayItemId(entry.id),
        streamUrl,
        iptvEntryId: entry.id,
        title: entry.name,
        startSeconds,
        live,
      });
      return {
        mode: 'hls',
        strategy: plan.strategy,
        sessionId: plan.sessionId,
        durationSeconds: plan.durationSeconds,
        videoCodec: plan.videoCodec,
        audioCodec: plan.audioCodec,
        container: plan.container,
        ffmpegAvailable: true,
        subtitleUrl: plan.subtitleUrl,
        audioTracks: plan.audioTracks,
        audioIndex: plan.audioIndex,
        subtitles: plan.subtitles,
        preferredSubtitleId: plan.preferredSubtitleId,
        startSeconds: plan.startSeconds,
        videoWidth: plan.videoWidth,
        videoHeight: plan.videoHeight,
        live: plan.live === true || live,
        iptvEntryId: entry.id,
        title: entry.name,
      };
    }

    // MP4/WebM etc.: progressive download via proxy.
    return {
      mode: 'remote-direct',
      strategy: 'remote',
      sessionId: null,
      durationSeconds: null,
      videoCodec: null,
      audioCodec: null,
      container: looksLikeBrowserDirect(streamUrl)
        ? guessDirectContainer(streamUrl)
        : 'application/octet-stream',
      ffmpegAvailable: this.ffmpeg.available(),
      subtitleUrl: null,
      audioTracks: [],
      audioIndex: null,
      subtitles: [],
      preferredSubtitleId: null,
      startSeconds: Math.max(0, startSeconds),
      videoWidth: null,
      videoHeight: null,
      streamUrl: `/playback/iptv/${entry.id}`,
      live,
      iptvEntryId: entry.id,
      title: entry.name,
    };
  }

  async proxyStream(entryId: string, request: Request, response: Response) {
    const entry = await this.iptv.getEntry(entryId);
    let url: URL;
    try {
      url = new URL(entry.streamUrl);
    } catch {
      throw new NotFoundException({ status: 'error', message: 'URL do stream inválida.' });
    }
    try {
      await assertPublicHttp(url);
    } catch {
      throw new NotFoundException({
        status: 'error',
        message: 'Este stream não pode ser aberto pelo Atomix.',
      });
    }

    const controller = new AbortController();
    const connectTimer = setTimeout(() => controller.abort(), CONNECT_TIMEOUT_MS);
    let connected = false;
    response.on('close', () => {
      controller.abort();
      clearTimeout(connectTimer);
    });

    const rangeHeader = request.headers.range;
    const range = Array.isArray(rangeHeader) ? rangeHeader[0] : rangeHeader;

    try {
      const upstream = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Atomix/1.0 (+iptv-proxy)',
          Accept: '*/*',
          ...(range ? { Range: range } : {}),
        },
      });
      connected = true;
      clearTimeout(connectTimer);

      if (!upstream.ok && upstream.status !== 206) {
        if (!response.headersSent) {
          response.status(502).json({
            status: 'error',
            message: `Falha ao obter o stream (${upstream.status}).`,
          });
        }
        return;
      }
      if (!upstream.body) {
        if (!response.headersSent) {
          response.status(502).json({
            status: 'error',
            message: 'O provedor não enviou o corpo do stream.',
          });
        }
        return;
      }

      const contentType =
        upstream.headers.get('content-type') ||
        (looksLikeHls(entry.streamUrl)
          ? 'application/vnd.apple.mpegurl'
          : looksLikeMpegTs(entry.streamUrl)
            ? 'video/mp2t'
            : looksLikeBrowserDirect(entry.streamUrl)
              ? guessDirectContainer(entry.streamUrl)
              : 'application/octet-stream');
      response.status(upstream.status);
      response.setHeader('Content-Type', contentType);
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('X-Atomix-Stream', 'iptv');
      response.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      const length = upstream.headers.get('content-length');
      if (length) {
        response.setHeader('Content-Length', length);
      }
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) {
        response.setHeader('Content-Range', contentRange);
      }

      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (response.writableEnded) {
          await reader.cancel().catch(() => undefined);
          break;
        }
        const ok = response.write(Buffer.from(value));
        if (!ok) {
          await new Promise<void>((resolve) => response.once('drain', resolve));
        }
      }
      if (!response.writableEnded) {
        response.end();
      }
    } catch {
      if (!response.headersSent) {
        response.status(connected ? 502 : 504).json({
          status: 'error',
          message: connected
            ? `Não foi possível transmitir ${redactUrlForLog(entry.streamUrl)}.`
            : 'O provedor do stream demorou demais para responder.',
        });
      } else if (!response.writableEnded) {
        response.end();
      }
    } finally {
      clearTimeout(connectTimer);
    }
  }
}

function guessDirectContainer(streamUrl: string) {
  if (/\.webm(\?|$)/i.test(streamUrl)) {
    return 'video/webm';
  }
  if (/\.(ogg|ogv)(\?|$)/i.test(streamUrl)) {
    return 'video/ogg';
  }
  return 'video/mp4';
}
