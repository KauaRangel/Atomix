import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CatalogService } from '../catalog/catalog.service.js';
import { CatalogMediaType } from '../catalog/catalog.types.js';
import { TmdbService } from '../catalog/tmdb.service.js';
import { sourceDisplayLabel } from '../library/playback-sources.js';
import { addonPlayItemId } from './addon-ids.js';
import {
  addonSupportsResource,
  parseStremioManifest,
  type StremioManifest,
} from './stremio-manifest.js';
import {
  emptyAddonStreamFilterStats,
  rankAddonStreamsWithStats,
  type AddonStreamPreferences,
  type RankedAddonStream,
} from './addon-stream-rank.js';
import {
  probeStreamPlayability,
  type StreamHealthStatus,
} from './addon-stream-health.js';
import { AddonStoreService } from './addon-store.service.js';
import { probeHttpContentLength } from './addon-stream-size.js';
import { StremioProtocolClient } from './stremio-protocol.client.js';

const CACHE_TTL_MS = 15 * 60 * 1000;
const SIZE_PROBE_TTL_MS = 10 * 60 * 1000;
const HEALTH_TTL_MS = 5 * 60 * 1000;
const HEALTH_PROBE_CONCURRENCY = 4;

type TitleCacheEntry = {
  at: number;
  ids: string[];
  /** false = resultado de probe (stopAfterFirst); não serve para o seletor do player. */
  complete: boolean;
};

type HealthCacheEntry = {
  at: number;
  status: StreamHealthStatus;
  reason: string;
  urlFingerprint: string;
};

export type CachedAddonStream = {
  id: string;
  addonId: string;
  addonName: string;
  type: CatalogMediaType;
  tmdbId: number;
  season: number | null;
  episode: number | null;
  stremioId: string;
  url: string;
  kind: RankedAddonStream['kind'];
  qualityLabel: string | null;
  label: string;
  title: string;
  languageHint: string | null;
  proxyHeaders: Record<string, string>;
  subtitleUrls: Array<{ url: string; lang: string | null }>;
  createdAt: number;
  /** Tamanho remoto conhecido (probe HEAD/Range), quando o CDN informar. */
  sizeBytes?: number | null;
  sizeProbedAt?: number;
  /** Aliases curtos para URLs HLS (evita query `src=` gigante no player). */
  hlsAliasByUrl?: Map<string, string>;
  hlsUrlByAlias?: Map<string, string>;
};

export type AddonPlayableSource = {
  itemId: string;
  libraryId: string;
  libraryName: string;
  fileName: string;
  season: number | null;
  episode: number | null;
  title: string;
  origin: 'addon';
  label: string;
  qualityLabel: string | null;
  streamKind: RankedAddonStream['kind'];
  languageHint: string | null;
  subtitleCount: number;
  streamUrl: string;
};

@Injectable()
export class AddonStreamService {
  private readonly logger = new Logger(AddonStreamService.name);
  private readonly cache = new Map<string, CachedAddonStream>();
  private readonly titleCache = new Map<string, TitleCacheEntry>();
  private readonly healthCache = new Map<string, HealthCacheEntry>();
  private readonly healthInflight = new Map<string, Promise<HealthCacheEntry>>();

  constructor(
    private readonly store: AddonStoreService,
    private readonly protocol: StremioProtocolClient,
    private readonly catalog: CatalogService,
    private readonly tmdb: TmdbService,
  ) {}

  getCached(cacheId: string) {
    this.prune();
    const entry = this.cache.get(cacheId);
    if (!entry) {
      return null;
    }
    if (Date.now() - entry.createdAt > CACHE_TTL_MS) {
      this.cache.delete(cacheId);
      return null;
    }
    return entry;
  }

  updateCachedUrl(cacheId: string, url: string) {
    const entry = this.getCached(cacheId);
    if (!entry || !url.startsWith('http')) {
      return null;
    }
    entry.url = url;
    this.cache.set(cacheId, entry);
    return entry;
  }

  /** Gera/reusa chave curta para uma URL HLS do mesmo stream em cache. */
  rememberHlsAlias(cacheId: string, absoluteUrl: string) {
    const entry = this.getCached(cacheId);
    if (!entry || !absoluteUrl.startsWith('http')) {
      return null;
    }
    if (!entry.hlsAliasByUrl || !entry.hlsUrlByAlias) {
      entry.hlsAliasByUrl = new Map();
      entry.hlsUrlByAlias = new Map();
    }
    const existing = entry.hlsAliasByUrl.get(absoluteUrl);
    if (existing) {
      return existing;
    }
    const alias = randomUUID().replace(/-/g, '').slice(0, 12);
    entry.hlsAliasByUrl.set(absoluteUrl, alias);
    entry.hlsUrlByAlias.set(alias, absoluteUrl);
    this.cache.set(cacheId, entry);
    return alias;
  }

  resolveHlsAlias(cacheId: string, alias: string) {
    const entry = this.getCached(cacheId);
    if (!entry?.hlsUrlByAlias) {
      return null;
    }
    return entry.hlsUrlByAlias.get(alias) ?? null;
  }

  /**
   * Descobre o tamanho do arquivo progressive (Content-Length / Content-Range).
   * Resultado fica em cache junto com o stream.
   */
  async probeSize(cacheId: string): Promise<number | null> {
    const entry = this.getCached(cacheId);
    if (!entry || entry.kind !== 'progressive') {
      return null;
    }
    if (
      entry.sizeBytes != null &&
      entry.sizeBytes > 0 &&
      entry.sizeProbedAt != null &&
      Date.now() - entry.sizeProbedAt < SIZE_PROBE_TTL_MS
    ) {
      return entry.sizeBytes;
    }
    const size = await probeHttpContentLength(entry.url, entry.proxyHeaders);
    entry.sizeBytes = size;
    entry.sizeProbedAt = Date.now();
    this.cache.set(cacheId, entry);
    return size;
  }

  async playableSourcesForTitle(
    type: CatalogMediaType,
    tmdbId: number,
    season?: number | null,
    episode?: number | null,
    prefs: AddonStreamPreferences = {},
    options?: { stopAfterFirst?: boolean },
  ): Promise<AddonPlayableSource[]> {
    if (tmdbId <= 0) {
      return [];
    }
    const resolved = await this.resolveForTitle({
      type,
      tmdbId,
      season,
      episode,
      prefs,
      stopAfterFirst: options?.stopAfterFirst === true,
    });
    return resolved.map((item) => ({
      itemId: addonPlayItemId(item),
      libraryId: item.addonId,
      libraryName: item.addonName,
      fileName: item.label,
      season: item.season,
      episode: item.episode,
      title: item.title,
      origin: 'addon' as const,
      label: sourceDisplayLabel({
        origin: 'addon',
        libraryName: item.addonName,
        qualityLabel: item.qualityLabel,
      }),
      qualityLabel: item.qualityLabel,
      streamKind: item.kind,
      languageHint: item.languageHint,
      subtitleCount: item.subtitleUrls.length,
      streamUrl: item.url,
    }));
  }

  /**
   * Checagem leve para prateleiras: true se existir ao menos um stream HTTP/HTTPS
   * elegível (não torrent). Evita materializar/cachear todas as fontes.
   */
  async hasHttpStreamsForTitle(
    type: CatalogMediaType,
    tmdbId: number,
    season?: number | null,
    episode?: number | null,
  ): Promise<boolean> {
    if (tmdbId <= 0) {
      return false;
    }
    const resolved = await this.resolveForTitle({
      type,
      tmdbId,
      season,
      episode,
      prefs: {},
      stopAfterFirst: true,
    });
    return resolved.length > 0;
  }

  async resolveForTitle(input: {
    type: CatalogMediaType;
    tmdbId: number;
    season?: number | null;
    episode?: number | null;
    prefs?: AddonStreamPreferences;
    /** Para disponibilidade de prateleira: para no primeiro stream HTTP elegível. */
    stopAfterFirst?: boolean;
  }) {
    this.prune();
    const season = input.season ?? null;
    const episode = input.episode ?? null;
    const stopAfterFirst = input.stopAfterFirst === true;
    const cacheKey = `${input.type}:${input.tmdbId}:${season ?? ''}:${episode ?? ''}`;
    const cached = this.titleCache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      // Probe incompleto NÃO atende o seletor do player — força nova consulta completa.
      if (!stopAfterFirst && !cached.complete) {
        this.logger.log(
          `streams tmdb=${input.tmdbId}: cache parcial ignorado (probe) — reconsultando addons`,
        );
        this.titleCache.delete(cacheKey);
      } else {
        const alive = cached.ids
          .map((id) => this.cache.get(id))
          .filter((item): item is CachedAddonStream => Boolean(item));
        if (alive.length > 0 || cached.ids.length === 0) {
          return stopAfterFirst ? alive.slice(0, 1) : alive;
        }
        this.titleCache.delete(cacheKey);
      }
    }

    const candidateIds = await this.stremioContentIds(
      input.type,
      input.tmdbId,
      season,
      episode,
    );
    if (candidateIds.length === 0) {
      this.logger.log(
        `streams tmdb=${input.tmdbId} type=${input.type}: sem identificador Stremio`,
      );
      return [];
    }

    const addons = await this.store.listEnabled();
    const collected: CachedAddonStream[] = [];
    const seenUrls = new Set<string>();
    this.logger.log(
      `streams tmdb=${input.tmdbId} type=${input.type} s=${season ?? '-'} e=${episode ?? '-'} ids=${candidateIds.join('|')} addons=${addons.length} mode=${stopAfterFirst ? 'probe' : 'full'}`,
    );

    for (const addon of addons) {
      if (stopAfterFirst && collected.length > 0) {
        break;
      }
      const manifest = this.asManifest(addon);
      if (!manifest || !addonSupportsResource(manifest, 'stream', input.type)) {
        this.logger.debug(`addon ${addon.name}: sem resource stream para ${input.type}`);
        continue;
      }
      const prefixes = effectiveIdPrefixes(manifest);
      const idsForAddon = candidateIds.filter((id) =>
        addonAcceptsContentId(prefixes, id),
      );
      if (idsForAddon.length === 0) {
        this.logger.debug(`addon ${addon.name}: nenhum id compatível com idPrefixes`);
        continue;
      }
      try {
        const filterStats = emptyAddonStreamFilterStats();
        const byUrl = new Map<string, RankedAddonStream & { stremioId: string }>();
        for (const stremioId of idsForAddon) {
          const streams = await this.protocol.fetchStreams(
            addon.transportUrl,
            input.type,
            stremioId,
          );
          const { ranked, stats } = rankAddonStreamsWithStats(
            streams,
            input.prefs ?? {},
          );
          filterStats.raw += stats.raw;
          filterStats.torrent += stats.torrent;
          filterStats.noHttpUrl += stats.noHttpUrl;
          filterStats.dash += stats.dash;
          filterStats.incompatible += stats.incompatible;
          for (const item of ranked) {
            if (!byUrl.has(item.url)) {
              byUrl.set(item.url, { ...item, stremioId });
            }
          }
          // Probe: basta o primeiro id com fonte elegível.
          if (stopAfterFirst && byUrl.size > 0) {
            break;
          }
        }
        const ranked = [...byUrl.values()].sort((left, right) => right.score - left.score);
        filterStats.kept = ranked.length;
        this.logger.log(
          `addon ${addon.name}: ids=${idsForAddon.join('|')} brutos=${filterStats.raw} elegíveis=${filterStats.kept} torrent=${filterStats.torrent} semHttp=${filterStats.noHttpUrl} dash=${filterStats.dash} incompat=${filterStats.incompatible}`,
        );
        const toKeep = stopAfterFirst ? ranked.slice(0, 1) : ranked;
        for (const item of toKeep) {
          if (seenUrls.has(item.url)) {
            continue;
          }
          seenUrls.add(item.url);
          const id = randomUUID();
          const entry: CachedAddonStream = {
            id,
            addonId: addon.id,
            addonName: addon.name,
            type: input.type,
            tmdbId: input.tmdbId,
            season,
            episode,
            stremioId: item.stremioId,
            url: item.url,
            kind: item.kind,
            qualityLabel: item.qualityLabel,
            label: item.label,
            title: item.label || addon.name,
            languageHint: item.languageHint,
            proxyHeaders: item.proxyHeaders,
            subtitleUrls: (item.stream.subtitles ?? [])
              .filter((sub) => typeof sub.url === 'string' && sub.url.startsWith('http'))
              .map((sub) => ({
                url: sub.url as string,
                lang: typeof sub.lang === 'string' ? sub.lang : null,
              })),
            createdAt: Date.now(),
          };
          this.cache.set(id, entry);
          collected.push(entry);
        }
      } catch (error) {
        this.logger.warn(
          `addon ${addon.name} falhou na consulta de streams: ${
            error instanceof Error ? error.message : 'erro'
          }`,
        );
      }
    }

    if (!stopAfterFirst) {
      collected.sort((left, right) => {
        const leftScore = left.qualityLabel ? 1 : 0;
        const rightScore = right.qualityLabel ? 1 : 0;
        if (left.kind !== right.kind) {
          return left.kind === 'progressive' ? -1 : 1;
        }
        return rightScore - leftScore;
      });
    }

    // Nunca sobrescrever um cache completo com um probe parcial.
    const previous = this.titleCache.get(cacheKey);
    if (
      stopAfterFirst &&
      previous?.complete &&
      Date.now() - previous.at < CACHE_TTL_MS
    ) {
      this.logger.debug(
        `streams tmdb=${input.tmdbId}: probe não sobrescreve cache completo (${previous.ids.length} fontes)`,
      );
    } else {
      this.titleCache.set(cacheKey, {
        at: Date.now(),
        ids: collected.map((item) => item.id),
        complete: !stopAfterFirst,
      });
    }
    this.logger.log(
      `streams tmdb=${input.tmdbId}: total elegíveis=${collected.length} complete=${!stopAfterFirst}` +
        (collected[0]
          ? ` preferida=${collected[0].addonName}/${collected[0].kind}`
          : ''),
    );
    return collected;
  }

  /**
   * Verifica disponibilidade de streams de addon (Range/playlist curtos).
   * Local/IPTV não passam por aqui — o caller marca como available.
   */
  async checkHealth(cacheIds: string[]): Promise<
    Array<{
      cacheId: string;
      status: StreamHealthStatus;
      reason: string;
    }>
  > {
    this.prune();
    const unique = [...new Set(cacheIds.map((id) => id.trim()).filter(Boolean))];
    const results: Array<{
      cacheId: string;
      status: StreamHealthStatus;
      reason: string;
    }> = [];

    let index = 0;
    const workers = Array.from(
      { length: Math.min(HEALTH_PROBE_CONCURRENCY, Math.max(1, unique.length)) },
      async () => {
        while (index < unique.length) {
          const cacheId = unique[index]!;
          index += 1;
          const entry = await this.probeHealthCached(cacheId);
          results.push({
            cacheId,
            status: entry.status,
            reason: entry.reason,
          });
        }
      },
    );
    await Promise.all(workers);
    return results;
  }

  /** Atualiza saúde a partir do resultado real do player (play ok / falha). */
  markHealthFromPlayback(
    cacheId: string,
    status: Extract<StreamHealthStatus, 'available' | 'unavailable'>,
  ) {
    const stream = this.getCached(cacheId);
    if (!stream) {
      return;
    }
    this.healthCache.set(cacheId, {
      at: Date.now(),
      status,
      reason: status === 'available' ? 'playback_ok' : 'playback_failed',
      urlFingerprint: fingerprintUrl(stream.url),
    });
  }

  private async probeHealthCached(cacheId: string): Promise<HealthCacheEntry> {
    const stream = this.getCached(cacheId);
    if (!stream) {
      return {
        at: Date.now(),
        status: 'inconclusive',
        reason: 'cache_miss',
        urlFingerprint: '',
      };
    }
    const fingerprint = fingerprintUrl(stream.url);
    const cached = this.healthCache.get(cacheId);
    if (
      cached &&
      cached.urlFingerprint === fingerprint &&
      Date.now() - cached.at < HEALTH_TTL_MS
    ) {
      return cached;
    }
    const inflight = this.healthInflight.get(cacheId);
    if (inflight) {
      return inflight;
    }
    const job = (async () => {
      const probed = await probeStreamPlayability(
        stream.url,
        stream.kind,
        stream.proxyHeaders,
      );
      const entry: HealthCacheEntry = {
        at: Date.now(),
        status: probed.status,
        reason: probed.reason,
        urlFingerprint: fingerprint,
      };
      this.healthCache.set(cacheId, entry);
      this.logger.debug(
        `health addon=${stream.addonName} kind=${stream.kind} status=${entry.status} reason=${entry.reason}`,
      );
      return entry;
    })().finally(() => {
      this.healthInflight.delete(cacheId);
    });
    this.healthInflight.set(cacheId, job);
    return job;
  }

  async resolveSubtitles(type: CatalogMediaType, stremioId: string) {
    const addons = await this.store.listEnabled();
    const out: Array<{ url: string; lang: string | null; addonName: string }> = [];
    for (const addon of addons) {
      const manifest = this.asManifest(addon);
      if (!manifest || !addonSupportsResource(manifest, 'subtitles', type)) {
        continue;
      }
      try {
        const subs = await this.protocol.fetchSubtitles(
          addon.transportUrl,
          type,
          stremioId,
        );
        for (const sub of subs) {
          if (!sub.url || !/^https?:\/\//i.test(sub.url)) {
            continue;
          }
          out.push({
            url: sub.url,
            lang: sub.lang ?? null,
            addonName: addon.name,
          });
        }
      } catch {
        /* addon sem legendas */
      }
    }
    return out;
  }

  async stremioContentId(
    type: CatalogMediaType,
    tmdbId: number,
    season: number | null,
    episode: number | null,
  ) {
    const ids = await this.stremioContentIds(type, tmdbId, season, episode);
    return ids[0] ?? null;
  }

  /** Ordem: IMDb (quando houver), depois tmdb: — addons como Frost usam ambos. */
  async stremioContentIds(
    type: CatalogMediaType,
    tmdbId: number,
    season: number | null,
    episode: number | null,
  ) {
    const ids: string[] = [];
    const imdb = await this.imdbIdFor(type, tmdbId);
    if (imdb) {
      if (type === 'series' && season != null && episode != null) {
        ids.push(`${imdb}:${season}:${episode}`);
      } else {
        ids.push(imdb);
      }
    }
    if (type === 'series' && season != null && episode != null) {
      ids.push(`tmdb:${tmdbId}:${season}:${episode}`);
    } else {
      ids.push(`tmdb:${tmdbId}`);
    }
    return [...new Set(ids)];
  }

  private async imdbIdFor(type: CatalogMediaType, tmdbId: number) {
    try {
      const payload = (await (type === 'movie'
        ? this.tmdb.getMovie(tmdbId)
        : this.tmdb.getTv(tmdbId))) as {
        external_ids?: { imdb_id?: string | null };
        imdb_id?: string | null;
      };
      const id =
        payload.external_ids?.imdb_id?.trim() ||
        payload.imdb_id?.trim() ||
        null;
      if (id && /^tt\d+$/i.test(id)) {
        return id;
      }
    } catch {
      /* segue com tmdb: */
    }
    // Fallback: find by scanning is expensive; try catalog cache via find reverse is unavailable.
    void this.catalog;
    return null;
  }

  private asManifest(addon: {
    id: string;
    name: string;
    description: string;
    version: string | null;
    logo: string | null;
    types: unknown;
    resources: unknown;
    idPrefixes: unknown;
  }): StremioManifest | null {
    try {
      return parseStremioManifest({
        id: addon.id,
        name: addon.name,
        description: addon.description,
        version: addon.version,
        logo: addon.logo,
        types: addon.types,
        resources: addon.resources,
        idPrefixes: addon.idPrefixes,
      });
    } catch {
      return null;
    }
  }

  private prune() {
    const now = Date.now();
    for (const [id, entry] of this.cache) {
      if (now - entry.createdAt > CACHE_TTL_MS) {
        this.cache.delete(id);
      }
    }
    for (const [key, entry] of this.titleCache) {
      if (now - entry.at > CACHE_TTL_MS) {
        this.titleCache.delete(key);
      }
    }
    for (const [key, entry] of this.healthCache) {
      if (now - entry.at > HEALTH_TTL_MS) {
        this.healthCache.delete(key);
      }
    }
  }
}

function fingerprintUrl(url: string) {
  // Não loga a URL; só um hash curto para invalidar health quando o endereço muda.
  let hash = 0;
  for (let index = 0; index < url.length; index += 1) {
    hash = (hash * 31 + url.charCodeAt(index)) >>> 0;
  }
  return `${url.length.toString(16)}:${hash.toString(16)}`;
}

/** Prefixos do manifesto + dos resources tipados (ex.: stream só com `tt`). */
export function effectiveIdPrefixes(manifest: StremioManifest): string[] {
  const fromTop = Array.isArray(manifest.idPrefixes) ? manifest.idPrefixes : [];
  const fromResources: string[] = [];
  for (const entry of manifest.resources) {
    if (typeof entry === 'string' || !Array.isArray(entry.idPrefixes)) {
      continue;
    }
    for (const prefix of entry.idPrefixes) {
      if (typeof prefix === 'string' && prefix.trim()) {
        fromResources.push(prefix);
      }
    }
  }
  return [...new Set([...fromTop, ...fromResources].map((item) => item.trim()).filter(Boolean))];
}

export function addonAcceptsContentId(prefixes: string[], contentId: string) {
  if (prefixes.length === 0) {
    return true;
  }
  return prefixes.some((prefix) => {
    const normalized = prefix.trim();
    if (!normalized) {
      return false;
    }
    if (normalized.endsWith(':')) {
      return contentId.startsWith(normalized) || contentId.startsWith(normalized.slice(0, -1));
    }
    return contentId === normalized || contentId.startsWith(`${normalized}:`) || contentId.startsWith(normalized);
  });
}
