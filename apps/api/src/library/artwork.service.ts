import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { open, readdir, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppStateService } from '../experience/app-state.service.js';
import { TmdbService } from '../catalog/tmdb.service.js';
import { FfmpegService } from './ffmpeg.service.js';
import { LibraryStoreService } from './library-store.service.js';
import { libraryFileCandidates, mediaPathCandidates } from './path-aliases.js';
import { LibraryFileRecord, MediaLibraryRecord } from './library.types.js';
import {
  artworkMatchIsConfident,
  chooseRemoteArtwork,
  classifyArtworkName,
  cachedEpisodeStillName,
  contentDirectory,
  downloadName,
  episodeStillFileName,
  isEpisodeStillName,
  planArtwork,
  seasonDirectory,
  seriesDirectory,
  sniffImage,
  type ArtworkKind,
  type ArtworkPlan,
} from './artwork.js';

const DOWNLOADABLE: ArtworkKind[] = ['poster', 'backdrop', 'logo', 'landscape'];

@Injectable()
export class ArtworkService implements OnModuleInit {
  private readonly logger = new Logger(ArtworkService.name);
  private readonly running = new Set<string>();
  private readonly queued = new Map<string, Set<string> | null>();

  constructor(
    private readonly store: LibraryStoreService,
    private readonly tmdb: TmdbService,
    private readonly appState: AppStateService,
    private readonly ffmpeg: FfmpegService,
  ) {}

  onModuleInit() {
    void this.store
      .list()
      .then((libraries) => {
        for (const library of libraries) {
          if (library.enabled !== false) {
            this.backfill(library.id);
          }
        }
      })
      .catch(() => undefined);
  }

  backfill(libraryId: string, focus?: string[]) {
    const current = this.queued.get(libraryId);
    if (current === null || !focus) {
      this.queued.set(libraryId, null);
    } else {
      const next = current ?? new Set<string>();
      for (const item of focus) {
        next.add(item.replace(/\\/g, '/'));
      }
      this.queued.set(libraryId, next);
    }
    this.kick(libraryId);
  }

  private kick(libraryId: string) {
    if (this.running.has(libraryId)) {
      return;
    }
    this.running.add(libraryId);
    void this.pump(libraryId)
      .catch((error) => {
        this.logger.warn(
          error instanceof Error ? error.message : 'falha ao buscar artes da biblioteca',
        );
      })
      .finally(() => {
        this.running.delete(libraryId);
        if (this.queued.has(libraryId)) {
          this.kick(libraryId);
        }
      });
  }

  private async pump(libraryId: string) {
    while (this.queued.has(libraryId)) {
      const focus = this.queued.get(libraryId);
      this.queued.delete(libraryId);
      await this.run(libraryId, focus ? [...focus] : null);
    }
  }

  async describeFile(item: LibraryFileRecord, root: string, sharedFolder = false) {
    const episode = item.season != null;
    const seriesDir = episode ? seriesDirectory(root, item.relativePath) : null;
    const seasonDir = episode ? seasonDirectory(root, item.relativePath) : null;
    const movieDir = episode ? null : contentDirectory(root, item.absolutePath);
    const ownDir = path.resolve(path.dirname(item.absolutePath));
    const stem = path.parse(item.fileName).name;
    const show = seriesDir
      ? await this.inspect(seriesDir, undefined, true)
      : movieDir
        ? await this.inspect(movieDir, stem, !sharedFolder)
        : await this.inspect(ownDir, stem, false);
    const season = seasonDir ? await this.inspect(seasonDir, undefined, true) : null;
      const episodeArt = episode ? await this.inspect(ownDir, stem, false, true) : null;
    const stored = item.localArtwork ?? {};
    const preferred = stored.preferred ?? {};
    return {
      poster: preferred.poster ?? show.paths.poster ?? stored.poster ?? null,
      backdrop: preferred.backdrop ?? show.paths.backdrop ?? stored.backdrop ?? null,
      logo: preferred.logo ?? show.paths.logo ?? stored.logo ?? null,
      banner: preferred.banner ?? show.paths.banner ?? stored.banner ?? null,
      landscape:
        preferred.landscape ??
        show.paths.landscape ??
        stored.landscape ??
        episodeArt?.paths.landscape ??
        null,
      seasonPoster: preferred.seasonPoster ?? season?.paths.poster ?? stored.seasonPoster ?? null,
      extraBackdrops: show.extraBackdrops.length
        ? show.extraBackdrops
        : stored.extraBackdrops ?? [],
      notes: [...(show.invalid.length ? [`Imagem local inválida: ${show.invalid.join(', ')}`] : []), ...(stored.notes ?? [])],
    };
  }

  private async run(libraryId: string, focus: string[] | null = null) {
    const state = await this.appState.getState();
    if (state.images.downloadArtwork === false) {
      return;
    }
    const saveToFolder = state.images.saveArtworkToFolder !== false;
    const library = (await this.store.list()).find((item) => item.id === libraryId);
    if (!library) {
      return;
    }
    const groups = this.groupsFor(library).filter((group) => {
      if (!focus?.length) {
        return true;
      }
      return group.items.some((item) => {
        const relative = item.relativePath.replace(/\\/g, '/');
        return focus.some(
          (prefix) => relative === prefix || relative.startsWith(`${prefix}/`) || prefix.startsWith(`${relative}/`),
        );
      });
    });
    let reportedWriteFailure = false;
    for (const group of groups) {
      try {
        const writeError = await this.fillGroup(library, group, saveToFolder);
        if (writeError && !reportedWriteFailure) {
          reportedWriteFailure = true;
          this.logger.warn(
            `a pasta da biblioteca não aceita gravação (${writeError}). As imagens permanecem no cache até essa pasta permitir escrita.`,
          );
        }
      } catch (error) {
        this.logger.warn(
          error instanceof Error ? error.message : `arte não baixada para um grupo da biblioteca`,
        );
      }
    }
    await this.fillEpisodeStills(library, saveToFolder);
  }

  async savePreferredBytes(key: string, bytes: Buffer) {
    const format = sniffImage(bytes);
    if (!format || !/^[a-z0-9-]{8,80}$/i.test(key)) {
      return null;
    }
    const extension = format === 'jpeg' ? 'jpg' : format;
    const destination = path.join(
      this.appState.dataDir(),
      'cache',
      'artwork',
      'chosen',
      `${key}.${extension}`,
    );
    await writeAtomic(destination, bytes);
    return destination;
  }

  async replaceInFolder(
    library: { rootPath: string },
    item: LibraryFileRecord,
    kind: string,
    bytes: Buffer,
    scope?: string,
  ) {
    const format = sniffImage(bytes);
    if (!format) {
      throw new Error('imagem inválida');
    }
    const env = this.mediaEnv();
    const root = mediaPathCandidates(library.rootPath, env).find((candidate) =>
      existsSync(candidate),
    );
    if (!root) {
      throw new Error('pasta da biblioteca indisponível');
    }
    const visible =
      libraryFileCandidates(library.rootPath, item.relativePath, item.absolutePath, env).find(
        (candidate) => existsSync(candidate),
      ) ?? this.visibleFile(item);
    const extension = format === 'jpeg' ? 'jpg' : format;
    let directory: string | null = null;
    let fileName: string | null = null;
    if (kind === 'still' || scope === 'episode') {
      directory = path.dirname(visible);
      fileName = `${path.parse(item.fileName).name}-thumb.${extension}`;
    } else if (kind === 'seasonPoster' || scope === 'season') {
      directory = seasonDirectory(root, item.relativePath);
      fileName = downloadName('poster', format);
    } else if (scope === 'series' || item.season != null) {
      directory = seriesDirectory(root, item.relativePath);
      fileName = artworkKindName(kind, format);
    } else {
      directory = contentDirectory(root, visible);
      fileName = artworkKindName(kind, format);
    }
    if (!directory || !fileName) {
      throw new Error('não há pasta própria para esta imagem');
    }
    const destination = path.resolve(directory, fileName);
    if (!isInside(destination, root)) {
      throw new Error('destino fora da biblioteca');
    }
    if (await writeAccess(directory)) {
      throw new Error('pasta sem permissão de escrita');
    }
    try {
      await writeAtomic(destination, bytes);
    } catch (error) {
      await rm(`${destination}.part`, { force: true }).catch(() => undefined);
      throw error;
    }
    await retireReplacedArtwork(directory, destination, kind, item.fileName);
    return destination;
  }

  async episodeStillPath(item: LibraryFileRecord) {
    const preferred = item.localArtwork?.preferred?.still;
    if (preferred && (await fileIsImage(preferred))) {
      return preferred;
    }
    const directory = path.dirname(item.absolutePath);
    const stem = path.parse(item.fileName).name;
    for (const suffix of ['-thumb', '']) {
      for (const extension of ['.jpg', '.jpeg', '.png', '.webp']) {
        const candidate = path.join(directory, `${stem}${suffix}${extension}`);
        if (await fileIsImage(candidate)) {
          return candidate;
        }
      }
    }
    const stored = item.localArtwork?.still;
    if (stored && (await fileIsImage(stored))) {
      return stored;
    }
    return null;
  }

  async ensureEpisodeStills(
    libraryId: string,
    items: LibraryFileRecord[],
    remote: Array<{ episode: number; stillPath: string | null }>,
    tmdbId: number,
    season: number,
  ) {
    const state = await this.appState.getState();
    const seasonItems = items.filter(
      (item) => item.season === season && item.episode != null,
    );
    if (state.images.downloadArtwork === false) {
      return this.foundEpisodeStills(seasonItems);
    }
    const saveToFolder = state.images.saveArtworkToFolder !== false;
    const byEpisode = new Map(
      remote
        .filter((item) => item.stillPath)
        .map((item) => [item.episode, item.stillPath as string]),
    );
    const byItem = new Map<string, string>();
    const cached = new Map<number, string>();

    for (const item of seasonItems) {
      const episode = item.episode as number;
      const saved = await this.saveEpisodeStill(
        item,
        byEpisode.get(episode) ?? null,
        saveToFolder,
        tmdbId,
      );
      if (saved) {
        byItem.set(item.id, saved);
        await this.remember(libraryId, [item], { still: saved });
      }
    }

    for (const [episode, stillPath] of byEpisode) {
      if (seasonItems.some((item) => item.episode === episode && byItem.has(item.id))) {
        continue;
      }
      const saved = await this.saveCachedStill(tmdbId, season, episode, stillPath);
      if (saved) {
        cached.set(episode, saved);
      }
    }

    return { byItem, cached };
  }

  private async fillGroup(
    library: MediaLibraryRecord,
    group: ArtworkGroup,
    saveToFolder: boolean,
  ) {
    const sample = group.items[0];
    if (!sample?.tmdbId) {
      await this.note(library.id, group.items, 'Identificação inconclusiva; nenhuma arte externa foi baixada.');
      return null;
    }
    const roommates = group.directory
      ? library.items.filter(
          (item) =>
            path.resolve(path.dirname(item.absolutePath)) ===
            path.resolve(group.directory as string),
        ).length
      : 0;
    const sidecarStem =
      sample.season == null && roommates > 1 ? path.parse(sample.fileName).name : null;
    const targetDir = group.directory;
    const preferred = sample.localArtwork?.preferred ?? {};
    const folder = targetDir
      ? await this.inspect(targetDir, sidecarStem ?? undefined, roommates <= 1)
      : null;
    const writeError = targetDir && saveToFolder ? await writeAccess(targetDir) : null;
    const writable = Boolean(targetDir) && saveToFolder && writeError == null;
    const saved: Partial<Record<ArtworkKind, string>> = {};
    const folderPoster = folder?.paths.poster ?? null;
    const missing = {
      poster: !preferred.poster && !folderPoster,
      backdrop: !preferred.backdrop && !folder?.paths.backdrop,
      logo: !preferred.logo && !folder?.paths.logo,
      landscape: !preferred.landscape && !folder?.paths.landscape,
    };
    if (writable && targetDir) {
      for (const kind of ['poster', 'backdrop', 'logo', 'landscape'] as const) {
        if (!missing[kind]) {
          continue;
        }
        const copied = await this.copyCachedArtwork(sample, kind, targetDir, sidecarStem);
        if (copied) {
          saved[kind] = copied;
          missing[kind] = false;
        }
      }
    }
    const needsRemote = missing.poster || missing.backdrop || missing.logo || missing.landscape;
    const remote = needsRemote ? await this.remoteArtwork(sample) : null;
    if (needsRemote && !remote) {
      if (Object.keys(saved).length > 0) {
        await this.remember(library.id, group.items, saved);
      }
      this.logger.warn(`imagens externas indisponíveis para ${sample.title}`);
      return writeError;
    }

    if (missing.poster && !sidecarStem) {
      const embedded = await this.embeddedPoster(sample, targetDir, writable);
      if (embedded) {
        saved.poster = embedded;
      }
    }

    if (missing.poster && !saved.poster && remote?.poster) {
      const file = await this.saveRemote(
        remote.poster,
        'poster',
        targetDir,
        writable,
        sample,
        currentHasFile(targetDir, sidecarName(sidecarStem, 'poster.jpg')),
        sidecarStem,
      );
      if (file) {
        saved.poster = file;
      }
    }

    if (missing.backdrop && remote?.backdrop) {
      const file = await this.saveRemote(
        remote.backdrop,
        'backdrop',
        targetDir,
        writable,
        sample,
        currentHasFile(targetDir, sidecarName(sidecarStem, 'backdrop.jpg')),
        sidecarStem,
      );
      if (file) {
        saved.backdrop = file;
      }
    }

    for (const [index, filePath] of (remote?.backdrops ?? []).slice(1, 3).entries()) {
      const name = `backdrop-${index + 1}.jpg`;
      if (!targetDir || sidecarStem || currentHasFile(targetDir, name) || !writable) {
        continue;
      }
      const savedExtra = await this.saveNamed(tmdbImageUrl(filePath), path.join(targetDir, name));
      if (savedExtra) {
        saved.backdrop = saved.backdrop ?? path.join(targetDir, name);
      }
    }

    if (missing.landscape && remote?.landscape) {
      const file = await this.saveRemote(
        remote.landscape,
        'landscape',
        targetDir,
        writable,
        sample,
        currentHasFile(targetDir, sidecarName(sidecarStem, 'landscape.jpg')),
        sidecarStem,
      );
      if (file) {
        saved.landscape = file;
      }
    }

    if (missing.logo && remote?.logo) {
      const file = await this.saveRemote(
        remote.logo,
        'logo',
        targetDir,
        writable,
        sample,
        false,
        sidecarStem,
      );
      if (file) {
        saved.logo = file;
      }
    }

    if (group.seasonDir && group.seasonNumber != null && !preferred.seasonPoster && !currentHasFile(group.seasonDir, 'poster.jpg')) {
      const seasonPoster = await this.seasonPoster(sample.tmdbId, group.seasonNumber);
      if (seasonPoster && !currentHasFile(group.seasonDir, 'poster.jpg')) {
        const seasonWritable = saveToFolder && (await writeAccess(group.seasonDir)) == null;
        const file = seasonWritable
          ? await this.saveNamed(tmdbImageUrl(seasonPoster), path.join(group.seasonDir, 'poster.jpg'))
          : null;
        if (file) {
          await this.remember(library.id, group.items, { seasonPoster: file });
        }
      }
    }

    if (Object.keys(saved).length > 0) {
      this.logger.log(
        `imagens de ${sample.title} salvas na pasta da mídia: ${Object.keys(saved).join(', ')}`,
      );
      await this.remember(library.id, group.items, saved);
    }
    return writeError;
  }

  private async remoteArtwork(item: LibraryFileRecord) {
    if (!item.tmdbId) {
      return null;
    }
    try {
      const payload = (await (item.season != null
        ? this.tmdb.getTv(item.tmdbId)
        : this.tmdb.getMovie(item.tmdbId))) as {
        title?: string;
        name?: string;
        release_date?: string;
        first_air_date?: string;
        images?: {
          posters?: Array<{ file_path?: string | null; iso_639_1?: string | null; vote_average?: number | null }>;
          backdrops?: Array<{ file_path?: string | null; iso_639_1?: string | null; width?: number | null }>;
          logos?: Array<{ file_path?: string | null; iso_639_1?: string | null; vote_average?: number | null }>;
        };
      };
      const remoteTitle = payload.title || payload.name || '';
      const remoteYear = (payload.release_date || payload.first_air_date || '').slice(0, 4) || null;
      let images = payload.images ?? {};
      const hasImages = Boolean(images.posters?.length || images.backdrops?.length || images.logos?.length);
      if (!hasImages) {
        images = (await (item.season != null
          ? this.tmdb.getTvImages(item.tmdbId)
          : this.tmdb.getMovieImages(item.tmdbId))) as typeof images;
      }
      if (!artworkMatchIsConfident(item.title, item.year, remoteTitle, remoteYear)) {
        this.logger.warn(
          `imagens do TMDB ${item.tmdbId} seguiram para "${item.title}" mesmo com diferença na fonte ("${remoteTitle}", ${remoteYear ?? 'sem ano'})`,
        );
      }
      return chooseRemoteArtwork(images ?? {});
    } catch (error) {
      this.logger.warn(
        `metadados de imagem indisponíveis para ${item.title}: ${error instanceof Error ? error.message : 'falha externa'}`,
      );
      return null;
    }
  }

  private async seasonPoster(tmdbId: number, season: number) {
    try {
      const payload = (await this.tmdb.getTvSeason(tmdbId, season)) as { poster_path?: string | null };
      return payload.poster_path || null;
    } catch {
      return null;
    }
  }

  private async embeddedPoster(
    item: LibraryFileRecord,
    directory: string | null,
    writable: boolean,
  ) {
    if (!directory || !writable || existsSync(path.join(directory, 'poster.jpg'))) {
      return null;
    }
    const temp = path.join(os.tmpdir(), `atomix-art-${Date.now()}.jpg`);
    const extracted = await this.ffmpeg.extractAttachedPicture(item.absolutePath, temp);
    if (!extracted) {
      return null;
    }
    const bytes = await readFile(temp).catch(() => null);
    if (!bytes || !sniffImage(bytes)) {
      return null;
    }
    const destination = path.join(directory, 'poster.jpg');
    if (existsSync(destination)) {
      return null;
    }
    await rename(temp, destination).catch(async () => {
      await writeFile(destination, bytes);
    });
    return destination;
  }

  private async saveRemote(
    filePath: string,
    kind: ArtworkKind,
    directory: string | null,
    writable: boolean,
    item: LibraryFileRecord,
    blocked: boolean,
    sidecarStem: string | null = null,
  ) {
    if (!DOWNLOADABLE.includes(kind)) {
      return null;
    }
    const url = tmdbImageUrl(filePath);
    if (writable && directory && !blocked) {
      const copied = await this.copyCachedArtwork(item, kind, directory, sidecarStem);
      if (copied) {
        return copied;
      }
      const response = await this.fetchBytes(url);
      if (!response) {
        return null;
      }
      const format = sniffImage(response);
      if (!format) {
        return null;
      }
      const name = sidecarName(sidecarStem, downloadName(kind, format) ?? '');
      if (!name || existsSync(path.join(directory, name))) {
        return name && existsSync(path.join(directory, name)) ? path.join(directory, name) : null;
      }
      const destination = path.join(directory, name);
      await writeAtomic(destination, response);
      return destination;
    }
    const cached = await this.saveCache(item, kind, url);
    return cached;
  }

  private async saveNamed(url: string, destination: string) {
    if (existsSync(destination)) {
      return null;
    }
    const bytes = await this.fetchBytes(url);
    if (!bytes || !sniffImage(bytes)) {
      return null;
    }
    await writeAtomic(destination, bytes);
    return destination;
  }

  private async copyCachedArtwork(
    item: LibraryFileRecord,
    kind: ArtworkKind,
    directory: string,
    sidecarStem: string | null,
  ) {
    const cached = await this.cachedArtworkFile(item, kind);
    if (!cached) {
      return null;
    }
    const bytes = await readFile(cached);
    const format = sniffImage(bytes);
    if (!format) {
      return null;
    }
    const name = sidecarName(sidecarStem, downloadName(kind, format) ?? '');
    if (!name) {
      return null;
    }
    const destination = path.join(directory, name);
    if (await fileIsImage(destination)) {
      return destination;
    }
    if (existsSync(destination)) {
      this.logger.warn(
        `a imagem ${kind} de ${item.title} já existe na pasta e não foi substituída`,
      );
      return null;
    }
    await writeAtomic(destination, bytes);
    return destination;
  }

  private async cachedArtworkFile(item: LibraryFileRecord, kind: ArtworkKind) {
    if (!item.tmdbId) {
      return null;
    }
    const folder = path.join(
      this.appState.dataDir(),
      'cache',
      'artwork',
      item.season != null ? 'series' : 'movie',
      String(item.tmdbId),
    );
    const names =
      kind === 'logo'
        ? ['logo.png', 'logo.webp']
        : [`${kind}.jpg`, `${kind}.png`, `${kind}.webp`];
    for (const name of names) {
      const candidate = path.join(folder, name);
      if (await fileIsImage(candidate)) {
        return candidate;
      }
    }
    const stored = item.localArtwork?.[kind];
    if (stored && stored.replace(/\\/g, '/').includes('/cache/artwork') && (await fileIsImage(stored))) {
      return stored;
    }
    return null;
  }

  private async saveCache(item: LibraryFileRecord, kind: ArtworkKind, url: string) {
    const bytes = await this.fetchBytes(url);
    const format = bytes ? sniffImage(bytes) : null;
    if (!bytes || !format) {
      return null;
    }
    const name = downloadName(kind, format);
    if (!name || !item.tmdbId) {
      return null;
    }
    const destination = path.join(
      this.appState.dataDir(),
      'cache',
      'artwork',
      item.season != null ? 'series' : 'movie',
      String(item.tmdbId),
      name,
    );
    if (existsSync(destination)) {
      return destination;
    }
    await writeAtomic(destination, bytes);
    return destination;
  }

  private async fetchBytes(url: string) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        this.logger.warn(`download de imagem recusado com status ${response.status}`);
        return null;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      return sniffImage(bytes) ? bytes : null;
    } catch (error) {
      this.logger.warn(
        `falha ao baixar imagem: ${error instanceof Error ? error.message : 'rede indisponível'}`,
      );
      return null;
    }
  }

  cachedEpisodeStillPath(tmdbId: number, season: number, episode: number) {
    if (!Number.isInteger(tmdbId) || !Number.isInteger(season) || !Number.isInteger(episode)) {
      return null;
    }
    return path.join(
      this.appState.dataDir(),
      'cache',
      'artwork',
      'series',
      String(tmdbId),
      cachedEpisodeStillName(season, episode),
    );
  }

  private async foundEpisodeStills(items: LibraryFileRecord[]) {
    const byItem = new Map<string, string>();
    const cached = new Map<number, string>();
    for (const item of items) {
      const existing = await this.episodeStillPath(item);
      if (existing) {
        byItem.set(item.id, existing);
      }
    }
    return { byItem, cached };
  }

  private async fillEpisodeStills(library: MediaLibraryRecord, saveToFolder: boolean) {
    const seasons = new Map<string, Map<number, string | null>>();
    for (const item of library.items) {
      if (item.tmdbId == null || item.season == null || item.episode == null) {
        continue;
      }
      const visible = { ...item, absolutePath: this.visibleFile(item) };
      const folderStill = path.join(
        path.dirname(visible.absolutePath),
        episodeStillFileName(item.fileName),
      );
      if (await fileIsImage(folderStill)) {
        if (item.localArtwork?.still !== folderStill) {
          await this.remember(library.id, [item], { still: folderStill });
        }
        continue;
      }
      const existing = await this.episodeStillPath(item);
      const cachedOnly = Boolean(existing?.replace(/\\/g, '/').includes('/cache/artwork'));
      if (existing && (!saveToFolder || !cachedOnly)) {
        if (item.localArtwork?.still !== existing) {
          await this.remember(library.id, [item], { still: existing });
        }
        continue;
      }
      const key = `${item.tmdbId}:${item.season}`;
      if (!seasons.has(key)) {
        seasons.set(key, await this.remoteEpisodeStills(item.tmdbId, item.season));
      }
      const stillPath = seasons.get(key)?.get(item.episode) ?? null;
      if (!stillPath) {
        continue;
      }
      const saved = await this.saveEpisodeStill(visible, stillPath, saveToFolder, item.tmdbId);
      if (saved) {
        await this.remember(library.id, [item], { still: saved });
      }
    }
  }

  private async remoteEpisodeStills(tmdbId: number, season: number) {
    const found = new Map<number, string | null>();
    try {
      const payload = (await this.tmdb.getTvSeason(tmdbId, season)) as {
        episodes?: Array<{ episode_number?: number; still_path?: string | null }>;
      };
      for (const episode of payload.episodes ?? []) {
        if (typeof episode.episode_number === 'number') {
          found.set(episode.episode_number, episode.still_path ?? null);
        }
      }
    } catch {
      return found;
    }
    return found;
  }

  private async saveEpisodeStill(
    item: LibraryFileRecord,
    stillPath: string | null,
    saveToFolder: boolean,
    tmdbId: number,
  ) {
    const preferred = item.localArtwork?.preferred?.still;
    if (preferred && (await fileIsImage(preferred))) {
      return preferred;
    }
    const directory = path.dirname(this.visibleFile(item));
    const destination = path.join(directory, episodeStillFileName(item.fileName));
    if (await fileIsImage(destination)) {
      return destination;
    }
    if (existsSync(destination)) {
      this.logger.warn(`a miniatura de ${item.title} já existe e não foi substituída`);
      return null;
    }
    if (item.episode != null && item.season != null && saveToFolder && (await writeAccess(directory)) == null) {
      const cached = this.cachedEpisodeStillPath(tmdbId, item.season, item.episode);
      if (cached && (await fileIsImage(cached))) {
        const bytes = await readFile(cached);
        if (sniffImage(bytes)) {
          await writeAtomic(destination, bytes);
          return destination;
        }
      }
    }
    if (!stillPath || item.episode == null || item.season == null) {
      return null;
    }
    if (saveToFolder && (await writeAccess(directory)) == null) {
      const saved = await this.saveNamed(tmdbImageUrl(stillPath, 'w780'), destination);
      if (saved) {
        return saved;
      }
    }
    return this.saveCachedStill(tmdbId, item.season, item.episode, stillPath);
  }

  private async saveCachedStill(
    tmdbId: number,
    season: number,
    episode: number,
    stillPath: string,
  ) {
    const destination = this.cachedEpisodeStillPath(tmdbId, season, episode);
    if (!destination) {
      return null;
    }
    if (existsSync(destination)) {
      return destination;
    }
    return this.saveNamed(tmdbImageUrl(stillPath, 'w780'), destination);
  }

  private async inspect(
    directory: string,
    stem: string | undefined,
    allowFolderArt: boolean,
    episodeStill = false,
  ) {
    let names: string[] = [];
    try {
      names = await readdir(directory);
    } catch {
      return { paths: {} as Partial<Record<ArtworkKind, string>>, extraBackdrops: [] as string[], invalid: [] as string[], plan: emptyPlan() };
    }
    const files: Array<{ name: string; valid: boolean }> = [];
    for (const name of names) {
      if (!classifyArtworkName(name, stem)) {
        continue;
      }
      files.push({ name, valid: await fileIsImage(path.join(directory, name)) });
    }
    const plan = planArtwork(files, { stem, allowFolderArt, episodeStill });
    const paths: Partial<Record<ArtworkKind, string>> = {};
    for (const kind of Object.keys(plan.found) as ArtworkKind[]) {
      const name = plan.found[kind];
      if (name) {
        paths[kind] = path.join(directory, name);
      }
    }
    return {
      paths,
      extraBackdrops: plan.extraBackdrops.map((name) => path.join(directory, name)),
      invalid: plan.invalid,
      plan,
    };
  }

  private mediaEnv() {
    return {
      host: process.env.ATOMIX_MEDIA_HOST_1,
      containerRoot:
        process.env.ATOMIX_CONTAINER_LIBRARY_ROOTS ?? process.env.ATOMIX_LIBRARY_ROOTS,
    };
  }

  private visibleFile(item: LibraryFileRecord) {
    if (existsSync(item.absolutePath)) {
      return item.absolutePath;
    }
    for (const candidate of mediaPathCandidates(item.absolutePath, this.mediaEnv())) {
      if (existsSync(candidate)) {
        return candidate;
      }
    }
    return item.absolutePath;
  }

  private groupsFor(library: MediaLibraryRecord) {
    const env = this.mediaEnv();
    const root =
      mediaPathCandidates(library.rootPath, env).find((candidate) => existsSync(candidate)) ??
      library.rootPath;
    return groupLibrary(library, root, (item) => {
      const found = libraryFileCandidates(
        library.rootPath,
        item.relativePath,
        item.absolutePath,
        env,
      ).find((candidate) => existsSync(candidate));
      return found ?? this.visibleFile(item);
    });
  }

  private async remember(
    libraryId: string,
    items: LibraryFileRecord[],
    patch: LibraryFileRecord['localArtwork'],
  ) {
    const ids = new Set(items.map((item) => item.id));
    await this.store.update((libraries) => {
      const library = libraries.find((item) => item.id === libraryId);
      if (!library) {
        return libraries;
      }
      library.items = library.items.map((item) =>
        ids.has(item.id)
          ? { ...item, localArtwork: { ...item.localArtwork, ...patch } }
          : item,
      );
      library.updatedAt = new Date().toISOString();
      return libraries;
    });
  }

  private async note(libraryId: string, items: LibraryFileRecord[], message: string) {
    await this.remember(
      libraryId,
      items,
      { notes: [message] },
    );
  }
}

function groupLibrary(library: MediaLibraryRecord, root: string, filePath: (item: LibraryFileRecord) => string) {
  const groups = new Map<string, ArtworkGroup>();
  for (const item of library.items) {
    const episode = item.season != null;
    const visible = filePath(item);
    const directory = episode
      ? seriesDirectory(root, item.relativePath)
      : contentDirectory(root, visible);
    const key = `${episode ? 'series' : 'movie'}:${item.tmdbId ?? item.id}:${directory}`;
    const current = groups.get(key) ?? {
      key,
      directory,
      seasonDir: episode ? seasonDirectory(root, item.relativePath) : null,
      seasonNumber: item.season,
      items: [],
    };
    current.items.push({ ...item, absolutePath: visible });
    groups.set(key, current);
  }
  return [...groups.values()];
}

function sidecarName(stem: string | null, name: string) {
  if (!name) {
    return '';
  }
  return stem ? `${stem}-${name}` : name;
}

function currentHasFile(directory: string | null, name: string) {
  return Boolean(directory) && existsSync(path.join(directory as string, name));
}

function emptyPlan(): ArtworkPlan {
  return { found: {}, extraBackdrops: [], invalid: [], missing: [] };
}

async function fileIsImage(filePath: string) {
  try {
    const handle = await open(filePath, 'r');
    try {
      const bytes = Buffer.alloc(16);
      await handle.read(bytes, 0, 16, 0);
      return Boolean(sniffImage(bytes));
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

async function writeAccess(directory: string) {
  const probe = path.join(directory, `.atomix-write-${process.pid}`);
  try {
    await writeFile(probe, 'ok');
    const { rm } = await import('node:fs/promises');
    await rm(probe, { force: true });
    return null;
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error ? String(error.code) : 'erro';
    return code;
  }
}

function artworkKindName(kind: string, format: 'jpeg' | 'png' | 'webp') {
  if (kind !== 'poster' && kind !== 'backdrop' && kind !== 'logo' && kind !== 'banner' && kind !== 'landscape') {
    return null;
  }
  return downloadName(kind, format);
}

function isInside(file: string, root: string) {
  const target = path.resolve(file);
  const base = path.resolve(root);
  return target === base || target.startsWith(`${base}${path.sep}`);
}

async function retireReplacedArtwork(
  directory: string,
  destination: string,
  kind: string,
  videoFileName: string,
) {
  const names = await readdir(directory).catch(() => [] as string[]);
  const kept = path.resolve(destination);
  const artworkKind = kind === 'seasonPoster' ? 'poster' : kind;
  for (const name of names) {
    const full = path.resolve(directory, name);
    const sameFile =
      process.platform === 'win32'
        ? full.toLowerCase() === kept.toLowerCase()
        : full === kept;
    if (sameFile || !isInside(full, directory)) {
      continue;
    }
    const replacesStill =
      (kind === 'still' || kind === 'episode') && isEpisodeStillName(name, videoFileName);
    const classified = classifyArtworkName(name);
    const replacesArtwork =
      classified?.kind === artworkKind && classified.extraIndex == null;
    if (!replacesStill && !replacesArtwork) {
      continue;
    }
    await rm(full, { force: true }).catch(() => undefined);
  }
}

async function writeAtomic(destination: string, bytes: Buffer) {
  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.part`;
  await writeFile(temporary, bytes);
  await rename(temporary, destination);
}

function tmdbImageUrl(filePath: string, size: 'original' | 'w780' = 'original') {
  const normalized = filePath.startsWith('/') ? filePath : `/${filePath}`;
  return `https://image.tmdb.org/t/p/${size}${normalized}`;
}


type ArtworkGroup = {
  key: string;
  directory: string | null;
  seasonDir: string | null;
  seasonNumber: number | null;
  items: LibraryFileRecord[];
};
