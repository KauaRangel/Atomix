import {
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import { currentProfileId } from '../auth/request-context.js';
import { CatalogService } from '../catalog/catalog.service.js';
import type { CatalogItem } from '../catalog/catalog.types.js';
import { CatalogMediaType } from '../catalog/catalog.types.js';
import { AddonStoreService } from '../addons/addon-store.service.js';
import { PlaybackAvailabilityHub } from '../common/playback-availability-hub.js';
import { PlaybackAvailabilityService } from '../experience/playback-availability.service.js';
import { IptvIdentifyService } from '../iptv/iptv-identify.service.js';
import { parseIptvPlayItemId } from '../iptv/iptv-ids.js';
import { parseSeriesMarks, seriesDisplayTitle } from '../iptv/iptv-series-title.js';
import { LibraryService } from './library.service.js';
import { contentProgressKey } from './playback-progress.js';
import { PlaybackProgressService } from './playback-progress.service.js';
import { localSimilarIds } from './similar-local.js';
import { availabilityLabel, preferredPlaybackSource } from './playback-sources.js';
import { mergeSeasonEpisodes } from './season-episodes.js';

const SIMILAR_SHELF_LIMIT = 12;
/** Folga de candidatos TMDB antes do filtro de stream. */
const SIMILAR_CANDIDATE_LIMIT = 28;
/** Orçamento total da fase 2 (complemento via add-on). */
const SIMILAR_PROBE_BUDGET_MS = 10_000;
/** Teto por título no probe de disponibilidade (não usa o timeout do player). */
const SIMILAR_PROBE_PER_CHECK_MS = 3_500;
const SIMILAR_PROBE_CONCURRENCY = 6;
/** Cache da fase 1 / candidatos para a fase 2. */
const SIMILAR_QUICK_CACHE_TTL_MS = 5 * 60 * 1000;
/** Memo do catálogo local usado por similares. */
const SIMILAR_LOCAL_CATALOG_TTL_MS = 45_000;

/** Probe do 1º episódio na ficha: não pode travar a página (Assistir / UI). */
const SERIES_ENTRY_PROBE_MS = 3_500;

type SimilarQuickResult = {
  page: number;
  totalPages: number;
  totalResults: number;
  items: CatalogItem[];
  /** true = front deve chamar /similar/sources para completar com add-ons. */
  pendingSources: boolean;
};

type SimilarQuickCacheEntry = {
  at: number;
  result: SimilarQuickResult;
  remoteCandidates: CatalogItem[];
  ownedIds: number[];
};

@Injectable()
export class TitleService implements OnModuleInit, OnModuleDestroy {
  private readonly similarQuickCache = new Map<string, SimilarQuickCacheEntry>();
  private readonly similarQuickInflight = new Map<
    string,
    Promise<SimilarQuickResult>
  >();
  private readonly localCatalogMemo = new Map<
    string,
    { at: number; items: CatalogItem[] }
  >();
  private readonly localCatalogInflight = new Map<
    string,
    Promise<CatalogItem[]>
  >();
  private unsubscribeAvailability: (() => void) | null = null;

  constructor(
    private readonly catalog: CatalogService,
    private readonly libraries: LibraryService,
    private readonly progress: PlaybackProgressService,
    private readonly addonStore: AddonStoreService,
    private readonly availability: PlaybackAvailabilityService,
    private readonly availabilityHub: PlaybackAvailabilityHub,
    @Inject(forwardRef(() => IptvIdentifyService))
    private readonly iptvIdentify: IptvIdentifyService,
  ) {}

  onModuleInit() {
    this.unsubscribeAvailability = this.availabilityHub.subscribe(() => {
      this.similarQuickCache.clear();
      this.localCatalogMemo.clear();
    });
  }

  onModuleDestroy() {
    this.unsubscribeAvailability?.();
    this.unsubscribeAvailability = null;
  }

  async get(type: CatalogMediaType, id: number) {
    let resolvedId = id;
    // Id sintético (M3U sem TMDB): tenta completar a identificação sob demanda.
    if (resolvedId < 0) {
      const probeSources = await this.libraries.playableSources(type, resolvedId);
      const entryId = probeSources
        .map((source) => parseIptvPlayItemId(source.itemId))
        .find((value): value is string => Boolean(value));
      if (entryId) {
        const identified = await this.iptvIdentify.identifyEntryById(entryId);
        if (identified.tmdbId != null && identified.tmdbId > 0) {
          resolvedId = identified.tmdbId;
        }
      }
    }

    const [sources, remote, local] = await Promise.all([
      // Fontes pelo id original (sintético) OU pelo TMDB recém-resolvido.
      resolvedId !== id
        ? this.libraries.playableSources(type, resolvedId).then(async (byTmdb) =>
            byTmdb.length > 0 ? byTmdb : this.libraries.playableSources(type, id),
          )
        : this.libraries.playableSources(type, resolvedId),
      resolvedId > 0 ? this.safeTitle(type, resolvedId) : Promise.resolve(null),
      this.libraries.artworkFor(type, resolvedId).catch(() => null),
    ]);
    let record = remote;

    if (!record && sources[0]) {
      const source = sources[0];
      const seasonNumbers = [
        ...new Set(
          sources
            .map((item) => item.season)
            .filter((value): value is number => value != null && value >= 0),
        ),
      ];
      const stubTitle =
        type === 'series'
          ? seriesDisplayTitle(source.fileName || source.title)
          : source.title;
      record = {
        tmdbId: resolvedId,
        type,
        title: stubTitle,
        overview: '',
        releaseDate: null,
        year: null,
        rating: null,
        voteCount: null,
        popularity: null,
        posterPath: null,
        backdropPath: null,
        posterUrl: null,
        backdropUrl: null,
        landscapeUrl: null,
        originalLanguage: null,
        genreIds: [],
        runtimeMinutes: null,
        certification: null,
        genres: [],
        logoUrl: null,
        seasonCount: type === 'series' ? seasonNumbers.length || null : null,
        youtubeKey: null,
        trailerName: null,
        cast: [],
        seasonSummaries:
          type === 'series'
            ? seasonNumbers
                .sort((left, right) => left - right)
                .map((season) => ({
                  season,
                  name: `Temporada ${season}`,
                  episodeCount: sources.filter(
                    (item) => (item.season ?? 1) === season && item.episode != null,
                  ).length,
                  airDate: null,
                }))
            : [],
        availableLocally: true,
        localOnly: resolvedId < 0,
      };
    }

    if (!record) {
      throw new NotFoundException({
        status: 'error',
        message: 'Título não encontrado.',
      });
    }

    const seasons = groupSeasons(sources);
    let mergedSources = sources;
    // Série: probe leve do 1º episódio (stopAfterFirst + teto de tempo) só para o Assistir.
    // A grade completa continua em /season/.../sources.
    if (type === 'series' && resolvedId > 0 && seasons.length === 0) {
      const season = 1;
      const episode = 1;
      try {
        const first = await Promise.race([
          this.libraries.playableSources('series', resolvedId, {
            season,
            episode,
            addonStopAfterFirst: true,
          }),
          new Promise<null>((resolve) => {
            setTimeout(() => resolve(null), SERIES_ENTRY_PROBE_MS);
          }),
        ]);
        if (first) {
          for (const source of first) {
            if (!mergedSources.some((item) => item.itemId === source.itemId)) {
              mergedSources = [...mergedSources, source];
            }
          }
        }
      } catch {
        /* addons offline */
      }
    }
    const availability = availabilityLabel(mergedSources);
    const preferred = preferredPlaybackSource(
      mergedSources.map((source) => ({
        ...source,
        origin: source.origin ?? inferSourceOrigin(source.itemId),
        label:
          source.label ??
          source.libraryName ??
          (inferSourceOrigin(source.itemId) === 'local'
            ? 'Biblioteca local'
            : inferSourceOrigin(source.itemId) === 'addon'
              ? 'Addon'
              : 'Fonte externa'),
        qualityLabel: source.qualityLabel ?? null,
      })),
    );
    const addonsEnabled =
      type === 'series' || type === 'movie'
        ? (await this.addonStore.listEnabled()).length > 0
        : false;
    const hasExternal = availability.hasExternal || addonsEnabled;
    return {
      ...record,
      posterUrl: local?.posterUrl ?? record.posterUrl,
      backdropUrl: local?.backdropUrl ?? record.backdropUrl,
      landscapeUrl: local?.landscapeUrl ?? local?.bannerUrl ?? record.landscapeUrl,
      logoUrl: local?.logoUrl ?? record.logoUrl,
      availableLocally: availability.hasLocal,
      playable: mergedSources.length > 0 || hasExternal,
      preferredItemId: preferred?.itemId ?? null,
      availabilityLabel: availability.label || null,
      hasLocalSource: availability.hasLocal,
      hasExternalSource: hasExternal,
      sources: mergedSources,
      seasons,
    };
  }

  /**
   * Grade rápida: TMDB + local/IPTV. Add-on fica em `seasonSources`
   * para a UI pintar na hora sem esperar probes Stremio.
   */
  async season(id: number, season: number) {
    const built = await this.buildSeasonGrid(id, season);
    return {
      season,
      episodes: await this.withEpisodeProgress(id, season, built.episodes),
      expectedCount: built.expectedCount,
      sourcesPending: built.episodes.some((episode) => !episode.itemId),
    };
  }

  /**
   * Fontes de add-on por episódio (lotes). Usado depois da grade já visível.
   */
  async seasonSources(id: number, season: number) {
    let remote: Awaited<ReturnType<CatalogService['getSeasonEpisodes']>> = [];
    if (id > 0) {
      try {
        remote = await this.catalog.getSeasonEpisodes(id, season);
      } catch {
        remote = [];
      }
    }
    const episodes = remote.map((entry) => ({
      episode: entry.episode,
      itemId: null as string | null,
      sources: [] as Array<{
        itemId: string;
        origin: 'local' | 'iptv' | 'addon';
        label: string;
        libraryName: string;
        qualityLabel: string | null;
      }>,
    }));
    // Sem lista TMDB: ainda tenta um intervalo curto (séries só addon).
    if (episodes.length === 0) {
      for (let episode = 1; episode <= 24; episode += 1) {
        episodes.push({ episode, itemId: null, sources: [] });
      }
    }
    await this.attachAddonEpisodeSources(id, season, episodes);
    const withSources = episodes.filter(
      (episode) => episode.itemId || episode.sources.length > 0,
    );
    return {
      season,
      episodes: await this.withEpisodeProgress(id, season, withSources),
    };
  }

  private async buildSeasonGrid(id: number, season: number) {
    const sources = await this.libraries.playableSources('series', id);
    let remote: Awaited<ReturnType<CatalogService['getSeasonEpisodes']>> = [];
    if (id > 0) {
      try {
        remote = await this.catalog.getSeasonEpisodes(id, season);
      } catch {
        remote = [];
      }
    }
    const stills =
      id > 0
        ? await this.libraries
            .episodeStillUrls('series', id, season, remote)
            .catch(() => new Map<number, string>())
        : new Map<number, string>();
    const episodes = mergeSeasonEpisodes(
      season,
      remote,
      sources.map((source) => {
        const marks = inferSeasonEpisode(source);
        return {
          ...source,
          season: marks.season,
          episode: marks.episode,
          origin: source.origin ?? inferSourceOrigin(source.itemId),
          label: source.label,
          libraryName: source.libraryName,
          qualityLabel: source.qualityLabel ?? null,
          stillUrl:
            marks.episode != null ? stills.get(marks.episode) ?? null : null,
        };
      }),
    );
    return {
      episodes,
      expectedCount: remote.length > 0 ? remote.length : null,
    };
  }

  private async withEpisodeProgress<
    T extends {
      episode: number;
      itemId: string | null;
      sources: Array<{ itemId: string }>;
    },
  >(id: number, season: number, episodes: T[]) {
    const profileId = currentProfileId();
    const itemIds = episodes.flatMap((episode) => {
      const contentKey = contentProgressKey({
        type: 'series',
        tmdbId: id,
        season,
        episode: episode.episode,
      });
      return [
        ...(episode.itemId ? [episode.itemId] : []),
        ...episode.sources.map((source) => source.itemId),
        ...(contentKey ? [contentKey] : []),
      ];
    });
    const fractions = profileId
      ? await this.progress.fractions(profileId, itemIds)
      : new Map<string, number>();
    const positions = profileId
      ? await this.progress.openPositions(profileId, itemIds)
      : new Map<string, number>();
    return episodes.map((episode) => {
      const contentKey = contentProgressKey({
        type: 'series',
        tmdbId: id,
        season,
        episode: episode.episode,
      });
      const progressIds = [
        ...(episode.itemId ? [episode.itemId] : []),
        ...episode.sources.map((source) => source.itemId),
        ...(contentKey ? [contentKey] : []),
      ];
      const progress = Math.max(0, ...progressIds.map((itemId) => fractions.get(itemId) ?? 0));
      const resumeSeconds = Math.max(
        0,
        ...progressIds.map((itemId) => positions.get(itemId) ?? 0),
      );
      return {
        ...episode,
        progress,
        resumeSeconds,
      };
    });
  }

  private async attachAddonEpisodeSources(
    seriesId: number,
    season: number,
    episodes: Array<{
      episode: number;
      itemId: string | null;
      sources: Array<{
        itemId: string;
        origin: 'local' | 'iptv' | 'addon';
        label: string;
        libraryName: string;
        qualityLabel: string | null;
      }>;
    }>,
  ) {
    if (seriesId <= 0) {
      return;
    }
    const queue = episodes.filter(
      (episode) =>
        !episode.itemId &&
        !episode.sources.some((source) => source.origin === 'addon'),
    );
    // Lotes curtos: cada episódio é 1 request ao add-on (stopAfterFirst no stream).
    const limit = 6;
    for (let index = 0; index < queue.length; index += limit) {
      const batch = queue.slice(index, index + limit);
      await Promise.all(
        batch.map(async (episode) => {
          try {
            const remote = await this.libraries.playableSources('series', seriesId, {
              season,
              episode: episode.episode,
              addonStopAfterFirst: true,
            });
            for (const source of remote) {
              if (source.origin !== 'addon') {
                continue;
              }
              if (episode.sources.some((item) => item.itemId === source.itemId)) {
                continue;
              }
              episode.sources.push({
                itemId: source.itemId,
                origin: 'addon',
                label: source.label,
                libraryName: source.libraryName,
                qualityLabel: source.qualityLabel,
              });
            }
            const preferred = preferredPlaybackSource(
              episode.sources.map((source) => ({
                ...source,
                libraryId: source.libraryName || source.origin,
                fileName: source.label,
                season,
                episode: episode.episode,
                title: source.label,
              })),
            );
            if (preferred) {
              episode.itemId = preferred.itemId;
            }
          } catch {
            /* addon offline */
          }
        }),
      );
    }
  }

  /**
   * Fase 1 — similares já confirmados (biblioteca/IPTV), sem probe de add-on.
   * Responde rápido; se ainda couber slot e houver candidatos remotos + add-ons,
   * marca `pendingSources` para o front chamar `/similar/sources`.
   */
  async similar(type: CatalogMediaType, id: number): Promise<SimilarQuickResult> {
    const cacheKey = this.similarCacheKey(type, id);
    const cached = this.similarQuickCache.get(cacheKey);
    if (cached && Date.now() - cached.at < SIMILAR_QUICK_CACHE_TTL_MS) {
      return cached.result;
    }
    const pending = this.similarQuickInflight.get(cacheKey);
    if (pending) {
      return pending;
    }

    const job = this.buildSimilarQuick(type, id, cacheKey).finally(() => {
      if (this.similarQuickInflight.get(cacheKey) === job) {
        this.similarQuickInflight.delete(cacheKey);
      }
    });
    this.similarQuickInflight.set(cacheKey, job);
    return job;
  }

  /**
   * Fase 2 — completa a prateleira com candidatos TMDB confirmados nos add-ons.
   * Só retorna títulos com stream HTTP confirmado (ou cache positivo válido).
   */
  async similarSources(type: CatalogMediaType, id: number) {
    const cacheKey = this.similarCacheKey(type, id);
    let remoteCandidates: CatalogItem[] = [];
    let ownedIds = new Set<number>();
    let alreadyCount = 0;

    const cached = this.similarQuickCache.get(cacheKey);
    if (cached && Date.now() - cached.at < SIMILAR_QUICK_CACHE_TTL_MS) {
      remoteCandidates = cached.remoteCandidates;
      ownedIds = new Set(cached.ownedIds);
      alreadyCount = cached.result.items.length;
    } else {
      const built = await this.collectSimilarCandidates(type, id);
      remoteCandidates = built.remoteCandidates;
      ownedIds = new Set(built.ownedPlayable.map((item) => item.tmdbId));
      alreadyCount = built.ownedPlayable.length;
    }

    const remaining = SIMILAR_SHELF_LIMIT - alreadyCount;
    if (remaining <= 0 || remoteCandidates.length === 0) {
      return emptySimilarList();
    }
    if (!(await this.availability.hasEnabledAddonsCached())) {
      return emptySimilarList();
    }

    const remotePlayable = await this.availability.filterPlayable(
      remoteCandidates.filter((item) => !ownedIds.has(item.tmdbId)),
      remaining,
      {
        concurrency: SIMILAR_PROBE_CONCURRENCY,
        maxMs: SIMILAR_PROBE_BUDGET_MS,
        perCheckMs: SIMILAR_PROBE_PER_CHECK_MS,
      },
    );

    return {
      page: 1,
      totalPages: 1,
      totalResults: remotePlayable.length,
      items: remotePlayable,
    };
  }

  private similarCacheKey(type: CatalogMediaType, id: number) {
    const profile = currentProfileId() || 'anon';
    return `${profile}:${type}:${id}`;
  }

  private async buildSimilarQuick(
    type: CatalogMediaType,
    id: number,
    cacheKey: string,
  ): Promise<SimilarQuickResult> {
    const built = await this.collectSimilarCandidates(type, id);
    const ownedPlayable = built.ownedPlayable;
    const localFallback = built.localFallback;
    const remoteCandidates = built.remoteCandidates;

    const items =
      ownedPlayable.length > 0
        ? ownedPlayable
        : localFallback.slice(0, SIMILAR_SHELF_LIMIT);

    const remaining = SIMILAR_SHELF_LIMIT - items.length;
    const pendingSources =
      remaining > 0 &&
      remoteCandidates.length > 0 &&
      (await this.availability.hasEnabledAddonsCached());

    const result: SimilarQuickResult = {
      page: 1,
      totalPages: 1,
      totalResults: items.length,
      items,
      pendingSources,
    };

    this.similarQuickCache.set(cacheKey, {
      at: Date.now(),
      result,
      remoteCandidates,
      ownedIds: ownedPlayable.map((item) => item.tmdbId),
    });
    return result;
  }

  private async collectSimilarCandidates(type: CatalogMediaType, id: number) {
    const [local, remoteItems] = await Promise.all([
      this.loadLocalCatalogCached(type),
      this.loadRemoteSimilar(type, id),
    ]);
    const localById = new Map(local.map((item) => [item.tmdbId, item]));
    const localFallback = await this.localSimilarCatalogItems(type, id, local);

    const seen = new Set<number>([id]);
    const ownedCandidates: CatalogItem[] = [];
    const remoteCandidates: CatalogItem[] = [];
    for (const item of remoteItems) {
      if (!(item.tmdbId > 0) || seen.has(item.tmdbId)) {
        continue;
      }
      seen.add(item.tmdbId);
      const owned = localById.get(item.tmdbId);
      if (owned) {
        ownedCandidates.push(owned);
      } else {
        remoteCandidates.push(item);
      }
    }
    for (const item of localFallback) {
      if (seen.has(item.tmdbId)) {
        continue;
      }
      seen.add(item.tmdbId);
      ownedCandidates.push(item);
    }

    await this.availability.markLocalPoolPlayable(ownedCandidates);
    const ownedPlayable = await this.availability.filterPlayable(
      ownedCandidates,
      SIMILAR_SHELF_LIMIT,
    );

    return { ownedPlayable, remoteCandidates, localFallback };
  }

  private async loadRemoteSimilar(type: CatalogMediaType, id: number) {
    if (!(id > 0)) {
      return [] as CatalogItem[];
    }
    try {
      const remote =
        type === 'movie'
          ? await this.catalog.getSimilarMovies(id, SIMILAR_CANDIDATE_LIMIT)
          : await this.catalog.getSimilarSeries(id, SIMILAR_CANDIDATE_LIMIT);
      return remote.items;
    } catch {
      return [];
    }
  }

  private async loadLocalCatalogCached(type: CatalogMediaType) {
    const key = String(type);
    const hit = this.localCatalogMemo.get(key);
    if (hit && Date.now() - hit.at < SIMILAR_LOCAL_CATALOG_TTL_MS) {
      return hit.items;
    }
    const pending = this.localCatalogInflight.get(key);
    if (pending) {
      return pending;
    }
    const job = this.libraries
      .catalogItems(type)
      .then((items) => {
        this.localCatalogMemo.set(key, { at: Date.now(), items });
        return items;
      })
      .finally(() => {
        if (this.localCatalogInflight.get(key) === job) {
          this.localCatalogInflight.delete(key);
        }
      });
    this.localCatalogInflight.set(key, job);
    return job;
  }

  private async localSimilarCatalogItems(
    type: CatalogMediaType,
    id: number,
    local: CatalogItem[],
  ) {
    const current = local.find((item) => item.tmdbId === id);

    let genreIds = (current?.genreIds ?? []).filter(
      (genreId) => Number.isInteger(genreId) && genreId > 0,
    );
    let collectionId = type === 'movie' ? current?.collectionId ?? null : null;

    if (id > 0 && (genreIds.length === 0 || (type === 'movie' && !collectionId))) {
      try {
        const record = await this.catalog.getTitleRecord(type, id);
        if (genreIds.length === 0) {
          genreIds = (record?.genreIds ?? []).filter(
            (genreId) => Number.isInteger(genreId) && genreId > 0,
          );
        }
        if (type === 'movie' && !collectionId) {
          collectionId = record?.collectionId ?? null;
        }
      } catch {
        // Mantém o que já veio da biblioteca local.
      }
    }

    const ids = localSimilarIds({
      currentId: id,
      currentGenreIds: genreIds,
      currentCollectionId: collectionId,
      local,
      limit: SIMILAR_SHELF_LIMIT,
    });
    const byId = new Map(local.map((item) => [item.tmdbId, item]));
    return ids.flatMap((itemId) => {
      const owned = byId.get(itemId);
      return owned ? [owned] : [];
    });
  }

  private async safeTitle(type: CatalogMediaType, id: number) {
    try {
      return await this.catalog.getTitleRecord(type, id);
    } catch {
      return null;
    }
  }
}

function groupSeasons(
  sources: Array<{
    itemId: string;
    season: number | null;
    episode: number | null;
    fileName: string;
    title: string;
  }>,
) {
  const map = new Map<
    number,
    Array<{
      itemId: string;
      episode: number | null;
      fileName: string;
      title: string;
    }>
  >();
  for (const source of sources) {
    // Re-parse leve no nome do arquivo quando a fonte IPTV veio sem S/E no banco.
    const inferred = inferSeasonEpisode(source);
    if (inferred.season == null && inferred.episode == null) {
      continue;
    }
    const season = inferred.season ?? 1;
    const list = map.get(season) ?? [];
    list.push({
      itemId: source.itemId,
      episode: inferred.episode,
      fileName: source.fileName,
      title: source.title,
    });
    map.set(season, list);
  }
  return [...map.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([season, episodes]) => ({ season, episodes }));
}

function inferSeasonEpisode(source: {
  season: number | null;
  episode: number | null;
  fileName: string;
  title: string;
}) {
  if (source.season != null || source.episode != null) {
    return { season: source.season, episode: source.episode };
  }
  return parseSeriesMarks(source.fileName, source.title);
}

function inferSourceOrigin(itemId: string): 'local' | 'iptv' | 'addon' {
  if (itemId.startsWith('addon:')) {
    return 'addon';
  }
  if (itemId.startsWith('iptv:')) {
    return 'iptv';
  }
  return 'local';
}

function emptySimilarList() {
  return {
    page: 1,
    totalPages: 1,
    totalResults: 0,
    items: [] as CatalogItem[],
  };
}
