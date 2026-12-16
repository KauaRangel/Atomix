import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { currentProfileId } from '../auth/request-context.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { CatalogItem, CatalogList } from '../catalog/catalog.types.js';
import { AppStateService } from './app-state.service.js';
import {
  CatalogArea,
  FilterCardConfig,
  MediaKind,
  ShelfConfig,
  appliedShelfCriteria,
  defaultShelfCriteria,
  resolveOptionalFilters,
} from './experience.types.js';
import { catalogLocalId } from '../library/library-id.js';
import { FacetLabelStore } from '../library/facet-label-store.js';
import { AwardIndexService } from '../library/award-index.service.js';
import { LibraryService } from '../library/library.service.js';
import { FavoritesService } from '../library/favorites.service.js';
import {
  continueResumeKey,
  parseContentProgressKey,
  pickContinueEntries,
} from '../library/playback-progress.js';
import { PlaybackProgressService } from '../library/playback-progress.service.js';
import { MediaService } from './media.service.js';
import {
  compareByLibraryAddition,
  compareShelfItems,
  itemMatchesShelf,
  shelfMediaTypes,
  shelfVisibleOnPage,
  tmdbDiscoverParams,
} from './browse-params.js';
import {
  deriveCollectionShelves,
  flatCollectionShelf,
} from './collection-auto-shelves.js';
import { syncLibraryShelves } from './library-shelf-sync.js';
import {
  discoverPagesForFill,
  mergeUniqueCatalogItems,
} from './playback-availability.js';
import { PlaybackAvailabilityService } from './playback-availability.service.js';
import { TraktService } from '../trakt/trakt.service.js';
import type { TraktListItem } from '../trakt/trakt.types.js';
import {
  mergeTraktItemWithTitleRecord,
  planTraktShelfFill,
  traktFillMayHaveMore,
} from './trakt-shelf-fill.js';
import { HeroService } from './hero.service.js';

@Injectable()
export class BrowseService {
  private readonly logger = new Logger(BrowseService.name);
  constructor(
    private readonly appState: AppStateService,
    private readonly catalog: CatalogService,
    private readonly media: MediaService,
    private readonly libraries: LibraryService,
    private readonly progress: PlaybackProgressService,
    private readonly favorites: FavoritesService,
    private readonly facetLabels: FacetLabelStore,
    private readonly awards: AwardIndexService,
    private readonly availability: PlaybackAvailabilityService,
    private readonly trakt: TraktService,
    private readonly hero: HeroService,
  ) {}

  async preview(area: CatalogArea, shelf: ShelfConfig) {
    const libraryOnly = Boolean(shelf.libraryId) || shelf.id?.startsWith('library:');
    const source =
      shelf.source === 'tmdb' || shelf.source === 'both' ? shelf.source : 'local';
    const sample: ShelfConfig = {
      ...shelf,
      source,
      libraryId: shelf.libraryId ?? null,
      criteria: defaultShelfCriteria({
        ...shelf.criteria,
        // Preview respeita o critério; pastas de biblioteca continuam só locais.
        localLibraryOnly: libraryOnly ? true : Boolean(shelf.criteria?.localLibraryOnly),
      }),
      optionalFilters: resolveOptionalFilters(shelf),
    };
    const { items } = await this.resolveShelf(area, sample, null);
    return { items };
  }

  async refreshShelf(
    shelfId: string,
    area: CatalogArea,
    options: { filterId?: string; genreId?: number; seed?: number } = {},
  ) {
    const state = await this.syncedState();
    const shelf = state.shelves.find((entry) => entry.id === shelfId);
    if (!shelf || !this.isVisibleOnArea(shelf, area)) {
      throw new NotFoundException({
        status: 'error',
        message: 'Prateleira não encontrada nesta área.',
      });
    }
    if (!this.isRefreshableShelf(shelf)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esta prateleira não permite renovar a seleção.',
      });
    }
    const filters = this.visibleFilters(state.filters, area);
    const activeFilter = filters.find((filter) => filter.id === options.filterId) ?? null;
    const extraGenreId =
      options.genreId && options.genreId > 0 ? options.genreId : null;
    const result = await this.resolveShelf(
      area,
      shelf,
      activeFilter,
      extraGenreId,
      options.seed ?? Date.now(),
    );
    const shelves = await this.withLocalAvailability(area, [
      {
        ...shelf,
        items: result.items,
        matchCount: result.matchCount,
        refreshable: result.refreshable,
      },
    ]);
    const refreshed =
      shelves.find((entry) => entry.id === shelfId) ??
      shelves.find((entry) => entry.id === shelf.id);
    return refreshed ?? {
      ...shelf,
      items: result.items,
      matchCount: result.matchCount,
      refreshable: result.refreshable,
    };
  }

  async getLibraryPage(libraryId: string, filterId?: string) {
    const library = await this.libraries.getPublic(libraryId);
    const targets = library.displayTargets ?? [library.displayTarget];
    if (library.enabled === false || !targets.includes('own')) {
      throw new NotFoundException({
        status: 'error',
        message: 'Esta biblioteca não tem uma página própria.',
      });
    }
    const kinds = library.kind === 'both' ? (['movie', 'series'] as const) : [library.kind];
    const lists = await Promise.all(
      kinds.map((kind) => this.libraries.catalogItems(kind, library.id)),
    );
    const state = await this.syncedState();
    const pageId = `library:${library.id}`;
    const filters = this.visibleFilters(state.filters, pageId);
    const activeFilter = filters.find((filter) => filter.id === filterId) ?? null;
    const baseItems = lists.flat();
    const filtered = activeFilter
      ? await this.applyCardToItems(baseItems, activeFilter, [...kinds])
      : baseItems;
    const items = await this.media.decorateMany(
      filtered.slice(0, 40),
      'local-then-tmdb',
    );
    const placed = await this.placedShelves(pageId, state.shelves, library.id);
    return {
      area: 'own' as const,
      libraryId,
      filters,
      activeFilterId: activeFilter?.id ?? null,
      filterNotice: this.filterNotice(activeFilter),
      shelves: [
        {
          id: `library:${library.id}`,
          name: library.name,
          items,
          cardLayout: 'vertical' as const,
        },
        ...placed,
      ],
    };
  }

  async getArea(area: CatalogArea, filterId?: string, genreId?: number) {
    const state = await this.syncedState();
    const filters = this.visibleFilters(state.filters, area);
    const activeFilter = filters.find((filter) => filter.id === filterId) ?? null;
    const extraGenreId = genreId && genreId > 0 ? genreId : null;
    const shelves = state.shelves
      .filter((shelf) => this.isVisibleOnArea(shelf, area))
      .sort(
        (left, right) => this.areaOrder(left, area) - this.areaOrder(right, area),
      );

    const resolved = await Promise.all(
      shelves.map(async (shelf) => {
        try {
          const result = await this.resolveShelf(area, shelf, activeFilter, extraGenreId);
          return {
            ...shelf,
            items: result.items,
            matchCount: result.matchCount,
            refreshable: result.refreshable,
            failed: false,
          };
        } catch (error) {
          this.logger.warn(
            error instanceof Error
              ? error.message
              : `Não foi possível montar a prateleira ${shelf.name}.`,
          );
          return {
            ...shelf,
            items: [] as CatalogItem[],
            matchCount: 0,
            refreshable: false,
            failed: true,
          };
        }
      }),
    );
    if (resolved.length > 0 && resolved.every((shelf) => shelf.failed)) {
      throw new ServiceUnavailableException({
        status: 'error',
        message: 'Não foi possível montar o catálogo agora.',
      });
    }

    const local = await this.withLocalAvailability(
      area,
      resolved.map(({ failed: _failed, ...shelf }) => shelf),
    );
    return {
      area,
      filters,
      activeFilterId: activeFilter?.id ?? null,
      filterNotice: this.filterNotice(activeFilter),
      shelves: local,
    };
  }

  private visibleFilters(filters: FilterCardConfig[], pageId: string) {
    return filters.filter((filter) => {
      if (filter.enabled === false) {
        return false;
      }
      const pages = filter.pageIds?.length ? filter.pageIds : filter.areas;
      return pages.includes(pageId);
    });
  }

  private filterNotice(filter: FilterCardConfig | null) {
    if ((filter?.characterIds?.length ?? 0) > 0) {
      return 'Não há identificação de personagem disponível para filtrar a biblioteca.';
    }
    return null;
  }

  private withCardCriteria(shelf: ShelfConfig, filter: FilterCardConfig | null): ShelfConfig {
    const providers = filter?.watchProviderIds ?? [];
    const companies = filter?.companyIds ?? [];
    if (providers.length === 0 && companies.length === 0) {
      return shelf;
    }
    return {
      ...shelf,
      criteria: defaultShelfCriteria({
        ...shelf.criteria,
        watchProviderIds: this.combineIds(shelf.criteria.watchProviderIds, providers),
        companyIds: this.combineIds(shelf.criteria.companyIds, companies),
        watchRegion: shelf.criteria.watchRegion || 'BR',
      }),
    };
  }

  private cardCriteriaMiss(shelf: ShelfConfig, filter: FilterCardConfig | null) {
    const askedProviders = (filter?.watchProviderIds?.length ?? 0) > 0;
    const askedCompanies = (filter?.companyIds?.length ?? 0) > 0;
    return (
      (askedProviders && shelf.criteria.watchProviderIds.length === 0) ||
      (askedCompanies && shelf.criteria.companyIds.length === 0)
    );
  }

  private combineIds(current: number[], extra: number[]) {
    if (extra.length === 0) {
      return current;
    }
    if (current.length === 0) {
      return extra;
    }
    return current.filter((id) => extra.includes(id));
  }

  private async applyCardToItems(
    items: CatalogItem[],
    filter: FilterCardConfig,
    types: MediaKind[],
  ) {
    if ((filter.characterIds?.length ?? 0) > 0) {
      return [];
    }
    const probe = this.withCardCriteria(
      {
        id: 'library-card',
        name: 'Biblioteca',
        areas: ['home'],
        mediaTypes: types,
        cardLayout: 'vertical',
        sort: 'popularity',
        limit: 40,
        matchAll: false,
        criteria: defaultShelfCriteria({ localLibraryOnly: true }),
        source: 'local',
        imageSource: 'local-then-tmdb',
        libraryId: null,
        ownPage: false,
        hidden: false,
        position: 0,
        disabledAreas: [],
        areaPositions: {},
        optionalFilters: resolveOptionalFilters({}),
      },
      filter,
    );
    if (this.cardCriteriaMiss(probe, filter)) {
      return [];
    }
    if (!this.needsRemoteMembership(probe)) {
      return items;
    }
    const remote = await Promise.all(
      types.map((type) => this.fetchList('home', type, probe, filter, null)),
    );
    const remoteIds = new Set(this.unique(remote.flat()).map((item) => item.tmdbId));
    return items.filter((item) => remoteIds.has(item.tmdbId));
  }

  private async placedShelves(pageId: string, shelves: ShelfConfig[], skipLibraryId?: string) {
    const selected = shelves.filter(
      (shelf) => shelf.libraryId !== skipLibraryId && shelfVisibleOnPage(shelf, pageId),
    );
    return Promise.all(
      selected.map(async (shelf) => {
        if (shelf.mode === 'collection') {
          return {
            ...shelf,
            items: [] as CatalogItem[],
            matchCount: 0,
            refreshable: false,
          };
        }
        const result = await this.resolveShelf('home', shelf, null);
        return {
          ...shelf,
          items: result.items,
          matchCount: result.matchCount,
          refreshable: result.refreshable,
        };
      }),
    );
  }

  private async continueWatching(limit: number): Promise<CatalogItem[]> {
    const profileId = currentProfileId();
    if (!profileId) {
      return [];
    }
    const entries = await this.progress.listOpen(profileId);
    const located: Array<{
      entry: (typeof entries)[number];
      key: string;
      updatedAt: string;
      catalog: CatalogItem;
    }> = [];
    for (const entry of entries) {
      const content = parseContentProgressKey(entry.itemId);
      if (content) {
        const catalog = await this.catalogItemForContentProgress(content, entry);
        if (!catalog?.playItemId) {
          continue;
        }
        located.push({
          entry,
          catalog,
          key:
            content.type === 'series'
              ? `series:${content.tmdbId}`
              : `movie:${content.tmdbId}`,
          updatedAt: entry.updatedAt,
        });
        continue;
      }
      const found = await this.libraries.findItem(entry.itemId);
      if (!found) {
        continue;
      }
      const { item, kind } = found;
      const episode = item.season != null;
      const iptvLogo =
        'iptvLogoUrl' in found && typeof found.iptvLogoUrl === 'string'
          ? found.iptvLogoUrl
          : null;
      located.push({
        entry,
        key: continueResumeKey(found.item),
        updatedAt: entry.updatedAt,
        catalog: {
          tmdbId: item.tmdbId ?? catalogLocalId(item.id),
          type: kind,
          title: episode
            ? `${item.title} · T${item.season} E${item.episode ?? '?'}`
            : item.title,
          overview: item.overview,
          releaseDate: item.year ? `${item.year}-01-01` : null,
          year: item.year ? String(item.year) : null,
          rating: null,
          voteCount: null,
          popularity: null,
          posterPath: item.posterPath,
          backdropPath: item.backdropPath,
          posterUrl: iptvLogo,
          backdropUrl: null,
          landscapeUrl: null,
          originalLanguage: null,
          genreIds: [],
          availableLocally: !item.id.startsWith('iptv:'),
          origin: item.id.startsWith('iptv:') ? 'iptv' : 'local',
          localOnly: !item.identified,
          playItemId: item.id,
          resumeSeconds: entry.positionSeconds,
          progress:
            entry.durationSeconds > 0
              ? Math.min(0.89, entry.positionSeconds / entry.durationSeconds)
              : entry.positionSeconds > 10
                ? 0.15
                : null,
        },
      });
    }
    const chosen = pickContinueEntries(located);
    const items: CatalogItem[] = [];
    for (const row of chosen) {
      items.push(row.catalog);
      if (items.length >= limit) {
        break;
      }
    }
    return items;
  }

  private async catalogItemForContentProgress(
    content: {
      type: 'movie' | 'series';
      tmdbId: number;
      season: number | null;
      episode: number | null;
    },
    entry: { positionSeconds: number; durationSeconds: number },
  ): Promise<CatalogItem | null> {
    const sources = await this.libraries.playableSources(content.type, content.tmdbId, {
      season: content.season,
      episode: content.episode,
      addonStopAfterFirst: true,
    });
    const playItemId = sources[0]?.itemId ?? null;
    if (!playItemId) {
      return null;
    }
    const remote = await this.catalog
      .getTitleRecord(content.type, content.tmdbId)
      .catch(() => null);
    const title =
      content.type === 'series' && content.season != null && content.episode != null
        ? `${remote?.title ?? `Título ${content.tmdbId}`} · T${content.season} E${content.episode}`
        : remote?.title ?? `Título ${content.tmdbId}`;
    return {
      tmdbId: content.tmdbId,
      type: content.type,
      title,
      overview: remote?.overview ?? '',
      releaseDate: remote?.releaseDate ?? null,
      year: remote?.year ?? null,
      rating: remote?.rating ?? null,
      voteCount: remote?.voteCount ?? null,
      popularity: remote?.popularity ?? null,
      posterPath: remote?.posterPath ?? null,
      backdropPath: remote?.backdropPath ?? null,
      posterUrl: remote?.posterUrl ?? null,
      backdropUrl: remote?.backdropUrl ?? null,
      landscapeUrl: remote?.landscapeUrl ?? null,
      originalLanguage: remote?.originalLanguage ?? null,
      genreIds: remote?.genreIds ?? [],
      availableLocally: sources.some((source) => source.origin === 'local'),
      origin: sources[0]?.origin ?? 'addon',
      localOnly: false,
      playItemId,
      resumeSeconds: entry.positionSeconds,
      progress:
        entry.durationSeconds > 0
          ? Math.min(0.89, entry.positionSeconds / entry.durationSeconds)
          : entry.positionSeconds > 10
            ? 0.15
            : null,
    };
  }

  private async favoriteItems(
    limit: number,
    mediaTypes: MediaKind[] = ['movie', 'series'],
  ): Promise<CatalogItem[]> {
    const profileId = currentProfileId();
    if (!profileId) {
      return [];
    }
    const types = (mediaTypes.includes('movie') && mediaTypes.includes('series')
      ? (['movie', 'series'] as const)
      : mediaTypes.length === 1
        ? mediaTypes
        : (['movie', 'series'] as const)
    ).filter((type): type is MediaKind => type === 'movie' || type === 'series');
    const allowed = new Set(types);
    const saved = (await this.favorites.list(profileId)).filter((item) => allowed.has(item.type));
    const libraryItems = (
      await Promise.all(types.map((type) => this.libraries.catalogItems(type)))
    ).flat();
    const items: CatalogItem[] = [];
    for (const favorite of saved) {
      const match = libraryItems.find(
        (item) => item.type === favorite.type && item.tmdbId === favorite.tmdbId && !item.localOnly,
      );
      if (match) {
        items.push(match);
      }
      if (items.length >= limit) {
        break;
      }
    }
    return items;
  }

  async collectionCard(
    shelfId: string,
    cardId: string,
    phase: 'fast' | 'full' = 'full',
  ) {
    const state = await this.appState.getState();
    const shelf = state.shelves.find((item) => item.id === shelfId && item.mode === 'collection');
    const card = shelf?.cards?.find((item) => item.id === cardId);
    if (!shelf || !card) {
      throw new NotFoundException({ status: 'error', message: 'Coleção não encontrada.' });
    }
    const types: MediaKind[] =
      card.mediaTypes.length > 0 ? [...card.mediaTypes] : ['movie', 'series'];
    const criteria = defaultShelfCriteria({
      ...(card.criteria ?? {}),
      genreIds: card.criteria?.genreIds ?? card.genreIds,
      companyIds: card.criteria?.companyIds ?? card.companyIds,
      watchProviderIds: card.criteria?.watchProviderIds ?? card.watchProviderIds,
    });
    const source =
      shelf.source === 'tmdb' || shelf.source === 'both' ? shelf.source : 'local';
    // Mesma regra da prévia/home: biblioteca + IPTV primeiro quando "both";
    // com TMDB + add-ons, o Discover completa com títulos tocáveis via add-on.
    // (Não refiltrar só por índice local — isso apagava Toy Story etc. só no ADD1.)
    const resolveSource =
      source === 'local' ? 'local' : source === 'both' ? 'both' : ('both' as const);
    const autoShelves = card.autoShelves !== false;
    const isFast = phase === 'fast';
    // Pool enxuto: auto-shelves reutilizam o mesmo universo; 120 + probe de add-on
    // deixava Pixar/Disney lentos ou sem carregar.
    const rowLimit = Math.min(36, Math.max(1, shelf.limit || 24));
    const poolLimit = autoShelves
      ? Math.min(40, Math.max(rowLimit * 2, 24))
      : rowLimit;
    // Resolve como prateleira de catálogo — igual à prévia do wizard.
    const working: ShelfConfig = {
      ...shelf,
      mode: 'catalog',
      source: resolveSource,
      mediaTypes: [...types],
      matchAll: card.matchAll === true,
      limit: poolLimit,
      criteria,
      optionalFilters: resolveOptionalFilters({
        criteria,
        optionalFilters: card.optionalFilters,
      }),
    };
    const area: CatalogArea =
      types.includes('movie') && types.includes('series')
        ? 'home'
        : types.includes('series')
          ? 'series'
          : 'movies';
    let pool: CatalogItem[] = [];
    if (isFast) {
      // 1) Local/cache — resposta imediata quando já conhecemos fontes.
      const cached = await this.resolveShelf(area, working, null, null, null, {
        discoverMaxPages: 2,
        discoverProbeBudgetMs: 1_500,
        playableMode: 'cached',
      });
      pool = cached.items;
      // 2) Se ainda vazio (1ª visita / cache frio), probe curto de add-on.
      if (pool.length === 0 && resolveSource !== 'local') {
        const probed = await this.resolveShelf(area, working, null, null, null, {
          discoverMaxPages: 2,
          discoverProbeBudgetMs: 2_500,
          playableMode: 'full',
        });
        pool = probed.items;
      }
    } else {
      const resolved = await this.resolveShelf(area, working, null, null, null, {
        discoverMaxPages: 3,
        discoverProbeBudgetMs: 6_000,
        playableMode: 'full',
      });
      pool = resolved.items;
    }
    const shelves = autoShelves
      ? deriveCollectionShelves(pool, { limit: rowLimit, title: card.name })
      : flatCollectionShelf(pool, { limit: rowLimit, title: card.name });
    const items = shelves[0]?.items ?? [];
    const hero = isFast
      ? null
      : await this.hero.playlistFromCandidates(pool.slice(0, 8));
    const emptyNotice =
      source === 'local'
        ? 'Nenhum título da biblioteca corresponde a esta coleção.'
        : 'Nenhum título reproduzível corresponde a esta coleção.';
    return {
      title: card.name,
      format: card.format,
      autoShelves,
      shelves,
      items,
      hero,
      pendingEnrichment: isFast,
      notice: pool.length === 0 && !isFast ? emptyNotice : null,
    };
  }

  async getKidsShelves() {
    const state = await this.syncedState();
    return { shelves: await this.placedShelves('kids', state.shelves) };
  }

  async getSection(sectionId: string) {
    const pageId = `section:${sectionId}`;
    const state = await this.syncedState();
    const shelves = state.shelves.filter((shelf) => shelfVisibleOnPage(shelf, pageId));
    const resolved = await Promise.all(
      shelves.map(async (shelf) => {
        const result = await this.resolveShelf('home', shelf, null);
        return {
          ...shelf,
          items: result.items,
          matchCount: result.matchCount,
          refreshable: result.refreshable,
        };
      }),
    );
    return { sectionId, shelves: resolved };
  }

  private isVisibleOnArea(shelf: ShelfConfig, area: CatalogArea) {
    return shelfVisibleOnPage(shelf, area);
  }

  private areaOrder(shelf: ShelfConfig, area: CatalogArea) {
    const ordered = shelf.areaPositions[area];
    return Number.isFinite(ordered) ? Number(ordered) : shelf.position;
  }

  private async syncedState() {
    const [state, libraries] = await Promise.all([
      this.appState.getState(),
      this.libraries.listPublic(),
    ]);
    const shelves = syncLibraryShelves(state.shelves, libraries);
    if (JSON.stringify(shelves) !== JSON.stringify(state.shelves)) {
      return this.appState.patchState({ shelves });
    }
    return { ...state, shelves };
  }

  private async resolveShelf(
    area: CatalogArea,
    shelf: ShelfConfig,
    filter: FilterCardConfig | null,
    extraGenreId: number | null = null,
    seed: number | null = null,
    discoverOptions?: {
      discoverMaxPages?: number;
      discoverProbeBudgetMs?: number;
      playableMode?: 'full' | 'local' | 'cached';
    },
  ): Promise<{ items: CatalogItem[]; matchCount: number; refreshable: boolean }> {
    if ((filter?.characterIds?.length ?? 0) > 0) {
      return { items: [], matchCount: 0, refreshable: false };
    }
    if (shelf.mode === 'continue') {
      const continued = await this.continueWatching(shelf.limit);
      return {
        items: await this.media.decorateMany(
          continued,
          shelf.imageSource ?? 'local-then-tmdb',
        ),
        matchCount: continued.length,
        refreshable: false,
      };
    }
    if (shelf.mode === 'favorites') {
      const favorites = await this.favoriteItems(shelf.limit, shelf.mediaTypes);
      return {
        items: await this.media.decorateMany(
          favorites,
          shelf.imageSource ?? 'local-then-tmdb',
        ),
        matchCount: favorites.length,
        refreshable: false,
      };
    }
    if (shelf.mode === 'collection') {
      return { items: [], matchCount: 0, refreshable: false };
    }
    if (shelf.externalSource?.provider === 'trakt') {
      return this.resolveTraktShelf(area, shelf, seed);
    }
    let working: ShelfConfig = {
      ...shelf,
      criteria: appliedShelfCriteria(shelf),
      optionalFilters: resolveOptionalFilters(shelf),
    };
    working = this.withCardCriteria(working, filter);
    if (this.cardCriteriaMiss(working, filter)) {
      return { items: [], matchCount: 0, refreshable: false };
    }
    const types = shelfMediaTypes(area, working.mediaTypes);
    // Premiações só existem no índice local; Discover do TMDB não tem esse dado.
    const awardFilterActive = (working.criteria.awardIds?.length ?? 0) > 0;
    const useCatalogDiscovery =
      (working.source === 'tmdb' || working.source === 'both') &&
      !working.criteria.localLibraryOnly &&
      !working.libraryId &&
      !awardFilterActive;

    let items: CatalogItem[] = [];
    const local = await Promise.all(
      types.map((type) =>
        this.libraries.catalogItems(type, working.libraryId),
      ),
    );
    let localItems = local.flat();
    if (working.criteria.localLibraryOnly) {
      localItems = localItems.filter((item) => item.origin !== 'iptv');
    }

    if (this.needsCatalogMetadata(working)) {
      if (useCatalogDiscovery) {
        // Com Discover ativo, não varre a biblioteca inteira no TMDB.
        // Só reaproveita itens que já têm fatos; o Discover preenche o resto.
        localItems = localItems.filter((item) =>
          this.itemHasRequiredRemoteFacts(item, working),
        );
      } else {
        localItems = await this.enrichLocalMetadata(localItems);
      }
    }

    if (
      !useCatalogDiscovery &&
      this.needsRemoteMembership(working) &&
      this.remoteFactsMissing(localItems, working)
    ) {
      const identified = new Set(
        localItems
          .filter((item) => !item.localOnly && item.tmdbId > 0)
          .map((item) => item.tmdbId),
      );
      if (identified.size === 0) {
        localItems = [];
      } else {
        const remote = await Promise.all(
          types.map((type) =>
            this.fetchList(area, type, working, filter, extraGenreId),
          ),
        );
        const remoteIds = new Set(this.unique(remote.flat()).map((item) => item.tmdbId));
        localItems = localItems.filter((item) => remoteIds.has(item.tmdbId));
      }
    }

    localItems = this.unique(localItems);
    localItems = this.applyLocalFilters(localItems, working, filter, extraGenreId);
    await this.availability.markLocalPoolPlayable(localItems);

    if (useCatalogDiscovery) {
      items = await this.resolveDiscoverPlayableShelf(
        area,
        working,
        filter,
        extraGenreId,
        seed,
        localItems,
        types,
        discoverOptions,
      );
    } else {
      items = localItems;
      if (working.mode === 'recent') {
        items = [...items].sort(compareByLibraryAddition);
      } else if (working.sort === 'random') {
        items = this.shuffleWithSeed(items, seed ?? Date.now());
      } else {
        items = [...items].sort((left, right) =>
          compareShelfItems(left, right, working.sort),
        );
      }
    }

    const matchCount = items.length;
    const refreshable =
      this.isRefreshableShelf(working) &&
      (useCatalogDiscovery ? matchCount >= working.limit : matchCount > working.limit);
    const windowed = useCatalogDiscovery
      ? items.slice(0, working.limit)
      : this.windowShelfItems(
          items,
          working.limit,
          seed,
          working.sort === 'random' || working.mode === 'recent'
            ? 'head'
            : 'page',
        );

    return {
      items: await this.media.decorateMany(
        windowed,
        working.imageSource ?? 'local-then-tmdb',
      ),
      matchCount,
      refreshable,
    };
  }

  /**
   * Prateleira com lista Trakt: candidatos = ordem da lista;
   * disponibilidade = interseção com `source` (local / playable local+IPTV+add-on).
   * Só analisa o necessário para preencher `shelf.limit` cards (early-stop).
   */
  private async resolveTraktShelf(
    area: CatalogArea,
    shelf: ShelfConfig,
    seed: number | null,
  ): Promise<{ items: CatalogItem[]; matchCount: number; refreshable: boolean }> {
    const external = shelf.externalSource;
    if (!external || external.provider !== 'trakt') {
      return { items: [], matchCount: 0, refreshable: false };
    }

    const snapshot = await this.trakt.getSnapshotForShelf(external);
    if (!snapshot?.items?.length) {
      return { items: [], matchCount: 0, refreshable: false };
    }

    const types = shelfMediaTypes(area, shelf.mediaTypes);
    const typeSet = new Set(types);
    const wanted = snapshot.items.filter(
      (item) => typeSet.has(item.type) && item.tmdbId > 0,
    );

    const localPools = await Promise.all(
      types.map((type) => this.libraries.catalogItems(type, shelf.libraryId ?? null)),
    );
    let localItems = localPools.flat();
    if (shelf.criteria?.localLibraryOnly) {
      localItems = localItems.filter((item) => item.origin !== 'iptv');
    }
    const localByKey = new Map<string, CatalogItem>();
    for (const item of localItems) {
      if (item.tmdbId <= 0) {
        continue;
      }
      const key = `${item.type}:${item.tmdbId}`;
      if (!localByKey.has(key)) {
        localByKey.set(key, item);
      }
    }

    const usePlayable =
      (shelf.source === 'tmdb' || shelf.source === 'both') &&
      !shelf.criteria?.localLibraryOnly &&
      !shelf.libraryId;

    const plan = planTraktShelfFill(
      wanted,
      localByKey,
      catalogItemFromTraktEntry,
      { limit: shelf.limit, usePlayable },
    );

    // Aquece cache de disponibilidade para hits locais (evita probe de add-on).
    await this.availability.markLocalPoolPlayable(
      plan.candidates.filter((item) => localByKey.has(`${item.type}:${item.tmdbId}`)),
    );

    let available: CatalogItem[];
    if (usePlayable) {
      // fillLimit = cards da prateleira — NÃO o tamanho da lista (ex.: 940).
      // Local/IPTV e, se preciso, probe leve de add-on (só quem realmente tem stream).
      available = await this.availability.filterPlayable(
        plan.candidates,
        plan.fillLimit,
      );
    } else {
      available = plan.candidates;
    }

    let items = available;
    if (shelf.sort === 'random') {
      items = this.shuffleWithSeed(items, seed ?? Date.now());
    } else if (shelf.sort !== 'trakt') {
      items = [...items].sort((left, right) =>
        compareShelfItems(left, right, shelf.sort),
      );
    }

    const mayHaveMore = traktFillMayHaveMore(
      available.length,
      plan.fillLimit,
      plan.candidates.length,
      plan.moreBehindCandidates,
    );
    const windowed = items.slice(0, shelf.limit);
    // Stubs Trakt não trazem posterPath — busca metadados/TMDB só dos cards exibidos.
    const withArt = await this.enrichTraktDisplayItems(windowed);
    this.logger.debug(
      `Trakt shelf ${shelf.id}: lista=${wanted.length} candidatos=${plan.candidates.length} ` +
        `fillLimit=${plan.fillLimit} disponíveis=${available.length} exibidos=${withArt.length}`,
    );

    return {
      items: await this.media.decorateMany(
        withArt,
        shelf.imageSource ?? 'local-then-tmdb',
      ),
      matchCount: mayHaveMore
        ? Math.max(available.length, shelf.limit + 1)
        : available.length,
      refreshable: mayHaveMore,
    };
  }

  /**
   * Completa pôster/backdrop via CatalogService (cache TMDB existente).
   * Só nos itens que vão para a prévia/prateleira — não na lista inteira.
   */
  private async enrichTraktDisplayItems(items: CatalogItem[]): Promise<CatalogItem[]> {
    if (items.length === 0) {
      return items;
    }
    const concurrency = Math.min(4, items.length);
    const out = [...items];
    let cursor = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        const item = items[index]!;
        if (item.tmdbId <= 0) {
          continue;
        }
        if (item.posterPath || item.posterUrl) {
          continue;
        }
        try {
          const record = await this.catalog.getTitleRecord(item.type, item.tmdbId);
          if (!record) {
            continue;
          }
          out[index] = mergeTraktItemWithTitleRecord(item, record);
        } catch {
          /* mantém stub; card sem arte é preferível a falhar a prateleira */
        }
      }
    });
    await Promise.all(workers);
    return out;
  }

  /**
   * Catálogo TMDB como descoberta + filtro obrigatório de reprodução.
   * `limit` = quantidade final de títulos playable (sem cards vazios).
   * Etapas: Discover → filtros locais → PlaybackAvailability (local/IPTV/add-on).
   */
  private async resolveDiscoverPlayableShelf(
    area: CatalogArea,
    working: ShelfConfig,
    filter: FilterCardConfig | null,
    extraGenreId: number | null,
    seed: number | null,
    localItems: CatalogItem[],
    types: MediaKind[],
    discoverOptions?: {
      discoverMaxPages?: number;
      discoverProbeBudgetMs?: number;
      playableMode?: 'full' | 'local' | 'cached';
    },
  ) {
    const limit = Math.max(1, working.limit);
    const selected: CatalogItem[] = [];
    const seen = new Set<string>();
    const startedAt = Date.now();
    const probeBudgetMs = discoverOptions?.discoverProbeBudgetMs ?? null;
    const playableMode = discoverOptions?.playableMode ?? 'full';

    if (working.source === 'both') {
      for (const item of localItems) {
        const key = `${item.type}:${item.tmdbId}`;
        if (seen.has(key) || item.tmdbId <= 0) {
          continue;
        }
        seen.add(key);
        selected.push(item);
        if (selected.length >= limit) {
          break;
        }
      }
    }

    let page = 1;
    // Local/IPTV primeiro; o que faltar passa por probe leve de add-on
    // (hasHttpStreams). Sem pad cego — título sem fonte não entra na prateleira.
    const maxPage = Math.min(
      12,
      Math.max(1, discoverOptions?.discoverMaxPages ?? 12),
    );
    let exhausted = false;
    while (selected.length < limit && !exhausted && page <= maxPage) {
      if (probeBudgetMs != null && Date.now() - startedAt >= probeBudgetMs) {
        break;
      }
      const pagesNeeded = Math.min(
        discoverPagesForFill(limit, selected.length),
        Math.max(1, maxPage - page + 1),
      );
      if (pagesNeeded <= 0) {
        break;
      }
      const batch: CatalogItem[] = [];
      let reachedEnd = true;
      for (const type of types) {
        for (let offset = 0; offset < pagesNeeded; offset += 1) {
          const current = page + offset;
          const pageResult = await this.fetchDiscoverPage(
            area,
            type,
            working,
            filter,
            extraGenreId,
            current,
          );
          batch.push(...pageResult.items);
          if (current < pageResult.totalPages) {
            reachedEnd = false;
          }
        }
      }
      page += pagesNeeded;
      exhausted = reachedEnd || batch.length === 0;

      const fresh = mergeUniqueCatalogItems(batch).filter((item) => {
        const key = `${item.type}:${item.tmdbId}`;
        return item.tmdbId > 0 && !seen.has(key);
      });
      // Discover já aplicou with_watch_providers; mapItem não traz
      // watchProvidersKnown — refiltrar por plataforma zera a lista.
      const matched = this.applyLocalFilters(
        fresh,
        this.withoutDiscoverProviderRecheck(working),
        filter,
        extraGenreId,
      );
      const remainingBudget =
        probeBudgetMs == null
          ? undefined
          : Math.max(500, probeBudgetMs - (Date.now() - startedAt));
      const playable = await this.availability.filterPlayable(
        matched,
        limit - selected.length,
        {
          concurrency: playableMode === 'local' ? 12 : 6,
          maxMs: remainingBudget,
          mode: playableMode,
        },
      );
      for (const item of playable) {
        const key = `${item.type}:${item.tmdbId}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        selected.push(item);
        if (selected.length >= limit) {
          break;
        }
      }
      // Candidatos sem fonte (local/IPTV/add-on) ficam de fora — sem pad cego.
      for (const item of matched) {
        seen.add(`${item.type}:${item.tmdbId}`);
      }
    }

    let ordered = selected;
    if (working.sort === 'random') {
      ordered = this.shuffleWithSeed(ordered, seed ?? Date.now());
    } else {
      ordered = [...ordered].sort((left, right) =>
        compareShelfItems(left, right, working.sort),
      );
    }
    return ordered.slice(0, limit);
  }

  private async fetchDiscoverPage(
    area: CatalogArea,
    type: MediaKind,
    shelf: ShelfConfig,
    filter: FilterCardConfig | null,
    extraGenreId: number | null,
    page: number,
  ): Promise<{ items: CatalogItem[]; totalPages: number }> {
    if (area === 'animes' || this.isAnimeShelf(shelf)) {
      const list = await this.catalog.getPopularAnimes(page);
      return { items: list.items, totalPages: list.totalPages };
    }
    const genreIds = this.genreIds(shelf, filter, type, extraGenreId);
    if (shelf.criteria.collectionId && type === 'movie') {
      const items =
        page <= 1 ? await this.catalog.getCollectionMovies(shelf.criteria.collectionId) : [];
      return { items, totalPages: 1 };
    }
    if ((shelf.criteria.personIds ?? []).length > 0) {
      const items =
        page <= 1
          ? await this.catalog.getPersonTitles(
              shelf.criteria.personIds[0],
              type,
              shelf.criteria.personDepartment,
            )
          : [];
      return { items, totalPages: 1 };
    }
    const params = {
      ...tmdbDiscoverParams(type, shelf, genreIds),
      page: String(Math.max(1, page)),
    };
    if (
      shelf.id.includes('now-playing') &&
      type === 'movie' &&
      genreIds.length === 0 &&
      !shelf.criteria.yearFrom &&
      page <= 1
    ) {
      const list = await this.catalog.getNowPlayingMovies(1);
      return { items: list.items, totalPages: list.totalPages };
    }
    const list: CatalogList =
      type === 'movie'
        ? await this.catalog.discoverMovies(params)
        : await this.catalog.discoverSeries(params);
    return { items: list.items, totalPages: Math.max(1, list.totalPages) };
  }

  private isRefreshableShelf(shelf: ShelfConfig) {
    const mode = shelf.mode ?? 'catalog';
    if (mode !== 'catalog') {
      return false;
    }
    return !String(shelf.cardLayout ?? '').startsWith('top10');
  }

  private windowShelfItems(
    items: CatalogItem[],
    limit: number,
    seed: number | null,
    strategy: 'head' | 'page',
  ) {
    if (items.length <= limit) {
      return items;
    }
    if (strategy === 'head' || seed == null) {
      return items.slice(0, limit);
    }
    const pages = Math.max(1, Math.ceil(items.length / limit));
    const page = Math.abs(Math.trunc(seed)) % pages;
    const start = page * limit;
    return items.slice(start, start + limit);
  }

  private async fetchList(
    area: CatalogArea,
    type: MediaKind,
    shelf: ShelfConfig,
    filter: FilterCardConfig | null,
    extraGenreId: number | null,
  ): Promise<CatalogItem[]> {
    if (area === 'animes' || this.isAnimeShelf(shelf)) {
      return (await this.catalog.getPopularAnimes(1)).items;
    }

    const genreIds = this.genreIds(shelf, filter, type, extraGenreId);
    if (shelf.criteria.collectionId && type === 'movie') {
      return this.catalog.getCollectionMovies(shelf.criteria.collectionId);
    }
    if ((shelf.criteria.personIds ?? []).length > 0) {
      return this.catalog.getPersonTitles(
        shelf.criteria.personIds[0],
        type,
        shelf.criteria.personDepartment,
      );
    }

    const params = tmdbDiscoverParams(type, shelf, genreIds);

    if (
      shelf.id.includes('now-playing') &&
      type === 'movie' &&
      genreIds.length === 0 &&
      !shelf.criteria.yearFrom
    ) {
      return (await this.catalog.getNowPlayingMovies(1)).items;
    }

    const pageCount =
      shelf.source === 'local' || shelf.criteria.localLibraryOnly ? 5 : 1;
    const collected: CatalogItem[] = [];
    for (let page = 1; page <= pageCount; page += 1) {
      const pageParams = { ...params, page: String(page) };
      const list: CatalogList =
        type === 'movie'
          ? await this.catalog.discoverMovies(pageParams)
          : await this.catalog.discoverSeries(pageParams);
      collected.push(...list.items);
      if (page >= list.totalPages) {
        break;
      }
    }
    return collected;
  }

  private needsCatalogMetadata(shelf: ShelfConfig) {
    const criteria = shelf.criteria;
    return (
      criteria.genreIds.length > 0 ||
      (criteria.excludeGenreIds?.length ?? 0) > 0 ||
      criteria.companyIds.length > 0 ||
      (criteria.excludeCompanyIds?.length ?? 0) > 0 ||
      criteria.watchProviderIds.length > 0 ||
      (criteria.excludeWatchProviderIds?.length ?? 0) > 0 ||
      criteria.personIds.length > 0 ||
      (criteria.excludePersonIds?.length ?? 0) > 0 ||
      criteria.collectionId != null ||
      criteria.minRating != null ||
      criteria.maxRating != null ||
      criteria.minVotes != null ||
      criteria.maxVotes != null ||
      (criteria.certifications?.length ?? 0) > 0 ||
      (criteria.excludeCertifications?.length ?? 0) > 0 ||
      Boolean(criteria.certification)
    );
  }

  private applyLocalFilters(
    items: CatalogItem[],
    shelf: ShelfConfig,
    filter: FilterCardConfig | null,
    extraGenreId: number | null = null,
  ) {
    return this.awards.apply(items).filter((item) =>
      itemMatchesShelf(item, shelf, filter, extraGenreId),
    );
  }

  /**
   * Resultados do TMDB Discover já vieram filtrados por plataforma.
   * Os cards de lista não carregam watchProvidersKnown — manter o critério
   * aqui descarta Netflix/Globoplay etc. indevidamente.
   * Premiações também: apply() marca awardsKnown=false em itens sem
   * libraryItemId, o que esvaziaria a lista depois do Discover.
   */
  private withoutDiscoverProviderRecheck(shelf: ShelfConfig): ShelfConfig {
    const clearProviders = (shelf.criteria.watchProviderIds?.length ?? 0) > 0;
    const clearAwards = (shelf.criteria.awardIds?.length ?? 0) > 0;
    if (!clearProviders && !clearAwards) {
      return shelf;
    }
    return {
      ...shelf,
      criteria: {
        ...shelf.criteria,
        watchProviderIds: clearProviders ? [] : shelf.criteria.watchProviderIds,
        awardIds: clearAwards ? [] : shelf.criteria.awardIds,
      },
    };
  }

  private needsRemoteMembership(shelf: ShelfConfig) {
    const criteria = shelf.criteria;
    return (
      criteria.watchProviderIds.length > 0 ||
      (criteria.excludeWatchProviderIds?.length ?? 0) > 0 ||
      criteria.companyIds.length > 0 ||
      (criteria.excludeCompanyIds?.length ?? 0) > 0 ||
      criteria.personIds.length > 0 ||
      (criteria.excludePersonIds?.length ?? 0) > 0 ||
      criteria.collectionId != null ||
      (criteria.certifications?.length ?? 0) > 0 ||
      (criteria.excludeCertifications?.length ?? 0) > 0 ||
      Boolean(criteria.certification)
    );
  }

  /** Item local já tem os fatos necessários para aplicar os critérios remotos. */
  private itemHasRequiredRemoteFacts(item: CatalogItem, shelf: ShelfConfig) {
    const criteria = shelf.criteria;
    if (
      (criteria.companyIds.length > 0 || (criteria.excludeCompanyIds?.length ?? 0) > 0) &&
      !item.companiesKnown
    ) {
      return false;
    }
    if (
      (criteria.personIds.length > 0 || (criteria.excludePersonIds?.length ?? 0) > 0) &&
      !item.peopleKnown
    ) {
      return false;
    }
    if (criteria.collectionId != null && !item.collectionKnown) {
      return false;
    }
    if (
      (criteria.watchProviderIds.length > 0 ||
        (criteria.excludeWatchProviderIds?.length ?? 0) > 0) &&
      !item.watchProvidersKnown
    ) {
      return false;
    }
    if (
      ((criteria.certifications?.length ?? 0) > 0 ||
        (criteria.excludeCertifications?.length ?? 0) > 0 ||
        Boolean(criteria.certification)) &&
      !item.certificationKnown
    ) {
      return false;
    }
    return true;
  }

  private remoteFactsMissing(items: CatalogItem[], shelf: ShelfConfig) {
    const criteria = shelf.criteria;
    const identified = items.filter((item) => item.tmdbId > 0 && !item.localOnly);
    if (identified.length === 0) {
      return true;
    }
    if (
      criteria.watchProviderIds.length > 0 ||
      (criteria.excludeWatchProviderIds?.length ?? 0) > 0
    ) {
      return true;
    }
    if (
      (criteria.companyIds.length > 0 || (criteria.excludeCompanyIds?.length ?? 0) > 0) &&
      identified.some((item) => !item.companiesKnown)
    ) {
      return true;
    }
    if (
      (criteria.personIds.length > 0 || (criteria.excludePersonIds?.length ?? 0) > 0) &&
      identified.some((item) => !item.peopleKnown)
    ) {
      return true;
    }
    if (criteria.collectionId != null && identified.some((item) => !item.collectionKnown)) {
      return true;
    }
    if (
      ((criteria.certifications?.length ?? 0) > 0 ||
        (criteria.excludeCertifications?.length ?? 0) > 0 ||
        Boolean(criteria.certification)) &&
      identified.some((item) => !item.certificationKnown)
    ) {
      return true;
    }
    return false;
  }

  private async enrichLocalMetadata(items: CatalogItem[]) {
    // Qualquer título com TMDB pode receber gêneros/fatos — inclusive IPTV.
    // Não exigir !localOnly: identidade TMDB já basta para filtros de prateleira.
    const pending = items.filter(
      (item) =>
        item.tmdbId > 0 &&
        (item.genreIds.length === 0 ||
          !item.genreIdsKnown ||
          !item.companiesKnown ||
          !item.peopleKnown ||
          !item.certificationKnown),
    );
    const facts = new Map<number, {
      genreIds: number[];
      rating: number | null;
      voteCount: number | null;
      originalLanguage: string | null;
      popularity: number | null;
      companyIds: number[];
      watchProviderIds: number[];
      personIds: number[];
      collectionId: number | null;
      certification: string | null;
      releaseDate: string | null;
    }>();
    let cursor = 0;
    const workers = Array.from({ length: Math.min(4, pending.length) }, async () => {
      while (cursor < pending.length) {
        const item = pending[cursor];
        cursor += 1;
        try {
          const record = await this.catalog.getTitleRecord(item.type, item.tmdbId);
          if (!record) {
            continue;
          }
          const genreIds =
            record.genreIds.length > 0
              ? record.genreIds
              : record.genres.map((genre) => genre.id);
          facts.set(item.tmdbId, {
            genreIds,
            rating: record.rating,
            voteCount: record.voteCount,
            originalLanguage: record.originalLanguage,
            popularity: record.popularity,
            companyIds: record.companyIds ?? [],
            watchProviderIds: record.watchProviderIds ?? [],
            personIds: record.personIds ?? [],
            collectionId: record.collectionId ?? null,
            certification: record.certification,
            releaseDate: record.releaseDate,
          });
          void this.facetLabels
            .rememberTitle(`${item.type}:${item.tmdbId}`, {
              genres: record.genres,
              companies: record.companies ?? [],
              providers: record.watchProviders ?? [],
              people: record.cast.map((person) => ({ id: person.id, name: person.name })),
              collection:
                record.collectionId && record.collectionName
                  ? { id: record.collectionId, name: record.collectionName }
                  : null,
            })
            .catch(() => undefined);
        } catch {
          continue;
        }
      }
    });
    await Promise.all(workers);
    if (facts.size > 0) {
      void this.libraries
        .rememberFacts([...facts.entries()].map(([tmdbId, extra]) => ({ tmdbId, ...extra })))
        .catch((error: unknown) => {
          this.logger.warn(
            error instanceof Error ? error.message : 'Não foi possível salvar os metadados locais.',
          );
        });
    }
    return items.map((item) => {
      const extra = facts.get(item.tmdbId);
      if (!extra) {
        return item;
      }
      return {
        ...item,
        ...extra,
        genreIdsKnown: true,
        companiesKnown: true,
        watchProvidersKnown: true,
        peopleKnown: true,
        collectionKnown: true,
        certificationKnown: true,
        releaseDateExact: Boolean(extra.releaseDate && /^\d{4}-\d{2}-\d{2}$/.test(extra.releaseDate)),
        localOnly: false,
        availableLocally:
          Boolean(item.availableLocally) ||
          Boolean(item.libraryItemId) ||
          item.origin === 'local',
      };
    });
  }

  private genreIds(
    shelf: ShelfConfig,
    filter: FilterCardConfig | null,
    type: MediaKind,
    extraGenreId: number | null = null,
  ) {
    const ids = [...shelf.criteria.genreIds];
    if (
      filter?.action?.kind === 'genre' &&
      (!filter.action.mediaType || filter.action.mediaType === type)
    ) {
      ids.push(filter.action.genreId);
    }
    if (extraGenreId) {
      ids.push(extraGenreId);
    }
    return [...new Set(ids)];
  }

  private isAnimeShelf(shelf: ShelfConfig) {
    return (
      shelf.areas.includes('animes') &&
      shelf.criteria.genreIds.includes(16) &&
      shelf.mediaTypes.includes('series')
    );
  }

  /**
   * Marca disponibilidade local/externa nos cards.
   * Não injeta prateleira automática — só as prateleiras configuradas pelo usuário.
   */
  private async withLocalAvailability(
    area: CatalogArea,
    shelves: Array<
      ShelfConfig & {
        items: CatalogItem[];
        matchCount?: number;
        refreshable?: boolean;
      }
    >,
  ) {
    if (area !== 'movies' && area !== 'series') {
      return shelves;
    }
    if (shelves.some((shelf) => shelf.libraryId)) {
      return shelves;
    }

    const kind = area === 'series' ? 'series' : 'movie';
    const matched = await this.libraries.matchedTmdbIds(kind);
    return shelves.map((shelf) => ({
      ...shelf,
      items: shelf.items.map((item) => ({
        ...item,
        availableLocally: Boolean(item.availableLocally) || matched.has(item.tmdbId),
        localOnly: Boolean(item.localOnly),
      })),
    }));
  }

  private unique(items: CatalogItem[]) {
    const map = new Map<string, CatalogItem>();
    for (const item of items) {
      map.set(`${item.type}:${item.tmdbId}`, item);
    }
    return [...map.values()];
  }

  private shuffle(items: CatalogItem[]) {
    return this.shuffleWithSeed(items, Date.now());
  }

  private shuffleWithSeed(items: CatalogItem[], seed: number) {
    const clone = [...items];
    let state = seed >>> 0 || 1;
    const next = () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    for (let index = clone.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(next() * (index + 1));
      [clone[index], clone[swap]] = [clone[swap], clone[index]];
    }
    return clone;
  }
}

/** Stub mínimo para checagem de playability; arte vem do enrich + decorateMany. */
function catalogItemFromTraktEntry(entry: TraktListItem): CatalogItem {
  return {
    tmdbId: entry.tmdbId,
    type: entry.type,
    title: entry.title?.trim() || `TMDB ${entry.tmdbId}`,
    overview: '',
    releaseDate: null,
    year: entry.year != null ? String(entry.year) : null,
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
  };
}
