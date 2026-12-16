import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AuthStoreService } from '../auth/auth-store.service.js';
import { currentAccountId } from '../auth/request-context.js';
import { CatalogItem } from '../catalog/catalog.types.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { AppStateService } from '../experience/app-state.service.js';
import { publicApiBase } from '../http/public-base.js';
import { syncLibraryShelves } from '../experience/library-shelf-sync.js';
import type { ShelfConfig } from '../experience/experience.types.js';
import {
  selectLoginPosters,
  selectLoginScenes,
  type LoginPoster,
  type LoginScene,
} from './login-wall.js';
import { uniqueLibrarySlug } from './library-slug.js';
import { ArtworkService } from './artwork.service.js';
import { LibraryActivity } from './library-activity.js';
import { LibraryWatchService } from './library-watch.service.js';
import { FfmpegService } from './ffmpeg.service.js';
import { FacetLabelStore } from './facet-label-store.js';
import { catalogItemFromFile, isKidsCertification, laterAddedAt } from './local-facts.js';
import { TagsService } from './tags.service.js';
import {
  applyMetadataEdit,
  applyRemoteIdentity,
  clearSeriesArtwork,
  imageKindsFor,
  isTmdbImagePath,
  lockedFields,
  parseCatalogArtworkTarget,
  seasonImageKinds,
  type ImageKind,
  type MetadataInput,
} from './media-edit.js';
import { sameSeriesRelease } from './artwork.js';
import { placeSeasonReleases, type SeasonStamp } from './release-calendar.js';
import { isSectionDisplayTarget } from './library.types.js';
import { LibraryScanService } from './library-scan.service.js';
import { LibraryStoreService } from './library-store.service.js';
import {
  qualityLabelFromText,
  rankPlaybackSources,
  sourceDisplayLabel,
} from './playback-sources.js';
import {
  compactDownloadSource,
  dedupeDownloadSources,
  downloadUnavailableReason,
  formatFromName,
  isDownloadableOrigin,
  isDownloadableStreamKind,
  sortDownloadSources,
  type DownloadableSourceDto,
} from './download-sources.js';
import {
  LibraryFolderEntry,
  LibraryDisplayTarget,
  LibraryFolderPage,
  LibraryFileRecord,
  LibraryItemPublic,
  LibraryKind,
  LibraryPublic,
  LibraryRootsPage,
  MediaLibraryRecord,
} from './library.types.js';
import { catalogLocalId } from './library-id.js';
import { incompleteMediaEnabled } from './incomplete-media.js';
import { isVideoFile } from './filename-parse.js';
import { mediaContentType } from './playback-range.js';
import { libraryFileCandidates, mediaPathCandidates } from './path-aliases.js';
import { HostSampler } from './host-sampler.service.js';
import { AddonStreamService } from '../addons/addon-stream.service.js';
import { parseAddonPlayItem, parseAddonPlayItemId } from '../addons/addon-ids.js';
import { IptvCatalogService } from '../iptv/iptv-catalog.service.js';
import { IptvIdentifyService } from '../iptv/iptv-identify.service.js';
import { parseIptvPlayItemId } from '../iptv/iptv-ids.js';
import { seriesCatalogId } from '../iptv/iptv-series-title.js';
import {
  assertLibraryFile,
  assertLibraryPath,
  assertRootCandidate,
  canonicalPath,
  discoverAccessibleDrives,
  isInsideRoots,
  readableLibraryRoots,
} from './path-guard.js';

@Injectable()
export class LibraryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LibraryService.name);
  private readonly jobs = new Map<string, Promise<void>>();
  private readonly scanScope = new Map<string, 'full' | 'new'>();
  private artIndex: {
    at: number;
    revision: number;
    map: Map<string, ArtworkUrls>;
  } | null = null;
  private artIndexPromise: Promise<Map<string, ArtworkUrls>> | null = null;
  private wallCache: {
    revision: number;
    posters: LoginPoster[];
    scenes: LoginScene[];
  } | null = null;
  private metadataTimer: ReturnType<typeof setInterval> | null = null;

  onModuleInit() {
    this.metadataTimer = setInterval(() => {
      void this.refreshSeriesCatalog().catch((error) => {
        this.logger.warn(
          `metadados das séries não atualizados: ${error instanceof Error ? error.message : 'falha'}`,
        );
      });
    }, 15 * 60 * 1000);
    this.metadataTimer.unref?.();
    const warm = setTimeout(() => {
      void this.prepareLibraryDetails();
    }, 20_000);
    warm.unref?.();
  }

  onModuleDestroy() {
    if (this.metadataTimer) {
      clearInterval(this.metadataTimer);
      this.metadataTimer = null;
    }
  }

  constructor(
    private readonly configService: ConfigService,
    private readonly store: LibraryStoreService,
    private readonly scanService: LibraryScanService,
    private readonly artwork: ArtworkService,
    private readonly catalog: CatalogService,
    @Inject(forwardRef(() => AppStateService))
    private readonly appState: AppStateService,
    private readonly ffmpeg: FfmpegService,
    private readonly tags: TagsService,
    private readonly facetLabels: FacetLabelStore,
    @Inject(forwardRef(() => AuthStoreService))
    private readonly accounts: AuthStoreService,
    private readonly activity: LibraryActivity,
    @Inject(forwardRef(() => LibraryWatchService))
    private readonly watch: LibraryWatchService,
    private readonly hostSampler: HostSampler,
    @Inject(forwardRef(() => IptvCatalogService))
    private readonly iptvCatalog: IptvCatalogService,
    @Inject(forwardRef(() => IptvIdentifyService))
    private readonly iptvIdentify: IptvIdentifyService,
    @Inject(forwardRef(() => AddonStreamService))
    private readonly addonStreams: AddonStreamService,
  ) {}

  async listPublic(): Promise<LibraryPublic[]> {
    const libraries = await this.ownedLibraries();
    return libraries.map(toPublic);
  }

  async loginWall(): Promise<{ posters: LoginPoster[]; scenes: LoginScene[] }> {
    const revision = this.store.artworkRevision();
    if (this.wallCache?.revision === revision) {
      return { posters: this.wallCache.posters, scenes: this.wallCache.scenes };
    }
    const libraries = await this.ownedLibraries();
    const posters = selectLoginPosters(libraries);
    const scenes = selectLoginScenes(libraries);
    this.wallCache = { revision, posters, scenes };
    return { posters, scenes };
  }

  async getPublic(id: string): Promise<LibraryPublic & { items: LibraryItemPublic[] }> {
    const library = await this.require(id);
    return {
      ...toPublic(library),
      items: library.items.map(toItemPublic),
    };
  }

  async envRoots(): Promise<string[]> {
    const extra =
      this.configService.get<string>('ATOMIX_LIBRARY_ROOTS') ??
      process.env.ATOMIX_LIBRARY_ROOTS;
    const media =
      this.configService.get<string>('MEDIA_LIBRARY_PATH') ??
      process.env.MEDIA_LIBRARY_PATH;
    return readableLibraryRoots([extra, media].filter(Boolean).join(';'));
  }

  async allowedRoots(): Promise<string[]> {
    const env = await this.envRoots();
    const saved = readableLibraryRoots((await this.store.listSavedRoots()).join(';'));
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const root of [...env, ...saved]) {
      const key = canonicalPath(root);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      unique.push(root);
    }
    return unique;
  }

  async listRoots(): Promise<LibraryRootsPage> {
    const env = await this.envRoots();
    const saved = readableLibraryRoots((await this.store.listSavedRoots()).join(';'));
    const directories: LibraryFolderEntry[] = [];
    const seen = new Set<string>();
    for (const root of env) {
      const key = canonicalPath(root);
      seen.add(key);
      directories.push({
        name: folderLabel(root),
        path: root,
        source: 'env',
      });
    }
    for (const root of saved) {
      const key = canonicalPath(root);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      directories.push({
        name: folderLabel(root),
        path: root,
        source: 'saved',
      });
    }
    for (const drive of discoverAccessibleDrives([...env, ...saved])) {
      const key = canonicalPath(drive);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      directories.push({
        name: folderLabel(drive) || drive,
        path: drive,
        source: 'drive',
      });
    }
    return {
      directories,
      notice: directories.length === 0 ? missingRootsMessage() : null,
    };
  }

  async addRoot(input: string) {
    const checked = assertRootCandidate(input);
    if (!checked.ok) {
      throw new BadRequestException({ status: 'error', message: checked.message });
    }
    const current = await this.store.listSavedRoots();
    const next = [
      ...current.filter((item) => canonicalPath(item) !== canonicalPath(checked.path)),
      checked.path,
    ];
    await this.store.saveSavedRoots(next);
    return this.listRoots();
  }

  async removeRoot(input: string) {
    const target = canonicalPath(input);
    const env = await this.envRoots();
    if (env.some((item) => canonicalPath(item) === target)) {
      throw new BadRequestException({
        status: 'error',
        message:
          'Esta pasta foi autorizada no .env do servidor e não pode ser removida por aqui.',
      });
    }
    const current = await this.store.listSavedRoots();
    await this.store.saveSavedRoots(
      current.filter((item) => canonicalPath(item) !== target),
    );
    return this.listRoots();
  }

  async listFolders(requested?: string): Promise<LibraryFolderPage> {
    const roots = await this.allowedRoots();
    if (!requested?.trim()) {
      if (roots.length === 0) {
        return {
          path: '',
          parent: null,
          locations: true,
          directories: [],
        };
      }
      const listed = await this.listRoots();
      return {
        path: '',
        parent: null,
        locations: true,
        directories: listed.directories,
      };
    }

    let current = assertLibraryPath(requested, roots);
    if (!current.ok) {
      const candidate = assertRootCandidate(requested);
      if (!candidate.ok) {
        throw new BadRequestException({
          status: 'error',
          message: current.message,
        });
      }
      current = candidate;
    }

    const atAuthorizedRoot = roots.some(
      (root) => canonicalPath(root) === canonicalPath(current.path),
    );
    const parentDir = path.dirname(current.path);
    const parent = atAuthorizedRoot ? null : parentDir;

    let entries: Array<{ name: string; isDirectory(): boolean; isSymbolicLink(): boolean }> =
      [];
    try {
      entries = await readdir(current.path, {
        withFileTypes: true,
        encoding: 'utf8',
      });
    } catch {
      throw new BadRequestException({
        status: 'error',
        message: 'Não foi possível listar esta pasta. Verifique as permissões do servidor.',
      });
    }

    const directories: LibraryFolderEntry[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) {
        continue;
      }
      const child = path.join(current.path, entry.name);
      const allowed = assertLibraryPath(child, roots);
      if (allowed.ok) {
        directories.push({ name: entry.name, path: allowed.path });
      }
    }

    directories.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return { path: current.path, parent, locations: false, directories };
  }

  async navItems() {
    const libraries = await this.ownedLibraries();
    return libraries
      .filter(
        (item) =>
          (item.displayTargets.includes('own') || item.displayTarget === 'own') &&
          item.enabled !== false,
      )
      .map((item) => ({
        id: item.id,
        name: item.name,
        slug: item.slug,
        href: `/biblioteca/${item.slug}`,
      }));
  }

  async getBySlug(slug: string) {
    const library = (await this.ownedLibraries()).find((item) => item.slug === slug);
    if (!library || library.enabled === false) {
      throw new NotFoundException({
        status: 'error',
        message: 'Biblioteca não encontrada.',
      });
    }
    return toPublic(library);
  }

  async create(input: {
    name: string;
    kind: LibraryKind;
    rootPath: string;
    displayTarget?: LibraryDisplayTarget;
    displayTargets?: LibraryDisplayTarget[];
    enabled?: boolean;
  }) {
    const accountId = currentAccountId();
    const root = await this.requirePath(input.rootPath);
    await this.assertDisplayTargets(input.displayTargets ?? (input.displayTarget ? [input.displayTarget] : []));
    const displayTargets = resolveDisplayTargets(
      input.kind,
      input.displayTargets,
      input.displayTarget,
    );
    const displayTarget = primaryOf(displayTargets);
    const now = new Date().toISOString();
    const name =
      input.name.trim() ||
      (input.kind === 'series' ? 'Minhas séries' : 'Meus filmes');
    const existing = await this.ownedLibraries();
    const library: MediaLibraryRecord = {
      id: randomUUID(),
      accountId,
      name,
      kind: input.kind,
      rootPath: root,
      displayTarget,
      displayTargets,
      slug: uniqueLibrarySlug(
        name,
        existing.map((item) => item.slug),
      ),
      enabled: input.enabled !== false,
      status: 'scanning',
      errorMessage: null,
      foundCount: 0,
      matchedCount: 0,
      pendingCount: 0,
      lastScanAt: null,
      createdAt: now,
      updatedAt: now,
      items: [],
    };
    await this.store.update((libraries) => [...libraries, library]);
    await this.syncShelves();
    this.queueScan(library.id);
    void this.watch.sync();
    return toPublic(library);
  }

  async update(
    id: string,
    input: {
      name?: string;
      rootPath?: string;
      displayTarget?: LibraryDisplayTarget;
      displayTargets?: LibraryDisplayTarget[];
      enabled?: boolean;
    },
  ) {
    await this.require(id);
    let updated: MediaLibraryRecord | undefined;
    await this.store.update(async (libraries) => {
      const index = libraries.findIndex((item) => item.id === id);
      if (index < 0) {
        throw new NotFoundException({
          status: 'error',
          message: 'Biblioteca não encontrada.',
        });
      }
      const current = libraries[index];
      const root = input.rootPath
        ? await this.requirePath(input.rootPath)
        : current.rootPath;
      const name = input.name?.trim() || current.name;
      await this.assertDisplayTargets(
        input.displayTargets ??
          (input.displayTarget ? [input.displayTarget] : current.displayTargets),
      );
      const displayTargets = resolveDisplayTargets(
        current.kind,
        input.displayTargets ?? current.displayTargets,
        input.displayTarget ?? current.displayTarget,
      );
      libraries[index] = {
        ...current,
        name,
        rootPath: root,
        displayTarget: primaryOf(displayTargets),
        displayTargets,
        slug: uniqueLibrarySlug(
          name,
          libraries.map((item) => item.slug),
          current.slug,
        ),
        enabled: input.enabled ?? current.enabled,
        updatedAt: new Date().toISOString(),
      };
      updated = libraries[index];
      return libraries;
    });
    if (!updated) {
      throw new NotFoundException({ status: 'error', message: 'Biblioteca não encontrada.' });
    }
    await this.syncShelves();
    void this.watch.sync();
    if (input.rootPath != null || input.enabled != null) {
      void this.watch.reconcileLibrary(updated.id);
    }
    return toPublic(updated);
  }

  async remove(id: string) {
    await this.store.update((libraries) => {
      const next = libraries.filter((item) => item.id !== id);
      if (next.length === libraries.length) {
        throw new NotFoundException({
          status: 'error',
          message: 'Biblioteca não encontrada.',
        });
      }
      return next;
    });
    await this.syncShelves();
    void this.watch.sync();
  }

  async applyShelfOverrides(shelves: ShelfConfig[]) {
    await this.store.update((libraries) =>
      libraries.map((library) => {
        const shelf = shelves.find((item) => item.libraryId === library.id);
        if (!shelf) {
          return library;
        }
        return {
          ...library,
          name: shelf.name.trim() || library.name,
          enabled: !shelf.hidden,
          updatedAt: new Date().toISOString(),
        };
      }),
    );
  }

  async requestScan(id: string, scope: 'full' | 'new' = 'full') {
    await this.require(id);
    if (this.jobs.has(id)) {
      this.logger.log(`varredura já em andamento: ${id}`);
      return this.getPublic(id);
    }
    this.scanScope.set(id, scope);
    await this.markScanning(id);
    this.logger.log(`varredura iniciada: ${id} (${scope})`);
    this.queueScan(id);
    return this.getPublic(id);
  }

  async libraryMetrics() {
    const libraries = await this.listPublic();
    const [movies, series, owned] = await Promise.all([
      this.catalogItems('movie'),
      this.catalogItems('series'),
      this.ownedLibraries(),
    ]);
    const episodes = new Set<string>();
    for (const library of owned) {
      if (library.status === 'error' && !this.libraryRootIsReadable(library.rootPath)) {
        continue;
      }
      for (const item of library.items) {
        if (item.season == null) {
          continue;
        }
        const key = item.tmdbId
          ? `${item.tmdbId}:${item.season}:${item.episode ?? item.relativePath}`
          : item.id;
        episodes.add(key);
      }
    }
    const identified = [...movies, ...series].filter((item) => !item.localOnly).length;
    const host = await this.hostSampler.snapshot();
    let mediaBytes = 0;
    let mediaFiles = 0;
    let mediaWithoutSize = 0;
    for (const library of owned) {
      for (const item of library.items) {
        if (typeof item.fileSize === 'number' && item.fileSize >= 0) {
          mediaBytes += item.fileSize;
          mediaFiles += 1;
        } else {
          mediaWithoutSize += 1;
        }
      }
    }
    const libraryRows = libraries.map((library) => ({
      id: library.id,
      name: library.name,
      kind: library.kind,
      itemCount: library.itemCount,
      status: library.status,
      lastScanAt: library.lastScanAt,
      errorMessage: library.errorMessage ? library.errorMessage.slice(0, 180) : null,
      scanning: library.status === 'scanning' || this.jobs.has(library.id),
    }));
    return {
      movies: movies.length,
      series: series.length,
      titles: movies.length + series.length,
      episodes: episodes.size,
      libraries: libraries.length,
      identified,
      unidentified: movies.length + series.length - identified,
      memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      cpuLoad: os.loadavg()[0] > 0 ? Math.round(os.loadavg()[0] * 100) / 100 : null,
      playbackSessions: this.ffmpeg.activeSessions(),
      sampledAt: host.sampledAt,
      cpu: host.cpu,
      memory: host.memory,
      disks: host.disks,
      network: host.network,
      mediaBytes,
      mediaFiles,
      mediaWithoutSize,
      libraryRows,
      sessions: await this.playbackSessions(),
      activity: libraryRows
        .filter((library) => library.lastScanAt || library.status === 'error')
        .map((library) => ({
          at: library.lastScanAt,
          level: library.status === 'error' ? 'error' : 'info',
          message:
            library.status === 'error'
              ? `${library.name}: ${library.errorMessage ?? 'falha na leitura da biblioteca'}`
              : `${library.name}: última verificação registrada`,
        }))
        .sort((left, right) => (right.at ?? '').localeCompare(left.at ?? '')),
      connectedUsers: host.connectedUsers,
    };
  }

  hostSnapshot() {
    return this.hostSampler.snapshot();
  }

  async stopPlaybackSession(id: string) {
    return this.ffmpeg.stopById(id);
  }

  private async playbackSessions() {
    let accounts: Array<{ id: string; name: string }> = [];
    try {
      accounts = await this.accounts.listAccounts();
    } catch {
      accounts = [];
    }
    const rows = [];
    for (const session of this.ffmpeg.listActive()) {
      const found = await this.findItem(session.itemId);
      const account = accounts.find((item) => item.id === session.accountId);
      let posterUrl: string | null = null;
      if (found?.item.tmdbId) {
        const art = await this.artworkFor(found.kind, found.item.tmdbId);
        posterUrl = art?.posterUrl ?? null;
      }
      rows.push({
        id: session.id,
        accountName: account?.name ?? 'Usuário',
        itemId: session.itemId,
        title: found?.item.title ?? 'Título não encontrado',
        season: found?.item.season ?? null,
        episode: found?.item.episode ?? null,
        posterUrl,
        strategy: session.strategy,
        startedAt: session.startedAt,
        durationSeconds: session.durationSeconds,
      });
    }
    return rows;
  }

  async findItem(itemId: string) {
    const libraries = await this.ownedLibraries();
    for (const library of libraries) {
      const item = library.items.find((entry) => entry.id === itemId);
      if (!item) {
        continue;
      }
      const kind = item.season != null || library.kind === 'series' ? 'series' : 'movie';
      return { item, kind: kind as 'movie' | 'series', library };
    }
    const iptv = await this.iptvCatalog.findPlayableItem(itemId);
    if (!iptv) {
      return null;
    }
    const now = new Date().toISOString();
    return {
      item: iptv.item,
      kind: iptv.kind,
      library: {
        id: `iptv:${iptv.sourceName}`,
        name: iptv.sourceName,
        kind: iptv.kind,
        rootPath: '',
        displayTarget: 'home' as const,
        displayTargets: ['home' as const],
        slug: 'iptv',
        enabled: true,
        status: 'ready' as const,
        errorMessage: null,
        foundCount: 1,
        matchedCount: iptv.item.identified ? 1 : 0,
        pendingCount: 0,
        lastScanAt: null,
        createdAt: now,
        updatedAt: now,
        items: [iptv.item],
      },
      iptvLogoUrl: iptv.logoUrl,
    };
  }

  async rememberFacts(
    entries: Array<{
      tmdbId: number;
      genreIds: number[];
      rating: number | null;
      voteCount: number | null;
      popularity: number | null;
      originalLanguage: string | null;
      companyIds: number[];
      watchProviderIds?: number[];
      personIds: number[];
      collectionId: number | null;
      certification: string | null;
      releaseDate: string | null;
    }>,
  ) {
    if (entries.length === 0) {
      return;
    }
    const byId = new Map(entries.map((entry) => [entry.tmdbId, entry]));
    await this.store.update((libraries) => {
      for (const library of libraries) {
        library.items = library.items.map((file) => {
          if (file.tmdbId == null || !byId.has(file.tmdbId)) {
            return file;
          }
          const facts = byId.get(file.tmdbId)!;
          const releaseDate =
            facts.releaseDate && /^\d{4}-\d{2}-\d{2}$/.test(facts.releaseDate)
              ? facts.releaseDate
              : null;
          return {
            ...file,
            genreIds: facts.genreIds,
            rating: facts.rating,
            voteCount: facts.voteCount,
            popularity: facts.popularity,
            originalLanguage: facts.originalLanguage,
            companyIds: facts.companyIds,
            ...(Array.isArray(facts.watchProviderIds)
              ? { watchProviderIds: facts.watchProviderIds }
              : {}),
            personIds: facts.personIds,
            collectionId: facts.collectionId,
            collectionKnown: true,
            certification: facts.certification,
            certificationKnown: true,
            releaseDate,
            releaseDateExact: Boolean(releaseDate),
          };
        });
      }
      return libraries;
    });
  }

  async editorState(itemId: string) {
    const found = await this.findItem(itemId);
    if (!found) {
      throw new NotFoundException({ status: 'error', message: 'Arquivo não encontrado na biblioteca.' });
    }
    const item = found.item;
    const tags = await this.tags.names(item.tagIds ?? []);
    return {
      itemId: item.id,
      fileName: item.fileName,
      scope: item.episode != null ? 'episode' : found.kind,
      title: item.title,
      overview: item.overview,
      year: item.year,
      releaseDate: item.releaseDateExact ? item.releaseDate : null,
      rating: item.rating ?? null,
      certification: item.certification ?? null,
      originalLanguage: item.originalLanguage ?? null,
      genreIds: item.genreIds ?? [],
      tmdbId: item.tmdbId,
      season: item.season,
      episode: item.episode,
      tagIds: item.tagIds ?? [],
      tags,
      manualFields: [...lockedFields(item)],
      imageKinds: imageKindsFor(item),
    };
  }

  async updateItemMetadata(
    itemId: string,
    input: MetadataInput & { refresh?: boolean; scope?: 'movie' | 'series' | 'episode' | 'season' },
  ) {
    const found = await this.findItem(itemId);
    if (!found) {
      throw new NotFoundException({ status: 'error', message: 'Arquivo não encontrado na biblioteca.' });
    }
    const edited = applyMetadataEdit(
      found.item,
      found.item.episode != null
        ? {
            title: input.title,
            overview: input.overview,
            tmdbId: input.tmdbId,
            tagIds: input.tagIds,
          }
        : input,
    );
    if (edited.error || !edited.item) {
      throw new BadRequestException({ status: 'error', message: edited.error ?? 'Dados inválidos.' });
    }
    let next = edited.item;
    const tmdbId = input.tmdbId && input.tmdbId > 0 ? input.tmdbId : input.refresh ? next.tmdbId : null;
    if (tmdbId) {
      const record = await this.catalog.getTitleRecord(found.kind, tmdbId);
      if (record) {
        void this.facetLabels
          .rememberTitle(`${found.kind}:${tmdbId}`, {
            genres: record.genres,
            companies: record.companies ?? [],
            people: record.cast.map((person) => ({ id: person.id, name: person.name })),
            collection:
              record.collectionId && record.collectionName
                ? { id: record.collectionId, name: record.collectionName }
                : null,
          })
          .catch(() => undefined);
      }
      if (!record) {
        throw new NotFoundException({
          status: 'error',
          message: 'Título não encontrado. Os dados atuais foram preservados.',
        });
      }
      let episode: { title: string; overview: string } | null = null;
      // Arquivo de episódio nunca deve receber o nome da série como título.
      if (found.item.season != null && found.item.episode != null) {
        const episodes = await this.catalog.getSeasonEpisodes(tmdbId, found.item.season);
        const match = episodes.find((entry) => entry.episode === found.item.episode);
        if (match?.title.trim()) {
          episode = { title: match.title, overview: match.overview };
        } else if (input.scope !== 'episode') {
          episode = { title: found.item.title, overview: found.item.overview };
        }
      }
      const year = record.year ? Number(record.year) : null;
      next = applyRemoteIdentity(
        next,
        {
          tmdbId,
          title: record.title,
          overview: record.overview,
          year: Number.isInteger(year) ? year : null,
          releaseDate: record.releaseDate,
          rating: record.rating,
          certification: record.certification,
          originalLanguage: record.originalLanguage,
          genreIds: record.genreIds,
          posterPath: record.posterPath,
          backdropPath: record.backdropPath,
          voteCount: record.voteCount,
          popularity: record.popularity,
          companyIds: record.companyIds ?? [],
          personIds: record.personIds ?? [],
          collectionId: record.collectionId ?? null,
        },
        episode,
      );
      if (found.item.tmdbId !== next.tmdbId) {
        next = clearSeriesArtwork(next);
      }
    }
    const remoteIdentity = tmdbId ? next : null;

    // IPTV: persiste o TMDB no Prisma (grupo inteiro) — o store JSON não cobre streams.
    const iptvEntryId = parseIptvPlayItemId(itemId);
    if (iptvEntryId && remoteIdentity?.tmdbId) {
      const assigned = await this.iptvIdentify.assignTmdbToEntry(
        iptvEntryId,
        remoteIdentity.tmdbId,
      );
      this.logger.log(
        `identificação IPTV atualizou ${itemId} com TMDB ${assigned.tmdbId}; entradas: ${assigned.updated}`,
      );
      this.artIndex = null;
      return this.editorState(itemId);
    }

    const episodeCache = new Map<number, Awaited<ReturnType<CatalogService['getSeasonEpisodes']>>>();
    const loadSeasonEpisodes = async (season: number) => {
      if (!next.tmdbId || next.tmdbId <= 0) {
        return [];
      }
      if (episodeCache.has(season)) {
        return episodeCache.get(season)!;
      }
      try {
        const episodes = await this.catalog.getSeasonEpisodes(next.tmdbId, season);
        episodeCache.set(season, episodes);
        return episodes;
      } catch {
        episodeCache.set(season, []);
        return [];
      }
    };

    // Pré-carrega temporadas dos irmãos antes de gravar (evita await dentro do update).
    const siblingSeasons = remoteIdentity
      ? [
          ...new Set(
            found.library.items
              .filter((item) => sameSeriesRelease(found.library.rootPath, found.item, item))
              .map((item) => item.season)
              .filter((season): season is number => season != null && season >= 0),
          ),
        ]
      : [];
    await Promise.all(siblingSeasons.map((season) => loadSeasonEpisodes(season)));

    await this.store.update((libraries) => {
      for (const library of libraries) {
        if (library.id !== found.library.id) {
          continue;
        }
        library.items = library.items.map((item) => {
          if (item.id === itemId) {
            return next;
          }
          if (!remoteIdentity || !next.tmdbId || !sameSeriesRelease(library.rootPath, found.item, item)) {
            return item;
          }
          // Propaga identidade da série; episódios recebem nome/sinopse TMDB quando houver.
          let episodeMeta: { title: string; overview: string } | null = null;
          if (item.season != null && item.episode != null) {
            const match = (episodeCache.get(item.season) ?? []).find(
              (entry) => entry.episode === item.episode,
            );
            if (match?.title.trim()) {
              episodeMeta = {
                title: match.title,
                overview: match.overview || item.overview,
              };
            } else {
              // Sem metadado do episódio: não sobrescreve com o nome da série.
              episodeMeta = { title: item.title, overview: item.overview };
            }
          }
          const shared = applyRemoteIdentity(
            item,
            {
              tmdbId: next.tmdbId,
              title: next.title,
              overview: next.overview,
              year: next.year,
              releaseDate: next.releaseDate ?? null,
              rating: next.rating ?? null,
              certification: next.certification ?? null,
              originalLanguage: next.originalLanguage ?? null,
              genreIds: next.genreIds ?? [],
              posterPath: next.posterPath,
              backdropPath: next.backdropPath,
              voteCount: next.voteCount ?? null,
              popularity: next.popularity ?? null,
              companyIds: next.companyIds ?? [],
              personIds: next.personIds ?? [],
              collectionId: next.collectionId ?? null,
            },
            episodeMeta,
          );
          const merged = {
            ...shared,
            id: item.id,
            relativePath: item.relativePath,
            absolutePath: item.absolutePath,
            fileName: item.fileName,
          };
          return item.tmdbId !== next.tmdbId ? clearSeriesArtwork(merged) : merged;
        });
      }
      return libraries;
    });
    const siblings = remoteIdentity
      ? found.library.items.filter((item) => sameSeriesRelease(found.library.rootPath, found.item, item)).length
      : 0;
    this.logger.log(
      `identificação atualizou ${itemId} (${next.fileName}) com TMDB ${next.tmdbId ?? 'inalterado'}; episódios da mesma série atualizados: ${siblings}`,
    );
    this.artIndex = null;
    if (remoteIdentity) {
      this.artwork.backfill(found.library.id);
    }
    return this.editorState(itemId);
  }

  async listItemImages(itemId: string, kind: ImageKind, scope?: string) {
    const catalogTarget = parseCatalogArtworkTarget(itemId);
    if (catalogTarget) {
      const allowed: ImageKind[] = ['poster', 'backdrop', 'logo', 'banner', 'landscape'];
      if (!allowed.includes(kind)) {
        throw new BadRequestException({
          status: 'error',
          message: 'Esse tipo de imagem não se aplica a esta mídia.',
        });
      }
      try {
        const images = await this.catalog.listRemoteImages(
          catalogTarget.type,
          catalogTarget.tmdbId,
          kind,
        );
        return {
          images,
          notice: images.length === 0 ? 'Nenhuma imagem disponível para este tipo.' : null,
        };
      } catch {
        return {
          images: [],
          notice: 'Não foi possível consultar as imagens. A imagem atual foi preservada.',
        };
      }
    }

    const found = await this.findItem(itemId);
    if (!found || !found.item.tmdbId) {
      return { images: [], notice: 'Identifique a mídia antes de buscar imagens.' };
    }
    if (!this.kindsFor(found.item, scope).includes(kind)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esse tipo de imagem não se aplica a esta mídia.',
      });
    }
    try {
      const images = await this.catalog.listRemoteImages(
        scope === 'series' ? 'series' : found.kind,
        found.item.tmdbId,
        kind,
        found.item.season,
        scope === 'series' ? null : found.item.episode,
      );
      return {
        images,
        notice: images.length === 0 ? 'Nenhuma imagem disponível para este tipo.' : null,
      };
    } catch {
      return {
        images: [],
        notice: 'Não foi possível consultar as imagens. A imagem atual foi preservada.',
      };
    }
  }

  async assignItemImage(itemId: string, kind: ImageKind, filePath: string, scope?: string) {
    if (!isTmdbImagePath(filePath)) {
      throw new BadRequestException({ status: 'error', message: 'Imagem inválida.' });
    }
    const catalogTarget = parseCatalogArtworkTarget(itemId);
    if (catalogTarget) {
      const response = await fetch(`https://image.tmdb.org/t/p/original${filePath}`);
      if (!response.ok) {
        throw new BadRequestException({
          status: 'error',
          message: 'Não foi possível obter a imagem. A imagem atual foi preservada.',
        });
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      return this.rememberCatalogImage(catalogTarget.type, catalogTarget.tmdbId, kind, bytes);
    }
    const found = await this.findItem(itemId);
    if (!found) {
      throw new NotFoundException({ status: 'error', message: 'Arquivo não encontrado na biblioteca.' });
    }
    const response = await fetch(`https://image.tmdb.org/t/p/original${filePath}`);
    if (!response.ok) {
      throw new BadRequestException({
        status: 'error',
        message: 'Não foi possível obter a imagem. A imagem atual foi preservada.',
      });
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    return this.rememberImage(found, kind, bytes, scope);
  }

  async uploadItemImage(itemId: string, kind: ImageKind, bytes: Buffer, scope?: string) {
    const catalogTarget = parseCatalogArtworkTarget(itemId);
    if (catalogTarget) {
      if (bytes.length > 8 * 1024 * 1024) {
        throw new BadRequestException({ status: 'error', message: 'Envie uma imagem de até 8 MB.' });
      }
      return this.rememberCatalogImage(catalogTarget.type, catalogTarget.tmdbId, kind, bytes);
    }
    const found = await this.findItem(itemId);
    if (!found) {
      throw new NotFoundException({ status: 'error', message: 'Arquivo não encontrado na biblioteca.' });
    }
    if (bytes.length > 8 * 1024 * 1024) {
      throw new BadRequestException({ status: 'error', message: 'Envie uma imagem de até 8 MB.' });
    }
    return this.rememberImage(found, kind, bytes, scope);
  }

  /** Arte escolhida para título sem arquivo local (add-on / catálogo). */
  async catalogArtworkUrls(type: 'movie' | 'series', tmdbId: number) {
    if (tmdbId <= 0) {
      return null;
    }
    const kinds = ['poster', 'backdrop', 'logo', 'banner', 'landscape'] as const;
    const itemId = `tmdb:${type}:${tmdbId}`;
    const base = this.publicBase();
    const urls: {
      posterUrl?: string | null;
      backdropUrl?: string | null;
      logoUrl?: string | null;
      bannerUrl?: string | null;
      landscapeUrl?: string | null;
    } = {};
    let any = false;
    for (const kind of kinds) {
      const file = this.catalogArtworkPath(type, tmdbId, kind);
      if (!existsSync(file)) {
        continue;
      }
      any = true;
      const version = String(statSync(file).mtimeMs);
      const url = `${base}/media/artwork?${new URLSearchParams({
        item: itemId,
        kind,
        v: version,
      }).toString()}`;
      if (kind === 'poster') urls.posterUrl = url;
      if (kind === 'backdrop') urls.backdropUrl = url;
      if (kind === 'logo') urls.logoUrl = url;
      if (kind === 'banner') urls.bannerUrl = url;
      if (kind === 'landscape') urls.landscapeUrl = url;
    }
    return any ? urls : null;
  }

  private catalogArtworkPath(type: 'movie' | 'series', tmdbId: number, kind: ImageKind) {
    return path.join(
      this.appState.dataDir(),
      'cache',
      'catalog-artwork',
      type,
      String(tmdbId),
      `${kind}.jpg`,
    );
  }

  private async rememberCatalogImage(
    type: 'movie' | 'series',
    tmdbId: number,
    kind: ImageKind,
    bytes: Buffer,
  ) {
    const allowed: ImageKind[] = ['poster', 'backdrop', 'logo', 'banner', 'landscape'];
    if (!allowed.includes(kind)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esse tipo de imagem não se aplica a esta mídia.',
      });
    }
    const target = this.catalogArtworkPath(type, tmdbId, kind);
    try {
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    } catch {
      throw new BadRequestException({
        status: 'error',
        message: 'Não foi possível gravar a imagem. A imagem anterior foi preservada.',
      });
    }
    return { ok: true, kind };
  }

  private kindsFor(file: LibraryFileRecord, scope?: string): ImageKind[] {
    if (scope === 'season') {
      return seasonImageKinds();
    }
    if (scope === 'series') {
      return ['poster', 'backdrop', 'logo', 'banner', 'landscape'];
    }
    if (scope === 'episode') {
      return ['still'];
    }
    return imageKindsFor(file);
  }

  private async rememberImage(
    found: {
      item: LibraryFileRecord;
      kind: 'movie' | 'series';
      library: { rootPath: string };
    },
    kind: ImageKind,
    bytes: Buffer,
    scope?: string,
  ) {
    const allowed = this.kindsFor(found.item, scope);
    if (!allowed.includes(kind)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esse tipo de imagem não se aplica a esta mídia.',
      });
    }
    let saved: string;
    try {
      saved = await this.artwork.replaceInFolder(
        found.library,
        found.item,
        kind,
        bytes,
        scope,
      );
    } catch (error) {
      const invalid = error instanceof Error && error.message === 'imagem inválida';
      throw new BadRequestException({
        status: 'error',
        message: invalid
          ? 'A imagem não pôde ser usada. A imagem atual foi preservada.'
          : 'Não foi possível gravar a imagem na pasta da mídia. A imagem anterior foi preservada.',
      });
    }
    await this.store.update((libraries) => {
      for (const library of libraries) {
        library.items = library.items.map((item) => {
          const sameFile = item.id === found.item.id;
          const sameSeason =
            scope === 'season' &&
            kind === 'seasonPoster' &&
            item.tmdbId === found.item.tmdbId &&
            item.season === found.item.season;
          const sameShow =
            scope === 'series' &&
            kind !== 'still' &&
            item.tmdbId != null &&
            item.tmdbId === found.item.tmdbId;
          if (!sameFile && !sameSeason && !sameShow) {
            return item;
          }
          return {
            ...item,
            localArtwork: {
              ...item.localArtwork,
              preferred: { ...item.localArtwork?.preferred, [kind]: saved },
            },
          };
        });
      }
      return libraries;
    });
    this.artIndex = null;
    return { ok: true, kind };
  }

  private async storeItem(itemId: string, next: LibraryFileRecord) {
    await this.store.update((libraries) => {
      for (const library of libraries) {
        const index = library.items.findIndex((item) => item.id === itemId);
        if (index >= 0) {
          library.items[index] = next;
        }
      }
      return libraries;
    });
  }

  async randomPick(type?: string, genreId?: number, excludeId?: string) {
    const kinds: Array<'movie' | 'series'> =
      type === 'movie' || type === 'series' ? [type] : ['movie', 'series'];
    let items: CatalogItem[] = [];
    for (const kind of kinds) {
      items.push(...(await this.catalogItems(kind)));
    }
    items = items.filter((item) => !item.localOnly && item.libraryItemId);
    if (genreId && genreId > 0) {
      const known = items.filter((item) => item.genreIdsKnown);
      if (known.length === 0) {
        return {
          item: null,
          notice: 'Os gêneros ainda não estão salvos nos títulos. Atualize a biblioteca para filtrar a roleta.',
        };
      }
      items = known.filter((item) => item.genreIds.includes(genreId));
    }
    if (excludeId) {
      const others = items.filter((item) => item.libraryItemId !== excludeId);
      if (others.length > 0) {
        items = others;
      }
    }
    if (items.length === 0) {
      return { item: null, notice: 'Não há títulos reproduzíveis com esse filtro.' };
    }
    return { item: items[Math.floor(Math.random() * items.length)] ?? null, notice: null };
  }

  async recentAdditions() {
    const items = [...(await this.catalogItems('movie')), ...(await this.catalogItems('series'))];
    const dated = items
      .filter((item) => item.addedAt)
      .sort((left, right) => (right.addedAt ?? '').localeCompare(left.addedAt ?? ''));
    if (dated.length === 0) {
      return {
        items: [],
        notice: 'A próxima varredura passa a registrar quando cada arquivo entrou. Nada foi inventado como recente.',
      };
    }
    return { items: dated.slice(0, 12), notice: null };
  }

  async refreshSeriesCatalog(options: { force?: boolean } = {}) {
    const series = await this.catalogItems('series');
    const ids = [...new Set(series.map((item) => item.tmdbId).filter((id) => id > 0))];
    await this.catalog.refreshSeriesMetadata(ids, options);
  }

  /**
   * Diagnóstico de metadados da biblioteca unificada (local + IPTV).
   * Não altera dados — só reporta lacunas e identificação suspeita.
   */
  async metadataDiagnostics() {
    const [movies, series] = await Promise.all([
      this.catalogItems('movie'),
      this.catalogItems('series'),
    ]);
    const titles = [...movies, ...series];
    const seriesOnly = series;

    let identified = 0;
    let withoutTmdb = 0;
    let suspicious = 0;
    let withoutOverview = 0;
    let withoutPoster = 0;
    let withoutLogo = 0;
    let withoutBackdrop = 0;
    const samples: Array<{
      type: string;
      tmdbId: number;
      title: string;
      issues: string[];
    }> = [];

    for (const item of titles) {
      const issues: string[] = [];
      if (!(item.tmdbId > 0)) {
        withoutTmdb += 1;
        issues.push('sem_tmdb');
      } else {
        identified += 1;
      }
      if (item.tmdbId > 0 && item.localOnly) {
        suspicious += 1;
        issues.push('identificacao_suspeita');
      }
      if (!item.overview?.trim()) {
        withoutOverview += 1;
        issues.push('sem_sinopse');
      }
      if (!item.posterPath && !item.posterUrl) {
        withoutPoster += 1;
        issues.push('sem_poster');
      }
      if (!item.logoUrl) {
        withoutLogo += 1;
        issues.push('sem_logo');
      }
      if (!item.backdropPath && !item.backdropUrl) {
        withoutBackdrop += 1;
        issues.push('sem_background');
      }
      if (issues.length > 0 && samples.length < 40) {
        samples.push({
          type: item.type,
          tmdbId: item.tmdbId,
          title: item.title,
          issues,
        });
      }
    }

    // Episódios locais: amostra por arquivos de série identificados.
    let episodeFiles = 0;
    let episodesWithoutName = 0;
    let episodesWithoutOverview = 0;
    const libraries = await this.ownedLibraries();
    for (const library of libraries) {
      if (library.kind !== 'series' && library.kind !== 'both') {
        continue;
      }
      for (const item of library.items) {
        if (item.episode == null) {
          continue;
        }
        episodeFiles += 1;
        const generic =
          !item.title?.trim() ||
          /^s\d{1,2}e\d{1,3}$/i.test(item.title.trim()) ||
          /^epis[oó]dio\s*\d+/i.test(item.title.trim()) ||
          /^\d{1,2}x\d{1,3}$/i.test(item.title.trim());
        if (generic) {
          episodesWithoutName += 1;
        }
        if (!item.overview?.trim()) {
          episodesWithoutOverview += 1;
        }
      }
    }

    return {
      analyzed: titles.length,
      seriesAnalyzed: seriesOnly.length,
      identified,
      withoutTmdb,
      suspicious,
      withoutOverview,
      withoutPoster,
      withoutLogo,
      withoutBackdrop,
      episodeFiles,
      episodesWithoutName,
      episodesWithoutOverview,
      samples,
    };
  }

  async prepareLibraryDetails() {
    const [movies, series] = await Promise.all([
      this.catalogItems('movie'),
      this.catalogItems('series'),
    ]);
    const seen = new Set<string>();
    const entries: Array<{ type: 'movie' | 'series'; id: number }> = [];
    for (const item of [...movies, ...series]) {
      if (item.tmdbId <= 0) {
        continue;
      }
      const key = `${item.type}:${item.tmdbId}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      entries.push({ type: item.type === 'series' ? 'series' : 'movie', id: item.tmdbId });
    }
    this.catalog.prepareTitles(entries);
  }

  async calendar(month: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException({ status: 'error', message: 'Informe o mês como AAAA-MM.' });
    }
    const movies = await this.catalogItems('movie');
    const series = await this.catalogItems('series');
    const shows = new Map<number, CatalogItem>();
    for (const item of series) {
      if (item.tmdbId > 0 && !shows.has(item.tmdbId)) {
        shows.set(item.tmdbId, item);
      }
    }
    const seasons = await this.cachedShowSeasons([...shows.keys()]);
    const seasonItems: CatalogItem[] = [];
    const unscheduled: CatalogItem[] = [];
    const covered = new Set<string>();
    for (const [id, show] of shows) {
      const known = seasons[String(id)] ?? [];
      const placed = placeSeasonReleases(month, known);
      for (const season of placed.scheduled) {
        covered.add(`${id}:${season.releaseDate}`);
        seasonItems.push(
          this.calendarRelease(show, {
            releaseDate: season.releaseDate,
            label: `Temporada ${season.season}`,
            season: season.season,
            kind: 'season',
          }),
        );
      }
      for (const season of placed.unscheduled) {
        unscheduled.push(
          this.calendarRelease(show, {
            releaseDate: null,
            label: `Temporada ${season.season}`,
            season: season.season,
            kind: 'season',
          }),
        );
      }
    }
    const localItems = [...movies, ...series]
      .filter((item) => item.releaseDateExact && item.releaseDate?.startsWith(`${month}-`))
      .filter((item) => !(item.type === 'series' && covered.has(`${item.tmdbId}:${item.releaseDate}`)))
      .map((item) =>
        this.calendarRelease(item, {
          releaseDate: item.releaseDate,
          label: item.type === 'series' ? 'Série' : 'Filme',
          season: null,
          kind: item.type === 'series' ? 'series' : 'movie',
        }),
      );
    return {
      month,
      items: [...localItems, ...seasonItems],
      unscheduled,
      notice:
        'Filmes usam a data do catálogo local. Temporadas usam a data do TMDB, mesmo sem os episódios na biblioteca. O dia só aparece quando a fonte informa a data completa.',
    };
  }

  private calendarRelease(
    item: CatalogItem,
    extra: { releaseDate: string | null; label: string; season: number | null; kind: 'movie' | 'series' | 'season' },
  ): CatalogItem {
    return { ...item, ...extra };
  }

  private async cachedShowSeasons(ids: number[]) {
    const file = path.join(this.appState.dataDir(), 'release-seasons.json');
    const cache = this.readSeasonCache(file);
    const now = Date.now();
    const stale = ids.filter((id) => {
      const entry = cache[String(id)];
      return !entry || now - entry.fetchedAt > 12 * 60 * 60 * 1000;
    });
    if (stale.length === 0) {
      return Object.fromEntries(ids.map((id) => [String(id), cache[String(id)]?.seasons ?? []]));
    }
    const deadline = Date.now() + 20_000;
    let cursor = 0;
    const nextId = () => {
      const id = stale[cursor];
      cursor += 1;
      return id;
    };
    const worker = async () => {
      while (Date.now() < deadline) {
        const id = nextId();
        if (!id) {
          return;
        }
        try {
          const seasons = await this.catalog.getShowSeasons(id);
          cache[String(id)] = { fetchedAt: Date.now(), seasons };
        } catch (error) {
          this.logger.warn(
            `Temporadas de ${id} indisponíveis: ${error instanceof Error ? error.message : 'falha'}`,
          );
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, stale.length) }, () => worker()));
    this.writeSeasonCache(file, cache);
    return Object.fromEntries(ids.map((id) => [String(id), cache[String(id)]?.seasons ?? []]));
  }

  private readSeasonCache(file: string): Record<string, { fetchedAt: number; seasons: SeasonStamp[] }> {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as {
        series?: Record<string, { fetchedAt?: number; seasons?: SeasonStamp[] }>;
      };
      const series: Record<string, { fetchedAt: number; seasons: SeasonStamp[] }> = {};
      for (const [id, entry] of Object.entries(raw.series ?? {})) {
        if (entry && typeof entry.fetchedAt === 'number' && Array.isArray(entry.seasons)) {
          series[id] = { fetchedAt: entry.fetchedAt, seasons: entry.seasons };
        }
      }
      return series;
    } catch {
      return {};
    }
  }

  private writeSeasonCache(
    file: string,
    series: Record<string, { fetchedAt: number; seasons: SeasonStamp[] }>,
  ) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ series })}\n`);
  }

  async kidsItems() {
    const items = [...(await this.catalogItems('movie')), ...(await this.catalogItems('series'))].filter((item) =>
      isKidsCertification(item.certification),
    );
    return {
      items,
      notice:
        items.length === 0
          ? 'Nenhum título da biblioteca tem classificação etária infantil salva. Sem essa informação, a área não inventa um catálogo.'
          : null,
    };
  }

  async catalogItems(kind: LibraryKind, libraryId?: string | null): Promise<CatalogItem[]> {
    const libraries = (await this.ownedLibraries()).filter(
      (item) =>
        libraryMatchesKind(item.kind, kind) &&
        (!libraryId || item.id === libraryId) &&
        (item.status !== 'error' || this.libraryRootIsReadable(item.rootPath)),
    );
    const grouped = new Map<string, CatalogItem>();

    for (const library of libraries) {
      for (const file of library.items) {
        const key = file.tmdbId
          ? `tmdb:${file.tmdbId}`
          : `local:${normalizeGroup(file.title)}`;
        const current = grouped.get(key);
        if (current) {
          const versions = current.versions ?? [];
          if (!versions.some((version) => version.itemId === file.id)) {
            current.versions = [...versions, { itemId: file.id, label: file.fileName }];
          }
          current.addedAt = laterAddedAt(current.addedAt, file.addedAt);
          continue;
        }
        grouped.set(key, catalogItemFromFile(file, kind));
      }
    }

    const items = [...grouped.values()].map((item) => ({
      ...item,
      origin: item.origin ?? ('local' as const),
      playItemId: item.playItemId ?? item.libraryItemId ?? item.versions?.[0]?.itemId ?? null,
    }));
    const merged =
      !libraryId && (kind === 'movie' || kind === 'series')
        ? await this.iptvCatalog.mergeVodIntoCatalog(kind, items)
        : items;
    const enriched = await this.catalog.enrichOwnedItems(merged);
    this.catalog.prepareTitles(
      enriched
        .filter((item) => item.tmdbId > 0)
        .map((item) => ({ type: item.type, id: item.tmdbId })),
    );
    const decorated = await this.catalog.attachImages({
      page: 1,
      totalPages: 1,
      totalResults: enriched.length,
      items: enriched,
    });
    return decorated.items;
  }

  localTmdbIds(kind: LibraryKind, libraries?: MediaLibraryRecord[]): Set<number> {
    const ids = new Set<number>();
    for (const library of libraries ?? []) {
      if (!libraryMatchesKind(library.kind, kind)) {
        continue;
      }
      for (const item of library.items) {
        if (item.tmdbId) {
          ids.add(item.tmdbId);
        }
      }
    }
    return ids;
  }

  async matchedTmdbIds(kind: LibraryKind): Promise<Set<number>> {
    const ids = this.localTmdbIds(kind, await this.ownedLibraries());
    if (kind === 'movie' || kind === 'series' || kind === 'both') {
      const types =
        kind === 'both' ? (['movie', 'series'] as const) : ([kind] as const);
      for (const type of types) {
        for (const id of await this.iptvCatalog.matchedTmdbIds(type)) {
          ids.add(id);
        }
      }
    }
    return ids;
  }

  async artworkFor(type: 'movie' | 'series', id: number) {
    const index = await this.artworkIndex();
    return index.get(`${type}:${id}`) ?? null;
  }

  private artworkIndex() {
    if (
      this.artIndex &&
      this.artIndex.revision === this.store.artworkRevision() &&
      Date.now() - this.artIndex.at < 30_000
    ) {
      return this.artIndex.map;
    }
    if (!this.artIndexPromise) {
      this.artIndexPromise = this.buildArtworkIndex().finally(() => {
        this.artIndexPromise = null;
      });
    }
    return this.artIndexPromise;
  }

  private async buildArtworkIndex() {
    const map = new Map<string, ArtworkUrls>();
    const libraries = await this.ownedLibraries();
    for (const library of libraries) {
      for (const stored of library.items) {
        const episode = stored.season != null;
        const type = episode ? 'series' : 'movie';
        const view = this.readableLibraryItem(library, stored);
        const item = view.item;
        const storedArt = item.localArtwork ?? {};
        const preferred = stored.localArtwork?.preferred ?? {};
        const resolved = {
          poster: existingFile(preferred.poster) ?? existingFile(storedArt.poster),
          backdrop: existingFile(preferred.backdrop) ?? existingFile(storedArt.backdrop),
          logo: existingFile(preferred.logo) ?? existingFile(storedArt.logo),
          banner: existingFile(preferred.banner) ?? existingFile(storedArt.banner),
          landscape: existingFile(preferred.landscape) ?? existingFile(storedArt.landscape),
        };
        const urls: ArtworkUrls = {
          posterUrl: resolved.poster ? this.artworkUrl(item.id, 'poster', fileVersion(resolved.poster)) : null,
          backdropUrl: resolved.backdrop
            ? this.artworkUrl(item.id, 'backdrop', fileVersion(resolved.backdrop))
            : null,
          logoUrl: resolved.logo ? this.artworkUrl(item.id, 'logo', fileVersion(resolved.logo)) : null,
          bannerUrl: resolved.banner ? this.artworkUrl(item.id, 'banner', fileVersion(resolved.banner)) : null,
          landscapeUrl: resolved.landscape
            ? this.artworkUrl(item.id, 'landscape', fileVersion(resolved.landscape))
            : null,
        };
        const keys = [
          item.tmdbId != null ? `${type}:${item.tmdbId}` : null,
          `${type}:${catalogLocalId(item.id)}`,
        ];
        for (const key of keys) {
          if (!key) {
            continue;
          }
          const current = map.get(key);
          if (!current || scoreUrls(urls) > scoreUrls(current)) {
            map.set(key, urls);
          }
        }
      }
    }
    this.artIndex = { at: Date.now(), revision: this.store.artworkRevision(), map };
    return map;
  }

  async resolveArtworkPath(itemId: string, kind: ImageKind) {
    if (!['poster', 'backdrop', 'logo', 'banner', 'landscape', 'still', 'seasonPoster'].includes(kind)) {
      return null;
    }
    const catalogTarget = parseCatalogArtworkTarget(itemId);
    if (catalogTarget) {
      const file = this.catalogArtworkPath(catalogTarget.type, catalogTarget.tmdbId, kind);
      return existsSync(file) ? file : null;
    }
    const libraries = await this.store.list();
    const cacheRoot = path.join(this.appState.dataDir(), 'cache', 'artwork');
    for (const library of libraries) {
      const stored = library.items.find((entry) => entry.id === itemId);
      if (!stored) {
        continue;
      }
      const view = this.readableLibraryItem(library, stored);
      const item = view.item;
      const directory = path.resolve(path.dirname(item.absolutePath));
      const shared =
        item.season == null &&
        library.items.filter((other) => {
          const otherView = this.readableLibraryItem(library, other);
          return path.resolve(path.dirname(otherView.item.absolutePath)) === directory;
        }).length > 1;
      if (kind === 'still') {
        const still = await this.artwork.episodeStillPath(item);
        if (still && existsSync(still) && isInsideRoots(still, [view.root, cacheRoot])) {
          return still;
        }
      }
      const art = await this.artwork.describeFile(item, view.root, shared);
      const filePath = art[kind as keyof typeof art];
      if (typeof filePath !== 'string' || !existsSync(filePath)) {
        return null;
      }
      if (!isInsideRoots(filePath, [view.root, cacheRoot])) {
        return null;
      }
      return filePath;
    }
    return null;
  }

  private libraryRootIsReadable(rootPath: string) {
    return this.firstExisting(mediaPathCandidates(rootPath, this.aliasEnv())) != null;
  }

  private aliasEnv() {
    return {
      host:
        this.configService.get<string>('ATOMIX_MEDIA_HOST_1') ??
        process.env.ATOMIX_MEDIA_HOST_1,
      containerRoot:
        this.configService.get<string>('ATOMIX_CONTAINER_LIBRARY_ROOTS') ??
        this.configService.get<string>('ATOMIX_LIBRARY_ROOTS'),
    };
  }

  private firstExisting(candidates: string[]) {
    for (const candidate of candidates) {
      if (candidate && existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  private readableLibraryItem<T extends { absolutePath: string; relativePath: string; localArtwork?: { poster?: string | null; backdrop?: string | null; logo?: string | null; banner?: string | null; landscape?: string | null; seasonPoster?: string | null; still?: string | null; extraBackdrops?: string[] } }>(
    library: { rootPath: string },
    item: T,
  ) {
    const env = this.aliasEnv();
    const root =
      this.firstExisting(mediaPathCandidates(library.rootPath, env)) ?? library.rootPath;
    const file =
      this.firstExisting(
        libraryFileCandidates(library.rootPath, item.relativePath, item.absolutePath, env),
      ) ?? item.absolutePath;
    const artwork = { ...(item.localArtwork ?? {}) };
    for (const kind of [
      'poster',
      'backdrop',
      'logo',
      'banner',
      'landscape',
      'seasonPoster',
      'still',
    ] as const) {
      const stored = artwork[kind];
      if (!stored) {
        continue;
      }
      const mapped = this.firstExisting(mediaPathCandidates(stored, env));
      if (mapped) {
        artwork[kind] = mapped;
      }
    }
    return { root, item: { ...item, absolutePath: file, localArtwork: artwork } };
  }

  private artworkUrl(itemId: string, kind: string, version?: string | null) {
    const params = new URLSearchParams({ item: itemId, kind });
    if (version) {
      params.set('v', version);
    }
    return `${this.publicBase()}/media/artwork?${params.toString()}`;
  }

  private publicBase() {
    return publicApiBase(
      this.configService.get<string>('PUBLIC_API_URL') ?? process.env.PUBLIC_API_URL,
      this.configService.get<string>('PORT') ?? process.env.PORT,
    );
  }

  async episodeStillUrls(
    kind: LibraryKind,
    titleId: number,
    season: number,
    remote: Array<{ episode: number; stillPath: string | null }>,
  ) {
    const urls = new Map<number, string>();
    if (titleId <= 0) {
      return urls;
    }
    const libraries = await this.ownedLibraries();
    let matched = false;
    for (const library of libraries) {
      if (!libraryMatchesKind(library.kind, kind)) {
        continue;
      }
      const items = library.items.filter((item) => {
        const sameTitle =
          (item.tmdbId != null && item.tmdbId === titleId) ||
          catalogLocalId(item.id) === titleId;
        return (
          sameTitle &&
          item.season === season &&
          item.episode != null &&
          isVideoFile(item.fileName)
        );
      });
      if (items.length === 0) {
        continue;
      }
      matched = true;
      const saved = await this.artwork.ensureEpisodeStills(
        library.id,
        items,
        remote,
        titleId,
        season,
      );
      for (const item of items) {
        if (item.episode == null || !saved.byItem.has(item.id)) {
          continue;
        }
        urls.set(
          item.episode,
          this.artworkUrl(item.id, 'still', fileVersion(saved.byItem.get(item.id))),
        );
      }
      for (const episode of saved.cached.keys()) {
        if (!urls.has(episode)) {
          urls.set(episode, this.cachedStillUrl(titleId, season, episode));
        }
      }
    }
    if (!matched) {
      const saved = await this.artwork.ensureEpisodeStills(
        'cache',
        [],
        remote,
        titleId,
        season,
      );
      for (const episode of saved.cached.keys()) {
        urls.set(episode, this.cachedStillUrl(titleId, season, episode));
      }
    }
    return urls;
  }

  episodeStillCacheFile(seriesId: number, season: number, episode: number) {
    const file = this.artwork.cachedEpisodeStillPath(seriesId, season, episode);
    const cacheRoot = path.join(this.appState.dataDir(), 'cache', 'artwork');
    if (!file || !existsSync(file) || !isInsideRoots(file, [cacheRoot])) {
      return null;
    }
    return file;
  }

  private cachedStillUrl(seriesId: number, season: number, episode: number) {
    return `${this.publicBase()}/media/episode-still/${seriesId}/${season}/${episode}`;
  }

  /**
   * Fontes alternativas do mesmo título (e do mesmo episódio, em séries)
   * para o seletor do player.
   */
  async playbackAlternatives(itemId: string) {
    const context = await this.playbackContext(itemId);
    if (!context) {
      return { currentItemId: itemId, sources: [] as Awaited<ReturnType<LibraryService['playableSources']>> };
    }
    // Sempre consulta local + IPTV + addons para o seletor do player.
    const all = await this.playableSources(context.kind, context.titleId, {
      season: context.season,
      episode: context.episode,
    });
    const sources =
      context.kind === 'series'
        ? all.filter((source) => {
            const sameSeason = (source.season ?? 1) === (context.season ?? 1);
            const sameEpisode =
              context.episode == null ||
              source.episode == null ||
              source.episode === context.episode;
            return sameSeason && sameEpisode;
          })
        : all.filter((source) => {
            // Filmes: mantém fontes do título (locais sem episódio + addons/IPTV).
            if (source.origin === 'addon' || source.origin === 'iptv') {
              return true;
            }
            return source.season == null && source.episode == null;
          });
    const ranked = sources.length > 0 ? sources : all;
    return { currentItemId: itemId, sources: ranked };
  }

  /**
   * Lista fontes local/addon para o modal Baixar.
   * Progressive (e local) ficam baixáveis; HLS/torrent/etc. aparecem desabilitados.
   */
  async downloadableSources(itemId: string): Promise<{
    currentItemId: string;
    sources: DownloadableSourceDto[];
  }> {
    const { currentItemId, sources } = await this.playbackAlternatives(itemId);
    const candidates: Array<
      DownloadableSourceDto & { streamUrl?: string | null }
    > = [];

    for (const source of sources) {
      if (!isDownloadableOrigin(source.origin)) {
        continue;
      }
      const downloadable = isDownloadableStreamKind(
        source.origin,
        source.streamKind ?? null,
      );
      const unavailableReason = downloadUnavailableReason(
        source.origin,
        source.streamKind ?? null,
      );
      if (source.origin === 'local') {
        let sizeBytes: number | null = null;
        try {
          const file = await this.resolvePlayback(source.itemId);
          const info = await stat(file.path);
          sizeBytes = info.size;
        } catch {
          sizeBytes = null;
        }
        candidates.push({
          itemId: source.itemId,
          origin: 'local',
          label: source.label,
          libraryName: source.libraryName,
          qualityLabel: source.qualityLabel,
          format: formatFromName(source.fileName),
          languageHint: null,
          subtitleCount: null,
          sizeBytes,
          downloadable,
          unavailableReason,
        });
        continue;
      }
      candidates.push({
        itemId: source.itemId,
        origin: 'addon',
        label: source.label,
        libraryName: source.libraryName,
        qualityLabel: source.qualityLabel,
        format: formatFromName(source.streamUrl) ?? formatFromName(source.fileName),
        languageHint: source.languageHint ?? null,
        subtitleCount:
          source.subtitleCount != null && source.subtitleCount > 0
            ? source.subtitleCount
            : null,
        sizeBytes: null,
        downloadable,
        unavailableReason,
        streamUrl: source.streamUrl ?? null,
      });
    }

    const unique = dedupeDownloadSources(candidates);
    // Tamanho só nas progressive (HEAD/Range); HLS não tem arquivo único.
    await mapPool(unique, 4, async (item) => {
      if (item.origin !== 'addon' || !item.downloadable || item.sizeBytes != null) {
        return;
      }
      const cacheId = parseAddonPlayItemId(item.itemId);
      if (!cacheId) {
        return;
      }
      item.sizeBytes = await this.addonStreams.probeSize(cacheId);
    });

    const compacted = unique.map((item) => {
      const { streamUrl: _streamUrl, ...rest } = item;
      return compactDownloadSource(rest);
    });

    return {
      currentItemId,
      sources: sortDownloadSources(compacted),
    };
  }

  private async playbackContext(itemId: string) {
    const addonId = parseAddonPlayItemId(itemId);
    if (addonId) {
      const cached = this.addonStreams.getCached(addonId);
      if (cached) {
        return {
          kind: cached.type as LibraryKind,
          titleId: cached.tmdbId,
          season: cached.season,
          episode: cached.episode,
        };
      }
      // ID rico sem cache: ainda sabemos o título/episódio.
      const parsed = parseAddonPlayItem(itemId);
      if (parsed && parsed.tmdbId > 0) {
        return {
          kind: parsed.type as LibraryKind,
          titleId: parsed.tmdbId,
          season: parsed.season,
          episode: parsed.episode,
        };
      }
    }
    const remote = await this.iptvCatalog.findPlayableItem(itemId);
    if (remote) {
      const titleId =
        remote.item.tmdbId && remote.item.tmdbId > 0
          ? remote.item.tmdbId
          : remote.kind === 'series'
            ? seriesCatalogId(remote.item.fileName || remote.item.title)
            : catalogLocalId(remote.item.id.replace(/^iptv:/, ''));
      return {
        kind: remote.kind as LibraryKind,
        titleId,
        season: remote.item.season,
        episode: remote.item.episode,
      };
    }
    const libraries = await this.ownedLibraries();
    for (const library of libraries) {
      const item = library.items.find((entry) => entry.id === itemId);
      if (!item || !isVideoFile(item.fileName)) {
        continue;
      }
      const kind: LibraryKind =
        item.season != null || library.kind === 'series' ? 'series' : 'movie';
      return {
        kind,
        titleId: item.tmdbId && item.tmdbId > 0 ? item.tmdbId : catalogLocalId(item.id),
        season: item.season,
        episode: item.episode,
      };
    }
    return null;
  }

  /**
   * Disponibilidade rápida (prateleiras TMDB): local/IPTV pelo índice,
   * depois probe HTTP nos add-ons sem montar a lista completa de fontes.
   */
  async hasPlayableSource(
    kind: LibraryKind,
    titleId: number,
    opts?: { season?: number | null; episode?: number | null },
  ): Promise<boolean> {
    if (titleId <= 0) {
      return false;
    }
    const types =
      kind === 'both' ? (['movie', 'series'] as const) : ([kind] as const);
    for (const type of types) {
      if (type !== 'movie' && type !== 'series') {
        continue;
      }
      const matched = await this.matchedTmdbIds(type);
      if (matched.has(titleId)) {
        return true;
      }
      const season = opts?.season ?? null;
      const episode = opts?.episode ?? null;
      const canQueryAddon =
        type === 'movie' || (type === 'series' && season != null && episode != null);
      if (!canQueryAddon) {
        continue;
      }
      try {
        if (
          await this.addonStreams.hasHttpStreamsForTitle(
            type,
            titleId,
            season,
            episode,
          )
        ) {
          return true;
        }
      } catch {
        /* add-on indisponível ≠ fonte local */
      }
    }
    return false;
  }

  async playableSources(
    kind: LibraryKind,
    titleId: number,
    opts?: {
      season?: number | null;
      episode?: number | null;
      /** Lista de episódios: basta a primeira fonte HTTP do add-on. */
      addonStopAfterFirst?: boolean;
    },
  ) {
    const libraries = await this.ownedLibraries();
    const sources: Array<{
      itemId: string;
      libraryId: string;
      libraryName: string;
      fileName: string;
      season: number | null;
      episode: number | null;
      title: string;
      origin: 'local' | 'iptv' | 'addon';
      label: string;
      qualityLabel: string | null;
      streamKind?: string | null;
      languageHint?: string | null;
      subtitleCount?: number | null;
      streamUrl?: string | null;
    }> = [];
    for (const library of libraries) {
      if (!libraryMatchesKind(library.kind, kind)) {
        continue;
      }
      for (const item of library.items) {
        const matches =
          (item.tmdbId != null && item.tmdbId === titleId) ||
          catalogLocalId(item.id) === titleId;
        if (!matches || !isVideoFile(item.fileName)) {
          continue;
        }
        const qualityLabel = qualityLabelFromText(item.fileName, item.relativePath);
        sources.push({
          itemId: item.id,
          libraryId: library.id,
          libraryName: library.name,
          fileName: item.fileName,
          season: item.season,
          episode: item.episode,
          title: item.title,
          origin: 'local',
          label: sourceDisplayLabel({
            origin: 'local',
            libraryName: library.name,
            qualityLabel,
          }),
          qualityLabel,
          streamKind: 'progressive',
        });
      }
    }
    if (kind === 'movie' || kind === 'series' || kind === 'both') {
      const types =
        kind === 'both' ? (['movie', 'series'] as const) : ([kind] as const);
      for (const type of types) {
        const remote = await this.iptvCatalog.playableSourcesForTitle(type, titleId);
        for (const source of remote) {
          if (!sources.some((item) => item.itemId === source.itemId)) {
            sources.push({
              ...source,
              streamKind: null,
            });
          }
        }
        try {
          const season = opts?.season ?? null;
          const episode = opts?.episode ?? null;
          const canQueryAddon =
            type === 'movie' || (type === 'series' && season != null && episode != null);
          if (canQueryAddon) {
            const addonSources = await this.addonStreams.playableSourcesForTitle(
              type,
              titleId,
              season,
              episode,
              {},
              { stopAfterFirst: opts?.addonStopAfterFirst === true },
            );
            for (const source of addonSources) {
              if (!sources.some((item) => item.itemId === source.itemId)) {
                sources.push(source);
              }
            }
          }
        } catch {
          /* addons indisponíveis não bloqueiam a biblioteca */
        }
      }
    }
    return rankPlaybackSources(sources);
  }

  async resolvePlayback(itemId: string) {
    const libraries = await this.ownedLibraries();
    for (const library of libraries) {
      const item = library.items.find((entry) => entry.id === itemId);
      if (!item) {
        continue;
      }
      if (!isVideoFile(item.fileName)) {
        throw new ForbiddenException({
          status: 'error',
          message: 'Este arquivo não pode ser reproduzido.',
        });
      }
      const roots = await this.allowedRoots();
      const fromRelative = path.resolve(library.rootPath, item.relativePath);
      const fromSource = item.sourceRelativePath
        ? path.resolve(library.rootPath, item.sourceRelativePath)
        : null;
      const mapped = mediaPathCandidates(item.absolutePath, {
        host:
          this.configService.get<string>('ATOMIX_MEDIA_HOST_1') ??
          process.env.ATOMIX_MEDIA_HOST_1,
        containerRoot:
          this.configService.get<string>('ATOMIX_CONTAINER_LIBRARY_ROOTS') ??
          this.configService.get<string>('ATOMIX_LIBRARY_ROOTS'),
      });
      const candidates = [
        fromSource,
        fromRelative,
        item.absolutePath,
        ...mapped,
      ].filter((value): value is string => Boolean(value));
      const allowed = [library.rootPath, ...roots, ...candidates];
      let checked: { ok: true; path: string } | { ok: false; message: string } = {
        ok: false,
        message: 'Arquivo inacessível.',
      };
      for (const candidate of candidates) {
        if (!isInsideRoots(candidate, allowed)) {
          continue;
        }
        checked = assertLibraryFile(candidate, allowed);
        if (checked.ok) {
          break;
        }
      }
      if (!checked.ok) {
        throw new NotFoundException({
          status: 'error',
          message:
            checked.message ||
            'Este arquivo não está disponível para reprodução. Confira se a pasta da biblioteca ainda existe neste computador.',
        });
      }
      return {
        fileName: item.fileName,
        path: checked.path,
        contentType: mediaContentType(item.fileName),
        title: item.title,
        season: item.season,
        episode: item.episode,
      };
    }
    throw new NotFoundException({
      status: 'error',
      message: 'Arquivo de reprodução não encontrado.',
    });
  }

  private async assertDisplayTargets(values: LibraryDisplayTarget[]) {
    const sections = (await this.appState.getState()).navigation?.sections ?? [];
    const known = new Set(sections.map((section) => `section:${section.id}`));
    for (const value of values) {
      if (isSectionDisplayTarget(value) && !known.has(value)) {
        throw new BadRequestException({
          status: 'error',
          message: 'Uma das páginas escolhidas não existe mais na navegação.',
        });
      }
    }
  }

  private async requirePath(rootPath: string) {
    const checked = assertLibraryPath(rootPath, await this.allowedRoots());
    if (!checked.ok) {
      throw new BadRequestException({ status: 'error', message: checked.message });
    }
    return checked.path;
  }

  private async ownedLibraries(): Promise<MediaLibraryRecord[]> {
    return this.store.list();
  }

  private async require(id: string) {
    const library = (await this.ownedLibraries()).find((item) => item.id === id);
    if (!library) {
      throw new NotFoundException({ status: 'error', message: 'Biblioteca não encontrada.' });
    }
    return library;
  }

  private async syncShelves() {
    const libraries = (await this.ownedLibraries()).map(toPublic);
    const state = await this.appState.getState();
    await this.appState.patchState({
      shelves: syncLibraryShelves(state.shelves, libraries),
    });
  }

  private async markScanning(id: string) {
    await this.store.update((libraries) => {
      const index = libraries.findIndex((item) => item.id === id);
      if (index < 0) {
        return libraries;
      }
      libraries[index] = {
        ...libraries[index],
        status: 'scanning',
        errorMessage: null,
        updatedAt: new Date().toISOString(),
      };
      return libraries;
    });
  }

  private queueScan(id: string) {
    if (this.jobs.has(id)) {
      return;
    }
    const job = this.runScan(id).finally(() => this.jobs.delete(id));
    this.jobs.set(id, job);
  }

  private async runScan(id: string) {
    const current = (await this.store.list()).find((item) => item.id === id);
    if (!current) {
      return;
    }
    await this.store.update((libraries) => {
      const index = libraries.findIndex((item) => item.id === id);
      if (index < 0) {
        return libraries;
      }
      libraries[index] = {
        ...libraries[index],
        status: 'scanning',
        errorMessage: null,
        updatedAt: new Date().toISOString(),
      };
      return libraries;
    });

    const scope = this.scanScope.get(id) ?? 'full';
    this.scanScope.delete(id);
    try {
      const scanned = await this.scanService.scan(current, scope, undefined, {
        allowIncomplete: incompleteMediaEnabled(
          this.configService.get<string>('ATOMIX_LIBRARY_INCOMPLETE_MEDIA') ??
            process.env.ATOMIX_LIBRARY_INCOMPLETE_MEDIA,
        ),
      });
      await this.store.update((libraries) => {
        const index = libraries.findIndex((item) => item.id === id);
        if (index < 0) {
          return libraries;
        }
        const latest = libraries[index];
        libraries[index] = {
          ...scanned,
          name: latest.name,
          enabled: latest.enabled,
          rootPath: latest.rootPath,
          displayTarget: latest.displayTarget,
          displayTargets: latest.displayTargets,
          slug: latest.slug,
        };
        return libraries;
      });
      this.artIndex = null;
      this.logger.log(`varredura concluída: ${id}; encontrados ${scanned.foundCount}, identificados ${scanned.matchedCount}`);
      this.activity.publish(id, 'varredura');
      this.artwork.backfill(id);
      void this.prepareLibraryDetails();
    } catch (error) {
      await this.store.update((libraries) => {
        const index = libraries.findIndex((item) => item.id === id);
        if (index < 0) {
          return libraries;
        }
        libraries[index] = {
          ...libraries[index],
          status: 'error',
          errorMessage:
            error instanceof Error
              ? error.message
              : 'Não foi possível varrer a pasta da biblioteca.',
          updatedAt: new Date().toISOString(),
        };
        return libraries;
      });
    }
  }
}

function libraryMatchesKind(libraryKind: LibraryKind, requested: LibraryKind) {
  return libraryKind === requested || libraryKind === 'both' || requested === 'both';
}

/** Executa async com concorrência limitada (probe de tamanho dos addons). */
async function mapPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
) {
  if (items.length === 0) {
    return;
  }
  const limit = Math.max(1, concurrency);
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index]!;
      index += 1;
      await worker(current);
    }
  });
  await Promise.all(runners);
}

function resolveDisplayTargets(
  kind: LibraryKind,
  values?: LibraryDisplayTarget[],
  fallback?: LibraryDisplayTarget,
): LibraryDisplayTarget[] {
  const raw = values?.length ? values : fallback ? [fallback] : [];
  const unique: LibraryDisplayTarget[] = [];
  for (const value of raw) {
    if (kind === 'movie' && value === 'series') {
      throw new BadRequestException({
        status: 'error',
        message: 'Uma biblioteca de filmes não pode ser exibida na página de séries.',
      });
    }
    if (kind === 'series' && value === 'movies') {
      throw new BadRequestException({
        status: 'error',
        message: 'Uma biblioteca de séries não pode ser exibida na página de filmes.',
      });
    }
    if (!isSectionDisplayTarget(value) && value !== 'home' && value !== 'movies' && value !== 'series' && value !== 'own') {
      continue;
    }
    if (!unique.includes(value)) {
      unique.push(value);
    }
  }
  if (unique.length === 0) {
    unique.push(kind === 'series' ? 'series' : 'movies');
  }
  return unique;
}

function primaryOf(targets: LibraryDisplayTarget[]): LibraryDisplayTarget {
  if (targets.includes('own') && targets.every((item) => item === 'own')) {
    return 'own';
  }
  if (targets.includes('own')) {
    return 'own';
  }
  return targets[0] ?? 'home';
}

function toPublic(library: MediaLibraryRecord): LibraryPublic {
  return {
    id: library.id,
    name: library.name,
    kind: library.kind,
    rootPath: library.rootPath,
    displayTarget: library.displayTarget,
    displayTargets: library.displayTargets ?? [library.displayTarget],
    slug: library.slug,
    enabled: library.enabled !== false,
    status: library.status,
    errorMessage: library.errorMessage,
    foundCount: library.foundCount,
    matchedCount: library.matchedCount,
    pendingCount: library.pendingCount,
    lastScanAt: library.lastScanAt,
    createdAt: library.createdAt,
    updatedAt: library.updatedAt,
    itemCount: library.items.length,
  };
}

function toItemPublic(item: MediaLibraryRecord['items'][number]): LibraryItemPublic {
  const { absolutePath: _hidden, localArtwork: _art, ...rest } = item;
  return rest;
}

function scoreUrls(art: ArtworkUrls) {
  return [art.posterUrl, art.backdropUrl, art.logoUrl, art.bannerUrl, art.landscapeUrl].filter(
    Boolean,
  ).length;
}

function existingFile(filePath: string | null | undefined) {
  return filePath && existsSync(filePath) ? filePath : null;
}

function fileVersion(filePath: string | null | undefined) {
  if (!filePath) {
    return null;
  }
  try {
    return String(Math.round(statSync(filePath).mtimeMs));
  } catch {
    return null;
  }
}

type ArtworkUrls = {
  posterUrl: string | null;
  backdropUrl: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  landscapeUrl: string | null;
};

function normalizeGroup(title: string) {
  return title.trim().toLowerCase();
}

function folderLabel(root: string) {
  return path.basename(root) || root;
}

function missingRootsMessage() {
  return (
    'Nenhuma pasta autorizada no servidor. Autorize um diretório em Configurações → Biblioteca ou defina ATOMIX_LIBRARY_ROOTS / MEDIA_LIBRARY_PATH no arquivo .env da API (apps/api/.env), com um caminho absoluto que o processo do backend consiga ler. Exemplo no Windows: D:\\Midia'
  );
}
