import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AddonStoreService } from '../addons/addon-store.service.js';
import { AddonStreamService } from '../addons/addon-stream.service.js';
import { PlaybackAvailabilityHub } from '../common/playback-availability-hub.js';
import type { CatalogItem } from '../catalog/catalog.types.js';
import { LibraryService } from '../library/library.service.js';
import {
  availabilityCacheKey,
  mergeUniqueCatalogItems,
  selectPlayableUntilLimit,
  type AvailabilityKey,
} from './playback-availability.js';

const DEFAULT_TTL_MS = 30 * 60 * 1000;

type CacheEntry = { playable: boolean; at: number };

/**
 * Disponibilidade para prateleiras do browse.
 * 1) Índice local/IPTV (rápido)
 * 2) Se houver add-on ativo: probe leve (para no 1º stream HTTP)
 *    — evita exibir título que não existe em lugar nenhum.
 * Negativos também vão pro cache (TTL) para não martelar o add-on.
 */
@Injectable()
export class PlaybackAvailabilityService implements OnModuleInit, OnModuleDestroy {
  private readonly cache = new Map<string, CacheEntry>();
  /** Evita stampede: várias checagens do mesmo título no mesmo instante. */
  private readonly inflight = new Map<string, Promise<boolean>>();
  private readonly ttlMs = DEFAULT_TTL_MS;
  private localMovieIds: Set<number> | null = null;
  private localSeriesIds: Set<number> | null = null;
  private localIdsAt = 0;
  private addonsEnabled: boolean | null = null;
  private addonsEnabledAt = 0;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly libraries: LibraryService,
    private readonly hub: PlaybackAvailabilityHub,
    private readonly addonStore: AddonStoreService,
    private readonly addonStreams: AddonStreamService,
  ) {}

  onModuleInit() {
    this.unsubscribe = this.hub.subscribe(() => this.invalidateAll());
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  invalidateAll() {
    this.cache.clear();
    this.inflight.clear();
    this.localMovieIds = null;
    this.localSeriesIds = null;
    this.localIdsAt = 0;
    this.addonsEnabled = null;
    this.addonsEnabledAt = 0;
  }

  invalidateTitle(type: 'movie' | 'series', tmdbId: number) {
    this.cache.delete(availabilityCacheKey({ type, tmdbId }));
  }

  async isPlayable(type: 'movie' | 'series', tmdbId: number): Promise<boolean> {
    if (tmdbId <= 0) {
      return false;
    }
    this.prune();
    const key = availabilityCacheKey({ type, tmdbId });
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) {
      return hit.playable;
    }

    const pending = this.inflight.get(key);
    if (pending) {
      return pending;
    }

    const job = (async () => {
      try {
        const playable = await this.resolvePlayable({ type, tmdbId });
        this.cache.set(key, { playable, at: Date.now() });
        return playable;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, job);
    return job;
  }

  async filterPlayable(
    items: CatalogItem[],
    limit: number,
    options?: {
      concurrency?: number;
      maxMs?: number;
      perCheckMs?: number;
      /**
       * `local` = só biblioteca/IPTV.
       * `cached` = local + cache positivo (sem novo probe de add-on).
       * `full` = local + cache + probe de add-on.
       */
      mode?: 'full' | 'local' | 'cached';
    },
  ): Promise<CatalogItem[]> {
    const unique = mergeUniqueCatalogItems(items);
    const mode = options?.mode ?? 'full';
    if (mode === 'local' || mode === 'cached') {
      await this.ensureLocalIndexes();
    }
    return selectPlayableUntilLimit(
      unique,
      limit,
      async (item) => {
        if (item.type !== 'movie' && item.type !== 'series') {
          return false;
        }
        if (mode === 'local') {
          const set = item.type === 'movie' ? this.localMovieIds : this.localSeriesIds;
          return Boolean(set?.has(item.tmdbId));
        }
        if (mode === 'cached') {
          return this.isPlayableCachedOrLocal(item.type, item.tmdbId);
        }
        return this.isPlayable(item.type, item.tmdbId);
      },
      {
        concurrency: options?.concurrency ?? (mode === 'full' ? 4 : 12),
        maxMs: options?.maxMs,
        perCheckMs: options?.perCheckMs,
      },
    );
  }

  /** Biblioteca/IPTV ou cache já conhecido — não dispara probe novo. */
  private async isPlayableCachedOrLocal(
    type: 'movie' | 'series',
    tmdbId: number,
  ): Promise<boolean> {
    if (tmdbId <= 0) {
      return false;
    }
    await this.ensureLocalIndexes();
    const set = type === 'movie' ? this.localMovieIds : this.localSeriesIds;
    if (set?.has(tmdbId)) {
      return true;
    }
    const key = availabilityCacheKey({ type, tmdbId });
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) {
      return hit.playable;
    }
    return false;
  }

  /** Indica se há add-on ativo (cache curto — para decidir fase 2 de similares). */
  async hasEnabledAddonsCached(): Promise<boolean> {
    return this.hasEnabledAddons();
  }

  /**
   * Itens da biblioteca/IPTV já têm fonte local ou IPTV — considera playable
   * sem consultar add-ons (mais rápido para source=local|both).
   */
  async markLocalPoolPlayable(items: CatalogItem[]) {
    await this.ensureLocalIndexes();
    const now = Date.now();
    for (const item of items) {
      if (item.tmdbId <= 0 || (item.type !== 'movie' && item.type !== 'series')) {
        continue;
      }
      const set = item.type === 'movie' ? this.localMovieIds : this.localSeriesIds;
      if (set?.has(item.tmdbId)) {
        this.cache.set(availabilityCacheKey({ type: item.type, tmdbId: item.tmdbId }), {
          playable: true,
          at: now,
        });
      }
    }
  }

  private async resolvePlayable(input: AvailabilityKey): Promise<boolean> {
    await this.ensureLocalIndexes();
    const localSet = input.type === 'movie' ? this.localMovieIds : this.localSeriesIds;
    if (localSet?.has(input.tmdbId)) {
      return true;
    }
    if (!(await this.hasEnabledAddons())) {
      return false;
    }
    try {
      if (input.type === 'movie') {
        return await this.addonStreams.hasHttpStreamsForTitle('movie', input.tmdbId);
      }
      // Série: tenta o ID do show; se o add-on exigir episódio, cai no S1E1.
      if (await this.addonStreams.hasHttpStreamsForTitle('series', input.tmdbId)) {
        return true;
      }
      return await this.addonStreams.hasHttpStreamsForTitle('series', input.tmdbId, 1, 1);
    } catch {
      return false;
    }
  }

  private async hasEnabledAddons() {
    if (this.addonsEnabled != null && Date.now() - this.addonsEnabledAt < this.ttlMs) {
      return this.addonsEnabled;
    }
    try {
      const enabled = await this.addonStore.listEnabled();
      this.addonsEnabled = enabled.length > 0;
    } catch {
      this.addonsEnabled = false;
    }
    this.addonsEnabledAt = Date.now();
    return this.addonsEnabled;
  }

  private async ensureLocalIndexes() {
    if (
      this.localMovieIds &&
      this.localSeriesIds &&
      Date.now() - this.localIdsAt < this.ttlMs
    ) {
      return;
    }
    const [movies, series] = await Promise.all([
      this.libraries.matchedTmdbIds('movie'),
      this.libraries.matchedTmdbIds('series'),
    ]);
    this.localMovieIds = movies;
    this.localSeriesIds = series;
    this.localIdsAt = Date.now();
  }

  private prune() {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (now - entry.at >= this.ttlMs) {
        this.cache.delete(key);
      }
    }
  }
}
