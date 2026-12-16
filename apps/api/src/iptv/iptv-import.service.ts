import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppStateService } from '../experience/app-state.service.js';
import { LibraryActivity } from '../library/library-activity.js';
import { ActivityTask, SegmentStoreService } from '../library/segment-store.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { integrityBucket } from './iptv-integrity-types.js';
import {
  iptvDeferProbeBytes,
  iptvImportProbeConcurrency,
  iptvImportProbeEnabled,
  iptvImportPublicLimits,
  iptvImportUpsertBatchSize,
  iptvMaxImportEntries,
  iptvUploadMaxBytes,
  iptvUploadMinFreeBytes,
} from './iptv-import-config.js';
import { upsertImportEntryBatch, type ImportUpsertRow } from './iptv-import-batch.js';
import { ensureIptvSchema } from './iptv-ensure-schema.js';
import { IptvIdentifyService } from './iptv-identify.service.js';
import { probeStreamUrl, redactStreamUrl } from './iptv-stream-probe.js';
import { IptvSyncService } from './iptv-sync.service.js';
import { classifyM3uEntry } from './m3u-classify.js';
import { iterateM3uFile, type ParsedM3uEntry } from './m3u-parser.js';
import { assertPublicHttp } from './public-http.js';

type TaskEnqueuer = {
  enqueue: (input: {
    type: ActivityTask['type'];
    name: string;
    libraryId?: string | null;
    itemId?: string | null;
    seriesKey?: string | null;
  }) => Promise<ActivityTask>;
};

const PROBE_TIMEOUT_MS = 8_000;

export type ImportOrigin =
  | { kind: 'url'; url: string }
  | { kind: 'file'; content: string | Buffer; fileName?: string }
  /** Arquivo já gravado em disco (upload Multer diskStorage) — sem Buffer. */
  | { kind: 'filePath'; filePath: string; fileName?: string; byteSize?: number };

export type ImportOptions = {
  feedName?: string;
  feedId?: string;
};

@Injectable()
export class IptvImportService implements OnModuleInit {
  private readonly logger = new Logger(IptvImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: IptvSyncService,
    private readonly identify: IptvIdentifyService,
    private readonly appState: AppStateService,
    private readonly activity: LibraryActivity,
    private readonly store: SegmentStoreService,
    private readonly moduleRef: ModuleRef,
  ) {}

  async onModuleInit() {
    await this.ensureSchema();
    const stuck = await this.prisma.iptvImportRun.updateMany({
      where: { status: { in: ['queued', 'running'] } },
      data: {
        status: 'error',
        error: 'Importação interrompida (processo reiniciado). Resultados parciais foram preservados.',
        finishedAt: new Date(),
      },
    });
    if (stuck.count > 0) {
      this.logger.warn(`IPTV import: ${stuck.count} execução(ões) interrompida(s).`);
    }
  }

  private async resolveTasks(): Promise<TaskEnqueuer> {
    const { SegmentTaskService } = await import('../library/segment-task.service.js');
    return this.moduleRef.get(SegmentTaskService, { strict: false });
  }

  importLimits() {
    return iptvImportPublicLimits();
  }

  /** Conta entradas de uma M3U sem gravar nem sondar streams. */
  async previewImport(sourceId: string, origin: ImportOrigin) {
    await this.requireManagedSource(sourceId);
    const prepared = await this.prepareWorkFile(sourceId, origin);
    const maxEntries = iptvMaxImportEntries();
    let totalFound = 0;
    const sample: Array<{ name: string; groupTitle: string | null; contentType: string }> = [];
    const byType: Record<string, number> = {};
    for await (const entry of iterateM3uFile(prepared.workPath)) {
      totalFound += 1;
      const classified = classifyM3uEntry(entry);
      byType[classified.contentType] = (byType[classified.contentType] ?? 0) + 1;
      if (sample.length < 8) {
        sample.push({
          name: classified.name.slice(0, 120),
          groupTitle: classified.groupTitle,
          contentType: classified.contentType,
        });
      }
      if (totalFound > maxEntries) {
        break;
      }
    }
    return {
      totalFound,
      truncated: totalFound > maxEntries,
      originKind: origin.kind === 'filePath' ? 'file' : origin.kind,
      originLabel: prepared.originLabel,
      byteSize: prepared.byteSize ?? null,
      byType,
      sample,
      limits: iptvImportPublicLimits(),
    };
  }

  async startImport(sourceId: string, origin: ImportOrigin, options: ImportOptions = {}) {
    const source = await this.requireManagedSource(sourceId);
    const active = await this.prisma.iptvImportRun.findFirst({
      where: { sourceId, status: { in: ['queued', 'running'] } },
    });
    if (active) {
      throw new BadRequestException({
        status: 'error',
        message: 'Já existe uma importação em andamento para esta lista.',
      });
    }

    const prepared = await this.prepareWorkFile(sourceId, origin);
    const feed = await this.resolveFeedForImport(sourceId, origin, prepared, options);

    const run = await this.prisma.iptvImportRun.create({
      data: {
        id: randomUUID(),
        sourceId,
        feedId: feed.id,
        feedName: feed.name,
        status: 'queued',
        originKind: origin.kind === 'filePath' ? 'file' : origin.kind,
        originLabel: prepared.originLabel,
        details: {
          workPath: prepared.workPath,
          byteSize: prepared.byteSize,
          originUrl: origin.kind === 'url' ? origin.url.trim() : null,
        },
      },
    });

    const tasks = await this.resolveTasks();
    const task = await tasks.enqueue({
      type: 'iptv-import',
      name: `Importar M3U — ${source.name} / ${feed.name}`,
      libraryId: null,
      itemId: run.id,
      seriesKey: sourceId,
    });

    await this.prisma.iptvImportRun.update({
      where: { id: run.id },
      data: { activityId: task.id },
    });

    return this.getImportRun(run.id);
  }

  async listFeeds(sourceId: string) {
    await this.requireManagedSource(sourceId);
    const feeds = await this.prisma.iptvFeed.findMany({
      where: { sourceId },
      orderBy: { createdAt: 'asc' },
    });
    const reports = await Promise.all(feeds.map((feed) => this.feedReport(feed.id)));
    return feeds.map((feed, index) => ({ ...feed, report: reports[index] }));
  }

  async getFeed(feedId: string) {
    const feed = await this.prisma.iptvFeed.findUnique({ where: { id: feedId } });
    if (!feed) {
      throw new NotFoundException({ status: 'error', message: 'Fonte M3U não encontrada.' });
    }
    return { ...feed, report: await this.feedReport(feedId) };
  }

  async updateFeed(
    feedId: string,
    patch: { name?: string; enabled?: boolean },
  ) {
    const feed = await this.prisma.iptvFeed.findUnique({ where: { id: feedId } });
    if (!feed) {
      throw new NotFoundException({ status: 'error', message: 'Fonte M3U não encontrada.' });
    }
    return this.prisma.iptvFeed.update({
      where: { id: feedId },
      data: {
        ...(patch.name?.trim() ? { name: patch.name.trim().slice(0, 200) } : {}),
        ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
      },
    });
  }

  async refreshFeed(feedId: string) {
    const feed = await this.prisma.iptvFeed.findUnique({ where: { id: feedId } });
    if (!feed) {
      throw new NotFoundException({ status: 'error', message: 'Fonte M3U não encontrada.' });
    }
    if (feed.originKind !== 'url' || !feed.originUrl?.trim()) {
      throw new BadRequestException({
        status: 'error',
        message: 'Só é possível atualizar automaticamente fontes importadas por URL.',
      });
    }
    return this.startImport(
      feed.sourceId,
      { kind: 'url', url: feed.originUrl },
      { feedId: feed.id, feedName: feed.name },
    );
  }

  async deleteFeed(feedId: string) {
    const feed = await this.prisma.iptvFeed.findUnique({ where: { id: feedId } });
    if (!feed) {
      throw new NotFoundException({ status: 'error', message: 'Fonte M3U não encontrada.' });
    }
    // Remove apenas entradas desta fonte; conteúdos unificados com outras fontes permanecem.
    const removed = await this.prisma.iptvEntry.deleteMany({ where: { feedId } });
    await this.prisma.iptvFeed.delete({ where: { id: feedId } });
    await this.refreshEntryCount(feed.sourceId);
    try {
      const { IptvService } = await import('./iptv.service.js');
      const lists = this.moduleRef.get(IptvService, { strict: false });
      await lists.rebuildOwnedPlaylist(feed.sourceId);
    } catch {
      // Contagem já atualizada.
    }
    return { ok: true, feedId, removedEntries: removed.count };
  }

  private async prepareWorkFile(sourceId: string, origin: ImportOrigin) {
    let originLabel: string;
    let workPath: string;
    let byteSize = 0;
    const dir = path.join(this.appState.dataDir(), 'iptv', 'imports', sourceId);
    await mkdir(dir, { recursive: true });
    await this.assertDiskSpace(dir);

    if (origin.kind === 'url') {
      const url = origin.url.trim();
      if (!url) {
        throw new BadRequestException({ status: 'error', message: 'Informe a URL da lista M3U.' });
      }
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new BadRequestException({ status: 'error', message: 'URL inválida.' });
      }
      try {
        await assertPublicHttp(parsed);
      } catch {
        throw new BadRequestException({
          status: 'error',
          message: 'Esta URL não pode ser usada (host privado ou inválido).',
        });
      }
      originLabel = redactStreamUrl(url);
      workPath = path.join(dir, `${Date.now()}.m3u8`);
      await this.sync.downloadPlaylistToFile(url, workPath);
      byteSize = (await stat(workPath)).size;
    } else if (origin.kind === 'filePath') {
      const info = await stat(origin.filePath).catch(() => null);
      if (!info?.isFile()) {
        throw new BadRequestException({
          status: 'error',
          message: 'Arquivo de upload ausente ou incompleto.',
        });
      }
      if (info.size > iptvUploadMaxBytes()) {
        throw new BadRequestException({
          status: 'error',
          message: `Arquivo excede o limite de ${Math.round(iptvUploadMaxBytes() / (1024 * 1024))} MB.`,
        });
      }
      if (info.size === 0) {
        throw new BadRequestException({
          status: 'error',
          message: 'Arquivo vazio — upload incompleto?',
        });
      }
      await this.assertLooksLikeM3uFile(origin.filePath);
      originLabel = (origin.fileName ?? path.basename(origin.filePath)).slice(0, 200);
      workPath = path.join(dir, `${Date.now()}.m3u8`);
      await rename(origin.filePath, workPath).catch(async () => {
        // Cross-device: copia por stream e remove origem.
        await this.copyFileStreaming(origin.filePath, workPath);
        await rm(origin.filePath, { force: true }).catch(() => undefined);
      });
      byteSize = (await stat(workPath)).size;
    } else {
      // Compat: Buffer pequeno (testes / preview legado).
      const peek =
        typeof origin.content === 'string'
          ? origin.content.slice(0, 64)
          : origin.content.subarray(0, 64).toString('utf8');
      if (!peek.includes('#EXT')) {
        throw new BadRequestException({
          status: 'error',
          message: 'O arquivo não parece ser uma lista M3U válida.',
        });
      }
      const size =
        typeof origin.content === 'string'
          ? Buffer.byteLength(origin.content)
          : origin.content.byteLength;
      if (size > iptvUploadMaxBytes()) {
        throw new BadRequestException({
          status: 'error',
          message: `Arquivo excede o limite de ${Math.round(iptvUploadMaxBytes() / (1024 * 1024))} MB.`,
        });
      }
      originLabel = (origin.fileName ?? 'upload.m3u').slice(0, 200);
      workPath = path.join(dir, `${Date.now()}.m3u8`);
      await writeFile(
        workPath,
        typeof origin.content === 'string' ? origin.content : origin.content,
      );
      byteSize = size;
    }
    return { originLabel, workPath, byteSize };
  }

  private async assertLooksLikeM3uFile(filePath: string) {
    const peek = await new Promise<string>((resolve, reject) => {
      const stream = createReadStream(filePath, { encoding: 'utf8', start: 0, end: 255 });
      let data = '';
      stream.on('data', (chunk) => {
        data += chunk;
      });
      stream.on('end', () => resolve(data));
      stream.on('error', reject);
    });
    if (!peek.includes('#EXT')) {
      throw new BadRequestException({
        status: 'error',
        message: 'O arquivo não parece ser uma lista M3U válida.',
      });
    }
  }

  private async copyFileStreaming(from: string, to: string) {
    const { createWriteStream } = await import('node:fs');
    const { pipeline } = await import('node:stream/promises');
    await pipeline(createReadStream(from), createWriteStream(to));
  }

  private async assertDiskSpace(dir: string) {
    try {
      const { statfs } = await import('node:fs/promises');
      const info = await statfs(dir);
      const free = Number(info.bavail) * Number(info.bsize);
      const need = iptvUploadMinFreeBytes();
      if (Number.isFinite(free) && free < need) {
        throw new BadRequestException({
          status: 'error',
          message: `Espaço em disco insuficiente (livre < ${Math.round(need / (1024 * 1024))} MB).`,
        });
      }
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      // Plataformas sem statfs: segue sem bloquear.
    }
  }

  private async resolveFeedForImport(
    sourceId: string,
    origin: ImportOrigin,
    prepared: { originLabel: string },
    options: ImportOptions,
  ) {
    if (options.feedId) {
      const existing = await this.prisma.iptvFeed.findFirst({
        where: { id: options.feedId, sourceId },
      });
      if (!existing) {
        throw new NotFoundException({ status: 'error', message: 'Fonte M3U não encontrada.' });
      }
      return this.prisma.iptvFeed.update({
        where: { id: existing.id },
        data: {
          ...(options.feedName?.trim()
            ? { name: options.feedName.trim().slice(0, 200) }
            : {}),
          originKind: origin.kind === 'filePath' ? 'file' : origin.kind,
          originLabel: prepared.originLabel,
          originUrl: origin.kind === 'url' ? origin.url.trim() : existing.originUrl,
          lastError: null,
        },
      });
    }

    const feedCount = await this.prisma.iptvFeed.count({ where: { sourceId } });
    const name =
      options.feedName?.trim().slice(0, 200) ||
      prepared.originLabel.slice(0, 80) ||
      `Fonte ${feedCount + 1}`;
    return this.prisma.iptvFeed.create({
      data: {
        id: randomUUID(),
        sourceId,
        name,
        originKind: origin.kind === 'filePath' ? 'file' : origin.kind,
        originLabel: prepared.originLabel,
        originUrl: origin.kind === 'url' ? origin.url.trim() : null,
        enabled: true,
      },
    });
  }

  async runActivityTask(task: ActivityTask, signal: AbortSignal) {
    const runId = task.itemId;
    if (!runId) {
      throw new Error('Importação sem id de execução.');
    }
    const run = await this.prisma.iptvImportRun.findUnique({ where: { id: runId } });
    if (!run) {
      throw new Error('Execução de importação não encontrada.');
    }
    const details = (run.details ?? {}) as { workPath?: string; byteSize?: number };
    const workPath = details.workPath;
    if (!workPath) {
      throw new Error('Arquivo de trabalho da importação ausente.');
    }
    const feedId = run.feedId;
    const maxEntries = iptvMaxImportEntries();
    const upsertBatch = iptvImportUpsertBatchSize();
    const probeConcurrency = iptvImportProbeConcurrency();
    const fileBytes =
      details.byteSize ?? (await stat(workPath).then((s) => s.size).catch(() => 0));
    const probeEnabled =
      iptvImportProbeEnabled() && fileBytes > 0 && fileBytes < iptvDeferProbeBytes();

    await this.prisma.iptvImportRun.update({
      where: { id: run.id },
      data: {
        status: 'running',
        startedAt: new Date(),
        error: null,
        details: { ...details, byteSize: fileBytes, probeEnabled, phase: 'import' },
      },
    });

    const stats = {
      totalFound: 0,
      approved: 0,
      rejected: 0,
      problems: 0,
      unavailable: 0,
      unverifiable: 0,
      pendingIdentify: 0,
      identified: 0,
      byPoster: 0,
      byNameYear: 0,
      byName: 0,
      ambiguous: 0,
      movies: 0,
      series: 0,
      live: 0,
      malformed: 0,
    };

    const queue: ParsedM3uEntry[] = [];
    const flushAt = probeEnabled ? Math.max(probeConcurrency * 2, upsertBatch) : upsertBatch;

    const flush = async () => {
      if (queue.length === 0) return;
      const batch = queue.splice(0, queue.length);
      await this.processBatch(
        run.sourceId,
        run.id,
        feedId,
        batch,
        stats,
        signal,
        task,
        probeEnabled,
      );
    };

    try {
      task.currentFile = probeEnabled
        ? 'Lendo M3U (com verificação de streams)…'
        : 'Lendo M3U em streaming (probe adiado)…';
      await this.store.saveTask(task);

      for await (const entry of iterateM3uFile(workPath)) {
        if (signal.aborted) break;
        if (!entry.streamUrl?.trim() || !entry.name?.trim()) {
          stats.malformed += 1;
          continue;
        }
        stats.totalFound += 1;
        if (stats.totalFound > maxEntries) break;
        queue.push(entry);
        if (queue.length >= flushAt) {
          await flush();
          this.applyImportProgress(task, stats);
          task.currentFile = entry.name.slice(0, 120);
          await this.store.saveTask(task);
          this.activity.publishTask();
          await this.persistRunStats(run.id, stats, 'running');
        }
      }
      await flush();

      const pendingIdentify = await this.prisma.iptvEntry.count({
        where: {
          sourceId: run.sourceId,
          importRunId: run.id,
          contentType: { in: ['movie', 'series'] },
          tmdbId: null,
        },
      });
      stats.pendingIdentify = pendingIdentify;
      stats.identified = 0;

      const entryCount = await this.prisma.iptvEntry.count({
        where: { sourceId: run.sourceId, available: true, hidden: false },
      });
      await this.prisma.iptvSource.update({
        where: { id: run.sourceId },
        data: {
          entryCount,
          lastSyncAt: new Date(),
          lastSyncStatus: signal.aborted ? 'partial' : 'ok',
          lastError: signal.aborted
            ? 'Importação cancelada; entradas importadas foram mantidas.'
            : null,
        },
      });

      if (feedId) {
        const feedEntryCount = await this.prisma.iptvEntry.count({
          where: { feedId, available: true, hidden: false },
        });
        await this.prisma.iptvFeed.update({
          where: { id: feedId },
          data: {
            entryCount: feedEntryCount,
            lastImportAt: new Date(),
            lastImportStatus: signal.aborted ? 'partial' : 'ok',
            lastError: signal.aborted
              ? 'Importação cancelada; entradas importadas foram mantidas.'
              : null,
          },
        });
      }

      try {
        const { IptvService } = await import('./iptv.service.js');
        const lists = this.moduleRef.get(IptvService, { strict: false });
        await lists.rebuildOwnedPlaylist(run.sourceId);
      } catch (error) {
        this.logger.warn(
          `M3U próprio não regenerado: ${error instanceof Error ? error.message : 'falha'}`,
        );
      }

      await this.persistRunStats(
        run.id,
        stats,
        signal.aborted ? 'cancelled' : 'ok',
        signal.aborted ? 'Importação cancelada; resultados parciais preservados.' : null,
      );

      if (!signal.aborted && pendingIdentify > 0) {
        try {
          await this.enqueueIdentifyAfterImport(run.sourceId);
        } catch (error) {
          this.logger.warn(
            `Fila de identificação pós-import: ${error instanceof Error ? error.message : 'falha'}`,
          );
        }
      }

      if (!signal.aborted) {
        await rm(workPath, { force: true }).catch(() => undefined);
      }

      task.result = [
        `${stats.totalFound} lidas`,
        `${stats.approved} importadas`,
        `${stats.movies} filmes`,
        `${stats.series} séries`,
        `${stats.live} canais`,
        `${stats.rejected} rejeitadas no probe`,
        `${stats.malformed} malformadas`,
        `${stats.pendingIdentify} pendentes de identificação`,
        probeEnabled ? 'probe ativo' : 'probe adiado',
      ].join(' · ');
      this.applyImportProgress(task, stats, true);
      task.currentFile = null;
      await this.store.saveTask(task);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha na importação.';
      await this.persistRunStats(run.id, stats, 'error', message);
      throw error;
    }
  }

  private async enqueueIdentifyAfterImport(sourceId: string) {
    const tasks = await this.resolveTasks();
    await tasks.enqueue({
      type: 'iptv-identify-movies',
      name: 'Identificar VOD M3U após importação',
      libraryId: null,
      itemId: sourceId,
      seriesKey: sourceId,
    });
  }

  private async processBatch(
    sourceId: string,
    importRunId: string,
    feedId: string | null,
    batch: ParsedM3uEntry[],
    stats: {
      approved: number;
      rejected: number;
      problems: number;
      unavailable: number;
      unverifiable: number;
      movies: number;
      series: number;
      live: number;
      malformed: number;
    },
    signal: AbortSignal,
    task: ActivityTask,
    probeEnabled: boolean,
  ) {
    const upsertBatch = iptvImportUpsertBatchSize();
    const probeConcurrency = iptvImportProbeConcurrency();
    const toPersist: ImportUpsertRow[] = [];

    const accept = (
      raw: ParsedM3uEntry,
      integrity: { status: string | null; httpCode: number | null; reason: string | null },
    ) => {
      const classified = classifyM3uEntry(raw);
      if (classified.contentType === 'movie') stats.movies += 1;
      else if (classified.contentType === 'series') stats.series += 1;
      else if (classified.contentType === 'live') stats.live += 1;
      toPersist.push({
        sourceId,
        feedId,
        importRunId,
        contentType: classified.contentType,
        name: classified.name.slice(0, 500),
        groupTitle: classified.groupTitle,
        tvgId: classified.tvgId,
        logoUrl: classified.logoUrl?.slice(0, 2000) ?? null,
        streamUrl: raw.streamUrl,
        season: classified.season,
        episode: classified.episode,
        year: classified.year,
        catalogKey: classified.catalogKey,
        integrityStatus: integrity.status,
        integrityHttpCode: integrity.httpCode,
        integrityReason: integrity.reason,
      });
      stats.approved += 1;
      task.currentFile = classified.name.slice(0, 120);
    };

    if (!probeEnabled) {
      for (const raw of batch) {
        if (signal.aborted) break;
        accept(raw, { status: null, httpCode: null, reason: null });
      }
    } else {
      const workers = Array.from(
        { length: Math.min(probeConcurrency, batch.length) },
        async (_, worker) => {
          for (let i = worker; i < batch.length; i += probeConcurrency) {
            if (signal.aborted) return;
            const raw = batch[i]!;
            const probe = await probeStreamUrl(raw.streamUrl, {
              timeoutMs: PROBE_TIMEOUT_MS,
              signal,
            });
            const bucket = integrityBucket(probe.status);
            if (bucket !== 'working') {
              stats.rejected += 1;
              if (bucket === 'problems') stats.problems += 1;
              else if (bucket === 'unavailable') stats.unavailable += 1;
              else stats.unverifiable += 1;
              continue;
            }
            accept(raw, {
              status: probe.status,
              httpCode: probe.httpCode,
              reason: probe.reason,
            });
          }
        },
      );
      await Promise.all(workers);
    }

    for (let i = 0; i < toPersist.length; i += upsertBatch) {
      const slice = toPersist.slice(i, i + upsertBatch);
      try {
        await upsertImportEntryBatch(this.prisma, slice);
      } catch (error) {
        this.logger.warn(
          `Upsert lote falhou (${slice.length}): ${error instanceof Error ? error.message : 'erro'}`,
        );
        for (const row of slice) {
          try {
            await upsertImportEntryBatch(this.prisma, [row]);
          } catch {
            stats.malformed += 1;
            stats.approved = Math.max(0, stats.approved - 1);
          }
        }
      }
    }
    await this.store.saveTask(task);
  }


  async listImportRuns(sourceId: string) {
    await this.requireSource(sourceId);
    return this.prisma.iptvImportRun.findMany({
      where: { sourceId },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
  }

  async getImportRun(id: string) {
    const run = await this.prisma.iptvImportRun.findUnique({ where: { id } });
    if (!run) {
      throw new NotFoundException({ status: 'error', message: 'Importação não encontrada.' });
    }
    return run;
  }

  async listPending(sourceId: string, limit = 100) {
    await this.requireSource(sourceId);
    const take = Math.min(Math.max(limit, 1), 500);
    const entries = await this.prisma.iptvEntry.findMany({
      where: {
        sourceId,
        available: true,
        hidden: false,
        contentType: { in: ['movie', 'series'] },
        tmdbId: null,
      },
      orderBy: { updatedAt: 'desc' },
      take,
    });
    return {
      total: await this.prisma.iptvEntry.count({
        where: {
          sourceId,
          available: true,
          hidden: false,
          contentType: { in: ['movie', 'series'] },
          tmdbId: null,
        },
      }),
      items: entries.map((entry) => ({
        id: entry.id,
        name: entry.name,
        contentType: entry.contentType,
        groupTitle: entry.groupTitle,
        season: entry.season,
        episode: entry.episode,
        year: entry.year,
        identifyStatus: entry.identifyStatus,
        identifyMethod: entry.identifyMethod,
        identifyConfidence: entry.identifyConfidence,
        playItemId: `iptv:${entry.id}`,
        pending: true,
      })),
    };
  }

  async removePendingEntry(entryId: string) {
    const entry = await this.prisma.iptvEntry.findUnique({ where: { id: entryId } });
    if (!entry) {
      throw new NotFoundException({ status: 'error', message: 'Entrada não encontrada.' });
    }
    if (entry.tmdbId != null && entry.tmdbId > 0) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esta entrada já está identificada. Remova a fonte pela lista, se necessário.',
      });
    }
    await this.prisma.iptvEntry.delete({ where: { id: entryId } });
    await this.refreshEntryCount(entry.sourceId);
    try {
      const { IptvService } = await import('./iptv.service.js');
      const lists = this.moduleRef.get(IptvService, { strict: false });
      await lists.rebuildOwnedPlaylist(entry.sourceId);
    } catch {
      // Contagem já atualizada.
    }
    return { ok: true, removedId: entryId };
  }

  async sourceSummary(sourceId: string) {
    const source = await this.requireSource(sourceId);
    const feedEnabled = { OR: [{ feedId: null }, { feed: { enabled: true } }] };
    const baseWhere = {
      sourceId,
      available: true,
      hidden: false,
      ...feedEnabled,
    };
    const [
      vodEntries,
      playbackSourceCount,
      pendingIdentify,
      hiddenCount,
      lastImport,
      lastIntegrity,
      byType,
      feeds,
      movieIdentified,
      moviePending,
      seriesIdentified,
      seriesPending,
      byPoster,
      byNameYear,
      byName,
      needsReview,
      incomplete,
    ] = await Promise.all([
      this.prisma.iptvEntry.findMany({
        where: { ...baseWhere, contentType: { in: ['movie', 'series'] } },
        select: {
          tmdbId: true,
          contentType: true,
          catalogKey: true,
          name: true,
          groupTitle: true,
          year: true,
        },
      }),
      this.prisma.iptvEntry.count({ where: baseWhere }),
      this.prisma.iptvEntry.count({
        where: {
          ...baseWhere,
          contentType: { in: ['movie', 'series'] },
          tmdbId: null,
        },
      }),
      this.prisma.iptvEntry.count({ where: { sourceId, hidden: true } }),
      this.prisma.iptvImportRun.findFirst({
        where: { sourceId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.iptvIntegrityRun.findFirst({
        where: { sourceId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.iptvEntry.groupBy({
        by: ['contentType'],
        where: baseWhere,
        _count: { _all: true },
      }),
      this.listFeeds(sourceId),
      this.prisma.iptvEntry.count({
        where: { ...baseWhere, contentType: 'movie', tmdbId: { not: null } },
      }),
      this.prisma.iptvEntry.count({
        where: { ...baseWhere, contentType: 'movie', tmdbId: null },
      }),
      this.prisma.iptvEntry.count({
        where: { ...baseWhere, contentType: 'series', tmdbId: { not: null } },
      }),
      this.prisma.iptvEntry.count({
        where: { ...baseWhere, contentType: 'series', tmdbId: null },
      }),
      this.prisma.iptvEntry.count({
        where: {
          ...baseWhere,
          identifyMethod: { in: ['poster_exact', 'poster_title'] },
        },
      }),
      this.prisma.iptvEntry.count({
        where: { ...baseWhere, identifyMethod: 'name_year' },
      }),
      this.prisma.iptvEntry.count({
        where: {
          ...baseWhere,
          identifyMethod: { in: ['name', 'external_id', 'manual', 'alt_title'] },
        },
      }),
      this.prisma.iptvEntry.count({
        where: {
          ...baseWhere,
          identifyStatus: { in: ['ambiguous', 'conflict', 'low_confidence'] },
        },
      }),
      this.prisma.iptvEntry.count({
        where: {
          sourceId,
          available: true,
          hidden: false,
          AND: [
            feedEnabled,
            { OR: [{ name: '' }, { streamUrl: '' }, { logoUrl: null }] },
          ],
        },
      }),
    ]);

    // Conteúdos únicos: TMDB quando houver; senão agrupa série pelo nome/grupo e filme por nome+ano.
    const { seriesGroupKey } = await import('./iptv-series-title.js');
    const uniqueKeys = new Set<string>();
    for (const row of vodEntries) {
      if (row.tmdbId != null) {
        uniqueKeys.add(`${row.contentType}:tmdb:${row.tmdbId}`);
      } else if (row.contentType === 'series') {
        uniqueKeys.add(`series:group:${seriesGroupKey(row.name, row.groupTitle)}`);
      } else {
        uniqueKeys.add(`movie:name:${row.name.toLowerCase()}|${row.year ?? ''}`);
      }
    }
    const duplicatePlayback = Math.max(0, vodEntries.length - uniqueKeys.size);

    return {
      ...source,
      contentCount: uniqueKeys.size,
      playbackSourceCount,
      pendingIdentify,
      hiddenCount,
      lastImport,
      feeds,
      report: {
        totalEntries: playbackSourceCount,
        uniqueContents: uniqueKeys.size,
        moviesIdentified: movieIdentified,
        moviesPending: moviePending,
        seriesIdentified: seriesIdentified,
        seriesPending: seriesPending,
        duplicatePlaybackSources: duplicatePlayback,
        incompleteEntries: incomplete,
        identifiedByPoster: byPoster,
        identifiedByNameYear: byNameYear,
        identifiedByOther: byName,
        needsReview,
      },
      lastIntegrity: lastIntegrity
        ? {
            id: lastIntegrity.id,
            status: lastIntegrity.status,
            ok: lastIntegrity.ok,
            invalid: lastIntegrity.invalid,
            temporary: lastIntegrity.temporary,
            finishedAt: lastIntegrity.finishedAt,
          }
        : null,
      byType: Object.fromEntries(byType.map((row) => [row.contentType, row._count._all])),
    };
  }

  private async feedReport(feedId: string) {
    const baseWhere = { feedId, available: true, hidden: false };
    const [
      playbackSourceCount,
      identified,
      pending,
      byPoster,
      byNameYear,
      ambiguous,
      byType,
    ] = await Promise.all([
      this.prisma.iptvEntry.count({ where: baseWhere }),
      this.prisma.iptvEntry.count({
        where: {
          ...baseWhere,
          contentType: { in: ['movie', 'series'] },
          tmdbId: { not: null },
        },
      }),
      this.prisma.iptvEntry.count({
        where: {
          ...baseWhere,
          contentType: { in: ['movie', 'series'] },
          tmdbId: null,
        },
      }),
      this.prisma.iptvEntry.count({
        where: {
          ...baseWhere,
          identifyMethod: { in: ['poster_exact', 'poster_title'] },
        },
      }),
      this.prisma.iptvEntry.count({
        where: { ...baseWhere, identifyMethod: 'name_year' },
      }),
      this.prisma.iptvEntry.count({
        where: {
          ...baseWhere,
          identifyStatus: { in: ['ambiguous', 'conflict', 'low_confidence'] },
        },
      }),
      this.prisma.iptvEntry.groupBy({
        by: ['contentType'],
        where: baseWhere,
        _count: { _all: true },
      }),
    ]);
    return {
      playbackSourceCount,
      identified,
      pendingIdentify: pending,
      identifiedByPoster: byPoster,
      identifiedByNameYear: byNameYear,
      needsReview: ambiguous,
      byType: Object.fromEntries(byType.map((row) => [row.contentType, row._count._all])),
    };
  }

  /** Progresso 0–100 e summary tipado para o painel de atividades. */
  private applyImportProgress(
    task: ActivityTask,
    stats: {
      totalFound: number;
      approved: number;
      rejected: number;
      problems: number;
      unavailable: number;
      unverifiable: number;
      pendingIdentify: number;
      identified: number;
      movies: number;
      series: number;
      live: number;
      malformed: number;
      ambiguous?: number;
    },
    done = false,
  ) {
    const handled = stats.approved + stats.rejected + stats.malformed;
    task.processed = stats.approved + stats.rejected;
    task.total = Math.max(stats.totalFound, task.processed);
    task.progress = done
      ? 100
      : stats.totalFound > 0
        ? Math.min(92, Math.round((handled / stats.totalFound) * 100))
        : 0;
    task.summary = {
      eligible: stats.totalFound,
      analyzed: stats.approved,
      introDetected: stats.movies,
      creditsDetected: stats.series,
      inconclusive: stats.live,
      notFound: stats.pendingIdentify,
      failed: stats.rejected + stats.malformed,
      manualPreserved: stats.identified,
      durationSeconds: task.summary?.durationSeconds ?? null,
      // Campos IPTV (painel de atividades)
      totalFound: stats.totalFound,
      imported: stats.approved,
      movies: stats.movies,
      series: stats.series,
      live: stats.live,
      rejected: stats.rejected,
      malformed: stats.malformed,
      pendingIdentify: stats.pendingIdentify,
      identified: stats.identified,
      identifyFailed: stats.ambiguous ?? 0,
    } as ActivityTask['summary'];
  }

  private async persistRunStats(
    runId: string,
    stats: {
      totalFound: number;
      approved: number;
      rejected: number;
      problems: number;
      unavailable: number;
      unverifiable: number;
      pendingIdentify: number;
      identified: number;
      byPoster?: number;
      byNameYear?: number;
      byName?: number;
      ambiguous?: number;
    },
    status: string,
    error: string | null = null,
  ) {
    await this.prisma.iptvImportRun.update({
      where: { id: runId },
      data: {
        status,
        totalFound: stats.totalFound,
        approved: stats.approved,
        rejected: stats.rejected,
        problems: stats.problems,
        unavailable: stats.unavailable,
        unverifiable: stats.unverifiable,
        pendingIdentify: stats.pendingIdentify,
        identified: stats.identified,
        byPoster: stats.byPoster ?? 0,
        byNameYear: stats.byNameYear ?? 0,
        byName: stats.byName ?? 0,
        ambiguous: stats.ambiguous ?? 0,
        ...(status === 'running' ? {} : { finishedAt: new Date() }),
        ...(error ? { error } : {}),
      },
    });
  }

  private async refreshEntryCount(sourceId: string) {
    const entryCount = await this.prisma.iptvEntry.count({
      where: { sourceId, available: true, hidden: false },
    });
    await this.prisma.iptvSource.update({
      where: { id: sourceId },
      data: { entryCount },
    });
  }

  private async requireSource(id: string) {
    return this.requireManagedSource(id);
  }

  private async requireManagedSource(id: string) {
    const source = await this.prisma.iptvSource.findUnique({ where: { id } });
    if (!source || source.kind !== 'managed') {
      throw new NotFoundException({
        status: 'error',
        message: 'Lista própria não encontrada.',
      });
    }
    return source;
  }

  private async ensureSchema() {
    await ensureIptvSchema(this.prisma, this.logger);
  }
}

/** Hash estável para testes sem Prisma. */
export function importCatalogFingerprint(name: string, streamUrl: string) {
  return createHash('sha1').update(`${name}|${streamUrl}`).digest('hex').slice(0, 16);
}
