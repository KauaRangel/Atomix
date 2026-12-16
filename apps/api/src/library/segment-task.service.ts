import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { FfmpegService } from './ffmpeg.service.js';
import { countRunningActivities } from './activity-history.js';
import { LibraryActivity } from './library-activity.js';
import { LibraryStoreService } from './library-store.service.js';
import { fileStillArriving } from './local-facts.js';
import { analysisSeconds, introAnalysisSeconds, locateFpcalc, readChromaprint, readCreditsSignals, readFingerprint, readRangeChromaprint, SegmentToolError } from './segment-media.js';
import {
  activitySeriesTitle,
  activitySubjectLabel,
  analysisIsCurrent,
  combineCredits,
  creditsDecision,
  describeSummary,
  duplicateTask,
  editionKey,
  findSharedChromaprints,
  findSharedEndingPrints,
  findSharedIntros,
  retainedAutomatic,
  recoverTask,
  seriesKey,
  summarizeReports,
  taskProgress,
  validSpan,
  type DetectionStatus,
  type FileDetection,
  type FileReport,
  type IntroSearch,
  type MediaSegment,
  type SegmentType,
  type SpectralFrame,
  type TaskStatus,
} from './segment-plan.js';
import { ActivityTask, SegmentStoreService } from './segment-store.service.js';
import type { LibraryFileRecord, MediaLibraryRecord } from './library.types.js';
import { clearTrickplayFiles, measureTrickplay } from './trickplay-files.js';
import { trickplayQueueDecision, trickplaySeriesKey, type TrickplaySettings } from './trickplay-plan.js';
import { TrickplayService } from './trickplay.service.js';
import { TrickplaySettingsService } from './trickplay-settings.service.js';

type IntegrityRunner = {
  runActivityTask: (task: ActivityTask, signal: AbortSignal) => Promise<void>;
};

type PreparedFile = {
  item: LibraryFileRecord;
  duration: number | null;
  frames: SpectralFrame[] | null;
  hashes: number[] | null;
  secondsPerHash: number | null;
  endingPrint: { hashes: number[]; secondsPerHash: number; offset: number } | null;
  endingPrintError: string | null;
  ending: { blacks: Array<{ start: number; end: number }>; energy: number[]; offset: number } | null;
  size: number | null;
  modifiedAt: string | null;
  error: string | null;
};

@Injectable()
export class SegmentTaskService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SegmentTaskService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = 0;
  private readonly cancellations = new Map<string, AbortController>();

  constructor(
    private readonly store: SegmentStoreService,
    private readonly libraries: LibraryStoreService,
    private readonly ffmpeg: FfmpegService,
    private readonly trickplay: TrickplayService,
    private readonly trickplaySettings: TrickplaySettingsService,
    private readonly moduleRef: ModuleRef,
    @Optional() private readonly activity?: LibraryActivity,
  ) {}

  onModuleInit() {
    void this.store.prepare().then(() => this.recover());
    this.timer = setInterval(() => {
      void this.pump();
    }, 1500);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
    }
    for (const controller of this.cancellations.values()) {
      controller.abort();
    }
  }

  async list(filters: { status?: string; type?: string; itemId?: string; from?: string }) {
    const from = filters.from ? Date.parse(filters.from) : null;
    const tasks = (await this.store.tasksSnapshot()).filter((task) => {
      if (filters.status && task.status !== filters.status) {
        return false;
      }
      if (filters.type && task.type !== filters.type) {
        return false;
      }
      if (filters.itemId && task.itemId !== filters.itemId && task.seriesKey !== filters.itemId) {
        return false;
      }
      if (from != null && Number.isFinite(from) && Date.parse(task.createdAt) < from) {
        return false;
      }
      return true;
    });
    const catalog = await this.activityCatalog();
    return tasks.map((task) => this.withDisplayNames(task, catalog));
  }

  async runningCount() {
    const tasks = await this.store.tasksSnapshot();
    return { running: countRunningActivities(tasks.map((task) => task.status)) };
  }

  async get(id: string) {
    return (await this.store.tasksSnapshot()).find((task) => task.id === id) ?? null;
  }

  async enqueue(input: {
    type: ActivityTask['type'];
    name: string;
    libraryId?: string | null;
    itemId?: string | null;
    seriesKey?: string | null;
  }) {
    const tasks = await this.store.tasksSnapshot();
    if (duplicateTask(tasks, input)) {
      return tasks.find(
        (task) =>
          task.type === input.type &&
          (task.itemId ?? null) === (input.itemId ?? null) &&
          (task.seriesKey ?? null) === (input.seriesKey ?? null) &&
          ['waiting', 'queued', 'running', 'cancel_requested'].includes(task.status),
      ) as ActivityTask;
    }
    const now = new Date().toISOString();
    const task: ActivityTask = {
      id: randomUUID(),
      type: input.type,
      name: input.name,
      status: 'queued',
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      progress: 0,
      processed: 0,
      total: 0,
      currentFile: null,
      result: null,
      error: null,
      logs: [{ at: now, level: 'info', message: 'Tarefa colocada na fila.' }],
      libraryId: input.libraryId ?? null,
      itemId: input.itemId ?? null,
      seriesKey: input.seriesKey ?? null,
      attempts: 0,
      files: [],
      summary: null,
    };
    await this.store.saveTask(task);
    this.publish();
    void this.pump();
    return task;
  }

  async consider(libraryId: string, relativePaths: string[]) {
    const settings = await this.store.settings();
    const library = (await this.libraries.list()).find((item) => item.id === libraryId);
    if (!library) {
      return;
    }
    for (const relative of relativePaths) {
      const item = library.items.find(
        (file) => file.relativePath.replace(/\\/g, '/') === relative.replace(/\\/g, '/'),
      );
      if (!item) {
        continue;
      }
      const info = await stat(item.absolutePath).catch(() => null);
      if (!info || fileStillArriving(info.size, info.mtimeMs)) {
        continue;
      }
      if (settings.autoAnalyze) {
        const known = (await this.store.segments()).filter((segment) => segment.itemId === item.id);
        const fresh = known.some((segment) =>
          analysisIsCurrent(segment, info.size, info.mtime.toISOString()),
        );
        if (!fresh) {
          if (item.season != null) {
            await this.enqueue({
              type: 'analyze-episode',
              name: `Analisar episódio ${item.fileName}`,
              libraryId,
              itemId: item.id,
              seriesKey: seriesKey(item),
            });
          } else if (settings.analyzeCredits) {
            await this.enqueue({
              type: 'analyze-movie-credits',
              name: `Analisar créditos de ${item.fileName}`,
              libraryId,
              itemId: item.id,
            });
          }
        }
      }
      await this.queueTrickplay(libraryId, item);
    }
  }

  async removeHistory(id: string) {
    return this.store.removeTask(id);
  }

  async cancel(id: string) {
    const task = await this.get(id);
    if (!task) {
      return null;
    }
    if (task.status === 'queued' || task.status === 'waiting') {
      return this.finish(task, 'cancelled', 'Cancelada antes de começar.');
    }
    if (task.status !== 'running') {
      return task;
    }
    task.status = 'cancel_requested';
    await this.store.saveTask(task);
    this.cancellations.get(id)?.abort();
    this.publish();
    return task;
  }

  async retryFailed() {
    return this.enqueue({
      type: 'retry-failed',
      name: 'Reprocessar análises que falharam',
    });
  }

  private async recover() {
    const tasks = await this.store.tasksSnapshot();
    for (const task of tasks) {
      const next = recoverTask(task.status, task.attempts);
      if (next === task.status) {
        continue;
      }
      task.status = next;
      task.currentFile = null;
      if (next === 'failed') {
        task.error = 'A tarefa foi interrompida pela reinicialização e esgotou as tentativas.';
        task.finishedAt = new Date().toISOString();
      } else {
        task.logs.push({
          at: new Date().toISOString(),
          level: 'warn',
          message: 'Tarefa retomada depois da reinicialização.',
        });
      }
      await this.store.saveTask(task);
    }
  }

  private async pump() {
    const settings = await this.store.settings();
    if (this.ffmpeg.activeSessions() > 0) {
      return;
    }
    const tasks = await this.store.tasksSnapshot();
    const slots = settings.concurrency - this.running;
    if (slots <= 0) {
      return;
    }
    const ready = tasks.filter((task) => task.status === 'queued' || task.status === 'waiting');
    for (const task of ready.slice(0, slots)) {
      this.running += 1;
      void this.execute(task.id).finally(() => {
        this.running -= 1;
        this.publish();
      });
    }
  }

  private async execute(id: string) {
    const task = await this.get(id);
    if (!task || (task.status !== 'queued' && task.status !== 'waiting')) {
      return;
    }
    const controller = new AbortController();
    this.cancellations.set(id, controller);
    task.status = 'running';
    task.startedAt = task.startedAt ?? new Date().toISOString();
    task.attempts += 1;
    await this.store.saveTask(task);
    this.publish();
    try {
      if (task.type === 'iptv-integrity') {
        const integrity = await this.resolveIntegrityRunner();
        await integrity.runActivityTask(task, controller.signal);
      } else if (task.type === 'iptv-import') {
        const importer = await this.resolveImportRunner();
        await importer.runActivityTask(task, controller.signal);
      } else if (task.type === 'iptv-identify-movies') {
        const identify = await this.resolveIdentifyRunner();
        await identify.runMovieReprocessTask(task, controller.signal);
      } else if (task.type === 'retry-failed') {
        await this.runRetry(task, controller.signal);
      } else if (task.type === 'verify-segments') {
        await this.runVerify(task);
      } else if (task.type === 'sync-segments') {
        await this.runSync(task);
      } else if (task.type === 'analyze-series') {
        await this.runSeries(task, controller.signal);
      } else if (task.type === 'trickplay') {
        await this.runTrickplay(task, controller.signal);
      } else if (task.itemId) {
        await this.runItems(task, [task.itemId], controller.signal);
      } else {
        throw new SegmentToolError('A tarefa não indica qual arquivo analisar.');
      }
      if (controller.signal.aborted) {
        await this.finish(task, 'cancelled', 'Cancelada durante a análise.');
        return;
      }
      const warnings = task.logs.some((entry) => entry.level === 'warn');
      await this.finish(
        task,
        warnings ? 'completed_with_warnings' : 'completed',
        task.result ?? 'Análise concluída.',
      );
    } catch (error) {
      if (controller.signal.aborted || error instanceof SegmentToolError && error.message.includes('cancelada')) {
        await this.finish(task, 'cancelled', 'Cancelada durante a análise.');
        return;
      }
      const message = error instanceof Error ? error.message : 'Falha ao analisar a mídia.';
      task.logs.push({ at: new Date().toISOString(), level: 'error', message });
      await this.finish(task, 'failed', message);
    } finally {
      this.cancellations.delete(id);
    }
  }

  private async runSeries(task: ActivityTask, signal: AbortSignal) {
    const library = await this.libraryOf(task.libraryId);
    const items = library.items.filter(
      (item) => item.season != null && (!task.seriesKey || seriesKey(item) === task.seriesKey),
    );
    await this.analyzeFiles(task, library, items, signal);
  }

  private async runItems(task: ActivityTask, itemIds: string[], signal: AbortSignal) {
    const libraries = await this.libraries.list();
    const found: Array<{ library: MediaLibraryRecord; item: LibraryFileRecord }> = [];
    for (const itemId of itemIds) {
      for (const library of libraries) {
        const item = library.items.find((file) => file.id === itemId);
        if (item) {
          found.push({ library, item });
        }
      }
    }
    if (found.length === 0) {
      throw new SegmentToolError('O arquivo não está mais na biblioteca.');
    }
    const library = found[0].library;
    const siblings = this.siblings(library, found[0].item);
    const items = task.type === 'analyze-episode' ? siblings : found.map((entry) => entry.item);
    await this.analyzeFiles(task, library, items, signal);
  }

  private siblings(library: MediaLibraryRecord, item: LibraryFileRecord) {
    if (item.season == null) {
      return [item];
    }
    const key = seriesKey(item);
    const edition = editionKey(item.fileName);
    const group = library.items.filter(
      (file) =>
        file.season === item.season &&
        seriesKey(file) === key &&
        editionKey(file.fileName) === edition,
    );
    return group.length > 0 ? group : [item];
  }

  async createManual(input: {
    itemId: string;
    type: SegmentType;
    startMs: number;
    endMs: number;
    taskId?: string;
  }) {
    const found = await this.findItem(input.itemId);
    if (!found) {
      throw new SegmentToolError('O arquivo não está mais na biblioteca.');
    }
    const durationMs = await this.durationOf(found.item.absolutePath);
    if (!validSpan(input.startMs, input.endMs, durationMs)) {
      throw new SegmentToolError('O fim do segmento precisa ser posterior ao início e caber na duração do arquivo.');
    }
    const existing = (await this.store.segments()).filter((segment) => segment.itemId === input.itemId);
    if (existing.some((segment) => segment.type === input.type && !segment.rejected)) {
      throw new SegmentToolError('Já existe um segmento deste tipo. Corrija o intervalo em vez de criar outro.');
    }
    const info = await stat(found.item.absolutePath);
    const segment = this.segment(
      found.library,
      found.item,
      input.type,
      input.startMs / 1000,
      input.endMs / 1000,
      (durationMs ?? input.endMs) / 1000,
      null,
      'manual',
      info.size,
      info.mtime.toISOString(),
    );
    segment.origin = 'manual';
    segment.locked = true;
    const saved = await this.store.addManual(segment);
    if (!saved) {
      throw new SegmentToolError('Já existe um segmento deste tipo. Corrija o intervalo em vez de criar outro.');
    }
    await this.rememberCorrection(input.taskId, input.itemId, input.type, {
      status: 'manual',
      startMs: saved.startMs,
      endMs: saved.endMs,
      method: 'manual',
      confidence: null,
      reason: 'Segmento criado manualmente.',
      segmentId: saved.id,
    });
    return saved;
  }

  async rememberCorrection(
    taskId: string | undefined,
    itemId: string,
    type: SegmentType,
    patch: Partial<FileDetection>,
  ) {
    if (!taskId) {
      return;
    }
    const task = await this.get(taskId);
    const file = task?.files?.find((item) => item.itemId === itemId);
    const detection = file?.detections.find((item) => item.type === type);
    if (!task || !file || !detection) {
      return;
    }
    Object.assign(detection, patch);
    if (task.summary) {
      task.summary = { ...task.summary, ...summarizeReports(task.files) };
    }
    await this.store.saveTask(task);
    this.publish();
  }

  private async analyzeFiles(
    task: ActivityTask,
    library: MediaLibraryRecord,
    items: LibraryFileRecord[],
    signal: AbortSignal,
  ) {
    const settings = await this.store.settings();
    const compareIntro = settings.analyzeIntro && items.some((item) => item.season != null);
    task.total = items.length;
    task.processed = 0;
    task.files = [];
    await this.touch(task);
    const ffmpeg = this.ffmpeg.toolPath('ffmpeg');
    if (!ffmpeg) {
      throw new SegmentToolError('O FFmpeg não está disponível neste servidor.');
    }
    const fpcalc = await locateFpcalc();
    const prepared: PreparedFile[] = [];
    for (const item of items) {
      this.throwIfCancelled(signal);
      task.currentFile = item.fileName;
      await this.touch(task);
      prepared.push(await this.prepareFile(item, ffmpeg, fpcalc, settings.analyzeCredits, signal));
      task.processed += 1;
      const readProgress = taskProgress(task.processed, task.total);
      task.progress = compareIntro && task.processed === task.total ? Math.min(99, readProgress) : readProgress;
      await this.touch(task);
    }
    const searches = new Map<string, IntroSearch>();
    const endings = new Map<string, IntroSearch>();
    if (compareIntro) {
      task.currentFile = 'Comparando episódios';
      await this.touch(task);
      for (const [key, group] of this.introGroups(prepared)) {
        this.throwIfCancelled(signal);
        searches.set(key, this.compareGroup(group));
      }
    }
    if (settings.analyzeCredits) {
      for (const [key, group] of this.endingGroups(prepared)) {
        this.throwIfCancelled(signal);
        endings.set(key, this.compareEnding(group));
      }
    }
    for (const file of prepared) {
      this.throwIfCancelled(signal);
      task.currentFile = file.item.fileName;
      task.files.push(await this.concludeFile(library, file, searches, endings, settings));
      await this.touch(task);
    }
    task.files.sort((left, right) =>
      (left.season ?? 0) - (right.season ?? 0) ||
      (left.episode ?? 0) - (right.episode ?? 0) ||
      left.fileName.localeCompare(right.fileName),
    );
    task.currentFile = null;
    const counts = summarizeReports(task.files);
    task.summary = {
      ...counts,
      eligible: items.length,
      analyzed: task.files.filter((file) => !file.detections.some((detection) => detection.status === 'failed')).length,
      durationSeconds: null,
    };
    task.result = describeSummary(task.summary);
    task.logs.push({
      at: new Date().toISOString(),
      level: counts.inconclusive > 0 || counts.failed > 0 ? 'warn' : 'info',
      message: task.result,
    });
  }

  private compareGroup(group: PreparedFile[]): IntroSearch {
    const prints = group.filter((file) => file.hashes && file.secondsPerHash);
    if (prints.length >= 2) {
      return findSharedChromaprints(prints.map((file) => ({
        id: file.item.id,
        hashes: file.hashes ?? [],
        secondsPerHash: file.secondsPerHash ?? 0,
      })));
    }
    return findSharedIntros(group.map((file) => ({ id: file.item.id, frames: file.frames ?? [] })));
  }

  private compareEnding(group: PreparedFile[]): IntroSearch {
    return findSharedEndingPrints(group.map((file) => ({
      id: file.item.id,
      hashes: file.endingPrint?.hashes ?? [],
      secondsPerHash: file.endingPrint?.secondsPerHash ?? 0,
    })));
  }

  private endingGroups(files: PreparedFile[]) {
    const groups = new Map<string, PreparedFile[]>();
    for (const file of files) {
      if (file.item.season == null || !file.endingPrint) {
        continue;
      }
      const key = `${seriesKey(file.item)}|${file.item.season}|${editionKey(file.item.fileName)}`;
      const group = groups.get(key) ?? [];
      group.push(file);
      groups.set(key, group);
    }
    return groups;
  }

  private introGroups(files: PreparedFile[]) {
    const groups = new Map<string, PreparedFile[]>();
    for (const file of files) {
      if (file.item.season == null || (!file.frames && !file.hashes)) {
        continue;
      }
      const key = `${seriesKey(file.item)}|${file.item.season}|${editionKey(file.item.fileName)}`;
      const group = groups.get(key) ?? [];
      group.push(file);
      groups.set(key, group);
    }
    return groups;
  }

  private async prepareFile(
    item: LibraryFileRecord,
    ffmpeg: string,
    fpcalc: string | null,
    analyzeCredits: boolean,
    signal: AbortSignal,
  ): Promise<PreparedFile> {
    const base = {
      item,
      duration: null,
      frames: null,
      hashes: null,
      secondsPerHash: null,
      endingPrint: null,
      endingPrintError: null,
      ending: null,
      size: null,
      modifiedAt: null,
      error: null,
    };
    try {
      const info = await stat(item.absolutePath);
      if (fileStillArriving(info.size, info.mtimeMs)) {
        return { ...base, error: 'O arquivo ainda está sendo gravado.' };
      }
      const probe = (await this.ffmpeg.probeDocument(item.absolutePath)) as {
        format?: { duration?: string };
        streams?: Array<{ codec_type?: string }>;
      };
      const duration = Number(probe.format?.duration);
      if (!Number.isFinite(duration) || duration <= 0) {
        return { ...base, error: 'Não foi possível ler a duração.' };
      }
      const hasAudio = (probe.streams ?? []).some((stream) => stream.codec_type === 'audio');
      const spectralWindow = analysisSeconds(duration);
      const introWindow = introAnalysisSeconds(duration);
      let hashes: number[] | null = null;
      let secondsPerHash: number | null = null;
      if (hasAudio && item.season != null && fpcalc) {
        try {
          const print = await readChromaprint(fpcalc, item.absolutePath, introWindow, signal);
          if (print) {
            hashes = print.hashes;
            secondsPerHash = print.secondsPerHash;
          }
        } catch (error) {
          if (signal.aborted) {
            throw error;
          }
        }
      }
      const frames = hasAudio && item.season != null && !hashes
        ? await readFingerprint(ffmpeg, item.absolutePath, spectralWindow, signal)
        : null;
      const ending = analyzeCredits
        ? await readCreditsSignals(ffmpeg, item.absolutePath, duration, signal)
        : null;
      let endingPrint: PreparedFile['endingPrint'] = null;
      let endingPrintError: string | null = null;
      if (analyzeCredits && hasAudio && item.season != null && duration > 60) {
        const endingWindow = Math.min(180, duration);
        const offset = Math.max(0, duration - endingWindow);
        try {
          const print = await readRangeChromaprint(ffmpeg, item.absolutePath, offset, endingWindow, signal);
          if (print) {
            endingPrint = { ...print, offset };
          } else {
            endingPrintError = 'A leitura do final não devolveu uma impressão utilizável.';
          }
        } catch (error) {
          if (signal.aborted) {
            throw error;
          }
          endingPrintError = error instanceof Error ? error.message : 'Falha ao ler o áudio do final.';
        }
      }
      return {
        ...base,
        duration,
        frames,
        hashes,
        secondsPerHash,
        endingPrint,
        endingPrintError,
        ending,
        size: info.size,
        modifiedAt: info.mtime.toISOString(),
      };
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
      return {
        ...base,
        error: error instanceof Error ? error.message : 'Falha ao ler o arquivo.',
      };
    }
  }

  private async concludeFile(
    library: MediaLibraryRecord,
    file: PreparedFile,
    searches: Map<string, IntroSearch>,
    endings: Map<string, IntroSearch>,
    settings: { analyzeIntro: boolean; analyzeCredits: boolean },
  ): Promise<FileReport> {
    const existing = (await this.store.segments()).filter((segment) => segment.itemId === file.item.id);
    const detections: FileDetection[] = [];
    if (file.error || file.duration == null) {
      const reason = file.error ?? 'Falha ao ler o arquivo.';
      detections.push(settings.analyzeIntro && file.item.season != null
        ? this.outcome('intro', 'failed', reason, null)
        : this.outcome('intro', 'not_analyzed', 'A detecção de introdução não se aplica a este arquivo.', null));
      detections.push(settings.analyzeCredits
        ? this.outcome('credits', 'failed', reason, null)
        : this.outcome('credits', 'not_analyzed', 'A detecção de créditos está desligada.', null));
    } else {
      detections.push(await this.introOutcome(library, file, searches, settings.analyzeIntro, existing));
      detections.push(await this.creditsOutcome(library, file, endings, settings.analyzeCredits, existing));
    }
    detections.push(this.outcome(
      'recap',
      'not_analyzed',
      'Um resumo muda a cada episódio, então a comparação de áudio não o marca. Ele pode ser ajustado manualmente.',
      null,
    ));
    return {
      itemId: file.item.id,
      fileName: file.item.fileName,
      season: file.item.season,
      episode: file.item.episode,
      durationMs: file.duration == null ? null : Math.round(file.duration * 1000),
      detections,
    };
  }

  private async introOutcome(
    library: MediaLibraryRecord,
    file: PreparedFile,
    searches: Map<string, IntroSearch>,
    enabled: boolean,
    existing: MediaSegment[],
  ): Promise<FileDetection> {
    const preserved = this.preserved(existing, 'intro');
    if (preserved) {
      return preserved;
    }
    if (!enabled || file.item.season == null) {
      return this.outcome('intro', 'not_analyzed', 'A detecção de introdução não se aplica a este arquivo.', null);
    }
    if (!file.frames && !file.hashes) {
      return this.outcome('intro', 'inconclusive', 'Sem faixa de áudio para comparar a introdução.', null);
    }
    const key = `${seriesKey(file.item)}|${file.item.season}|${editionKey(file.item.fileName)}`;
    const search = searches.get(key);
    if (!search) {
      return this.outcome('intro', 'inconclusive', 'A comparação de introdução não foi concluída.', null);
    }
    if ((search.method === 'chromaprint' || search.method === 'chromaprint-sequence') && !file.hashes) {
      return this.outcome('intro', 'inconclusive', 'Não foi possível gerar a impressão digital deste episódio.', null);
    }
    if (search.method === 'spectral-correlation' && !file.frames) {
      return this.outcome('intro', 'inconclusive', 'Este episódio não entrou na comparação espectral.', null);
    }
    const hit = search.hits.find((item) => item.itemId === file.item.id);
    if (search.status === 'detected' && hit && file.duration != null && file.size != null && file.modifiedAt) {
      const startMs = hit.start * 1000;
      const endMs = hit.end * 1000;
      if (!validSpan(startMs, endMs, file.duration * 1000)) {
        return this.outcome('intro', 'inconclusive', 'O intervalo encontrado não cabe na duração do arquivo.', null);
      }
      const saved = this.segment(
        library,
        file.item,
        'intro',
        hit.start,
        hit.end,
        file.duration,
        hit.confidence,
        hit.method,
        file.size,
        file.modifiedAt,
      );
      await this.store.replaceAutomatic(file.item.id, 'intro', [saved]);
      return {
        ...this.outcome('intro', 'detected', search.reason, saved.id),
        startMs: saved.startMs,
        endMs: saved.endMs,
        method: saved.method,
        confidence: saved.confidence,
      };
    }
    if (search.status === 'not_found' || search.status === 'inconclusive' || !hit) {
      const missed = search.status === 'detected';
      const kept = this.keepPrevious(
        existing,
        'intro',
        file,
        missed ? 'not_found' : search.status,
        missed ? 'Este episódio não acompanha a abertura encontrada nos demais.' : search.reason,
      );
      if (kept) {
        return kept;
      }
      await this.store.replaceAutomatic(file.item.id, 'intro', []);
      return this.outcome(
        'intro',
        missed ? 'not_found' : search.status,
        missed ? 'Este episódio não acompanha a abertura encontrada nos demais.' : search.reason,
        null,
        search.method,
      );
    }
    return this.outcome('intro', 'inconclusive', search.reason, null);
  }

  private async creditsOutcome(
    library: MediaLibraryRecord,
    file: PreparedFile,
    endings: Map<string, IntroSearch>,
    enabled: boolean,
    existing: MediaSegment[],
  ): Promise<FileDetection> {
    const preserved = this.preserved(existing, 'credits');
    if (preserved) {
      return preserved;
    }
    if (!enabled) {
      return this.outcome('credits', 'not_analyzed', 'A detecção de créditos está desligada.', null);
    }
    if (!file.ending || file.duration == null || file.size == null || file.modifiedAt == null) {
      return this.outcome('credits', 'failed', 'Não foi possível ler o final do arquivo.', null);
    }
    const key = `${seriesKey(file.item)}|${file.item.season}|${editionKey(file.item.fileName)}`;
    const endingSearch = file.item.season == null ? null : endings.get(key);
    const audioHit = endingSearch?.hits.find((item) => item.itemId === file.item.id);
    const audio = file.item.season == null || file.duration <= 60
      ? null
      : file.endingPrintError
        ? { availability: 'failed' as const, reason: file.endingPrintError }
        : !file.endingPrint
          ? null
          : !endingSearch
            ? { availability: 'not_compared' as const, reason: 'A impressão do final foi lida, mas a comparação entre episódios não ocorreu.' }
            : {
                availability: 'compared' as const,
                status: endingSearch.status,
                start: audioHit ? file.endingPrint.offset + audioHit.start : null,
                end: audioHit ? file.endingPrint.offset + audioHit.end : null,
                confidence: audioHit?.confidence ?? null,
                reason: endingSearch.reason,
              };
    const decision = combineCredits(
      creditsDecision(file.duration, file.ending.blacks, file.ending.energy, file.ending.offset),
      audio,
      file.duration,
    );
    if (decision.status !== 'detected' || decision.start == null || decision.end == null || decision.confidence == null) {
      if (decision.status === 'not_found' || decision.status === 'inconclusive') {
        const kept = this.keepPrevious(existing, 'credits', file, decision.status, decision.reason);
        if (kept) {
          return kept;
        }
        await this.store.replaceAutomatic(file.item.id, 'credits', []);
      }
      return this.outcome('credits', decision.status, decision.reason, null);
    }
    const saved = this.segment(
      library,
      file.item,
      'credits',
      decision.start,
      decision.end,
      file.duration,
      decision.confidence,
      decision.method ?? 'ending-review',
      file.size,
      file.modifiedAt,
    );
    if (!validSpan(saved.startMs, saved.endMs, saved.durationMs)) {
      return this.outcome('credits', 'inconclusive', 'O intervalo encontrado não cabe na duração do arquivo.', null);
    }
    await this.store.replaceAutomatic(file.item.id, 'credits', [saved]);
    return {
      ...this.outcome('credits', 'detected', decision.reason, saved.id),
      startMs: saved.startMs,
      endMs: saved.endMs,
      method: saved.method,
      confidence: saved.confidence,
    };
  }

  private keepPrevious(
    existing: MediaSegment[],
    type: SegmentType,
    file: PreparedFile,
    status: DetectionStatus,
    reason: string,
  ): FileDetection | null {
    const kept = retainedAutomatic(existing, type, file.size, file.modifiedAt);
    if (!kept || status === 'failed') {
      return null;
    }
    return {
      ...this.outcome(type, 'detected', `A nova análise não substituiu o trecho automático anterior. ${reason}`, kept.id),
      startMs: kept.startMs,
      endMs: kept.endMs,
      method: kept.method,
      confidence: kept.confidence,
    };
  }

  private preserved(existing: MediaSegment[], type: SegmentType): FileDetection | null {
    const manual = existing.find(
      (segment) => segment.type === type && (segment.origin === 'manual' || segment.locked || segment.rejected),
    );
    if (!manual) {
      return null;
    }
    if (manual.rejected) {
      return this.outcome(type, 'manual', 'Detecção rejeitada manualmente.', manual.id);
    }
    return {
      ...this.outcome(type, 'manual', 'Correção manual preservada.', manual.id),
      startMs: manual.startMs,
      endMs: manual.endMs,
      method: manual.method,
      confidence: manual.confidence,
    };
  }

  private outcome(
    type: SegmentType,
    status: DetectionStatus,
    reason: string,
    segmentId: string | null,
    method: string | null = null,
  ): FileDetection {
    return {
      type,
      status,
      startMs: null,
      endMs: null,
      method,
      confidence: null,
      reason,
      segmentId,
    };
  }

  private async activityCatalog() {
    const byId = new Map<string, LibraryFileRecord>();
    const bySeries = new Map<string, LibraryFileRecord[]>();
    const byFile = new Map<string, LibraryFileRecord>();
    for (const library of await this.libraries.list()) {
      for (const item of library.items) {
        byId.set(item.id, item);
        byFile.set(item.fileName, item);
        const key = seriesKey(item);
        const group = bySeries.get(key) ?? [];
        group.push(item);
        bySeries.set(key, group);
      }
    }
    return { byId, bySeries, byFile };
  }

  private withDisplayNames(
    task: ActivityTask,
    catalog: Awaited<ReturnType<SegmentTaskService['activityCatalog']>>,
  ) {
    const labelOf = (item: LibraryFileRecord) =>
      activitySubjectLabel(item, catalog.bySeries.get(seriesKey(item)) ?? [item]);
    const item = task.itemId ? catalog.byId.get(task.itemId) : undefined;
    const seriesTitle = task.seriesKey ? activitySeriesTitle(catalog.bySeries.get(task.seriesKey) ?? []) : null;
    const current = task.currentFile ? catalog.byFile.get(task.currentFile) : undefined;
    return {
      ...task,
      displayName: (item ? labelOf(item) : null) || seriesTitle || task.name,
      currentLabel: current ? labelOf(current) : null,
      files: task.files?.map((file) => {
        const match = catalog.byId.get(file.itemId);
        return { ...file, label: match ? labelOf(match) : null };
      }),
    };
  }

  private async findItem(itemId: string) {
    for (const library of await this.libraries.list()) {
      const item = library.items.find((file) => file.id === itemId);
      if (item) {
        return { library, item };
      }
    }
    return null;
  }

  private async durationOf(filePath: string) {
    const probe = (await this.ffmpeg.probeDocument(filePath).catch(() => null)) as {
      format?: { duration?: string };
    } | null;
    const duration = Number(probe?.format?.duration);
    return Number.isFinite(duration) && duration > 0 ? Math.round(duration * 1000) : null;
  }

  private async queueTrickplay(
    libraryId: string,
    item: LibraryFileRecord,
    manual = false,
    settings?: TrickplaySettings,
  ) {
    const options = settings ?? (await this.trickplaySettings.get());
    const current = await this.trickplay.matches(item.id, item.absolutePath, options);
    const decision = trickplayQueueDecision({
      enabled: options.enabled,
      autoGenerate: options.autoGenerate,
      manual,
      current,
    });
    if (decision !== 'queue') {
      return decision;
    }
    await this.enqueue({
      type: 'trickplay',
      name: `Miniaturas de ${item.fileName}`,
      libraryId,
      itemId: item.id,
    });
    return 'queued' as const;
  }

  async requestTrickplay(itemId: string) {
    const found = await this.findItem(itemId);
    if (!found) {
      return { status: 'missing' as const };
    }
    const decision = await this.queueTrickplay(found.library.id, found.item, true);
    return { status: decision === 'queued' ? ('queued' as const) : decision };
  }

  async requestTrickplaySeason(seriesKey: string, season: number) {
    const settings = await this.trickplaySettings.get();
    if (!settings.enabled) {
      return { queued: 0, current: 0, episodes: 0, disabled: true };
    }
    let queued = 0;
    let current = 0;
    let episodes = 0;
    for (const library of await this.libraries.list()) {
      for (const item of library.items) {
        if (item.season !== season || trickplaySeriesKey(library.id, item) !== seriesKey) {
          continue;
        }
        episodes += 1;
        const decision = await this.queueTrickplay(library.id, item, true, settings);
        if (decision === 'queued') {
          queued += 1;
        } else if (decision === 'current') {
          current += 1;
        }
      }
    }
    return { queued, current, episodes, disabled: false };
  }

  async enqueuePendingTrickplay() {
    const settings = await this.trickplaySettings.get();
    if (!settings.enabled) {
      return { queued: 0, current: 0, disabled: true };
    }
    let queued = 0;
    let current = 0;
    for (const library of await this.libraries.list()) {
      for (const item of library.items) {
        const decision = await this.queueTrickplay(library.id, item, true, settings);
        if (decision === 'queued') {
          queued += 1;
        } else if (decision === 'current') {
          current += 1;
        }
      }
    }
    return { queued, current, disabled: false };
  }

  async retryFailedTrickplay() {
    const settings = await this.trickplaySettings.get();
    if (!settings.enabled) {
      return { queued: 0, disabled: true };
    }
    const failed = (await this.store.tasksSnapshot()).filter(
      (task) => task.type === 'trickplay' && task.status === 'failed' && task.itemId,
    );
    const seen = new Set<string>();
    let queued = 0;
    for (const task of failed) {
      if (!task.itemId || seen.has(task.itemId)) {
        continue;
      }
      seen.add(task.itemId);
      const found = await this.findItem(task.itemId);
      if (!found) {
        continue;
      }
      const decision = await this.queueTrickplay(found.library.id, found.item, true, settings);
      if (decision === 'queued') {
        queued += 1;
      }
    }
    return { queued, disabled: false };
  }

  async trickplayLibrary() {
    const settings = await this.trickplaySettings.get();
    const dataDir = this.trickplaySettings.dataDir();
    const tasks = await this.store.tasksSnapshot();
    const counts = {
      moviesReady: 0,
      moviesMissing: 0,
      moviesOutdated: 0,
      episodesReady: 0,
      episodesMissing: 0,
      episodesOutdated: 0,
      failed: 0,
      storageBytes: 0,
      queued: tasks.filter(
        (task) => task.type === 'trickplay' && (task.status === 'queued' || task.status === 'waiting'),
      ).length,
      running: tasks.filter(
        (task) =>
          task.type === 'trickplay' &&
          (task.status === 'running' || task.status === 'cancel_requested'),
      ).length,
    };
    const failedItems = new Set(
      tasks
        .filter((task) => task.type === 'trickplay' && task.status === 'failed' && task.itemId)
        .map((task) => task.itemId as string),
    );
    const grouped = new Map<string, TrickplayTitle>();
    for (const library of await this.libraries.list()) {
      for (const item of library.items) {
        const state = await this.trickplay.inspect(item.id, item.absolutePath, settings);
        const measured = await measureTrickplay(dataDir, item.id, item.absolutePath);
        counts.storageBytes += measured.bytes;
        const episode = item.season != null;
        if (state === 'ready') {
          if (episode) {
            counts.episodesReady += 1;
          } else {
            counts.moviesReady += 1;
          }
          failedItems.delete(item.id);
        } else if (state === 'outdated') {
          if (episode) {
            counts.episodesOutdated += 1;
          } else {
            counts.moviesOutdated += 1;
          }
        } else if (episode) {
          counts.episodesMissing += 1;
        } else {
          counts.moviesMissing += 1;
        }
        const visible = failedItems.has(item.id) && state !== 'ready' ? 'failed' : state;
        const title = item.title?.trim() || item.fileName;
        if (!episode) {
          grouped.set(item.id, {
            key: item.id,
            kind: 'movie',
            title,
            year: item.year ?? null,
            posterItemId: item.id,
            state: visible,
            bytes: measured.bytes,
            sprites: measured.sprites,
            generatedAt: measured.generatedAt,
          });
          continue;
        }
        const key = trickplaySeriesKey(library.id, item);
        if (!key || item.season == null) {
          continue;
        }
        const current = grouped.get(key) ?? {
          key,
          kind: 'series' as const,
          title,
          year: null,
          posterItemId: item.id,
          seasons: [],
          bytes: 0,
          sprites: 0,
          generatedAt: null as string | null,
        };
        current.bytes = (current.bytes ?? 0) + measured.bytes;
        current.sprites = (current.sprites ?? 0) + measured.sprites;
        if (
          measured.generatedAt &&
          (!current.generatedAt || measured.generatedAt > current.generatedAt)
        ) {
          current.generatedAt = measured.generatedAt;
        }
        const seasons = current.seasons ?? [];
        const season = seasons.find((entry) => entry.season === item.season) ?? {
          season: item.season,
          episodes: 0,
          ready: 0,
          pending: 0,
          outdated: 0,
          failed: 0,
          bytes: 0,
          sprites: 0,
          generatedAt: null as string | null,
          items: [] as TrickplayEpisode[],
        };
        season.episodes += 1;
        season.bytes = (season.bytes ?? 0) + measured.bytes;
        season.sprites = (season.sprites ?? 0) + measured.sprites;
        if (
          measured.generatedAt &&
          (!season.generatedAt || measured.generatedAt > season.generatedAt)
        ) {
          season.generatedAt = measured.generatedAt;
        }
        if (visible === 'ready') {
          season.ready += 1;
        } else if (visible === 'outdated') {
          season.outdated += 1;
        } else {
          season.pending += 1;
          if (visible === 'failed') {
            season.failed += 1;
          }
        }
        const items = season.items ?? [];
        items.push({
          itemId: item.id,
          episode: item.episode,
          label:
            item.episode != null
              ? `E${String(item.episode).padStart(2, '0')}`
              : item.fileName,
          state: visible,
          bytes: measured.bytes,
          sprites: measured.sprites,
          generatedAt: measured.generatedAt,
        });
        season.items = items;
        if (!seasons.includes(season)) {
          seasons.push(season);
        }
        current.seasons = seasons;
        grouped.set(key, current);
      }
    }
    counts.failed = failedItems.size;
    const titles = [...grouped.values()]
      .map((title) => {
        const seasons = title.seasons
          ?.map((season) => ({
            ...season,
            items: [...(season.items ?? [])].sort(
              (left, right) =>
                (left.episode ?? 0) - (right.episode ?? 0) || left.label.localeCompare(right.label, 'pt-BR'),
            ),
          }))
          .sort((left, right) => left.season - right.season);
        if (title.kind === 'series' && seasons) {
          const total = seasons.reduce((sum, season) => sum + season.episodes, 0);
          const ready = seasons.reduce((sum, season) => sum + season.ready, 0);
          const failed = seasons.reduce((sum, season) => sum + season.failed, 0);
          const outdated = seasons.reduce((sum, season) => sum + season.outdated, 0);
          const state =
            total === 0
              ? ('missing' as const)
              : failed > 0 && ready === 0
                ? ('failed' as const)
                : ready === total
                  ? ('ready' as const)
                  : outdated > 0 && ready === 0 && failed === 0
                    ? ('outdated' as const)
                    : ready > 0
                      ? ('partial' as const)
                      : ('missing' as const);
          return { ...title, seasons, state };
        }
        return { ...title, seasons };
      })
      .sort((left, right) => left.title.localeCompare(right.title, 'pt-BR') || left.kind.localeCompare(right.kind));
    const seriesMissing = titles.filter(
      (title) =>
        title.kind === 'series' &&
        (title.seasons ?? []).some((season) => season.ready < season.episodes),
    ).length;
    return { ...counts, seriesMissing, titles };
  }

  async clearTrickplay(input: {
    scope: 'item' | 'season' | 'series';
    itemId?: string;
    seriesKey?: string;
    season?: number;
  }) {
    const dataDir = this.trickplaySettings.dataDir();
    let cleared = 0;
    let bytes = 0;
    let sprites = 0;

    const clearOne = async (item: LibraryFileRecord) => {
      const result = await clearTrickplayFiles(dataDir, item.id, item.absolutePath);
      bytes += result.bytes;
      sprites += result.sprites;
      if (result.bytes > 0 || result.sprites > 0) {
        cleared += 1;
      }
    };

    if (input.scope === 'item') {
      const itemId = input.itemId?.trim();
      if (!itemId) {
        return { status: 'invalid' as const, cleared: 0, bytes: 0, sprites: 0 };
      }
      const found = await this.findItem(itemId);
      if (!found) {
        return { status: 'missing' as const, cleared: 0, bytes: 0, sprites: 0 };
      }
      await clearOne(found.item);
      return { status: 'cleared' as const, cleared, bytes, sprites };
    }

    const seriesKey = input.seriesKey?.trim();
    if (!seriesKey) {
      return { status: 'invalid' as const, cleared: 0, bytes: 0, sprites: 0 };
    }
    const seasonFilter =
      input.scope === 'season' && input.season != null && Number.isInteger(input.season)
        ? input.season
        : null;
    if (input.scope === 'season' && seasonFilter == null) {
      return { status: 'invalid' as const, cleared: 0, bytes: 0, sprites: 0 };
    }

    for (const library of await this.libraries.list()) {
      for (const item of library.items) {
        if (item.season == null || trickplaySeriesKey(library.id, item) !== seriesKey) {
          continue;
        }
        if (seasonFilter != null && item.season !== seasonFilter) {
          continue;
        }
        await clearOne(item);
      }
    }
    return { status: 'cleared' as const, cleared, bytes, sprites };
  }

  private async runTrickplay(task: ActivityTask, signal: AbortSignal) {
    if (!task.itemId) {
      throw new SegmentToolError('A tarefa não indica qual arquivo processar.');
    }
    const found = await this.findItem(task.itemId);
    if (!found) {
      throw new SegmentToolError('O arquivo não está mais na biblioteca.');
    }
    task.currentFile = found.item.fileName;
    task.total = 1;
    task.processed = 0;
    task.progress = 0;
    await this.touch(task);
    const options = await this.trickplaySettings.get();
    let lastWrite = 0;
    const outcome = await this.trickplay.generate({
      itemId: found.item.id,
      mediaPath: found.item.absolutePath,
      signal,
      options,
      onProgress: (fraction) => {
        const now = Date.now();
        if (fraction < 1 && now - lastWrite < 1000) {
          return;
        }
        lastWrite = now;
        task.progress = Math.round(fraction * 100);
        void this.touch(task);
      },
    });
    task.processed = 1;
    task.progress = 100;
    task.currentFile = found.item.fileName;
    task.result = outcome === 'ready'
      ? 'Miniaturas de prévia geradas.'
      : outcome === 'disabled'
        ? 'A geração de miniaturas está desativada.'
        : 'As miniaturas já correspondem a este arquivo.';
  }

  private async runRetry(task: ActivityTask, signal: AbortSignal) {
    const failed = (await this.store.tasksSnapshot()).filter(
      (item) =>
        item.status === 'failed' &&
        item.id !== task.id &&
        item.attempts < 3 &&
        (item.itemId != null || item.seriesKey != null),
    );
    task.total = failed.length;
    for (const item of failed) {
      this.throwIfCancelled(signal);
      await this.enqueue({
        type: item.type,
        name: `Reprocessar ${item.name}`,
        libraryId: item.libraryId,
        itemId: item.itemId,
        seriesKey: item.seriesKey,
      });
      task.processed += 1;
      task.progress = taskProgress(task.processed, task.total);
      await this.touch(task);
    }
    task.result = `${failed.length} análise(s) recolocada(s) na fila.`;
  }

  private async runVerify(task: ActivityTask) {
    const segments = await this.store.segments();
    const invalid = segments.filter(
      (segment) => !segment.rejected && !validSpan(segment.startMs, segment.endMs, segment.durationMs),
    );
    task.total = segments.length;
    task.processed = segments.length;
    task.progress = 100;
    task.result = invalid.length === 0
      ? `${segments.length} segmento(s) consistentes.`
      : `${invalid.length} segmento(s) com tempo inválido.`;
    if (invalid.length > 0) {
      task.logs.push({
        at: new Date().toISOString(),
        level: 'warn',
        message: task.result,
      });
    }
  }

  private async runSync(task: ActivityTask) {
    const segments = (await this.store.segments()).filter((segment) => !segment.rejected);
    task.total = segments.length;
    task.processed = segments.length;
    task.progress = 100;
    task.result = `${segments.length} segmento(s) disponíveis para o player.`;
  }

  private segment(
    library: MediaLibraryRecord,
    item: LibraryFileRecord,
    type: MediaSegment['type'],
    start: number,
    end: number,
    duration: number,
    confidence: number | null,
    method: string,
    fileSize: number,
    fileModifiedAt: string,
  ): MediaSegment {
    const now = new Date().toISOString();
    return {
      id: randomUUID(),
      itemId: item.id,
      libraryId: library.id,
      fileName: item.fileName,
      seriesKey: seriesKey(item),
      season: item.season,
      episode: item.episode,
      type,
      startMs: Math.round(start * 1000),
      endMs: Math.round(end * 1000),
      durationMs: Math.round(duration * 1000),
      method,
      confidence,
      origin: 'automatic',
      locked: false,
      rejected: false,
      fileSize,
      fileModifiedAt,
      detectedAt: now,
      updatedAt: now,
    };
  }

  private async resolveIntegrityRunner(): Promise<IntegrityRunner> {
    try {
      const { IptvIntegrityService } = await import('../iptv/iptv-integrity.service.js');
      return this.moduleRef.get(IptvIntegrityService, { strict: false });
    } catch {
      throw new SegmentToolError('Serviço de integridade IPTV indisponível.');
    }
  }

  private async resolveImportRunner(): Promise<IntegrityRunner> {
    try {
      const { IptvImportService } = await import('../iptv/iptv-import.service.js');
      return this.moduleRef.get(IptvImportService, { strict: false });
    } catch {
      throw new SegmentToolError('Serviço de importação IPTV indisponível.');
    }
  }

  private async resolveIdentifyRunner(): Promise<{
    runMovieReprocessTask: (task: ActivityTask, signal: AbortSignal) => Promise<unknown>;
  }> {
    try {
      const { IptvIdentifyService } = await import('../iptv/iptv-identify.service.js');
      return this.moduleRef.get(IptvIdentifyService, { strict: false });
    } catch {
      throw new SegmentToolError('Serviço de identificação IPTV indisponível.');
    }
  }

  private async libraryOf(libraryId: string | null) {
    const library = (await this.libraries.list()).find((item) => item.id === libraryId);
    if (!library) {
      throw new SegmentToolError('Biblioteca não encontrada.');
    }
    return library;
  }

  private throwIfCancelled(signal: AbortSignal) {
    if (signal.aborted) {
      throw new SegmentToolError('Análise cancelada.');
    }
  }

  private async touch(task: ActivityTask) {
    await this.store.saveTask(task);
    this.publish();
  }

  private async finish(task: ActivityTask, status: TaskStatus, message: string) {
    task.status = status;
    task.finishedAt = new Date().toISOString();
    task.currentFile = null;
    if (task.summary && task.startedAt) {
      task.summary.durationSeconds = Math.max(
        0,
        Math.round((Date.parse(task.finishedAt) - Date.parse(task.startedAt)) / 1000),
      );
    }
    task.progress = status === 'completed' || status === 'completed_with_warnings' ? 100 : task.progress;
    if (status === 'failed') {
      task.error = message;
    } else {
      task.result = message;
      task.error = null;
    }
    await this.store.saveTask(task);
    this.logger.log(`${task.name}: ${status}`);
    this.publish();
    return task;
  }

  private publish() {
    this.activity?.publishTask();
  }
}

type TrickplayEpisode = {
  itemId: string;
  episode: number | null;
  label: string;
  state: 'ready' | 'outdated' | 'missing' | 'failed';
  bytes: number;
  sprites: number;
  generatedAt: string | null;
};

type TrickplaySeason = {
  season: number;
  episodes: number;
  ready: number;
  pending: number;
  outdated: number;
  failed: number;
  bytes?: number;
  sprites?: number;
  generatedAt?: string | null;
  items?: TrickplayEpisode[];
};

type TrickplayTitle = {
  key: string;
  kind: 'movie' | 'series';
  title: string;
  year: number | null;
  posterItemId: string;
  state?: 'ready' | 'outdated' | 'missing' | 'failed' | 'partial';
  bytes?: number;
  sprites?: number;
  generatedAt?: string | null;
  seasons?: TrickplaySeason[];
};
