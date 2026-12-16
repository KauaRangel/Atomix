import { Injectable, Logger } from '@nestjs/common';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CatalogService } from '../catalog/catalog.service.js';
import { CatalogItem, CatalogMediaType } from '../catalog/catalog.types.js';
import { isVideoFile, parseMediaFromPath } from './filename-parse.js';
import { filesystemAvailabilityProvider } from './filesystem-availability.provider.js';
import {
  canonicalRelativePath,
  hasIncompleteTempSuffix,
  incompleteMediaEnabled,
  isIncompleteVideoCandidate,
  stableLibraryFileId,
} from './incomplete-media.js';
import { isTrickplayDirectory } from './trickplay-plan.js';
import { discardTrickplay, discardTrickplayCache } from './trickplay-files.js';
import {
  buildSearchQueries,
  pickConfidentMatch,
  titleSimilarity,
  type IdentifyQuery,
  type RankedCandidate,
} from './identify.js';
import {
  factsFromCatalogItem,
  fileStillArriving,
  fileUnchanged,
  onlyFileBytesChanged,
  readNfoFields,
} from './local-facts.js';
import { lockedFields } from './media-edit.js';
import { LibraryFileRecord, LibraryKind, MediaLibraryRecord } from './library.types.js';

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '$recycle.bin',
  'system volume information',
  '@eadir',
  '#recycle',
]);
const MAX_FILES = 2000;
const MAX_DEPTH = 8;

@Injectable()
export class LibraryScanService {
  private readonly logger = new Logger(LibraryScanService.name);

  constructor(private readonly catalog: CatalogService) {}

  async scan(
    library: MediaLibraryRecord,
    scope: 'full' | 'new' | 'reconcile' = 'full',
    focus?: string[],
    options?: { trustedStable?: boolean; allowIncomplete?: boolean },
  ): Promise<MediaLibraryRecord> {
    const allowIncomplete = options?.allowIncomplete ?? incompleteMediaEnabled();
    const focused = focus?.map((item) => item.replace(/\\/g, '/')).filter(Boolean);
    const found = this.preferCanonicalSources(
      focused
        ? await this.resolveFocus(library.rootPath, focused, allowIncomplete)
        : await this.collectVideos(library.rootPath, '', 0, allowIncomplete),
    );
    const removed = new Set<string>();
    if (focused) {
      for (const item of focused) {
        const candidates = allowIncomplete
          ? [item, canonicalRelativePath(item)]
          : [item];
        let alive = false;
        for (const candidate of candidates) {
          try {
            await stat(path.join(library.rootPath, candidate));
            alive = true;
            break;
          } catch {
            // tenta o próximo
          }
        }
        if (!alive) {
          removed.add(canonicalRelativePath(item) || item);
          removed.add(item);
        }
      }
    }
    const previous = new Map(
      library.items.map((item) => [item.relativePath.replace(/\\/g, '/'), item]),
    );
    const previousBySource = new Map(
      library.items
        .filter((item) => item.sourceRelativePath)
        .map((item) => [item.sourceRelativePath!.replace(/\\/g, '/'), item]),
    );
    const nextItems: LibraryFileRecord[] = [];
    const identification: Record<string, unknown> = {};

    for (const file of found) {
      const sourceRelativePath = file.sourceRelativePath.replace(/\\/g, '/');
      const relativePath = file.relativePath.replace(/\\/g, '/');
      const parsed = parseMediaFromPath(relativePath);
      if (!parsed) {
        continue;
      }

      const info = await stat(file.absolutePath);
      const current =
        previous.get(relativePath) ??
        previousBySource.get(sourceRelativePath) ??
        this.sameFile(library.items, info, relativePath);
      const modifiedAt = info.mtime.toISOString();
      const minObservedSize = Math.min(
        current?.minObservedSize ?? info.size,
        current?.fileSize ?? info.size,
        info.size,
      );
      const hadTemporarySource = Boolean(
        (current?.sourceRelativePath &&
          current.sourceRelativePath !== current.relativePath) ||
          (current?.sourceRelativePath &&
            hasIncompleteTempSuffix(current.sourceRelativePath)) ||
          hasIncompleteTempSuffix(sourceRelativePath),
      );
      // Sem arrivalState = item legado (pré-incomplete-media) → tratar como complete
      // para preservação; falsos complete com proveniência incomplete são rebaixados
      // pelo FilesystemProvider.
      const priorArrivalState =
        current?.arrivalState ?? (current ? ('complete' as const) : null);
      const availability = allowIncomplete
        ? filesystemAvailabilityProvider.inspect({
            absolutePath: file.absolutePath,
            sourceRelativePath,
            size: info.size,
            mtimeMs: info.mtimeMs,
            previous: current
              ? {
                  size: current.fileSize ?? info.size,
                  mtimeMs: current.fileModifiedAt
                    ? Date.parse(current.fileModifiedAt)
                    : info.mtimeMs,
                  minObservedSize,
                }
              : null,
            priorArrivalState,
            priorAllocationMode: current?.allocationMode ?? null,
            hadTemporarySource,
          })
        : null;
      const stillArriving = fileStillArriving(
        info.size,
        info.mtimeMs,
        Date.now(),
        options?.trustedStable ? 0 : 15_000,
      );
      if (stillArriving && !allowIncomplete) {
        if (current) {
          nextItems.push(current);
        }
        continue;
      }
      if (stillArriving && allowIncomplete && !availability) {
        if (current) {
          nextItems.push(current);
        }
        continue;
      }
      const stable =
        current != null &&
        current.fileSize === info.size &&
        current.fileModifiedAt === modifiedAt &&
        (current.sourceRelativePath ?? current.relativePath) === sourceRelativePath &&
        (current.arrivalState ?? 'complete') === (availability?.arrivalState ?? 'complete');
      const retryDue =
        current?.metadataRetryAt != null &&
        Date.parse(current.metadataRetryAt) <= Date.now();
      if (scope === 'reconcile' && stable && current?.identified && !retryDue) {
        nextItems.push({
          ...current,
          absolutePath: file.absolutePath,
          sourceRelativePath:
            sourceRelativePath === relativePath ? null : sourceRelativePath,
          arrivalState: availability?.arrivalState ?? current.arrivalState ?? 'complete',
          allocationMode: availability?.allocationMode ?? current.allocationMode,
          contiguousPrefixLength:
            availability?.contiguousPrefixLength ?? current.contiguousPrefixLength,
          minObservedSize,
          device: info.dev,
          inode: info.ino,
        });
        continue;
      }
      if (scope === 'new' && current) {
        nextItems.push({
          ...current,
          absolutePath: file.absolutePath,
          sourceRelativePath:
            sourceRelativePath === relativePath ? null : sourceRelativePath,
          minObservedSize,
        });
        continue;
      }
      if (fileUnchanged(current, info.size, modifiedAt) && !allowIncomplete) {
        nextItems.push({
          ...current!,
          absolutePath: file.absolutePath,
          fileSize: info.size,
          fileModifiedAt: modifiedAt,
          addedAt: current?.addedAt ?? modifiedAt,
        });
        continue;
      }
      if (
        allowIncomplete &&
        current &&
        onlyFileBytesChanged(current, info.size, modifiedAt) &&
        (current.sourceRelativePath ?? current.relativePath) === sourceRelativePath
      ) {
        nextItems.push({
          ...current,
          absolutePath: file.absolutePath,
          fileName: path.basename(relativePath),
          fileSize: info.size,
          fileModifiedAt: modifiedAt,
          sourceRelativePath:
            sourceRelativePath === relativePath ? null : sourceRelativePath,
          arrivalState: availability?.arrivalState ?? current.arrivalState ?? 'arriving',
          allocationMode: availability?.allocationMode ?? current.allocationMode,
          contiguousPrefixLength:
            availability?.contiguousPrefixLength ?? current.contiguousPrefixLength,
          minObservedSize,
          device: info.dev,
          inode: info.ino,
        });
        continue;
      }
      const parsedTitle = parsed.title || stripName(path.basename(relativePath));
      let year = parsed.year ?? current?.year ?? null;
      let identified = Boolean(current?.identified && current.tmdbId);
      let tmdbId = current?.tmdbId ?? null;
      let overview = current?.overview ?? '';
      let posterPath = current?.posterPath ?? null;
      let backdropPath = current?.backdropPath ?? null;
      let title = current?.manualTitle ? current.title : current?.title || parsedTitle;
      let facts = {
        genreIds: current?.genreIds,
        rating: current?.rating ?? null,
        voteCount: current?.voteCount ?? null,
        popularity: current?.popularity ?? null,
        originalLanguage: current?.originalLanguage ?? null,
        releaseDate: current?.releaseDate ?? null,
        releaseDateExact: current?.releaseDateExact === true,
      };

      let metadataRetryAt = current?.metadataRetryAt ?? null;
      let metadataRetries = current?.metadataRetries ?? 0;
      const locked = lockedFields(current ?? {});
      const identityLocked = locked.has('tmdbId') && Boolean(current?.tmdbId);
      const storedLooksRight =
        Boolean(current?.identified && current.tmdbId) &&
        titleSimilarity(parsedTitle, current?.title ?? '') >= 0.8;
      if (identityLocked && current) {
        identified = true;
        tmdbId = current.tmdbId;
        title = current.title;
      } else if (!storedLooksRight) {
        const scanKind =
          library.kind === 'both'
            ? parsed.season != null
              ? 'series'
              : 'movie'
            : library.kind;
        const nfo = await this.readSiblingNfo(file.absolutePath);
        if (nfo?.title && !current?.manualTitle) {
          title = nfo.title;
        }
        if (nfo?.plot && !current?.manualOverview) {
          overview = nfo.plot;
        }
        if (year == null && nfo?.year) {
          year = nfo.year;
        }
        const hints: IdentifyQuery[] = [];
        if (nfo?.tmdbId) {
          hints.push({
            source: 'nfo',
            title: nfo.title ?? parsedTitle,
            year: nfo.year ?? year,
            imdbId: null,
            tmdbId: nfo.tmdbId,
          });
        }
        if (nfo?.imdbId) {
          hints.push({
            source: 'nfo',
            title: nfo.title ?? parsedTitle,
            year: nfo.year ?? year,
            imdbId: nfo.imdbId,
            tmdbId: null,
          });
        }
        const match = await this.matchTmdb(scanKind, relativePath, hints);
        identification[`${library.id}:${relativePath}`] = {
          fileName: path.basename(relativePath),
          parsedTitle,
          year,
          ...match.diagnosis,
        };
        if (match.item) {
          identified = true;
          tmdbId = match.item.tmdbId;
          metadataRetryAt = null;
          metadataRetries = 0;
          overview = current?.manualOverview ? current.overview : match.item.overview;
          if (!current?.localArtwork?.poster && !current?.localArtwork?.preferred?.poster) {
            posterPath = match.item.posterPath ?? posterPath;
          }
          if (!current?.localArtwork?.backdrop && !current?.localArtwork?.preferred?.backdrop) {
            backdropPath = match.item.backdropPath ?? backdropPath;
          }
          title = current?.manualTitle ? current.title : match.item.title;
          facts = factsFromCatalogItem(match.item);
          if (match.item.year && !locked.has('year')) {
            const matchedYear = Number(match.item.year);
            if (Number.isInteger(matchedYear)) {
              year = matchedYear;
            }
          }
        } else if (current?.identified && current.tmdbId) {
          identified = true;
          tmdbId = current.tmdbId;
          title = current.title;
          metadataRetryAt = null;
        } else if (match.diagnosis.reason === 'falha na consulta') {
          metadataRetries += 1;
          metadataRetryAt =
            metadataRetries >= 5
              ? null
              : new Date(Date.now() + 15 * 60_000).toISOString();
        } else {
          metadataRetryAt = null;
        }
      }
      if (current && locked.has('title')) {
        title = current.title;
      }
      if (current && locked.has('overview')) {
        overview = current.overview;
      }
      if (current && locked.has('year')) {
        year = current.year;
      }
      if (current && locked.has('tmdbId') && current.tmdbId) {
        tmdbId = current.tmdbId;
      }

      nextItems.push({
        id:
          this.sameFile(library.items, info, relativePath)?.id ??
          current?.id ??
          stableLibraryFileId(library.id, relativePath),
        relativePath,
        absolutePath: file.absolutePath,
        fileName: path.basename(relativePath),
        title,
        year,
        season: parsed.season ?? current?.season ?? null,
        episode: parsed.episode ?? current?.episode ?? null,
        tmdbId,
        overview,
        posterPath,
        backdropPath,
        identified,
        genreIds: locked.has('genreIds') ? current?.genreIds : facts.genreIds,
        rating: locked.has('rating') ? current?.rating : facts.rating,
        voteCount: facts.voteCount,
        popularity: facts.popularity,
        originalLanguage: locked.has('originalLanguage')
          ? current?.originalLanguage
          : facts.originalLanguage,
        releaseDate: locked.has('releaseDate') ? current?.releaseDate : facts.releaseDate,
        releaseDateExact: locked.has('releaseDate')
          ? current?.releaseDateExact
          : facts.releaseDateExact,
        manualFields: current?.manualFields,
        companyIds: current?.companyIds,
        personIds: current?.personIds,
        collectionId: current?.collectionId,
        collectionKnown: current?.collectionKnown,
        certification: current?.certification,
        certificationKnown: current?.certificationKnown,
        fileSize: info.size,
        fileModifiedAt: modifiedAt,
        sourceRelativePath:
          sourceRelativePath === relativePath ? null : sourceRelativePath,
        arrivalState: availability?.arrivalState ?? current?.arrivalState ?? 'complete',
        allocationMode: availability?.allocationMode ?? current?.allocationMode ?? null,
        contiguousPrefixLength:
          availability?.contiguousPrefixLength ?? current?.contiguousPrefixLength ?? null,
        minObservedSize,
        device: info.dev,
        inode: info.ino,
        metadataRetryAt,
        metadataRetries,
        addedAt: current?.addedAt ?? new Date().toISOString(),
        tags: current?.tags ?? [],
        tagIds: current?.tagIds ?? [],
        manualTitle: current?.manualTitle,
        manualOverview: current?.manualOverview,
        localArtwork: current?.localArtwork,
      });
    }

    await this.writeIdentificationLog(identification);
    const merged = focused
      ? [
          ...library.items.filter((item) => {
            const relative = item.relativePath.replace(/\\/g, '/');
            if ([...removed].some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`))) {
              return false;
            }
            if (nextItems.some((created) => created.relativePath === relative)) {
              return false;
            }
            const replaced = nextItems.some(
              (created) =>
                created.inode != null &&
                created.device != null &&
                created.inode === item.inode &&
                created.device === item.device &&
                created.relativePath !== relative,
            );
            return !replaced;
          }),
          ...nextItems,
        ]
      : nextItems;
    const kept = new Set(merged.map((item) => item.relativePath.replace(/\\/g, '/')));
    for (const item of library.items) {
      if (kept.has(item.relativePath.replace(/\\/g, '/'))) {
        continue;
      }
      await discardTrickplay(item.absolutePath).catch(() => undefined);
      await discardTrickplayCache(this.dataRoot(), item.id).catch(() => undefined);
    }
    const matchedCount = merged.filter((item) => item.identified && item.tmdbId).length;
    return {
      ...library,
      status: 'ready',
      errorMessage: null,
      foundCount: merged.length,
      matchedCount,
      pendingCount: merged.length - matchedCount,
      lastScanAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      items: merged,
    };
  }

  private async matchTmdb(
    libraryKind: LibraryKind,
    relativePath: string,
    hints: IdentifyQuery[] = [],
  ): Promise<{
    item: CatalogItem | null;
    diagnosis: {
      queries: Array<{
        source: string;
        title: string;
        year: number | null;
        imdbId: string | null;
        candidates: RankedCandidate[];
        reason: string;
      }>;
      chosen: { tmdbId: number; title: string } | null;
      reason: string;
    };
  }> {
    const type: CatalogMediaType = libraryKind === 'series' ? 'series' : 'movie';
    const queries = [...hints, ...buildSearchQueries(relativePath)];
    const attempts: Array<{
      source: string;
      title: string;
      year: number | null;
      imdbId: string | null;
      candidates: RankedCandidate[];
      reason: string;
      chosen: CatalogItem | null;
    }> = [];
    const queriesOnly = () =>
      attempts.map(({ chosen: _chosen, ...entry }) => entry);
    for (const query of queries) {
      const attempt = await this.tryQuery(type, query);
      attempts.push(attempt);
      if (attempt.chosen) {
        return {
          item: attempt.chosen,
          diagnosis: {
            queries: queriesOnly(),
            chosen: { tmdbId: attempt.chosen.tmdbId, title: attempt.chosen.title },
            reason: attempt.reason,
          },
        };
      }
    }
    const reason = attempts.at(-1)?.reason ?? 'não identificado';
    this.logger.log(
      `identificação inconclusiva: ${path.basename(relativePath)} (${reason})`,
    );
    return {
      item: null,
      diagnosis: { queries: queriesOnly(), chosen: null, reason },
    };
  }

  private async tryQuery(type: CatalogMediaType, query: IdentifyQuery) {
    try {
      if (query.tmdbId) {
        const found =
          type === 'movie'
            ? await this.catalog.getMovie(query.tmdbId)
            : await this.catalog.getSeries(query.tmdbId);
        return {
          source: query.source,
          title: query.title,
          year: query.year,
          imdbId: query.imdbId,
          candidates: found
            ? [{ tmdbId: found.tmdbId, title: found.title, year: found.year, score: 1 }]
            : [],
          reason: found ? 'identificador TMDB' : 'TMDB sem resultado',
          chosen: found,
        };
      }
      if (query.imdbId) {
        const found = await this.catalog.findByImdb(query.imdbId, type);
        return {
          source: query.source,
          title: query.title,
          year: query.year,
          imdbId: query.imdbId,
          candidates: found
            ? [{ tmdbId: found.tmdbId, title: found.title, year: found.year, score: 1 }]
            : [],
          reason: found ? 'identificador IMDb' : 'IMDb sem resultado',
          chosen: found,
        };
      }
      const list =
        type === 'movie'
          ? await this.catalog.searchMovies(query.title, 1, query.year)
          : await this.catalog.searchSeries(query.title, 1, query.year);
      const decision = pickConfidentMatch(query, list.items.slice(0, 8));
      return {
        source: query.source,
        title: query.title,
        year: query.year,
        imdbId: null,
        candidates: decision.ranked,
        reason: decision.reason,
        chosen: decision.match,
      };
    } catch (error) {
      this.logger.debug(
        error instanceof Error ? error.message : `falha ao identificar ${type} no TMDB`,
      );
      return {
        source: query.source,
        title: query.title,
        year: query.year,
        imdbId: query.imdbId,
        candidates: [],
        reason: 'falha na consulta',
        chosen: null,
      };
    }
  }

  private async readSiblingNfo(absolutePath: string) {
    const directory = path.dirname(absolutePath);
    const stem = path.parse(absolutePath).name;
    for (const name of [`${stem}.nfo`, 'movie.nfo', 'tvshow.nfo']) {
      try {
        return readNfoFields(await readFile(path.join(directory, name), 'utf8'));
      } catch {
        continue;
      }
    }
    return null;
  }

  private dataRoot() {
    return process.env.ATOMIX_DATA_DIR?.trim() || path.join(process.cwd(), 'data');
  }

  private async writeIdentificationLog(entries: Record<string, unknown>) {
    if (Object.keys(entries).length === 0) {
      return;
    }
    const root = this.dataRoot();
    const file = path.join(root, 'identification.json');
    try {
      await mkdir(path.dirname(file), { recursive: true });
      let current: { items?: Record<string, unknown> } = {};
      try {
        current = JSON.parse(await readFile(file, 'utf8')) as {
          items?: Record<string, unknown>;
        };
      } catch {
        current = {};
      }
      const items = { ...(current.items ?? {}), ...entries };
      await writeFile(
        file,
        JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2),
      );
    } catch (error) {
      this.logger.debug(
        error instanceof Error ? error.message : 'falha ao gravar diagnóstico de identificação',
      );
    }
  }

  private preferCanonicalSources<
    T extends { relativePath: string; sourceRelativePath: string },
  >(files: T[]): T[] {
    const byCanonical = new Map<string, T>();
    for (const file of files) {
      const key = file.relativePath.replace(/\\/g, '/');
      const current = byCanonical.get(key);
      if (!current) {
        byCanonical.set(key, file);
        continue;
      }
      const currentTemp = current.sourceRelativePath !== current.relativePath;
      const nextTemp = file.sourceRelativePath !== file.relativePath;
      // Prefere o arquivo definitivo quando temp e final coexistem.
      if (currentTemp && !nextTemp) {
        byCanonical.set(key, file);
      }
    }
    return [...byCanonical.values()];
  }

  private sameFile(
    items: LibraryFileRecord[],
    info: { dev: number; ino: number },
    relativePath: string,
  ) {
    if (!Number.isFinite(info.ino) || info.ino <= 0) {
      return undefined;
    }
    return items.find(
      (item) =>
        item.inode === info.ino &&
        item.device === info.dev &&
        item.relativePath.replace(/\\/g, '/') !== relativePath,
    );
  }

  private async resolveFocus(root: string, relatives: string[], allowIncomplete = false) {
    const files: Array<{
      relativePath: string;
      sourceRelativePath: string;
      absolutePath: string;
      fileName: string;
    }> = [];
    for (const relative of relatives) {
      const absolute = path.join(root, relative);
      let info: Awaited<ReturnType<typeof stat>> | null = null;
      try {
        info = await stat(absolute);
      } catch {
        info = null;
      }
      if (!info) {
        continue;
      }
      if (info.isDirectory()) {
        files.push(...(await this.collectVideos(root, relative, 0, allowIncomplete)));
        continue;
      }
      const base = path.basename(relative);
      const accepted =
        info.isFile() &&
        info.size >= 1024 &&
        (allowIncomplete
          ? isIncompleteVideoCandidate(base)
          : isVideoFile(base));
      if (accepted) {
        const canonical = allowIncomplete
          ? canonicalRelativePath(relative)
          : relative.replace(/\\/g, '/');
        files.push({
          relativePath: canonical,
          sourceRelativePath: relative.replace(/\\/g, '/'),
          absolutePath: absolute,
          fileName: path.basename(canonical),
        });
      }
    }
    return [
      ...new Map(
        files.map((file) => [
          `${file.relativePath.replace(/\\/g, '/')}|${file.sourceRelativePath}`,
          {
            ...file,
            relativePath: file.relativePath.replace(/\\/g, '/'),
            sourceRelativePath: file.sourceRelativePath.replace(/\\/g, '/'),
          },
        ]),
      ).values(),
    ];
  }

  private async collectVideos(
    root: string,
    relative: string,
    depth: number,
    allowIncomplete = false,
  ): Promise<
    Array<{
      relativePath: string;
      sourceRelativePath: string;
      absolutePath: string;
      fileName: string;
    }>
  > {
    if (depth > MAX_DEPTH) {
      return [];
    }

    let entries: Array<{
      name: string;
      isDirectory(): boolean;
      isFile(): boolean;
    }>;
    try {
      entries = await readdir(relative ? path.join(root, relative) : root, {
        withFileTypes: true,
        encoding: 'utf8',
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'falha de leitura';
      throw new Error(`Não foi possível ler a pasta: ${reason}`);
    }

    const files: Array<{
      relativePath: string;
      sourceRelativePath: string;
      absolutePath: string;
      fileName: string;
    }> = [];

    for (const entry of entries) {
      if (files.length >= MAX_FILES) {
        break;
      }
      const name = entry.name;
      if (name.startsWith('.') && name !== '.') {
        continue;
      }
      const rel = relative ? `${relative}/${String(name)}` : String(name);
      const absolute = path.join(root, rel);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(name.toLowerCase()) || isTrickplayDirectory(name)) {
          continue;
        }
        files.push(...(await this.collectVideos(root, rel, depth + 1, allowIncomplete)));
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const accepted = allowIncomplete
        ? isIncompleteVideoCandidate(name)
        : isVideoFile(name);
      if (!accepted) {
        continue;
      }
      try {
        const info = await stat(absolute);
        if (!info.isFile() || info.size < 1024) {
          continue;
        }
      } catch {
        continue;
      }
      const canonical = allowIncomplete ? canonicalRelativePath(rel) : rel;
      files.push({
        relativePath: canonical,
        sourceRelativePath: rel,
        absolutePath: absolute,
        fileName: path.basename(canonical),
      });
    }

    return files.slice(0, MAX_FILES);
  }
}

function stripName(fileName: string) {
  const index = fileName.lastIndexOf('.');
  return (index > 0 ? fileName.slice(0, index) : fileName).replace(/[._]/g, ' ');
}
