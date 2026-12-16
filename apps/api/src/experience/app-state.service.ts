import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { databaseReadsEnabled, noteDatabaseError } from '../common/database-gate.js';
import { withDeadline } from '../common/with-deadline.js';
import { normalizeCardAppearance, type CardAppearanceSettings } from './card-appearance.js';
import { defaultAppState } from './default-state.js';
import { normalizePictoriumSettings, type PictoriumSettings } from './pictorium.js';
import {
  AppState,
  CardLayout,
  CatalogArea,
  FilterCardConfig,
  FilterFormat,
  FilterPurpose,
  FeatureSettings,
  HeroGenreKey,
  HeroSettings,
  ImageSettings,
  ImageSource,
  MediaKind,
  ProfileSettings,
  ShelfConfig,
  ShelfExternalSource,
  ShelfSort,
  NavigationSettings,
  NavSection,
  defaultNavigation,
  normalizeHeroSections,
  defaultShelfCriteria,
  resolveOptionalFilters,
} from './experience.types.js';

const AREAS: CatalogArea[] = ['home', 'movies', 'series', 'animes'];
const MEDIA_KINDS: MediaKind[] = ['movie', 'series'];
const CARD_LAYOUTS: CardLayout[] = [
  'vertical',
  'horizontal',
  'top10-vertical',
  'top10-horizontal',
];
const SORTS: ShelfSort[] = [
  'popularity',
  'popularity-asc',
  'rating',
  'rating-asc',
  'release',
  'release-asc',
  'title',
  'title-desc',
  'votes',
  'votes-asc',
  'random',
  'trakt',
];
const SOURCES = ['tmdb', 'local', 'both'] as const;
const IMAGE_SOURCES: ImageSource[] = ['tmdb', 'local', 'local-then-tmdb'];
const GENRE_KEYS: HeroGenreKey[] = ['comedy', 'action', 'anime'];

@Injectable()
export class AppStateService {
  private sharedReady: Promise<void> | null = null;

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async getState(): Promise<AppState> {
    await this.ensureShared();
    const stored = (await this.readFile('default')) ?? (await this.readDatabase('default'));
    return this.mergeState(defaultAppState, stored ?? {});
  }

  async saveState(next: AppState): Promise<AppState> {
    await this.ensureShared();
    const normalized = this.mergeState(defaultAppState, next);
    await this.writeFile(normalized, 'default');
    void this.writeDatabase(normalized, 'default');
    return normalized;
  }

  async patchState(partial: {
    hero?: Partial<HeroSettings>;
    images?: Partial<ImageSettings>;
    profile?: Partial<ProfileSettings>;
    features?: Partial<FeatureSettings>;
    filters?: FilterCardConfig[];
    shelves?: ShelfConfig[];
    navigation?: NavigationSettings;
    cardAppearance?: CardAppearanceSettings;
    pictorium?: PictoriumSettings;
  }): Promise<AppState> {
    const current = await this.getState();
    return this.saveState({
      hero: partial.hero ? { ...current.hero, ...partial.hero } : current.hero,
      images: partial.images
        ? { ...current.images, ...partial.images }
        : current.images,
      profile: partial.profile
        ? { ...current.profile, ...partial.profile }
        : current.profile,
      features: partial.features
        ? { ...current.features, ...partial.features }
        : current.features,
      filters: partial.filters ?? current.filters,
      shelves: partial.shelves ?? current.shelves,
      navigation: partial.navigation ?? current.navigation,
      cardAppearance:
        partial.cardAppearance !== undefined
          ? partial.cardAppearance
          : current.cardAppearance,
      pictorium:
        partial.pictorium !== undefined ? partial.pictorium : current.pictorium,
    });
  }

  dataDir(): string {
    return (
      this.configService.get<string>('ATOMIX_DATA_DIR')?.trim() ||
      path.join(process.cwd(), 'data')
    );
  }

  private ensureShared() {
    if (!this.sharedReady) {
      this.sharedReady = this.consolidateProfileCopies().catch(() => {
        this.sharedReady = null;
      });
    }
    return this.sharedReady;
  }

  private async consolidateProfileCopies() {
    const dir = this.dataDir();
    let names: string[] = [];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    const copies = names.filter((name) => /^app-state-[0-9a-f-]{8,}\.json$/i.test(name));
    if (copies.length === 0) {
      return;
    }
    const candidates: Array<{ name: string; customNav: number; mtime: number; raw: string }> = [];
    for (const name of ['app-state.json', ...copies]) {
      try {
        const full = path.join(dir, name);
        const info = await stat(full);
        const raw = await readFile(full, 'utf8');
        const parsed = JSON.parse(raw) as Partial<AppState>;
        const customNav = (parsed.navigation?.sections ?? []).filter(
          (section) => section.enabled && section.builtin === false,
        ).length;
        candidates.push({ name, customNav, mtime: info.mtimeMs, raw });
      } catch {
        continue;
      }
    }
    candidates.sort((left, right) => right.customNav - left.customNav || right.mtime - left.mtime);
    const winner = candidates[0];
    if (winner && winner.name !== 'app-state.json') {
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'app-state.json'), winner.raw.endsWith('\n') ? winner.raw : `${winner.raw}\n`, 'utf8');
    }
    for (const name of copies) {
      await rename(path.join(dir, name), path.join(dir, name.replace(/\.json$/, '.profile-copy.json')));
    }
  }

  private statePath(scope = 'default'): string {
    return path.join(
      this.dataDir(),
      scope === 'default' ? 'app-state.json' : `app-state-${scope}.json`,
    );
  }

  private async readFile(scope = 'default'): Promise<Partial<AppState> | null> {
    try {
      const raw = await readFile(this.statePath(scope), 'utf8');
      return JSON.parse(raw) as Partial<AppState>;
    } catch {
      return null;
    }
  }

  private async writeFile(state: AppState, scope = 'default'): Promise<void> {
    await mkdir(this.dataDir(), { recursive: true });
    await writeFile(this.statePath(scope), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  }

  private settingsStore() {
    return (
      this.prisma as unknown as {
        appSetting?: {
          findUnique: (args: {
            where: { id: string };
          }) => Promise<{ payload: unknown } | null>;
          upsert: (args: {
            where: { id: string };
            update: { payload: AppState };
            create: { id: string; payload: AppState };
          }) => Promise<unknown>;
        };
      }
    )?.appSetting;
  }

  private async readDatabase(scope = 'default'): Promise<Partial<AppState> | null> {
    if (!databaseReadsEnabled()) {
      return null;
    }
    try {
      const row = await withDeadline(
        this.settingsStore()?.findUnique({
          where: { id: scope === 'default' ? 'default' : `profile:${scope}` },
        }) ?? Promise.resolve(null),
        800,
      );
      if (row?.payload && typeof row.payload === 'object') {
        return row.payload as Partial<AppState>;
      }
    } catch (error) {
      noteDatabaseError(error);
      return null;
    }

    return null;
  }

  private async writeDatabase(state: AppState, scope = 'default'): Promise<void> {
    if (!databaseReadsEnabled()) {
      return;
    }
    try {
      const id = scope === 'default' ? 'default' : `profile:${scope}`;
      await withDeadline(
        this.settingsStore()?.upsert({
          where: { id },
          update: { payload: state },
          create: { id, payload: state },
        }) ?? Promise.resolve(null),
        800,
      );
    } catch (error) {
      noteDatabaseError(error);
    }
  }

  private mergeState(base: AppState, incoming: Partial<AppState>): AppState {
    const hero = (incoming.hero ?? {}) as Partial<HeroSettings>;
    const mediaTypes = Array.isArray(hero.mediaTypes)
      ? hero.mediaTypes.filter((item: MediaKind): item is MediaKind =>
          MEDIA_KINDS.includes(item),
        )
      : base.hero.mediaTypes;

    return {
      hero: {
        playSeconds: this.clampNumber(
          hero.playSeconds ?? base.hero.playSeconds,
          8,
          180,
        ),
        clipSeconds: this.clampNumber(
          hero.clipSeconds ?? base.hero.clipSeconds,
          5,
          60,
        ),
        gapSeconds: this.clampNumber(
          hero.gapSeconds ?? base.hero.gapSeconds,
          0,
          30,
        ),
        volume: this.clampNumber(hero.volume ?? base.hero.volume, 0, 100),
        audioEnabled: hero.audioEnabled === undefined
          ? base.hero.audioEnabled !== false
          : hero.audioEnabled !== false,
        titlePresentation: hero.titlePresentation === 'image' || hero.titlePresentation === 'excerpt'
          ? hero.titlePresentation
          : base.hero.titlePresentation === 'image'
            ? 'image'
            : 'excerpt',
        mediaTypes: mediaTypes.length > 0 ? mediaTypes : ['movie'],
        sectionIds: normalizeHeroSections(
          Array.isArray(hero.sectionIds) ? hero.sectionIds : base.hero.sectionIds,
        ),
        genreKeys: Array.isArray(hero.genreKeys)
          ? hero.genreKeys.filter((item: HeroGenreKey): item is HeroGenreKey =>
              GENRE_KEYS.includes(item),
            )
          : base.hero.genreKeys,
        playbackMode: hero.playbackMode === 'clip' || hero.playbackMode === 'trailer'
          ? hero.playbackMode
          : base.hero.playbackMode === 'clip'
            ? 'clip'
            : 'trailer',
      },
      features: {
        watchParty: true,
      },
      images: {
        source: 'tmdb',
        downloadArtwork: incoming.images?.downloadArtwork !== false,
        saveArtworkToFolder: incoming.images?.saveArtworkToFolder !== false,
      },
      profile: {
        avatarUpdatedAt:
          typeof incoming.profile?.avatarUpdatedAt === 'string'
            ? incoming.profile.avatarUpdatedAt
            : (base.profile?.avatarUpdatedAt ?? null),
      },
      filters: this.normalizeFilters(incoming.filters ?? base.filters),
      shelves: this.normalizeShelves(incoming.shelves ?? base.shelves),
      navigation: this.normalizeNavigation(incoming.navigation ?? base.navigation),
      cardAppearance: normalizeCardAppearance(
        incoming.cardAppearance ?? base.cardAppearance,
      ),
      pictorium: normalizePictoriumSettings(incoming.pictorium ?? base.pictorium),
    };
  }

  private normalizeFilters(filters: FilterCardConfig[]): FilterCardConfig[] {
    return filters
      .map((filter, index) => {
        const areas = this.normalizeAreas(filter.areas);
        const pageIds = this.normalizePageIds(filter.pageIds);
        return {
        id: String(filter.id || `filter-${index}`),
        name: String(filter.name || 'Filtro').trim() || 'Filtro',
        format: (filter.format === 'circle' ? 'circle' : 'rectangle') as FilterFormat,
        purpose: (filter.purpose ?? 'custom') as FilterPurpose,
        areas,
        pageIds: pageIds.length > 0 ? pageIds : areas,
        imageUrl: filter.imageUrl ?? null,
        action: filter.action?.kind === 'genre' && Number.isFinite(filter.action.genreId)
          ? {
              kind: 'genre' as const,
              genreId: Number(filter.action.genreId),
              mediaType: MEDIA_KINDS.includes(filter.action.mediaType as MediaKind)
                ? filter.action.mediaType
                : undefined,
            }
          : null,
        enabled: filter.enabled !== false,
        watchProviderIds: this.numberIds(filter.watchProviderIds),
        companyIds: this.numberIds(filter.companyIds),
        characterIds: this.numberIds(filter.characterIds),
        group: String(filter.group || 'geral'),
        position: Number.isFinite(filter.position) ? Number(filter.position) : index,
      };
      })
      .sort((a, b) => a.position - b.position);
  }

  private normalizeShelves(shelves: ShelfConfig[]): ShelfConfig[] {
    return shelves
      .map((shelf, index) => ({
        id: String(shelf.id || `shelf-${index}`),
        name: String(shelf.name || 'Prateleira').trim() || 'Prateleira',
        mode: this.normalizeShelfMode(shelf.mode),
        pageIds: this.normalizePageIds(shelf.pageIds),
        collectionFormat:
          this.normalizeShelfMode(shelf.mode) === 'collection' &&
          (shelf.collectionFormat === 'circle' || shelf.collectionFormat === 'rectangle')
            ? shelf.collectionFormat
            : undefined,
        cards: this.normalizeCards(shelf.cards),
        areas: this.normalizeAreas(
          shelf.areas,
          Boolean(shelf.ownPage) || this.normalizePageIds(shelf.pageIds).length > 0,
        ),
        mediaTypes:
          Array.isArray(shelf.mediaTypes) && shelf.mediaTypes.length > 0
            ? shelf.mediaTypes.filter((item: MediaKind): item is MediaKind =>
                MEDIA_KINDS.includes(item),
              )
            : (['movie'] as MediaKind[]),
        cardLayout: this.normalizeCardLayout(shelf.mode, shelf.cardLayout),
        sort: SORTS.includes(shelf.sort) ? shelf.sort : 'popularity',
        limit: this.clampNumber(shelf.limit ?? 12, 1, 100),
        matchAll: Boolean(shelf.matchAll),
        criteria: defaultShelfCriteria({
          genreIds: Array.isArray(shelf.criteria?.genreIds)
            ? shelf.criteria.genreIds.filter((id) => Number.isFinite(id))
            : [],
          excludeGenreIds: Array.isArray(shelf.criteria?.excludeGenreIds)
            ? shelf.criteria.excludeGenreIds.filter((id) => Number.isFinite(id))
            : [],
          yearFrom: shelf.criteria?.yearFrom ?? null,
          yearTo: shelf.criteria?.yearTo ?? null,
          minRating: shelf.criteria?.minRating ?? null,
          maxRating: shelf.criteria?.maxRating ?? null,
          includeUnrated: Boolean(shelf.criteria?.includeUnrated),
          minVotes: shelf.criteria?.minVotes ?? null,
          maxVotes: shelf.criteria?.maxVotes ?? null,
          originalLanguage: shelf.criteria?.originalLanguage ?? null,
          originalLanguages: Array.isArray(shelf.criteria?.originalLanguages)
            ? shelf.criteria.originalLanguages.filter(
                (item): item is string => typeof item === 'string' && item.length > 0,
              )
            : shelf.criteria?.originalLanguage
              ? [shelf.criteria.originalLanguage]
              : [],
          excludeLanguages: Array.isArray(shelf.criteria?.excludeLanguages)
            ? shelf.criteria.excludeLanguages.filter(
                (item): item is string => typeof item === 'string' && item.length > 0,
              )
            : [],
          originCountry: shelf.criteria?.originCountry ?? null,
          certification: shelf.criteria?.certification ?? null,
          certifications: Array.isArray(shelf.criteria?.certifications)
            ? shelf.criteria.certifications.filter(
                (item): item is string =>
                  typeof item === 'string' && item.trim().length > 0,
              )
            : shelf.criteria?.certification
              ? [shelf.criteria.certification]
              : [],
          excludeCertifications: Array.isArray(shelf.criteria?.excludeCertifications)
            ? shelf.criteria.excludeCertifications.filter(
                (item): item is string =>
                  typeof item === 'string' && item.trim().length > 0,
              )
            : [],
          personIds: Array.isArray(shelf.criteria?.personIds)
            ? shelf.criteria.personIds.filter((id) => Number.isFinite(id))
            : [],
          excludePersonIds: Array.isArray(shelf.criteria?.excludePersonIds)
            ? shelf.criteria.excludePersonIds.filter((id) => Number.isFinite(id))
            : [],
          personDepartment: shelf.criteria?.personDepartment ?? null,
          watchProviderIds: Array.isArray(shelf.criteria?.watchProviderIds)
            ? shelf.criteria.watchProviderIds.filter((id) => Number.isFinite(id))
            : [],
          excludeWatchProviderIds: Array.isArray(shelf.criteria?.excludeWatchProviderIds)
            ? shelf.criteria.excludeWatchProviderIds.filter((id) => Number.isFinite(id))
            : [],
          watchRegion: shelf.criteria?.watchRegion ?? 'BR',
          collectionId: shelf.criteria?.collectionId ?? null,
          companyIds: Array.isArray(shelf.criteria?.companyIds)
            ? shelf.criteria.companyIds.filter((id) => Number.isFinite(id))
            : [],
          excludeCompanyIds: Array.isArray(shelf.criteria?.excludeCompanyIds)
            ? shelf.criteria.excludeCompanyIds.filter((id) => Number.isFinite(id))
            : [],
          addedFrom: shelf.criteria?.addedFrom ?? null,
          addedTo: shelf.criteria?.addedTo ?? null,
          releaseWindow: shelf.criteria?.releaseWindow,
          awardIds: shelf.criteria?.awardIds,
          awardMatch: shelf.criteria?.awardMatch,
          requirePoster: Boolean(shelf.criteria?.requirePoster),
          excludeUnmatched: Boolean(shelf.criteria?.excludeUnmatched),
          localLibraryOnly: Boolean(shelf.criteria?.localLibraryOnly),
        }),
        source: (SOURCES as readonly string[]).includes(shelf.source)
          ? shelf.source
          : shelf.criteria?.localLibraryOnly
            ? 'local'
            : 'tmdb',
        imageSource: IMAGE_SOURCES.includes(shelf.imageSource)
          ? shelf.imageSource
          : 'local-then-tmdb',
        libraryId:
          typeof shelf.libraryId === 'string' && shelf.libraryId.trim()
            ? shelf.libraryId
            : null,
        ownPage: Boolean(shelf.ownPage),
        hidden: Boolean(shelf.hidden),
        position: Number.isFinite(shelf.position) ? Number(shelf.position) : index,
        disabledAreas: this.normalizeDisabledAreas(shelf.disabledAreas),
        areaPositions: this.normalizeAreaPositions(
          shelf.areaPositions,
          Number.isFinite(shelf.position) ? Number(shelf.position) : index,
        ),
        optionalFilters: resolveOptionalFilters(shelf),
        externalSource: this.normalizeExternalSource(shelf.externalSource),
      }))
      .map((shelf) => {
        if (shelf.sort === 'trakt' && shelf.externalSource?.provider !== 'trakt') {
          return { ...shelf, sort: 'popularity' as ShelfSort };
        }
        return shelf;
      })
      .sort((a, b) => a.position - b.position);
  }

  private normalizeExternalSource(
    value: ShelfConfig['externalSource'],
  ): ShelfExternalSource | null {
    if (!value || value.provider !== 'trakt') {
      return null;
    }
    const listUrl = typeof value.listUrl === 'string' ? value.listUrl.trim() : '';
    const listId = typeof value.listId === 'string' ? value.listId.trim() : '';
    if (!listUrl || !listId) {
      return null;
    }
    const listKind =
      value.listKind === 'user' ||
      value.listKind === 'official' ||
      value.listKind === 'smart-official' ||
      value.listKind === 'smart-user'
        ? value.listKind
        : 'user';
    return {
      provider: 'trakt',
      listUrl,
      listKind,
      username:
        typeof value.username === 'string' && value.username.trim()
          ? value.username.trim()
          : null,
      listId,
      listName:
        typeof value.listName === 'string' && value.listName.trim()
          ? value.listName.trim()
          : listId,
      nameEditedByUser: Boolean(value.nameEditedByUser),
      itemCount:
        value.itemCount != null && Number.isFinite(Number(value.itemCount))
          ? Number(value.itemCount)
          : null,
      lastSyncedAt:
        typeof value.lastSyncedAt === 'string' && value.lastSyncedAt.trim()
          ? value.lastSyncedAt.trim()
          : null,
      availableCount:
        value.availableCount != null && Number.isFinite(Number(value.availableCount))
          ? Number(value.availableCount)
          : null,
    };
  }

  private normalizeDisabledAreas(value: unknown): string[] {
    if (!Array.isArray(value)) {
      return [];
    }
    const next: string[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      if (typeof item !== 'string') {
        continue;
      }
      const id = item.trim();
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      next.push(id);
    }
    return next;
  }

  private normalizeAreaPositions(
    incoming: Record<string, unknown> | Partial<Record<CatalogArea, number>> | undefined,
    fallback: number,
  ): Record<string, number> {
    const next: Record<string, number> = {};
    for (const area of AREAS) {
      const value = incoming?.[area];
      next[area] = Number.isFinite(Number(value)) ? Number(value) : fallback;
    }
    if (!incoming || typeof incoming !== 'object') {
      return next;
    }
    for (const [key, raw] of Object.entries(incoming)) {
      if (!key || AREAS.includes(key as CatalogArea)) {
        continue;
      }
      const value = Number(raw);
      if (Number.isFinite(value)) {
        next[key] = value;
      }
    }
    return next;
  }

  private numberIds(value: unknown): number[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return [...new Set(value.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  }

  private normalizePageIds(value: unknown): string[] {
    if (!Array.isArray(value)) {
      return [];
    }
    const seen = new Set<string>();
    for (const item of value) {
      if (typeof item !== 'string') {
        continue;
      }
      const pageId = item.trim();
      if (
        pageId === 'home' ||
        pageId === 'movies' ||
        pageId === 'series' ||
        pageId === 'animes' ||
        pageId === 'kids' ||
        /^library:[A-Za-z0-9_-]{1,80}$/.test(pageId) ||
        /^section:[a-z0-9-]{1,40}$/.test(pageId)
      ) {
        seen.add(pageId);
      }
    }
    return [...seen];
  }

  private normalizeShelfMode(value: ShelfConfig['mode']) {
    if (
      value === 'recent' ||
      value === 'continue' ||
      value === 'favorites' ||
      value === 'collection'
    ) {
      return value;
    }
    return 'catalog' as const;
  }

  private normalizeCardLayout(mode: ShelfConfig['mode'], layout: CardLayout) {
    const personal = mode === 'continue' || mode === 'favorites';
    if (personal && layout !== 'vertical' && layout !== 'horizontal') {
      return 'horizontal' as const;
    }
    return CARD_LAYOUTS.includes(layout) ? layout : 'vertical';
  }

  private normalizeCards(cards: ShelfConfig['cards']) {
    if (!Array.isArray(cards)) {
      return [];
    }
    return cards.slice(0, 40).map((card, index) => {
      const criteria = defaultShelfCriteria({
        ...(card.criteria ?? {}),
        genreIds: card.criteria?.genreIds ?? card.genreIds,
        companyIds: card.criteria?.companyIds ?? card.companyIds,
        watchProviderIds: card.criteria?.watchProviderIds ?? card.watchProviderIds,
      });
      const mediaTypes =
        Array.isArray(card.mediaTypes) && card.mediaTypes.length > 0
          ? card.mediaTypes.filter((item): item is MediaKind => MEDIA_KINDS.includes(item))
          : (['movie'] as MediaKind[]);
      const singleType: MediaKind[] =
        mediaTypes.length === 1
          ? mediaTypes
          : mediaTypes.includes('series') && !mediaTypes.includes('movie')
            ? ['series']
            : ['movie'];
      return {
        id: String(card.id || `card-${index}`).slice(0, 80),
        name: String(card.name || 'Coleção').trim().slice(0, 80) || 'Coleção',
        format: card.format === 'circle' ? ('circle' as const) : ('rectangle' as const),
        imageUrl: card.imageUrl?.trim() ? card.imageUrl.trim().slice(0, 2000) : null,
        mediaTypes: singleType,
        genreIds: criteria.genreIds,
        companyIds: criteria.companyIds,
        watchProviderIds: criteria.watchProviderIds,
        matchAll: card.matchAll === true,
        autoShelves: card.autoShelves !== false,
        criteria,
        optionalFilters: resolveOptionalFilters({
          criteria,
          optionalFilters: card.optionalFilters,
        }),
      };
    });
  }

  private normalizeNavigation(value: NavigationSettings | undefined): NavigationSettings {
    const base = defaultNavigation();
    const incoming = new Map((value?.sections ?? []).map((section) => [section.id, section]));
    const sections: NavSection[] = base.sections.map((section) => {
      const saved = incoming.get(section.id);
      if (!saved) {
        return section;
      }
      return {
        ...section,
        name: String(saved.name || section.name).trim().slice(0, 40) || section.name,
        enabled: section.id === 'kids' ? saved.enabled === true : saved.enabled !== false,
        position: Number.isFinite(saved.position) ? saved.position : section.position,
      };
    });
    for (const section of value?.sections ?? []) {
      if (section.builtin || base.sections.some((item) => item.id === section.id)) {
        continue;
      }
      const slug = String(section.slug || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '')
        .slice(0, 40);
      if (!slug || sections.some((item) => item.slug === slug || item.id === section.id)) {
        continue;
      }
      sections.push({
        id: String(section.id).slice(0, 80),
        name: String(section.name || slug).trim().slice(0, 40) || slug,
        slug,
        href: `/p/${slug}`,
        enabled: section.enabled !== false,
        position: Number.isFinite(section.position) ? section.position : sections.length,
        builtin: false,
      });
    }
    return {
      sections: sections.sort((left, right) => left.position - right.position),
      shortcuts: {
        random: value?.shortcuts?.random !== false,
        recent: value?.shortcuts?.recent !== false,
        calendar: value?.shortcuts?.calendar !== false,
        party: value?.shortcuts?.party !== false,
      },
    };
  }

  private normalizeAreas(
    areas: CatalogArea[] | undefined,
    allowEmpty = false,
  ): CatalogArea[] {
    const next = (areas ?? []).filter((item): item is CatalogArea =>
      AREAS.includes(item),
    );
    if (next.length === 0) {
      return allowEmpty ? [] : ['home'];
    }
    return next;
  }

  private clampNumber(value: number, min: number, max: number): number {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return min;
    }
    return Math.min(max, Math.max(min, Math.round(numeric)));
  }
}
