import { Injectable, Logger } from '@nestjs/common';
import { mkdir, readFile, rm, writeFile, utimes } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { AppStateService } from './app-state.service.js';
import {
  buildPictoriumPosterUrl,
  normalizePictoriumSettings,
  validatePictoriumTemplate,
  type PictoriumSettings,
  type PictoriumShape,
} from './pictorium.js';

type CacheMeta = {
  etag: string | null;
  contentType: string;
  fetchedAt: number;
  sourceUrl: string;
};

const REVALIDATE_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12_000;
const RATE_LIMIT_COOLDOWN_MS = 60_000;

@Injectable()
export class PictoriumService {
  private readonly logger = new Logger(PictoriumService.name);
  private readonly inflight = new Map<string, Promise<Buffer | null>>();
  private readonly rateLimitedUntil = new Map<string, number>();
  private enabledCache: { at: number; value: boolean } | null = null;

  constructor(private readonly appState: AppStateService) {}

  async settings(): Promise<PictoriumSettings> {
    const state = await this.appState.getState();
    return normalizePictoriumSettings(state.pictorium);
  }

  async isEnabled() {
    if (this.enabledCache && Date.now() - this.enabledCache.at < 5_000) {
      return this.enabledCache.value;
    }
    const settings = await this.settings();
    this.enabledCache = { at: Date.now(), value: settings.enabled === true };
    return this.enabledCache.value;
  }

  forgetEnabledCache() {
    this.enabledCache = null;
  }

  async clearCache() {
    const root = path.join(this.appState.dataDir(), 'cache', 'pictorium');
    try {
      await rm(root, { recursive: true, force: true });
    } catch {
      // ignore
    }
    this.rateLimitedUntil.clear();
  }

  proxyPublicUrl(
    publicBase: string,
    type: 'movie' | 'series',
    tmdbId: number,
    shape: PictoriumShape,
  ) {
    if (tmdbId <= 0) {
      return null;
    }
    return `${publicBase}/media/pictorium/${type}/${tmdbId}/${shape}`;
  }

  async testConnection(templateUrl?: string) {
    const settings = await this.settings();
    const template = templateUrl?.trim() || settings.templateUrl;
    const validation = validatePictoriumTemplate(template);
    if (!validation.ok) {
      return { ok: false as const, message: validation.message, status: 0 };
    }
    const url = buildPictoriumPosterUrl({
      templateUrl: template,
      type: 'movie',
      tmdbId: 680,
      shape: 'poster',
    });
    if (!url) {
      return { ok: false as const, message: 'Não foi possível montar a URL de teste.', status: 0 };
    }
    try {
      const response = await this.fetchRemote(url, { method: 'GET' });
      if (!response) {
        return { ok: false as const, message: 'Sem resposta do Pictorium.', status: 0 };
      }
      if (!response.ok) {
        return {
          ok: false as const,
          message: `Pictorium respondeu ${response.status}.`,
          status: response.status,
        };
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.startsWith('image/')) {
        return {
          ok: false as const,
          message: 'A resposta não é uma imagem.',
          status: response.status,
        };
      }
      return {
        ok: true as const,
        message: 'Conexão com o Pictorium ok (teste com Pulp Fiction / TMDB 680).',
        status: response.status,
      };
    } catch (error) {
      return {
        ok: false as const,
        message: error instanceof Error ? error.message : 'Falha ao testar o Pictorium.',
        status: 0,
      };
    }
  }

  /**
   * Obtém bytes do Pictorium com cache em disco e revalidação (ETag / live=1).
   * Retorna null se indisponível — o caller usa o poster original.
   */
  async loadImage(
    type: 'movie' | 'series',
    tmdbId: number,
    shape: PictoriumShape,
  ): Promise<{ buffer: Buffer; contentType: string; etag: string | null } | null> {
    const settings = await this.settings();
    if (!settings.enabled || tmdbId <= 0) {
      return null;
    }
    const sourceUrl = buildPictoriumPosterUrl({
      templateUrl: settings.templateUrl,
      type,
      tmdbId,
      shape,
    });
    if (!sourceUrl) {
      return null;
    }

    const key = `${type}:${tmdbId}:${shape}`;
    const cooldownUntil = this.rateLimitedUntil.get(key) ?? 0;
    if (cooldownUntil > Date.now()) {
      const file = this.cacheFile(type, tmdbId, shape);
      if (existsSync(file)) {
        const buffer = await readFile(file).catch(() => null);
        if (buffer) {
          const meta = await this.readMeta(type, tmdbId, shape);
          return {
            buffer,
            contentType: meta?.contentType ?? 'image/webp',
            etag: meta?.etag ?? null,
          };
        }
      }
      return null;
    }

    const existing = this.inflight.get(key);
    if (existing) {
      const buffer = await existing;
      if (!buffer) {
        return null;
      }
      const meta = await this.readMeta(type, tmdbId, shape);
      return {
        buffer,
        contentType: meta?.contentType ?? 'image/webp',
        etag: meta?.etag ?? null,
      };
    }

    const job = this.resolveCached(type, tmdbId, shape, sourceUrl).finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, job);
    const buffer = await job;
    if (!buffer) {
      return null;
    }
    const meta = await this.readMeta(type, tmdbId, shape);
    return {
      buffer,
      contentType: meta?.contentType ?? 'image/webp',
      etag: meta?.etag ?? null,
    };
  }

  private async resolveCached(
    type: 'movie' | 'series',
    tmdbId: number,
    shape: PictoriumShape,
    sourceUrl: string,
  ): Promise<Buffer | null> {
    const file = this.cacheFile(type, tmdbId, shape);
    const meta = await this.readMeta(type, tmdbId, shape);
    const hasFile = existsSync(file);
    const age = meta ? Date.now() - meta.fetchedAt : Number.POSITIVE_INFINITY;
    // live=1: revalida com ETag após REVALIDATE_MS; até lá serve cache local.
    const fresh = hasFile && age < REVALIDATE_MS;

    if (fresh) {
      try {
        return await readFile(file);
      } catch {
        // segue para buscar remoto
      }
    }

    try {
      const response = await this.fetchRemote(sourceUrl, {
        method: 'GET',
        etag: meta?.etag ?? undefined,
      });
      if (!response) {
        return hasFile ? readFile(file).catch(() => null) : null;
      }
      if (response.status === 304 && hasFile) {
        await this.touchMeta(type, tmdbId, shape, meta);
        return readFile(file);
      }
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('retry-after'));
        const waitMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 15 * 60_000)
            : RATE_LIMIT_COOLDOWN_MS;
        this.rateLimitedUntil.set(`${type}:${tmdbId}:${shape}`, Date.now() + waitMs);
        this.logger.warn(`Pictorium rate-limit para ${type}/${tmdbId}/${shape}`);
        return hasFile ? readFile(file).catch(() => null) : null;
      }
      if (response.status === 503 || response.status === 400 || response.status === 404) {
        return hasFile ? readFile(file).catch(() => null) : null;
      }
      if (!response.ok) {
        return hasFile ? readFile(file).catch(() => null) : null;
      }
      const contentType = response.headers.get('content-type') ?? 'image/webp';
      if (!contentType.startsWith('image/')) {
        return hasFile ? readFile(file).catch(() => null) : null;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length < 32) {
        return hasFile ? readFile(file).catch(() => null) : null;
      }
      await this.writeCache(type, tmdbId, shape, buffer, {
        etag: response.headers.get('etag'),
        contentType,
        fetchedAt: Date.now(),
        sourceUrl,
      });
      return buffer;
    } catch (error) {
      this.logger.debug(
        error instanceof Error ? error.message : 'falha ao buscar Pictorium',
      );
      return hasFile ? readFile(file).catch(() => null) : null;
    }
  }

  private async fetchRemote(
    url: string,
    options: { method?: 'GET' | 'HEAD'; etag?: string } = {},
  ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        Accept: 'image/*,*/*;q=0.8',
      };
      if (options.etag) {
        headers['If-None-Match'] = options.etag;
      }
      return await fetch(url, {
        method: options.method ?? 'GET',
        headers,
        signal: controller.signal,
        redirect: 'follow',
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private cacheDir(type: 'movie' | 'series', tmdbId: number) {
    return path.join(this.appState.dataDir(), 'cache', 'pictorium', type, String(tmdbId));
  }

  private cacheFile(type: 'movie' | 'series', tmdbId: number, shape: PictoriumShape) {
    return path.join(this.cacheDir(type, tmdbId), `${shape}.bin`);
  }

  private metaFile(type: 'movie' | 'series', tmdbId: number, shape: PictoriumShape) {
    return path.join(this.cacheDir(type, tmdbId), `${shape}.meta.json`);
  }

  private async readMeta(
    type: 'movie' | 'series',
    tmdbId: number,
    shape: PictoriumShape,
  ): Promise<CacheMeta | null> {
    try {
      const raw = await readFile(this.metaFile(type, tmdbId, shape), 'utf8');
      const parsed = JSON.parse(raw) as CacheMeta;
      if (!parsed || typeof parsed.fetchedAt !== 'number') {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  private async writeCache(
    type: 'movie' | 'series',
    tmdbId: number,
    shape: PictoriumShape,
    buffer: Buffer,
    meta: CacheMeta,
  ) {
    const dir = this.cacheDir(type, tmdbId);
    await mkdir(dir, { recursive: true });
    await writeFile(this.cacheFile(type, tmdbId, shape), buffer);
    await writeFile(this.metaFile(type, tmdbId, shape), JSON.stringify(meta));
  }

  private async touchMeta(
    type: 'movie' | 'series',
    tmdbId: number,
    shape: PictoriumShape,
    meta: CacheMeta | null,
  ) {
    const next: CacheMeta = {
      etag: meta?.etag ?? null,
      contentType: meta?.contentType ?? 'image/webp',
      fetchedAt: Date.now(),
      sourceUrl: meta?.sourceUrl ?? '',
    };
    try {
      await writeFile(this.metaFile(type, tmdbId, shape), JSON.stringify(next));
      const file = this.cacheFile(type, tmdbId, shape);
      if (existsSync(file)) {
        const now = new Date();
        await utimes(file, now, now);
      }
    } catch {
      // ignore
    }
  }
}
