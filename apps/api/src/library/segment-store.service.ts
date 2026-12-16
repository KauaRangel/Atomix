import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { canRemoveActivityHistory } from './activity-history.js';
import {
  skipBehavior,
  skipSeconds,
  type FileReport,
  type MediaSegment,
  type SkipBehavior,
  type TaskStatus,
  type TaskSummary,
} from './segment-plan.js';

export type SegmentSettings = {
  autoAnalyze: boolean;
  concurrency: number;
  analyzeIntro: boolean;
  analyzeCredits: boolean;
  introSkip: SkipBehavior;
  introSkipSeconds: number;
  creditsSkip: SkipBehavior;
  creditsSkipSeconds: number;
  autoSkipIntro: boolean;
  autoSkipCredits: boolean;
  historyDays: number;
};

export type ActivityLog = {
  at: string;
  level: 'info' | 'warn' | 'error';
  message: string;
};

export type ActivityTask = {
  id: string;
  type:
    | 'analyze-series'
    | 'analyze-episode'
    | 'analyze-movie-credits'
    | 'retry-failed'
    | 'reprocess'
    | 'sync-segments'
    | 'verify-segments'
    | 'trickplay'
    | 'iptv-integrity'
    | 'iptv-import'
    | 'iptv-identify-movies';
  name: string;
  status: TaskStatus;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  progress: number;
  processed: number;
  total: number;
  currentFile: string | null;
  result: string | null;
  error: string | null;
  logs: ActivityLog[];
  libraryId: string | null;
  itemId: string | null;
  seriesKey: string | null;
  attempts: number;
  files: FileReport[];
  summary: TaskSummary | null;
};

type SegmentFile = {
  settings: SegmentSettings;
  segments: MediaSegment[];
};

const DEFAULT_SETTINGS: SegmentSettings = {
  autoAnalyze: true,
  concurrency: 1,
  analyzeIntro: true,
  analyzeCredits: true,
  introSkip: 'manual',
  introSkipSeconds: 5,
  creditsSkip: 'manual',
  creditsSkipSeconds: 5,
  autoSkipIntro: false,
  autoSkipCredits: false,
  historyDays: 30,
};

const ENSURE_SQL = `
CREATE TABLE IF NOT EXISTS "MediaSegment" (
  "id" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaSegment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "MediaSegment_itemId_idx" ON "MediaSegment"("itemId");
CREATE TABLE IF NOT EXISTS "ActivityTask" (
  "id" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityTask_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ActivityTask_status_idx" ON "ActivityTask"("status");
`;

@Injectable()
export class SegmentStoreService {
  private readonly logger = new Logger(SegmentStoreService.name);
  private queue: Promise<unknown> = Promise.resolve();
  private memory: SegmentFile | null = null;
  private tasks: ActivityTask[] | null = null;
  private schemaReady = false;

  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async prepare() {
    try {
      await this.ensureSchema();
    } catch (error) {
      this.logger.warn(
        error instanceof Error
          ? error.message
          : 'as tarefas continuam salvas no arquivo local',
      );
    }
  }

  async settings() {
    return { ...(await this.snapshot()).settings };
  }

  async saveSettings(patch: Partial<SegmentSettings>) {
    return this.serialize(async () => {
      const current = await this.readSegments();
      current.settings = mergeSettings(current.settings, patch);
      await this.writeSegments(current);
      return current.settings;
    });
  }

  async segments() {
    return [...(await this.snapshot()).segments];
  }

  async forgetItem(itemId: string) {
    await this.serialize(async () => {
      const current = await this.readSegments();
      current.segments = current.segments.filter((segment) => segment.itemId !== itemId);
      await this.writeSegments(current);
      if (!this.prisma) {
        return;
      }
      try {
        await this.ensureSchema();
        await this.prisma.mediaSegment.deleteMany({ where: { itemId } });
      } catch (error) {
        this.logger.warn(
          error instanceof Error ? error.message : 'não foi possível remover os segmentos do filme',
        );
      }
    });
  }

  async segmentsFor(itemId: string) {
    return (await this.segments()).filter((segment) => segment.itemId === itemId && !segment.rejected);
  }

  async replaceAutomatic(itemId: string, type: MediaSegment['type'], next: MediaSegment[]) {
    return this.serialize(async () => {
      const current = await this.readSegments();
      const kept = current.segments.filter(
        (segment) =>
          !(segment.itemId === itemId && segment.type === type) ||
          segment.locked ||
          segment.rejected ||
          segment.origin === 'manual',
      );
      const blocked = kept.some(
        (segment) => segment.itemId === itemId && segment.type === type,
      );
      current.segments = blocked ? kept : [...kept, ...next];
      await this.writeSegments(current);
      if (!blocked) {
        await this.mirrorSegments(next);
      }
      return current.segments.filter((segment) => segment.itemId === itemId);
    });
  }

  async updateSegment(
    id: string,
    patch: { startMs?: number; endMs?: number; rejected?: boolean; locked?: boolean },
  ) {
    return this.serialize(async () => {
      const current = await this.readSegments();
      const index = current.segments.findIndex((segment) => segment.id === id);
      if (index < 0) {
        return null;
      }
      const segment = current.segments[index];
      const startMs = patch.startMs ?? segment.startMs;
      const endMs = patch.endMs ?? segment.endMs;
      current.segments[index] = {
        ...segment,
        startMs,
        endMs,
        rejected: patch.rejected ?? segment.rejected,
        locked: patch.locked ?? true,
        origin: 'manual',
        method: timesChanged(segment, patch) ? 'manual' : segment.method,
        updatedAt: new Date().toISOString(),
      };
      await this.writeSegments(current);
      await this.mirrorSegments([current.segments[index]]);
      return current.segments[index];
    });
  }

  async addManual(segment: MediaSegment) {
    return this.serialize(async () => {
      const current = await this.readSegments();
      const duplicate = current.segments.some(
        (item) => item.itemId === segment.itemId && item.type === segment.type && !item.rejected,
      );
      if (duplicate) {
        return null;
      }
      current.segments.push(segment);
      await this.writeSegments(current);
      await this.mirrorSegments([segment]);
      return segment;
    });
  }

  async tasksSnapshot() {
    return [...(await this.readTasks())];
  }

  async saveTask(task: ActivityTask) {
    return this.serialize(async () => {
      const tasks = await this.readTasks();
      const index = tasks.findIndex((item) => item.id === task.id);
      if (index >= 0) {
        tasks[index] = task;
      } else {
        tasks.unshift(task);
      }
      const cutoff = Date.now() - (await this.settings()).historyDays * 86_400_000;
      const kept = tasks.filter((item) => {
        if (item.status === 'queued' || item.status === 'running' || item.status === 'waiting' || item.status === 'cancel_requested') {
          return true;
        }
        const finished = Date.parse(item.finishedAt ?? item.createdAt);
        return !Number.isFinite(finished) || finished >= cutoff;
      });
      await this.writeTasks(kept.slice(0, 200));
      await this.mirrorTask(task);
      return task;
    });
  }

  async removeTask(id: string) {
    return this.serialize(async () => {
      const tasks = await this.readTasks();
      const task = tasks.find((item) => item.id === id);
      if (!task || !canRemoveActivityHistory(task.status)) {
        return false;
      }
      await this.writeTasks(tasks.filter((item) => item.id !== id));
      await this.dropTask(id);
      return true;
    });
  }

  private serialize<T>(work: () => Promise<T>) {
    const run = this.queue.then(work, work);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private dataDir() {
    return this.config.get<string>('ATOMIX_DATA_DIR')?.trim() || path.join(process.cwd(), 'data');
  }

  private async snapshot() {
    if (!this.memory) {
      this.memory = await this.readSegments();
    }
    return this.memory;
  }

  private async readSegments(): Promise<SegmentFile> {
    if (this.memory) {
      return this.memory;
    }
    try {
      const raw = JSON.parse(await readFile(this.file('segments.json'), 'utf8')) as SegmentFile;
      this.memory = {
        settings: normalizeSettings(raw.settings ?? {}),
        segments: Array.isArray(raw.segments) ? raw.segments : [],
      };
    } catch {
      this.memory = { settings: { ...DEFAULT_SETTINGS }, segments: [] };
    }
    return this.memory;
  }

  private async writeSegments(payload: SegmentFile) {
    this.memory = payload;
    await mkdir(this.dataDir(), { recursive: true });
    await writeFile(this.file('segments.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  }

  private async readTasks() {
    if (this.tasks) {
      return this.tasks;
    }
    try {
      const raw = JSON.parse(await readFile(this.file('activities.json'), 'utf8')) as { tasks?: ActivityTask[] };
      this.tasks = Array.isArray(raw.tasks)
        ? raw.tasks.map((task) => ({ ...task, files: task.files ?? [], summary: task.summary ?? null }))
        : [];
    } catch {
      this.tasks = [];
    }
    return this.tasks;
  }

  private async writeTasks(tasks: ActivityTask[]) {
    this.tasks = tasks;
    await mkdir(this.dataDir(), { recursive: true });
    await writeFile(this.file('activities.json'), `${JSON.stringify({ tasks }, null, 2)}\n`, 'utf8');
  }

  private file(name: string) {
    return path.join(this.dataDir(), name);
  }

  private async ensureSchema() {
    if (this.schemaReady || !this.prisma) {
      return;
    }
    const statements = ENSURE_SQL.split(';')
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await this.prisma.$executeRawUnsafe(statement);
    }
    this.schemaReady = true;
  }

  private async mirrorSegments(segments: MediaSegment[]) {
    if (!this.prisma || segments.length === 0) {
      return;
    }
    try {
      await this.ensureSchema();
      for (const segment of segments) {
        await this.prisma.mediaSegment.upsert({
          where: { id: segment.id },
          create: {
            id: segment.id,
            itemId: segment.itemId,
            payload: segment as unknown as Prisma.InputJsonValue,
          },
          update: {
            itemId: segment.itemId,
            payload: segment as unknown as Prisma.InputJsonValue,
          },
        });
      }
    } catch (error) {
      this.logger.warn(
        error instanceof Error ? error.message : 'não foi possível espelhar o segmento no banco',
      );
    }
  }

  private async mirrorTask(task: ActivityTask) {
    if (!this.prisma) {
      return;
    }
    try {
      await this.ensureSchema();
      await this.prisma.activityTask.upsert({
        where: { id: task.id },
        create: {
          id: task.id,
          status: task.status,
          payload: task as unknown as Prisma.InputJsonValue,
        },
        update: {
          status: task.status,
          payload: task as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      this.logger.warn(
        error instanceof Error ? error.message : 'não foi possível espelhar a tarefa no banco',
      );
    }
  }

  private async dropTask(id: string) {
    if (!this.prisma) {
      return;
    }
    try {
      await this.ensureSchema();
      await this.prisma.activityTask.delete({ where: { id } }).catch(() => undefined);
    } catch {
      return;
    }
  }
}

function timesChanged(
  segment: { startMs: number; endMs: number },
  patch: { startMs?: number; endMs?: number },
) {
  return (patch.startMs != null && patch.startMs !== segment.startMs)
    || (patch.endMs != null && patch.endMs !== segment.endMs);
}

export function definedPatch<T extends Record<string, unknown>>(patch: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

export function mergeSettings(
  current: SegmentSettings,
  patch: Partial<SegmentSettings>,
): SegmentSettings {
  return normalizeSettings({ ...current, ...definedPatch(patch) });
}

export function normalizeSettings(value: Partial<SegmentSettings>): SegmentSettings {
  const concurrency = Number(value.concurrency);
  const historyDays = Number(value.historyDays);
  return {
    autoAnalyze: value.autoAnalyze !== false,
    concurrency: Number.isFinite(concurrency) ? Math.min(2, Math.max(1, Math.round(concurrency))) : 1,
    analyzeIntro: value.analyzeIntro !== false,
    analyzeCredits: value.analyzeCredits !== false,
    introSkip: skipBehavior(value.introSkip, value.autoSkipIntro === true),
    introSkipSeconds: skipSeconds(value.introSkipSeconds),
    creditsSkip: skipBehavior(value.creditsSkip, value.autoSkipCredits === true),
    creditsSkipSeconds: skipSeconds(value.creditsSkipSeconds),
    autoSkipIntro: skipBehavior(value.introSkip, value.autoSkipIntro === true) === 'immediate',
    autoSkipCredits: skipBehavior(value.creditsSkip, value.autoSkipCredits === true) === 'immediate',
    historyDays: Number.isFinite(historyDays) ? Math.min(365, Math.max(1, Math.round(historyDays))) : 30,
  };
}
