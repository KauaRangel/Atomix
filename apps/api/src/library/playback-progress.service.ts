import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { classifyProgress, progressFraction } from './playback-progress.js';

export type ProgressEntry = {
  itemId: string;
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: string;
  completed: boolean;
  hidden?: boolean;
};

type ProgressFile = {
  profiles: Record<string, Record<string, ProgressEntry>>;
};

@Injectable()
export class PlaybackProgressService {
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly configService: ConfigService) {}

  async save(
    profileId: string,
    itemId: string,
    positionSeconds: number,
    durationSeconds: number,
  ) {
    const state = classifyProgress(positionSeconds, durationSeconds);
    await this.update((current) => {
      const profile = { ...(current.profiles[profileId] ?? {}) };
      if (state === 'ignore') {
        delete profile[itemId];
      } else {
        profile[itemId] = {
          itemId,
          positionSeconds: Math.floor(positionSeconds),
          durationSeconds: Math.max(0, Math.floor(durationSeconds)),
          updatedAt: new Date().toISOString(),
          completed: state === 'done',
          hidden: false,
        };
      }
      return { profiles: { ...current.profiles, [profileId]: profile } };
    });
    return { saved: state !== 'ignore', completed: state === 'done' };
  }

  async hide(profileId: string, itemIds: readonly string[]) {
    const ids = new Set(itemIds.filter((itemId) => itemId.trim().length > 0));
    let cleared = 0;
    await this.update((current) => {
      const profile = { ...(current.profiles[profileId] ?? {}) };
      for (const itemId of ids) {
        if (!profile[itemId]) {
          continue;
        }
        // Apaga de vez — próxima reprodução começa do zero.
        delete profile[itemId];
        cleared += 1;
      }
      return { profiles: { ...current.profiles, [profileId]: profile } };
    });
    return { ok: true, hidden: cleared > 0, cleared };
  }

  /** Marca como assistido (some de Continuar; retomada = 0). */
  async complete(profileId: string, itemIds: readonly string[]) {
    const ids = [...new Set(itemIds.filter((itemId) => itemId.trim().length > 0))];
    let marked = 0;
    await this.update((current) => {
      const profile = { ...(current.profiles[profileId] ?? {}) };
      for (const itemId of ids) {
        const prev = profile[itemId];
        const duration = Math.max(1, Math.floor(prev?.durationSeconds ?? 0));
        const position =
          duration > 1
            ? duration
            : Math.max(10, Math.floor(prev?.positionSeconds ?? 10));
        profile[itemId] = {
          itemId,
          positionSeconds: position,
          durationSeconds: duration > 1 ? duration : position,
          updatedAt: new Date().toISOString(),
          completed: true,
          hidden: false,
        };
        marked += 1;
      }
      return { profiles: { ...current.profiles, [profileId]: profile } };
    });
    return { ok: true, completed: marked > 0, marked };
  }

  async lookup(profileId: string, itemId: string) {
    const current = await this.read();
    const entry = current.profiles[profileId]?.[itemId] ?? null;
    if (!entry || entry.hidden) {
      return { positionSeconds: 0, completed: false };
    }
    if (entry.completed) {
      return { positionSeconds: 0, completed: true };
    }
    const state = classifyProgress(entry.positionSeconds, entry.durationSeconds);
    if (state !== 'open') {
      return { positionSeconds: 0, completed: state === 'done' };
    }
    return {
      positionSeconds: entry.positionSeconds,
      durationSeconds: entry.durationSeconds,
      completed: false,
    };
  }

  async openPositions(profileId: string, itemIds: readonly string[]) {
    const current = await this.read();
    const profile = current.profiles[profileId] ?? {};
    const result = new Map<string, number>();
    for (const itemId of itemIds) {
      const entry = profile[itemId];
      if (
        !entry ||
        entry.hidden ||
        entry.completed ||
        classifyProgress(entry.positionSeconds, entry.durationSeconds) !== 'open'
      ) {
        continue;
      }
      result.set(itemId, entry.positionSeconds);
    }
    return result;
  }

  async forgetItem(itemId: string) {
    await this.update((current) => {
      const profiles: ProgressFile['profiles'] = {};
      for (const [profileId, entries] of Object.entries(current.profiles)) {
        if (!entries[itemId]) {
          profiles[profileId] = entries;
          continue;
        }
        const next = { ...entries };
        delete next[itemId];
        profiles[profileId] = next;
      }
      return { profiles };
    });
  }

  async fractions(profileId: string, itemIds: readonly string[]) {
    const current = await this.read();
    const profile = current.profiles[profileId] ?? {};
    const result = new Map<string, number>();
    for (const itemId of itemIds) {
      result.set(itemId, progressFraction(profile[itemId]));
    }
    return result;
  }

  async listOpen(profileId: string): Promise<ProgressEntry[]> {
    const current = await this.read();
    return Object.values(current.profiles[profileId] ?? {})
      .filter(
        (entry) =>
          !entry.hidden &&
          !entry.completed &&
          classifyProgress(entry.positionSeconds, entry.durationSeconds) === 'open',
      )
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  private update(change: (current: ProgressFile) => ProgressFile) {
    const run = this.chain.then(async () => {
      const current = await this.read();
      await this.write(change(current));
    });
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async read(): Promise<ProgressFile> {
    try {
      const raw = await readFile(this.filePath(), 'utf8');
      const parsed = JSON.parse(raw) as ProgressFile;
      return parsed?.profiles ? parsed : { profiles: {} };
    } catch {
      return { profiles: {} };
    }
  }

  private async write(payload: ProgressFile) {
    await mkdir(this.dataDir(), { recursive: true });
    await writeFile(this.filePath(), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  }

  private dataDir() {
    return (
      this.configService.get<string>('ATOMIX_DATA_DIR')?.trim() ||
      path.join(process.cwd(), 'data')
    );
  }

  private filePath() {
    return path.join(this.dataDir(), 'playback-progress.json');
  }
}
