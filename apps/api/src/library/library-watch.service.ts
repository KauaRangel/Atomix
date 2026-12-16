import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { watch, type FSWatcher } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { ArtworkService } from './artwork.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { SegmentTaskService } from './segment-task.service.js';
import { LibraryActivity } from './library-activity.js';
import { LibraryScanService } from './library-scan.service.js';
import { LibraryStoreService } from './library-store.service.js';
import { filesystemAvailabilityProvider } from './filesystem-availability.provider.js';
import {
  canonicalRelativePath,
  incompleteMediaEnabled,
  stableLibraryFileId,
} from './incomplete-media.js';
import {
  classifyWatchName,
  librarySignature,
  mergeFocusedLibrary,
  retryDelayMs,
  shouldRetry,
  stabilityDecision,
  type SizeSample,
} from './library-watch-plan.js';
import type { MediaLibraryRecord, LibraryFileRecord } from './library.types.js';
import { parseMediaFromPath } from './filename-parse.js';

const MAX_ATTEMPTS = 6;
const CONCURRENCY = 2;

type Watched = { root: string; watcher: FSWatcher };

@Injectable()
export class LibraryWatchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LibraryWatchService.name);
  private readonly watchers = new Map<string, Watched>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly missingOnce = new Set<string>();
  private readonly pendingApply = new Map<string, { paths: Set<string>; timer: NodeJS.Timeout }>();
  private readonly samples = new Map<string, SizeSample>();
  private readonly attempts = new Map<string, number>();
  private readonly chains = new Map<string, Promise<void>>();
  private readonly notices = new Map<string, NodeJS.Timeout>();
  private waiting: Array<() => void> = [];
  private active = 0;
  private started = false;
  private stopped = false;
  private startupTimer: NodeJS.Timeout | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly store: LibraryStoreService,
    private readonly scan: LibraryScanService,
    private readonly activity: LibraryActivity,
    private readonly artwork: ArtworkService,
    @Optional() private readonly catalog?: CatalogService,
    @Optional() private readonly segments?: SegmentTaskService,
  ) {}

  onModuleInit() {
    if (!this.enabled()) {
      this.logger.log('monitoramento de bibliotecas desligado');
      return;
    }
    this.start();
  }

  onModuleDestroy() {
    this.stop();
  }

  start(options?: { automatic?: boolean }) {
    if (this.started) {
      void this.sync();
      return;
    }
    this.started = true;
    this.stopped = false;
    void this.sync();
    if (options?.automatic === false) {
      return;
    }
    this.startupTimer = setTimeout(() => {
      void this.reconcileAll('inicialização');
    }, 8_000);
    this.startupTimer.unref?.();
    const minutes = this.reconcileMinutes();
    this.reconcileTimer = setInterval(() => {
      void this.reconcileAll('periódica');
    }, minutes * 60_000);
    this.reconcileTimer.unref?.();
    this.logger.log(`verificação de segurança a cada ${minutes} min`);
  }

  stop() {
    this.stopped = true;
    this.started = false;
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.missingOnce.clear();
    for (const group of this.pendingApply.values()) {
      clearTimeout(group.timer);
    }
    this.pendingApply.clear();
    for (const timer of this.notices.values()) {
      clearTimeout(timer);
    }
    this.notices.clear();
    for (const entry of this.watchers.values()) {
      entry.watcher.close();
    }
    this.watchers.clear();
    this.samples.clear();
  }

  async sync() {
    if (this.stopped && !this.started) {
      return;
    }
    const libraries = await this.store.list();
    const wanted = new Set<string>();
    for (const library of libraries) {
      if (library.enabled === false) {
        continue;
      }
      let readable = false;
      try {
        const info = await stat(library.rootPath);
        readable = info.isDirectory();
      } catch {
        readable = false;
      }
      if (!readable) {
        this.logger.warn(`sem monitoramento, pasta inacessível: ${library.name}`);
        continue;
      }
      wanted.add(library.id);
      const current = this.watchers.get(library.id);
      const root = path.resolve(library.rootPath);
      if (current && path.resolve(current.root) === root) {
        continue;
      }
      current?.watcher.close();
      this.watchers.delete(library.id);
      try {
        const watcher = watch(root, { recursive: true }, (_event, name) => {
          const relative = watchRelative(name);
          if (!relative) {
            return;
          }
          this.notify(library.id, relative);
        });
        watcher.on('error', () => {
          this.logger.warn(
            `monitoramento nativo falhou, a verificação periódica continua: ${library.name}`,
          );
          watcher.close();
          this.watchers.delete(library.id);
        });
        this.watchers.set(library.id, { root, watcher });
        this.logger.log(`monitorando biblioteca: ${library.name}`);
      } catch {
        this.logger.warn(
          `monitoramento nativo indisponível, usando verificação periódica: ${library.name}`,
        );
      }
    }
    for (const [id, entry] of this.watchers) {
      if (!wanted.has(id)) {
        entry.watcher.close();
        this.watchers.delete(id);
        this.logger.log('monitoramento encerrado para uma biblioteca removida ou desligada');
      }
    }
  }

  notify(libraryId: string, relativePath: string) {
    if (this.stopped) {
      return;
    }
    const relative = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (
      !relative ||
      classifyWatchName(path.basename(relative), {
        allowIncomplete: this.incompleteEnabled(),
      }) === 'ignore'
    ) {
      return;
    }
    const key = `${libraryId}\n${relative}`;
    const attempt = this.attempts.get(key) ?? 0;
    if (!shouldRetry(attempt, MAX_ATTEMPTS)) {
      return;
    }
    const existing = this.timers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      this.timers.delete(key);
      void this.flushPath(libraryId, relative);
    }, this.stableMs());
    timer.unref?.();
    this.timers.set(key, timer);
  }

  async reconcileLibrary(id: string) {
    await this.apply(id, null);
  }

  async reconcileAll(reason: string) {
    const libraries = await this.store.list();
    this.logger.log(`verificação de segurança (${reason}): ${libraries.length} biblioteca(s)`);
    for (const library of libraries) {
      if (this.stopped || library.enabled === false) {
        continue;
      }
      try {
        await this.apply(library.id, null);
      } catch (error) {
        this.logger.warn(
          `verificação adiada em ${library.name}: ${error instanceof Error ? error.message : 'falha'}`,
        );
      }
    }
  }

  private async flushPath(libraryId: string, relative: string) {
    const decision = await this.sample(libraryId, relative);
    const key = `${libraryId}\n${relative}`;
    if (decision === 'ignore') {
      this.missingOnce.delete(key);
      return;
    }
    if (decision === 'later') {
      const attempt = this.attempts.get(key) ?? 0;
      if (!shouldRetry(attempt, MAX_ATTEMPTS)) {
        this.logger.warn(`arquivo adiado para a verificação periódica: ${path.basename(relative)}`);
        return;
      }
      this.notify(libraryId, relative);
      return;
    }
    if (decision === 'missing' && !this.missingOnce.has(key)) {
      this.missingOnce.add(key);
      this.notify(libraryId, relative);
      return;
    }
    this.missingOnce.delete(key);
    this.enqueue(libraryId, [relative]);
  }

  private async sample(
    libraryId: string,
    relative: string,
  ): Promise<'ready' | 'later' | 'missing' | 'ignore'> {
    const library = (await this.store.list()).find((item) => item.id === libraryId);
    if (!library) {
      return 'ignore';
    }
    const absolute = path.join(library.rootPath, relative);
    let info: Awaited<ReturnType<typeof stat>> | null = null;
    try {
      info = await stat(absolute);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return 'missing';
      }
      const key = `${libraryId}\n${relative}`;
      this.attempts.set(key, (this.attempts.get(key) ?? 0) + 1);
      this.logger.warn(`arquivo temporariamente inacessível: ${path.basename(relative)}`);
      return 'later';
    }
    if (info.isDirectory()) {
      await this.fanOut(libraryId, absolute, relative);
      return 'ignore';
    }
    const kind = classifyWatchName(path.basename(relative), {
      allowIncomplete: this.incompleteEnabled(),
    });
    if (kind !== 'video') {
      return 'ignore';
    }
    const key = `${libraryId}\n${relative}`;
    const now = Date.now();
    const previous = this.samples.get(key);
    // Com incomplete media: admite em crescimento (atualização provisional).
    // Sem a flag: mantém estabilidade size/mtime (comportamento legado).
    if (this.incompleteEnabled()) {
      if (!Number.isFinite(info.size) || info.size < 1024) {
        return 'later';
      }
      this.samples.set(key, {
        size: info.size,
        mtimeMs: info.mtimeMs,
        at: now,
      });
      this.samples.delete(key);
      this.attempts.delete(key);
      return 'ready';
    }
    const decision = stabilityDecision(
      previous,
      { size: info.size, mtimeMs: info.mtimeMs },
      now,
      this.stableMs(),
    );
    this.samples.set(key, {
      size: info.size,
      mtimeMs: info.mtimeMs,
      at:
        previous && previous.size === info.size && previous.mtimeMs === info.mtimeMs
          ? previous.at
          : now,
    });
    if (decision !== 'ready') {
      return 'later';
    }
    this.samples.delete(key);
    this.attempts.delete(key);
    return 'ready';
  }

  private enqueue(libraryId: string, paths: string[]) {
    const current = this.pendingApply.get(libraryId);
    if (current) {
      for (const item of paths) {
        current.paths.add(item);
      }
      return;
    }
    const group = {
      paths: new Set(paths),
      timer: setTimeout(() => {
        const pending = this.pendingApply.get(libraryId);
        this.pendingApply.delete(libraryId);
        if (!pending || pending.paths.size === 0) {
          return;
        }
        this.runApply(libraryId, [...pending.paths]);
      }, 200),
    };
    group.timer.unref?.();
    this.pendingApply.set(libraryId, group);
  }

  private runApply(libraryId: string, paths: string[]) {
    const run = () => this.limit(() => this.apply(libraryId, paths));
    const previous = this.chains.get(libraryId) ?? Promise.resolve();
    const next = previous.then(run, run);
    this.chains.set(libraryId, next);
    void next.finally(() => {
      if (this.chains.get(libraryId) === next) {
        this.chains.delete(libraryId);
      }
    });
  }

  private async limit(work: () => Promise<void>) {
    if (this.active >= CONCURRENCY) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.active += 1;
    try {
      await work();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }

  private async apply(libraryId: string, focus: string[] | null) {
    const initial = (await this.store.list()).find((item) => item.id === libraryId);
    if (!initial || initial.enabled === false) {
      return;
    }
    let current: MediaLibraryRecord = initial;
    let rootInfo: Awaited<ReturnType<typeof stat>> | null = null;
    try {
      rootInfo = await stat(current.rootPath);
    } catch {
      rootInfo = null;
    }
    if (!rootInfo?.isDirectory()) {
      await this.markUnreadable(current);
      return;
    }
    try {
      if (focus?.length) {
        const admitted = await this.admit(current, focus);
        if (admitted.length > 0) {
          await this.store.update((libraries) => {
            const index = libraries.findIndex((item) => item.id === libraryId);
            if (index < 0) {
              return libraries;
            }
            const latest = libraries[index];
            const known = new Set(latest.items.map((item) => item.relativePath.replace(/\\/g, '/')));
            const additions = admitted.filter(
              (item) => !known.has(item.relativePath.replace(/\\/g, '/')),
            );
            if (additions.length === 0) {
              return libraries;
            }
            const items = [...latest.items, ...additions];
            libraries[index] = {
              ...latest,
              status: 'ready',
              errorMessage: null,
              foundCount: items.length,
              matchedCount: items.filter((item) => item.identified && item.tmdbId).length,
              pendingCount: items.filter((item) => !item.identified || !item.tmdbId).length,
              updatedAt: new Date().toISOString(),
              items,
            };
            return libraries;
          });
          this.publish(libraryId, 'monitoramento');
          const refreshed = (await this.store.list()).find((item) => item.id === libraryId);
          if (refreshed) {
            current = refreshed;
          }
        }
      }
      const scanned = await this.scan.scan(current, 'reconcile', focus ?? undefined, {
        trustedStable: Boolean(focus?.length),
        allowIncomplete: this.incompleteEnabled(),
      });
      const focusKeys = focus?.length
        ? [
            ...focus,
            ...focus.map((item) => canonicalRelativePath(item)),
          ]
        : null;
      const nextItems = focusKeys
        ? mergeFocusedLibrary(current.items, scanned.items, focusKeys)
        : scanned.items;
      const before = librarySignature(current.items);
      const after = librarySignature(nextItems);
      if (before === after && current.status !== 'error') {
        if (!focus) {
          this.logger.log(`verificação sem alterações: ${current.name}`);
        }
        return;
      }
      await this.store.update((libraries) => {
        const index = libraries.findIndex((item) => item.id === libraryId);
        if (index < 0) {
          return libraries;
        }
        const latest = libraries[index];
        if (path.resolve(latest.rootPath) !== path.resolve(current.rootPath)) {
          return libraries;
        }
        const items = focusKeys
          ? mergeFocusedLibrary(latest.items, scanned.items, focusKeys)
          : scanned.items;
        const matchedCount = items.filter((item) => item.identified && item.tmdbId).length;
        libraries[index] = {
          ...latest,
          status: 'ready',
          errorMessage: null,
          foundCount: items.length,
          matchedCount,
          pendingCount: items.length - matchedCount,
          lastScanAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          items,
        };
        return libraries;
      });
      this.logger.log(
        `biblioteca atualizada (${focus ? 'monitoramento' : 'verificação'}): ${current.name}; ${nextItems.length} arquivo(s)`,
      );
      this.publish(libraryId, focus ? 'monitoramento' : 'verificação');
      const completeFocus = this.completeFocusPaths(nextItems, focus);
      if (completeFocus.length) {
        void this.segments?.consider(libraryId, completeFocus);
        this.artwork.backfill(libraryId, completeFocus);
      }
      const touched = focus?.length
        ? nextItems.filter((item) =>
            focus.some((prefix) => {
              const relative = item.relativePath.replace(/\\/g, '/');
              const source = item.sourceRelativePath?.replace(/\\/g, '/');
              const normalized = prefix.replace(/\\/g, '/');
              const canonical = canonicalRelativePath(normalized);
              return (
                relative === normalized ||
                relative === canonical ||
                source === normalized ||
                relative.startsWith(`${normalized}/`) ||
                relative.startsWith(`${canonical}/`)
              );
            }),
          )
        : nextItems;
      const entries = touched.flatMap((item) => {
        if (!item.tmdbId || item.tmdbId <= 0) {
          return [];
        }
        const type =
          current.kind === 'series' || (current.kind === 'both' && item.season != null)
            ? 'series'
            : 'movie';
        return [{ type, id: item.tmdbId } as const];
      });
      this.catalog?.prepareTitles(entries);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'falha ao processar a pasta';
      this.logger.warn(`processamento adiado em ${current.name}: ${message}`);
      if (focus) {
        for (const relative of focus) {
          const key = `${libraryId}\n${relative}`;
          const attempt = (this.attempts.get(key) ?? 0) + 1;
          this.attempts.set(key, attempt);
          if (shouldRetry(attempt, MAX_ATTEMPTS)) {
            const timer = setTimeout(() => this.notify(libraryId, relative), retryDelayMs(attempt));
            timer.unref?.();
          } else {
            this.logger.warn(
              `tentativas esgotadas, a verificação periódica vai retomar: ${path.basename(relative)}`,
            );
          }
        }
      }
    }
  }

  private async markUnreadable(library: MediaLibraryRecord) {
    const message =
      'A pasta da biblioteca está inacessível. Os títulos já cadastrados foram preservados.';
    if (library.status === 'error' && library.errorMessage === message) {
      return;
    }
    this.logger.warn(`pasta inacessível, itens preservados: ${library.name}`);
    await this.store.update((libraries) => {
      const index = libraries.findIndex((item) => item.id === library.id);
      if (index < 0) {
        return libraries;
      }
      libraries[index] = {
        ...libraries[index],
        status: 'error',
        errorMessage: message,
        updatedAt: new Date().toISOString(),
      };
      return libraries;
    });
    this.publish(library.id, 'inacessível');
  }

  private async fanOut(libraryId: string, absolute: string, relative: string) {
    let names: string[] = [];
    try {
      names = await readdir(absolute);
    } catch {
      return;
    }
    for (const name of names) {
      if (
        classifyWatchName(name, { allowIncomplete: this.incompleteEnabled() }) !== 'video'
      ) {
        continue;
      }
      const child = relative ? `${relative}/${name}` : name;
      this.notify(libraryId, child);
    }
  }

  private async admit(library: MediaLibraryRecord, focus: string[]) {
    const known = new Set(library.items.map((item) => item.relativePath.replace(/\\/g, '/')));
    const knownSources = new Set(
      library.items
        .map((item) => item.sourceRelativePath?.replace(/\\/g, '/'))
        .filter((value): value is string => Boolean(value)),
    );
    const created: LibraryFileRecord[] = [];
    const allowIncomplete = this.incompleteEnabled();
    for (const entry of focus) {
      const sourceRelative = entry.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!sourceRelative) {
        continue;
      }
      const relative = allowIncomplete
        ? canonicalRelativePath(sourceRelative)
        : sourceRelative;
      if (!relative || known.has(relative) || knownSources.has(sourceRelative)) {
        continue;
      }
      const parsed = parseMediaFromPath(relative);
      if (!parsed) {
        continue;
      }
      const absolute = path.join(library.rootPath, sourceRelative);
      let info: Awaited<ReturnType<typeof stat>> | null = null;
      try {
        info = await stat(absolute);
      } catch {
        info = null;
      }
      if (!info?.isFile() || info.size < 1024) {
        continue;
      }
      const availability = allowIncomplete
        ? filesystemAvailabilityProvider.inspect({
            absolutePath: absolute,
            sourceRelativePath: sourceRelative,
            size: info.size,
            mtimeMs: info.mtimeMs,
            previous: null,
            priorArrivalState: null,
            hadTemporarySource: sourceRelative !== relative,
          })
        : null;
      const now = new Date().toISOString();
      created.push({
        id: stableLibraryFileId(library.id, relative),
        relativePath: relative,
        absolutePath: absolute,
        fileName: path.basename(relative),
        title: parsed.title,
        year: parsed.year,
        season: parsed.season,
        episode: parsed.episode,
        tmdbId: null,
        overview: '',
        posterPath: null,
        backdropPath: null,
        identified: false,
        fileSize: info.size,
        fileModifiedAt: info.mtime.toISOString(),
        sourceRelativePath:
          sourceRelative === relative ? null : sourceRelative,
        arrivalState: availability?.arrivalState ?? 'complete',
        allocationMode: availability?.allocationMode ?? null,
        contiguousPrefixLength: availability?.contiguousPrefixLength ?? null,
        minObservedSize: info.size,
        device: info.dev,
        inode: info.ino,
        addedAt: now,
        tags: [],
        tagIds: [],
        metadataRetryAt: null,
        metadataRetries: 0,
      });
      known.add(relative);
      knownSources.add(sourceRelative);
    }
    return created;
  }

  private completeFocusPaths(items: LibraryFileRecord[], focus: string[] | null) {
    if (!focus?.length) {
      return items
        .filter((item) => (item.arrivalState ?? 'complete') === 'complete')
        .map((item) => item.relativePath);
    }
    const prefixes = focus.map((item) => canonicalRelativePath(item) || item);
    return items
      .filter((item) => {
        if ((item.arrivalState ?? 'complete') !== 'complete') {
          return false;
        }
        const relative = item.relativePath.replace(/\\/g, '/');
        const source = item.sourceRelativePath?.replace(/\\/g, '/');
        return prefixes.some(
          (prefix) =>
            relative === prefix ||
            source === prefix ||
            relative.startsWith(`${prefix}/`) ||
            prefix.startsWith(`${relative}/`),
        );
      })
      .map((item) => item.relativePath);
  }

  private incompleteEnabled() {
    const raw = this.config.get<string>('ATOMIX_LIBRARY_INCOMPLETE_MEDIA');
    return incompleteMediaEnabled(raw ?? process.env.ATOMIX_LIBRARY_INCOMPLETE_MEDIA);
  }

  private publish(libraryId: string, reason: string) {
    const existing = this.notices.get(libraryId);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      this.notices.delete(libraryId);
      this.activity.publish(libraryId, reason);
    }, 200);
    timer.unref?.();
    this.notices.set(libraryId, timer);
  }

  private enabled() {
    const flag = this.config.get<string>('ATOMIX_LIBRARY_WATCH')?.trim().toLowerCase();
    if (flag === 'false' || flag === '0' || flag === 'off') {
      return false;
    }
    if (flag === 'true' || flag === '1' || flag === 'on') {
      return true;
    }
    return process.env.VITEST !== 'true';
  }

  private stableMs() {
    const raw = Number(this.config.get<string>('ATOMIX_LIBRARY_STABLE_MS'));
    if (Number.isFinite(raw) && raw >= 250 && raw <= 120_000) {
      return raw;
    }
    return 800;
  }

  private reconcileMinutes() {
    const raw = Number(this.config.get<string>('ATOMIX_LIBRARY_RECONCILE_MINUTES'));
    if (Number.isFinite(raw) && raw >= 1 && raw <= 24 * 60) {
      return raw;
    }
    return 15;
  }
}

function watchRelative(name: string | Buffer | null) {
  if (!name) {
    return '';
  }
  const text = Buffer.isBuffer(name) ? name.toString('utf8') : name;
  return text.replace(/\\/g, '/').replace(/^\/+/, '');
}
