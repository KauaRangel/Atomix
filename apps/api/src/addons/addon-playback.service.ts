import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { assertPublicHttp, redactUrlForLog } from '../iptv/public-http.js';
import {
  looksLikeBrowserDirect,
  looksLikeHls,
} from '../iptv/iptv-stream-format.js';
import {
  contentDispositionAttachment,
  downloadFileName,
} from '../library/download-name.js';
import { formatFromName } from '../library/download-sources.js';
import { FfmpegService, type PlaybackPlan } from '../library/ffmpeg.service.js';
import {
  isAllowedAddonHlsSrc,
  isHlsPlaylistBody,
  rewriteAddonHlsPlaylist,
} from './addon-hls-rewrite.js';
import { addonPlayItemId, parseAddonPlayItem } from './addon-ids.js';
import {
  AddonStreamService,
  type CachedAddonStream,
} from './addon-stream.service.js';

const CONNECT_TIMEOUT_MS = 45_000;
const RESOLVE_TIMEOUT_MS = 25_000;
const PLAYLIST_MAX_BYTES = 2 * 1024 * 1024;

export type AddonRemotePlaybackPlan = {
  mode: 'remote-hls' | 'remote-direct';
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
  addonCacheId: string;
  title: string;
};

@Injectable()
export class AddonPlaybackService {
  constructor(
    private readonly streams: AddonStreamService,
    @Inject(forwardRef(() => FfmpegService))
    private readonly ffmpeg: FfmpegService,
  ) {}

  async buildPlan(cacheIdOrItemId: string, startSeconds = 0): Promise<AddonRemotePlaybackPlan> {
    const entry = await this.resolveEntry(cacheIdOrItemId);
    try {
      await assertPublicHttp(new URL(entry.url));
    } catch {
      throw new NotFoundException({
        status: 'error',
        message: 'Este stream do addon não pode ser aberto pelo Atomix.',
      });
    }

    // Resolve redirects (ex.: FrostStream → CDN mp4) antes de montar o plano.
    const resolvedUrl = await this.resolvePlayableUrl(entry);
    const playUrl = resolvedUrl ?? entry.url;

    const proxyPath = `/playback/addon/${entry.id}`;
    const subtitles = entry.subtitleUrls.map((item, index) => ({
      id: `addon-sub-${index}`,
      index: null,
      language: item.lang,
      codec: /\.vtt(\?|$)/i.test(item.url) ? 'webvtt' : 'subrip',
      title: item.lang ? `Addon (${item.lang})` : 'Addon',
      supported: /\.(vtt|srt)(\?|$)/i.test(item.url),
      source: 'external' as const,
      fileName: item.url,
    }));
    const base = {
      strategy: 'remote' as const,
      sessionId: null,
      durationSeconds: null,
      videoCodec: null,
      audioCodec: null,
      ffmpegAvailable: this.ffmpeg.available(),
      subtitleUrl: null,
      audioTracks: [] as PlaybackPlan['audioTracks'],
      audioIndex: null,
      subtitles,
      preferredSubtitleId: null,
      startSeconds: Math.max(0, startSeconds),
      videoWidth: null,
      videoHeight: null,
      streamUrl: proxyPath,
      live: false,
      addonCacheId: entry.id,
      title: entry.title,
    };
    if (entry.kind === 'hls' || looksLikeHls(playUrl)) {
      return {
        ...base,
        mode: 'remote-hls',
        container: 'application/vnd.apple.mpegurl',
      };
    }

    return {
      ...base,
      mode: 'remote-direct',
      container: looksLikeBrowserDirect(playUrl)
        ? guessDirectContainer(playUrl)
        : 'video/mp4',
    };
  }

  /** Segue redirects públicos e atualiza o cache com a URL final quando possível. */
  private async resolvePlayableUrl(entry: {
    id: string;
    url: string;
    proxyHeaders: Record<string, string>;
  }) {
    let current: URL;
    try {
      current = new URL(entry.url);
    } catch {
      return null;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RESOLVE_TIMEOUT_MS);
    try {
      const response = await fetch(current, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          Accept: '*/*',
          Range: 'bytes=0-0',
          'User-Agent': entry.proxyHeaders['User-Agent'] || 'Atomix/1.0 (+addon-proxy)',
          ...entry.proxyHeaders,
        },
      });
      const finalUrl = response.url || current.toString();
      if (finalUrl && finalUrl !== entry.url) {
        try {
          await assertPublicHttp(new URL(finalUrl));
          this.streams.updateCachedUrl(entry.id, finalUrl);
          return finalUrl;
        } catch {
          return entry.url;
        }
      }
      return entry.url;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Download de fonte progressive do addon (arquivo único via proxy).
   * HLS/torrent não são aceitos — só streaming.
   */
  async downloadHead(itemId: string, request: Request, response: Response) {
    const entry = await this.resolveProgressiveDownload(itemId);
    const attachment = this.attachmentFor(entry, request);
    const size = await this.streams.probeSize(entry.id);
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('Content-Type', guessDirectContainer(entry.url));
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Disposition', attachment);
    response.setHeader('X-Atomix-Stream', 'addon-download');
    response.setHeader('X-Atomix-Item', addonPlayItemId(entry));
    if (size != null && size > 0) {
      response.setHeader('Content-Length', String(size));
    }
    response.status(200).end();
  }

  async downloadStream(itemId: string, request: Request, response: Response) {
    const entry = await this.resolveProgressiveDownload(itemId);
    const attachment = this.attachmentFor(entry, request);
    // Reusa o proxy HTTP com Content-Disposition de anexo.
    await this.proxyStream(entry.id, request, response, {
      attachment,
      forceProgressive: true,
    });
  }

  private async resolveProgressiveDownload(itemId: string) {
    const entry = await this.resolveEntry(itemId);
    if (entry.kind !== 'progressive' || looksLikeHls(entry.url)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esta fonte só permite streaming e não pode ser baixada.',
      });
    }
    try {
      await assertPublicHttp(new URL(entry.url));
    } catch {
      throw new NotFoundException({
        status: 'error',
        message: 'Este stream do addon não pode ser aberto pelo Atomix.',
      });
    }
    return entry;
  }

  private attachmentFor(entry: CachedAddonStream, request: Request) {
    const episodeTitle = queryText(request.query.episodeTitle);
    const ext = formatFromName(entry.url);
    const fileName = downloadFileName({
      fileName: ext ? `video.${ext}` : entry.label || 'video.mp4',
      title: entry.title || entry.addonName || 'video',
      season: entry.season,
      episode: entry.episode,
      episodeTitle,
    });
    return contentDispositionAttachment(fileName);
  }

  /**
   * Prepara trecho curto para a Hero a partir de uma fonte de addon
   * (sem baixar o título inteiro; cache em preview-clips).
   * Prefere progressive quando a fonte pedida for HLS — encode remoto
   * em playlist costuma falhar ou estourar o tempo.
   */
  async prepareHeroPreview(itemId: string, windowSeconds: number) {
    let entry = await this.resolveEntry(itemId);
    if (entry.kind === 'hls' || looksLikeHls(entry.url)) {
      const progressive = await this.progressivePreviewEntry(entry);
      if (progressive) {
        entry = progressive;
      }
    }
    try {
      await assertPublicHttp(new URL(entry.url));
    } catch {
      return null;
    }
    const resolvedUrl = (await this.resolvePlayableUrl(entry)) ?? entry.url;
    try {
      await assertPublicHttp(new URL(resolvedUrl));
    } catch {
      return null;
    }
    return this.ffmpeg.previewFromRemote(
      resolvedUrl,
      entry.proxyHeaders,
      windowSeconds,
    );
  }

  /** Busca uma fonte progressive do mesmo título para gerar o trecho. */
  private async progressivePreviewEntry(current: CachedAddonStream) {
    if (current.tmdbId <= 0) {
      return null;
    }
    try {
      const recovered = await this.streams.playableSourcesForTitle(
        current.type,
        current.tmdbId,
        current.season,
        current.episode,
        {},
        { stopAfterFirst: false },
      );
      const progressive = recovered.find((item) => item.streamKind === 'progressive');
      const recoveredId = parseAddonPlayItem(progressive?.itemId ?? null)?.cacheId;
      if (!recoveredId) {
        return null;
      }
      return this.streams.getCached(recoveredId);
    } catch {
      return null;
    }
  }

  private async resolveEntry(cacheIdOrItemId: string) {
    const parsed = parseAddonPlayItem(
      cacheIdOrItemId.startsWith('addon:')
        ? cacheIdOrItemId
        : `addon:${cacheIdOrItemId}`,
    );
    const cacheId = parsed?.cacheId ?? cacheIdOrItemId;
    let entry = this.streams.getCached(cacheId);
    // UUID expirado: tenta a mesma fonte (mesmo addon/qualidade) ou a primeira progressive.
    if (!entry && parsed && parsed.tmdbId > 0) {
      const recovered = await this.streams.playableSourcesForTitle(
        parsed.type,
        parsed.tmdbId,
        parsed.season,
        parsed.episode,
        {},
        { stopAfterFirst: false },
      );
      const progressive = recovered.filter((item) => item.streamKind === 'progressive');
      const preferred =
        progressive.find((item) => parseAddonPlayItem(item.itemId)?.cacheId === cacheId) ??
        progressive[0] ??
        recovered[0];
      const recoveredId = parseAddonPlayItem(preferred?.itemId ?? null)?.cacheId;
      entry = recoveredId ? this.streams.getCached(recoveredId) : null;
    }
    if (!entry) {
      throw new NotFoundException({
        status: 'error',
        message:
          'Esta fonte do addon expirou. Abra o título novamente ou escolha outra fonte.',
      });
    }
    return entry;
  }

  async proxyStream(
    cacheId: string,
    request: Request,
    response: Response,
    options?: { attachment?: string; forceProgressive?: boolean },
  ) {
    const entry = this.streams.getCached(cacheId);
    if (!entry) {
      throw new NotFoundException({
        status: 'error',
        message: 'Fonte do addon não encontrada ou expirada.',
      });
    }
    if (options?.forceProgressive && (entry.kind !== 'progressive' || looksLikeHls(entry.url))) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esta fonte só permite streaming e não pode ser baixada.',
      });
    }
    const aliasRaw = request.query.h;
    const alias = Array.isArray(aliasRaw) ? aliasRaw[0] : aliasRaw;
    const srcRaw = request.query.src;
    const src = Array.isArray(srcRaw) ? srcRaw[0] : srcRaw;
    let target = entry.url;
    if (typeof alias === 'string' && alias.trim()) {
      const resolved = this.streams.resolveHlsAlias(cacheId, alias.trim());
      if (!resolved) {
        throw new NotFoundException({
          status: 'error',
          message: 'Segmento HLS do addon expirou. Abra o título novamente.',
        });
      }
      target = resolved;
    } else if (typeof src === 'string' && src.trim()) {
      // Legado: src absoluto (URLs longas — preferir alias `h`).
      if (!isAllowedAddonHlsSrc(entry.url, src.trim())) {
        throw new BadRequestException({
          status: 'error',
          message: 'Segmento HLS fora da origem permitida.',
        });
      }
      target = src.trim();
    }
    let url: URL;
    try {
      url = new URL(target);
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
    const headers: Record<string, string> = {
      Accept: '*/*',
      'User-Agent': entry.proxyHeaders['User-Agent'] || 'Atomix/1.0 (+addon-proxy)',
      ...entry.proxyHeaders,
    };
    // Playlists HLS (.m3u8) não usam Range; segmentos /hls/ sem extensão podem ser mídia.
    const urlLooksPlaylist = /\.m3u8($|\?)/i.test(target);
    if (range && !urlLooksPlaylist) {
      headers.Range = range;
    }

    try {
      const upstream = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers,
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

      const upstreamType = upstream.headers.get('content-type') || '';
      const finalUrl = upstream.url || target;

      // Download progressive: pipe nativo sem peek/cópia — máximo throughput.
      if (options?.forceProgressive) {
        writeMediaProxyHeaders(
          response,
          upstream,
          finalUrl,
          upstreamType,
          entry,
          options,
        );
        await pipeline(
          Readable.fromWeb(upstream.body as NodeWebReadableStream),
          response,
        );
        return;
      }

      const typeSaysPlaylist = /mpegurl|m3u8/i.test(upstreamType);
      const urlSaysPlaylist = /\.m3u8($|\?)/i.test(finalUrl);
      // FirePlayer e similares: variante em /hls/… sem .m3u8 — só trata como
      // playlist se o corpo começar com #EXTM3U (peek), nunca bufferiza mídia.
      const reader = upstream.body.getReader();
      const first = await reader.read();
      if (first.done || !first.value) {
        if (!response.headersSent) {
          response.status(502).json({
            status: 'error',
            message: 'O provedor não enviou o corpo do stream.',
          });
        }
        return;
      }
      const head = Buffer.from(first.value);
      const headText = head.subarray(0, Math.min(head.byteLength, 16)).toString('utf8');
      const bodySaysPlaylist = /^\s*#EXTM3U/i.test(headText);
      const treatAsPlaylist =
        typeSaysPlaylist || urlSaysPlaylist || bodySaysPlaylist;

      if (treatAsPlaylist) {
        const chunks: Buffer[] = [head];
        let total = head.byteLength;
        let overflow = false;
        while (true) {
          const next = await reader.read();
          if (next.done) {
            break;
          }
          if (!next.value) {
            continue;
          }
          total += next.value.byteLength;
          if (total > PLAYLIST_MAX_BYTES) {
            overflow = true;
            await reader.cancel().catch(() => undefined);
            break;
          }
          chunks.push(Buffer.from(next.value));
        }
        if (overflow) {
          if (!response.headersSent) {
            response.status(502).json({
              status: 'error',
              message: 'Playlist HLS do addon excedeu o tamanho permitido.',
            });
          }
          return;
        }
        const raw = Buffer.concat(chunks);
        const text = raw.toString('utf8');
        if (isHlsPlaylistBody(text)) {
          const tokenRaw = request.query.token;
          const token = Array.isArray(tokenRaw) ? tokenRaw[0] : tokenRaw;
          const rewritten = rewriteAddonHlsPlaylist(
            text,
            finalUrl,
            `/playback/addon/${entry.id}`,
            typeof token === 'string' ? token : null,
            (absoluteUrl) => this.streams.rememberHlsAlias(entry.id, absoluteUrl),
          );
          response.status(200);
          response.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
          response.setHeader('Cache-Control', 'private, no-store');
          response.setHeader('X-Atomix-Stream', 'addon-hls');
          response.setHeader('X-Atomix-Item', addonPlayItemId(entry));
          response.send(rewritten);
          return;
        }
        // Cabeçalho parecia playlist, mas não era — envia os bytes já lidos.
        response.status(upstream.status);
        response.setHeader(
          'Content-Type',
          upstreamType || 'application/octet-stream',
        );
        response.setHeader('Cache-Control', 'private, no-store');
        response.setHeader('X-Atomix-Stream', 'addon');
        response.setHeader('X-Atomix-Item', addonPlayItemId(entry));
        response.send(raw);
        return;
      }

      writeMediaProxyHeaders(
        response,
        upstream,
        finalUrl,
        upstreamType,
        entry,
        options,
      );

      if (!response.write(head)) {
        await new Promise<void>((resolve) => response.once('drain', resolve));
      }
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (response.writableEnded) {
          await reader.cancel().catch(() => undefined);
          break;
        }
        // Uint8Array direto — evita cópia Buffer.from em cada chunk.
        const ok = response.write(value);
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
            ? `Não foi possível transmitir ${redactUrlForLog(target)}.`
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

function writeMediaProxyHeaders(
  response: Response,
  upstream: globalThis.Response,
  finalUrl: string,
  upstreamType: string,
  entry: CachedAddonStream,
  options?: { attachment?: string; forceProgressive?: boolean },
) {
  const contentType =
    upstreamType ||
    (looksLikeBrowserDirect(finalUrl)
      ? guessDirectContainer(finalUrl)
      : 'application/octet-stream');
  response.status(upstream.status);
  response.setHeader('Content-Type', contentType);
  response.setHeader('Cache-Control', 'private, no-store');
  response.setHeader(
    'X-Atomix-Stream',
    options?.attachment ? 'addon-download' : 'addon',
  );
  response.setHeader('X-Atomix-Item', addonPlayItemId(entry));
  if (options?.attachment) {
    response.setHeader('Content-Disposition', options.attachment);
    response.setHeader('X-Content-Type-Options', 'nosniff');
  }
  response.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
  const length = upstream.headers.get('content-length');
  if (length) {
    response.setHeader('Content-Length', length);
  }
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) {
    response.setHeader('Content-Range', contentRange);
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

function queryText(value: unknown) {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === 'string' ? raw.slice(0, 120) : '';
}
