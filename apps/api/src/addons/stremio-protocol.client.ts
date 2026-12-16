import { Injectable, Logger } from '@nestjs/common';
import { assertPublicHttp, redactUrlForLog } from '../iptv/public-http.js';
import {
  manifestUrlFromTransport,
  normalizeTransportUrl,
  parseStremioManifest,
  type StremioManifest,
} from './stremio-manifest.js';

const FETCH_TIMEOUT_MS = 12_000;
const MAX_BODY_BYTES = 2_000_000;

export type StremioStream = {
  url?: string;
  ytId?: string;
  infoHash?: string;
  fileIdx?: number;
  title?: string;
  name?: string;
  description?: string;
  behaviorHints?: {
    bingeGroup?: string;
    notWebReady?: boolean;
    proxyHeaders?: {
      request?: Record<string, string>;
      response?: Record<string, string>;
    };
    [key: string]: unknown;
  };
  subtitles?: Array<{ url?: string; lang?: string; id?: string }>;
};

export type StremioStreamsResponse = {
  streams?: StremioStream[];
};

export type StremioSubtitlesResponse = {
  subtitles?: Array<{ id?: string; url?: string; lang?: string }>;
};

export type StremioMetaResponse = {
  meta?: Record<string, unknown>;
};

export type StremioCatalogResponse = {
  metas?: Array<Record<string, unknown>>;
};

/** IDs Stremio (`tt123:1:2`) precisam preservar `:`. */
export function encodeStremioContentId(id: string) {
  return id
    .split(':')
    .map((part) => encodeURIComponent(part))
    .join(':');
}

/** Codifica extras Stremio (`search=termo&skip=0`) preservando os separadores. */
export function encodeCatalogExtra(extra: string) {
  return extra
    .split('&')
    .map((part) => {
      const index = part.indexOf('=');
      if (index === -1) {
        return encodeURIComponent(part);
      }
      const key = part.slice(0, index);
      const value = part.slice(index + 1);
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    })
    .join('&');
}

@Injectable()
export class StremioProtocolClient {
  private readonly logger = new Logger(StremioProtocolClient.name);

  async fetchManifest(rawUrl: string): Promise<{
    transportUrl: string;
    manifestUrl: string;
    manifest: StremioManifest;
  }> {
    const transportUrl = normalizeTransportUrl(rawUrl);
    const manifestUrl = manifestUrlFromTransport(transportUrl);
    const url = new URL(manifestUrl);
    await assertPublicHttp(url);
    const payload = await this.getJson(url);
    return {
      transportUrl,
      manifestUrl,
      manifest: parseStremioManifest(payload),
    };
  }

  async fetchStreams(transportUrl: string, type: string, id: string) {
    const path = `/stream/${encodeURIComponent(type)}/${encodeStremioContentId(id)}.json`;
    const payload = (await this.fetchResource(transportUrl, path)) as StremioStreamsResponse;
    return Array.isArray(payload.streams) ? payload.streams : [];
  }

  async fetchMeta(transportUrl: string, type: string, id: string) {
    const path = `/meta/${encodeURIComponent(type)}/${encodeStremioContentId(id)}.json`;
    return (await this.fetchResource(transportUrl, path)) as StremioMetaResponse;
  }

  async fetchSubtitles(transportUrl: string, type: string, id: string) {
    const path = `/subtitles/${encodeURIComponent(type)}/${encodeStremioContentId(id)}.json`;
    const payload = (await this.fetchResource(transportUrl, path)) as StremioSubtitlesResponse;
    return Array.isArray(payload.subtitles) ? payload.subtitles : [];
  }

  async fetchCatalog(
    transportUrl: string,
    type: string,
    catalogId: string,
    extra?: string,
  ) {
    const base = `/catalog/${encodeURIComponent(type)}/${encodeURIComponent(catalogId)}`;
    // Stremio usa extras no formato search=termo — o "=" não pode ser percent-encoded.
    const path = extra ? `${base}/${encodeCatalogExtra(extra)}.json` : `${base}.json`;
    return (await this.fetchResource(transportUrl, path)) as StremioCatalogResponse;
  }

  private async fetchResource(transportUrl: string, resourcePath: string) {
    const base = normalizeTransportUrl(transportUrl);
    const url = new URL(`${base}${resourcePath.startsWith('/') ? '' : '/'}${resourcePath}`);
    await assertPublicHttp(url);
    return this.getJson(url);
  }

  private async getJson(url: URL): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Atomix/1.0 (+stremio-addon-client)',
        },
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error('redirect_sem_destino');
        }
        const next = new URL(location, url);
        await assertPublicHttp(next);
        return this.getJson(next);
      }
      if (!response.ok) {
        throw new Error(`http_${response.status}`);
      }
      const lengthHeader = response.headers.get('content-length');
      if (lengthHeader && Number(lengthHeader) > MAX_BODY_BYTES) {
        throw new Error('resposta_grande');
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.byteLength > MAX_BODY_BYTES) {
        throw new Error('resposta_grande');
      }
      return JSON.parse(buffer.toString('utf8')) as unknown;
    } catch (error) {
      this.logger.debug(
        `falha ao consultar ${redactUrlForLog(url.toString())}: ${
          error instanceof Error ? error.message : 'erro'
        }`,
      );
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
