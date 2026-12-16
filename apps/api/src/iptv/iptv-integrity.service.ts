import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppStateService } from '../experience/app-state.service.js';
import { LibraryActivity } from '../library/library-activity.js';
import { ActivityTask, SegmentStoreService } from '../library/segment-store.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  emptyIntegrityStats,
  emptyRunDetails,
  integrityBucket,
  integrityStatusLabel,
  isCleanupCandidate,
  type IptvIntegrityRunDetails,
  type IptvIntegrityStats,
} from './iptv-integrity-types.js';
import { IptvSyncService } from './iptv-sync.service.js';
import { removeM3uEntriesByUrls } from './m3u-entry-edit.js';
import {
  formatProbeDiagnosis,
  probeStreamUrl,
  redactStreamUrl,
} from './iptv-stream-probe.js';

type TaskEnqueuer = {
  enqueue: (input: {
    type: ActivityTask['type'];
    name: string;
    libraryId?: string | null;
    itemId?: string | null;
    seriesKey?: string | null;
  }) => Promise<ActivityTask>;
};

const DEFAULT_CONCURRENCY = 4;
const PROBE_TIMEOUT_MS = 8_000;
const PROGRESS_EVERY = 8;

@Injectable()
export class IptvIntegrityService implements OnModuleInit {
  private readonly logger = new Logger(IptvIntegrityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: IptvSyncService,
    private readonly appState: AppStateService,
    private readonly activity: LibraryActivity,
    private readonly store: SegmentStoreService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private async resolveTasks(): Promise<TaskEnqueuer> {
    // Lazy para evitar ciclo ESM Library ↔ IPTV na inicialização.
    const { SegmentTaskService } = await import('../library/segment-task.service.js');
    return this.moduleRef.get(SegmentTaskService, { strict: false });
  }

  async onModuleInit() {
    await this.ensureSchema();
    const stuck = await this.prisma.iptvIntegrityRun.updateMany({
      where: { status: { in: ['queued', 'running'] } },
      data: {
        status: 'error',
        error: 'Verificação interrompida (processo reiniciado).',
        finishedAt: new Date(),
      },
    });
    if (stuck.count > 0) {
      this.logger.warn(`IPTV integridade: ${stuck.count} execução(ões) interrompida(s).`);
    }
  }

  /** Enfileira verificação via sistema de atividades. */
  async startCheck(sourceId: string) {
    const source = await this.requireSource(sourceId);
    const active = await this.prisma.iptvIntegrityRun.findFirst({
      where: { sourceId, status: { in: ['queued', 'running'] } },
    });
    if (active) {
      throw new BadRequestException({
        status: 'error',
        message: 'Já existe uma verificação em andamento para esta lista.',
      });
    }

    const total = await this.prisma.iptvEntry.count({ where: { sourceId } });
    if (total === 0) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esta lista ainda não tem entradas. Sincronize antes de verificar.',
      });
    }

    const stats = emptyIntegrityStats(total);
    const run = await this.prisma.iptvIntegrityRun.create({
      data: {
        id: randomUUID(),
        sourceId,
        status: 'queued',
        total: stats.total,
        processed: stats.processed,
        ok: stats.ok,
        invalid: stats.invalid,
        temporary: stats.temporary,
        auth: stats.auth,
        incompatible: stats.incompatible,
        unchecked: stats.unchecked,
        removed: stats.removed,
      },
    });

    const tasks = await this.resolveTasks();
    const task = await tasks.enqueue({
      type: 'iptv-integrity',
      name: `Integridade M3U · ${source.name}`,
      seriesKey: `iptv-integrity:${sourceId}`,
      itemId: run.id,
    });

    await this.prisma.iptvIntegrityRun.update({
      where: { id: run.id },
      data: { activityId: task.id },
    });

    return this.getRun(run.id);
  }

  async runActivityTask(task: ActivityTask, signal: AbortSignal) {
    const runId = task.itemId;
    if (!runId) {
      throw new Error('Tarefa de integridade sem identificador da execução.');
    }
    const run = await this.prisma.iptvIntegrityRun.findUnique({ where: { id: runId } });
    if (!run) {
      throw new Error('Execução de integridade não encontrada.');
    }

    const startedAt = new Date();
    await this.prisma.iptvIntegrityRun.update({
      where: { id: runId },
      data: { status: 'running', startedAt, processed: 0 },
    });

    const stats = emptyIntegrityStats(run.total);
    task.total = run.total;
    task.processed = 0;
    task.progress = 0;
    task.currentFile = 'Preparando verificação…';
    task.logs.push({
      at: new Date().toISOString(),
      level: 'info',
      message: `Verificando ${run.total.toLocaleString('pt-BR')} entradas da lista.`,
    });
    await this.store.saveTask(task);
    this.activity.publishTask();

    const entries = await this.prisma.iptvEntry.findMany({
      where: { sourceId: run.sourceId },
      select: {
        id: true,
        name: true,
        streamUrl: true,
        contentType: true,
        season: true,
        episode: true,
        hidden: true,
        hiddenReason: true,
      },
      orderBy: { name: 'asc' },
    });

    const concurrency = this.concurrency();
    let index = 0;
    const details = emptyRunDetails();

    const worker = async () => {
      while (!signal.aborted) {
        const current = index;
        index += 1;
        if (current >= entries.length) {
          return;
        }
        const entry = entries[current];
        task.currentFile = entry.name;
        const result = await probeStreamUrl(entry.streamUrl, {
          timeoutMs: PROBE_TIMEOUT_MS,
          signal,
        });
        if (signal.aborted) {
          return;
        }

        const diagnosis = formatProbeDiagnosis(result);
        const detail = {
          stage: result.stage ?? null,
          responseKind: result.responseKind ?? null,
          serverMessage: result.serverMessage ?? null,
          contentType: result.contentType,
          elapsedMs: result.elapsedMs,
          finalUrl: result.finalUrl ?? null,
          reason: result.reason,
        };

        const recovered =
          result.status === 'ok' &&
          entry.hidden === true &&
          entry.hiddenReason === 'unavailable';
        await this.prisma.iptvEntry.update({
          where: { id: entry.id },
          data: {
            integrityStatus: result.status,
            integrityHttpCode: result.httpCode,
            integrityReason: diagnosis.slice(0, 1500),
            integrityDetail: detail,
            integrityCheckedAt: new Date(),
            ...(recovered ? { hidden: false, hiddenReason: null } : {}),
          },
        });

        stats.processed += 1;
        stats[result.status] += 1;
        this.accumulateDetails(details, entry, result);

        if (stats.processed % PROGRESS_EVERY === 0 || stats.processed === stats.total) {
          const progress = stats.total > 0 ? Math.round((stats.processed / stats.total) * 100) : 100;
          task.processed = stats.processed;
          task.progress = progress;
          task.result = this.progressMessage(stats);
          await this.store.saveTask(task);
          await this.prisma.iptvIntegrityRun.update({
            where: { id: runId },
            data: {
              processed: stats.processed,
              ok: stats.ok,
              invalid: stats.invalid,
              temporary: stats.temporary,
              auth: stats.auth,
              incompatible: stats.incompatible,
              unchecked: stats.unchecked,
              details,
            },
          });
          this.activity.publishTask();
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      if (signal.aborted) {
        await this.finishRun(runId, task, stats, startedAt, 'cancelled', 'Verificação cancelada.', details);
        return;
      }
      await this.finishRun(
        runId,
        task,
        stats,
        startedAt,
        'completed',
        `Verificação concluída: ${stats.ok} funcionando, ${this.problemCount(stats)} com problemas/indisponíveis.`,
        details,
      );
    } catch (error) {
      if (signal.aborted) {
        await this.finishRun(runId, task, stats, startedAt, 'cancelled', 'Verificação cancelada.', details);
        return;
      }
      const message = error instanceof Error ? error.message : 'Falha na verificação.';
      await this.finishRun(runId, task, stats, startedAt, 'error', message, details);
      throw error;
    }
  }

  async getRun(runId: string) {
    const run = await this.prisma.iptvIntegrityRun.findUnique({
      where: { id: runId },
      include: { source: { select: { id: true, name: true, kind: true } } },
    });
    if (!run) {
      throw new NotFoundException({ status: 'error', message: 'Verificação não encontrada.' });
    }
    return this.serializeRun(run);
  }

  async listRuns(sourceId: string) {
    await this.requireSource(sourceId);
    const runs = await this.prisma.iptvIntegrityRun.findMany({
      where: { sourceId },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: { source: { select: { id: true, name: true, kind: true } } },
    });
    return runs.map((run) => this.serializeRun(run));
  }

  async latestSummary(sourceId: string) {
    const source = await this.requireSource(sourceId);
    const latest = await this.prisma.iptvIntegrityRun.findFirst({
      where: { sourceId },
      orderBy: { createdAt: 'desc' },
      include: { source: { select: { id: true, name: true, kind: true } } },
    });
    const grouped = await this.prisma.iptvEntry.groupBy({
      by: ['integrityStatus'],
      where: { sourceId },
      _count: { _all: true },
    });
    const distribution: Record<string, number> = {
      ok: 0,
      invalid: 0,
      temporary: 0,
      auth: 0,
      incompatible: 0,
      unchecked: 0,
      null: 0,
    };
    for (const row of grouped) {
      const key = row.integrityStatus ?? 'null';
      distribution[key] = row._count._all;
    }
    const total = await this.prisma.iptvEntry.count({ where: { sourceId } });
    const working = distribution.ok;
    const problems = distribution.invalid + distribution.incompatible;
    const unavailable = distribution.temporary;
    const unverifiable = distribution.auth + distribution.unchecked;
    const notChecked = distribution.null;
    return {
      source: {
        id: source.id,
        name: source.name,
        kind: source.kind,
        canCleanupFile: source.kind === 'managed',
      },
      total,
      working,
      problems,
      unavailable,
      unverifiable,
      unchecked: notChecked,
      removed: latest?.removed ?? 0,
      distribution: {
        ok: distribution.ok,
        invalid: distribution.invalid,
        temporary: distribution.temporary,
        auth: distribution.auth,
        incompatible: distribution.incompatible,
        unchecked: distribution.unchecked + distribution.null,
      },
      buckets: {
        working,
        problems,
        unavailable,
        unverifiable,
        unverified: notChecked,
      },
      details: (latest?.details as IptvIntegrityRunDetails | null) ?? null,
      latestRun: latest ? this.serializeRun(latest) : null,
      labels: {
        ok: integrityStatusLabel('ok'),
        invalid: integrityStatusLabel('invalid'),
        temporary: integrityStatusLabel('temporary'),
        auth: integrityStatusLabel('auth'),
        incompatible: integrityStatusLabel('incompatible'),
        unchecked: integrityStatusLabel('unchecked'),
      },
    };
  }

  /**
   * Relatório pós-varredura: conteúdos sem fonte ok vs fontes com problemas.
   * Não remove nem oculta nada — só informa para confirmação do usuário.
   */
  async rescanReport(sourceId: string) {
    await this.requireSource(sourceId);
    const entries = await this.prisma.iptvEntry.findMany({
      where: { sourceId, available: true },
      select: {
        id: true,
        name: true,
        contentType: true,
        tmdbId: true,
        season: true,
        episode: true,
        integrityStatus: true,
        hidden: true,
        hiddenReason: true,
        catalogKey: true,
      },
    });

    const problemSources = entries.filter((entry) => {
      const bucket = integrityBucket(entry.integrityStatus);
      return bucket === 'problems' || bucket === 'unavailable' || bucket === 'unverifiable';
    });

    const byContent = new Map<string, typeof entries>();
    for (const entry of entries) {
      const key =
        entry.tmdbId && entry.tmdbId > 0
          ? `tmdb:${entry.contentType}:${entry.tmdbId}:${entry.season ?? ''}:${entry.episode ?? ''}`
          : `key:${entry.catalogKey}`;
      const list = byContent.get(key) ?? [];
      list.push(entry);
      byContent.set(key, list);
    }

    let withWorking = 0;
    let withoutWorking = 0;
    const orphanContents: Array<{
      key: string;
      name: string;
      contentType: string;
      entryIds: string[];
    }> = [];

    for (const [key, group] of byContent) {
      const hasOk = group.some((item) => integrityBucket(item.integrityStatus) === 'working');
      if (hasOk) {
        withWorking += 1;
      } else {
        withoutWorking += 1;
        orphanContents.push({
          key,
          name: group[0]?.name ?? key,
          contentType: group[0]?.contentType ?? 'unknown',
          entryIds: group.map((item) => item.id),
        });
      }
    }

    return {
      analyzedContents: byContent.size,
      withWorkingSource: withWorking,
      withoutWorkingSource: withoutWorking,
      problemSources: problemSources.length,
      problemEntries: problemSources.slice(0, 100).map((entry) => ({
        id: entry.id,
        name: entry.name,
        integrityStatus: entry.integrityStatus,
        contentType: entry.contentType,
      })),
      orphanContents: orphanContents.slice(0, 100),
    };
  }

  /**
   * Aplica decisões do usuário após a varredura. Cancelar = não chamar este método.
   */
  async applyRescanActions(
    sourceId: string,
    input: {
      removeEntryIds?: string[];
      hideEntryIds?: string[];
      hideReason?: 'unavailable' | 'manual';
    },
  ) {
    await this.requireSource(sourceId);
    const removeIds = [...new Set((input.removeEntryIds ?? []).filter(Boolean))];
    const hideIds = [...new Set((input.hideEntryIds ?? []).filter(Boolean))];
    let removed = 0;
    let hidden = 0;

    if (removeIds.length > 0) {
      const result = await this.prisma.iptvEntry.deleteMany({
        where: { sourceId, id: { in: removeIds } },
      });
      removed = result.count;
    }

    if (hideIds.length > 0) {
      const reason = input.hideReason === 'manual' ? 'manual' : 'unavailable';
      const result = await this.prisma.iptvEntry.updateMany({
        where: { sourceId, id: { in: hideIds } },
        data: { hidden: true, hiddenReason: reason },
      });
      hidden = result.count;
    }

    const entryCount = await this.prisma.iptvEntry.count({
      where: { sourceId, available: true, hidden: false },
    });
    await this.prisma.iptvSource.update({
      where: { id: sourceId },
      data: { entryCount },
    });

    try {
      const { IptvService } = await import('./iptv.service.js');
      const lists = this.moduleRef.get(IptvService, { strict: false });
      await lists.rebuildOwnedPlaylist(sourceId);
    } catch {
      // Contagem já atualizada; arquivo derivado pode regenerar depois.
    }

    return { ok: true, removed, hidden, entryCount };
  }

  async listEntries(
    sourceId: string,
    query: { status?: string; q?: string; limit?: number; offset?: number },
  ) {
    await this.requireSource(sourceId);
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const offset = Math.max(query.offset ?? 0, 0);
    const where: {
      sourceId: string;
      integrityStatus?: string | null | { equals: null };
      OR?: Array<{ name: { contains: string; mode: 'insensitive' } }>;
    } = { sourceId };

    if (query.status && query.status !== 'all') {
      if (query.status === 'unverified') {
        where.integrityStatus = null;
      } else {
        where.integrityStatus = query.status;
      }
    }
    if (query.q?.trim()) {
      where.OR = [{ name: { contains: query.q.trim(), mode: 'insensitive' } }];
    }

    const [total, rows, source] = await Promise.all([
      this.prisma.iptvEntry.count({ where }),
      this.prisma.iptvEntry.findMany({
        where,
        orderBy: [{ integrityStatus: 'asc' }, { name: 'asc' }],
        skip: offset,
        take: limit,
        select: {
          id: true,
          name: true,
          streamUrl: true,
          contentType: true,
          groupTitle: true,
          available: true,
          integrityStatus: true,
          integrityHttpCode: true,
          integrityReason: true,
          integrityDetail: true,
          integrityCheckedAt: true,
          tmdbId: true,
          season: true,
          episode: true,
        },
      }),
      this.prisma.iptvSource.findUnique({
        where: { id: sourceId },
        select: { id: true, name: true, kind: true },
      }),
    ]);

    return {
      total,
      limit,
      offset,
      items: rows.map((row) => {
        const detail =
          row.integrityDetail && typeof row.integrityDetail === 'object'
            ? (row.integrityDetail as Record<string, unknown>)
            : null;
        return {
          id: row.id,
          name: row.name,
          contentType: row.contentType,
          groupTitle: row.groupTitle,
          available: row.available,
          tmdbId: row.tmdbId,
          season: row.season,
          episode: row.episode,
          streamUrl: redactStreamUrl(row.streamUrl),
          status: row.integrityStatus,
          statusLabel: integrityStatusLabel(row.integrityStatus),
          bucket: integrityBucket(row.integrityStatus),
          httpCode: row.integrityHttpCode,
          reason: row.integrityReason,
          diagnosis: detail,
          responseKind: typeof detail?.responseKind === 'string' ? detail.responseKind : null,
          stage: typeof detail?.stage === 'string' ? detail.stage : null,
          serverMessage:
            typeof detail?.serverMessage === 'string' ? detail.serverMessage : null,
          elapsedMs: typeof detail?.elapsedMs === 'number' ? detail.elapsedMs : null,
          checkedAt: row.integrityCheckedAt?.toISOString() ?? null,
          cleanupCandidate: isCleanupCandidate(row.integrityStatus),
          source: source
            ? { id: source.id, name: source.name, kind: source.kind }
            : { id: sourceId, name: '', kind: 'file' },
        };
      }),
    };
  }

  async cleanupPreview(sourceId: string) {
    const source = await this.requireSource(sourceId);
    const grouped = await this.prisma.iptvEntry.groupBy({
      by: ['integrityStatus'],
      where: { sourceId },
      _count: { _all: true },
    });
    const counts: Record<string, number> = {};
    for (const row of grouped) {
      counts[row.integrityStatus ?? 'null'] = row._count._all;
    }
    const invalid = counts.invalid ?? 0;
    return {
      source: {
        id: source.id,
        name: source.name,
        kind: source.kind,
        // Limpeza remove fontes da lista própria no banco e regenera o M3U derivado.
        canCleanupFile: source.kind === 'managed',
      },
      suggestedRemoval: invalid,
      counts: {
        invalid,
        temporary: counts.temporary ?? 0,
        auth: counts.auth ?? 0,
        incompatible: counts.incompatible ?? 0,
        unchecked: counts.unchecked ?? 0,
        ok: counts.ok ?? 0,
        unverified: counts.null ?? 0,
      },
      message:
        invalid > 0
          ? `Sugestão: remover ${invalid.toLocaleString('pt-BR')} fonte(s) comprovadamente inválida(s) da lista própria. O M3U Atomix será regenerado a partir do banco.`
          : 'Nenhuma fonte comprovadamente inválida para remover.',
    };
  }

  async cleanupInvalid(sourceId: string, entryIds?: string[]) {
    const source = await this.requireSource(sourceId);
    if (source.kind !== 'managed') {
      throw new BadRequestException({
        status: 'error',
        message:
          'A limpeza só remove fontes da lista própria Atomix. A origem M3U do usuário não é um arquivo administrável.',
      });
    }

    const where =
      entryIds && entryIds.length > 0
        ? { sourceId, id: { in: entryIds }, integrityStatus: 'invalid' as const }
        : { sourceId, integrityStatus: 'invalid' as const };

    const targets = await this.prisma.iptvEntry.findMany({
      where,
      select: { id: true, streamUrl: true, name: true, catalogKey: true },
    });
    if (targets.length === 0) {
      throw new BadRequestException({
        status: 'error',
        message: 'Nenhuma entrada inválida selecionada para remoção.',
      });
    }

    await this.prisma.iptvEntry.deleteMany({
      where: { id: { in: targets.map((item) => item.id) } },
    });

    const remaining = await this.prisma.iptvEntry.count({
      where: { sourceId, available: true, hidden: false },
    });
    await this.prisma.iptvSource.update({
      where: { id: sourceId },
      data: { entryCount: remaining },
    });

    try {
      const { IptvService } = await import('./iptv.service.js');
      const lists = this.moduleRef.get(IptvService, { strict: false });
      await lists.rebuildOwnedPlaylist(sourceId);
    } catch {
      // Entradas já removidas do banco.
    }

    const latest = await this.prisma.iptvIntegrityRun.findFirst({
      where: { sourceId },
      orderBy: { createdAt: 'desc' },
    });
    if (latest) {
      await this.prisma.iptvIntegrityRun.update({
        where: { id: latest.id },
        data: { removed: (latest.removed ?? 0) + targets.length },
      });
    }

    return {
      removedEntries: targets.length,
      removedFromFile: targets.length,
      remainingEntries: remaining,
      backupPath: null,
      sourceId,
      note: 'Fontes inválidas removidas da lista própria. O M3U Atomix foi regenerado a partir do banco. Favoritos e arquivos locais não foram alterados.',
    };
  }

  private async finishRun(
    runId: string,
    task: ActivityTask,
    stats: IptvIntegrityStats,
    startedAt: Date,
    status: 'completed' | 'cancelled' | 'error',
    message: string,
    details?: IptvIntegrityRunDetails,
  ) {
    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt.getTime();
    await this.prisma.iptvIntegrityRun.update({
      where: { id: runId },
      data: {
        status,
        processed: stats.processed,
        ok: stats.ok,
        invalid: stats.invalid,
        temporary: stats.temporary,
        auth: stats.auth,
        incompatible: stats.incompatible,
        unchecked: stats.unchecked,
        details: details ?? undefined,
        finishedAt,
        durationMs,
        error: status === 'error' ? message : null,
      },
    });
    task.processed = stats.processed;
    task.progress = stats.total > 0 ? Math.round((stats.processed / stats.total) * 100) : 100;
    task.result = message;
    task.currentFile = null;
    task.logs.push({
      at: new Date().toISOString(),
      level: status === 'error' ? 'error' : status === 'cancelled' ? 'warn' : 'info',
      message: `${message} (ok=${stats.ok}, problemas=${stats.invalid + stats.incompatible}, indisponíveis=${stats.temporary}, auth=${stats.auth}, sem evidência=${stats.unchecked})`,
    });
    await this.store.saveTask(task);
    this.activity.publishTask();
  }

  private accumulateDetails(
    details: IptvIntegrityRunDetails,
    entry: { contentType: string; season: number | null; episode: number | null },
    result: {
      status: string;
      httpCode: number | null;
      responseKind?: string | null;
      stage?: string;
      reason: string;
    },
  ) {
    if (entry.contentType === 'movie') {
      details.movies += 1;
    } else if (entry.contentType === 'series') {
      if (entry.season != null && entry.episode != null) {
        details.episodes += 1;
      } else {
        details.series += 1;
      }
    } else if (entry.contentType === 'live') {
      details.live += 1;
    } else {
      details.unknown += 1;
    }

    if (result.httpCode != null && result.httpCode >= 400) {
      details.httpErrors += 1;
    }
    if (result.responseKind === 'json') {
      details.jsonErrors += 1;
    }
    if (result.stage === 'manifest' && result.status !== 'ok') {
      details.invalidManifests += 1;
    }
    if (result.stage === 'segment' && result.status !== 'ok') {
      details.missingSegments += 1;
    }
    if (/timeout/i.test(result.reason)) {
      details.timeouts += 1;
    }
    if (result.responseKind === 'empty') {
      details.emptyResponses += 1;
    }
  }

  private serializeRun(run: {
    id: string;
    sourceId: string;
    activityId: string | null;
    status: string;
    total: number;
    processed: number;
    ok: number;
    invalid: number;
    temporary: number;
    auth: number;
    incompatible: number;
    unchecked: number;
    removed: number;
    details?: unknown;
    startedAt: Date | null;
    finishedAt: Date | null;
    durationMs: number | null;
    error: string | null;
    createdAt: Date;
    source?: { id: string; name: string; kind: string } | null;
  }) {
    const problems = run.invalid + run.incompatible;
    const progress = run.total > 0 ? Math.round((run.processed / run.total) * 100) : 0;
    return {
      id: run.id,
      sourceId: run.sourceId,
      activityId: run.activityId,
      status: run.status,
      total: run.total,
      processed: run.processed,
      progress,
      ok: run.ok,
      invalid: run.invalid,
      temporary: run.temporary,
      auth: run.auth,
      incompatible: run.incompatible,
      unchecked: run.unchecked,
      removed: run.removed,
      problems,
      unavailable: run.temporary,
      unverifiable: run.auth + run.unchecked,
      details: (run.details as IptvIntegrityRunDetails | null) ?? null,
      startedAt: run.startedAt?.toISOString() ?? null,
      finishedAt: run.finishedAt?.toISOString() ?? null,
      durationMs: run.durationMs,
      error: run.error,
      createdAt: run.createdAt.toISOString(),
      source: run.source
        ? {
            id: run.source.id,
            name: run.source.name,
            kind: run.source.kind,
            canCleanupFile: run.source.kind === 'managed',
          }
        : null,
      message: this.progressMessage({
        total: run.total,
        processed: run.processed,
        ok: run.ok,
        invalid: run.invalid,
        temporary: run.temporary,
        auth: run.auth,
        incompatible: run.incompatible,
        unchecked: run.unchecked,
        removed: run.removed,
      }),
    };
  }

  private progressMessage(stats: IptvIntegrityStats) {
    return `Verificando ${stats.processed.toLocaleString('pt-BR')} de ${stats.total.toLocaleString('pt-BR')} entradas · ${stats.ok} funcionando · ${stats.invalid + stats.incompatible} com problemas · ${stats.temporary} indisponíveis · ${stats.auth + stats.unchecked} sem verificação conclusiva.`;
  }

  private problemCount(stats: IptvIntegrityStats) {
    return stats.invalid + stats.temporary + stats.auth + stats.incompatible + stats.unchecked;
  }

  private concurrency() {
    const raw = process.env.ATOMIX_IPTV_INTEGRITY_CONCURRENCY?.trim();
    const parsed = raw ? Number(raw) : DEFAULT_CONCURRENCY;
    if (!Number.isFinite(parsed) || parsed < 1) {
      return DEFAULT_CONCURRENCY;
    }
    return Math.min(12, Math.floor(parsed));
  }

  private async requireSource(sourceId: string) {
    const source = await this.prisma.iptvSource.findUnique({ where: { id: sourceId } });
    if (!source) {
      throw new NotFoundException({ status: 'error', message: 'Fonte IPTV não encontrada.' });
    }
    return source;
  }

  private async writeBackup(sourceId: string, content: string) {
    const dir = path.join(this.appState.dataDir(), 'iptv', 'backups');
    await mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const hash = createHash('sha1').update(content).digest('hex').slice(0, 8);
    const target = path.join(dir, `${sourceId}.${stamp}.${hash}.m3u8`);
    await writeFile(target, content, 'utf8');
    // Cópia rápida também ao lado do arquivo ativo.
    const side = `${this.sync.sourceFilePath(sourceId)}.bak`;
    await copyFile(this.sync.sourceFilePath(sourceId), side).catch(() => undefined);
    return target;
  }

  private async ensureSchema() {
    const statements = [
      `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "integrityStatus" TEXT`,
      `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "integrityHttpCode" INTEGER`,
      `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "integrityReason" TEXT`,
      `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "integrityDetail" JSONB`,
      `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "integrityCheckedAt" TIMESTAMP(3)`,
      `CREATE INDEX IF NOT EXISTS "IptvEntry_integrityStatus_idx" ON "IptvEntry"("integrityStatus")`,
      `ALTER TABLE "IptvIntegrityRun" ADD COLUMN IF NOT EXISTS "details" JSONB`,
      `CREATE TABLE IF NOT EXISTS "IptvIntegrityRun" (
        "id" TEXT NOT NULL,
        "sourceId" TEXT NOT NULL,
        "activityId" TEXT,
        "status" TEXT NOT NULL,
        "total" INTEGER NOT NULL DEFAULT 0,
        "processed" INTEGER NOT NULL DEFAULT 0,
        "ok" INTEGER NOT NULL DEFAULT 0,
        "invalid" INTEGER NOT NULL DEFAULT 0,
        "temporary" INTEGER NOT NULL DEFAULT 0,
        "auth" INTEGER NOT NULL DEFAULT 0,
        "incompatible" INTEGER NOT NULL DEFAULT 0,
        "unchecked" INTEGER NOT NULL DEFAULT 0,
        "removed" INTEGER NOT NULL DEFAULT 0,
        "startedAt" TIMESTAMP(3),
        "finishedAt" TIMESTAMP(3),
        "durationMs" INTEGER,
        "error" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "IptvIntegrityRun_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "IptvIntegrityRun_sourceId_idx" ON "IptvIntegrityRun"("sourceId")`,
      `CREATE INDEX IF NOT EXISTS "IptvIntegrityRun_status_idx" ON "IptvIntegrityRun"("status")`,
    ];
    for (const sql of statements) {
      await this.prisma.$executeRawUnsafe(sql).catch((error) => {
        this.logger.debug(
          `ensureSchema: ${error instanceof Error ? error.message : 'falha ignorada'}`,
        );
      });
    }
  }
}
