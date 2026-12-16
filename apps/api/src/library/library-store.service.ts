import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { noteDatabaseError, databaseReadsEnabled } from '../common/database-gate.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { withDeadline } from '../common/with-deadline.js';
import { uniqueLibrarySlug } from './library-slug.js';
import {
  isSectionDisplayTarget,
  LibraryDisplayTarget,
  MediaLibraryRecord,
} from './library.types.js';

const STORE_ID = 'libraries';

type StorePayload = {
  libraries: MediaLibraryRecord[];
  allowedRoots?: string[];
};

@Injectable()
export class LibraryStoreService {
  private queue: Promise<unknown> = Promise.resolve();
  private memory: StorePayload | null = null;
  private revision = 0;

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async list(): Promise<MediaLibraryRecord[]> {
    return (await this.snapshot()).libraries;
  }

  artworkRevision() {
    return this.revision;
  }

  async listSavedRoots(): Promise<string[]> {
    return (await this.snapshot()).allowedRoots ?? [];
  }

  async saveSavedRoots(roots: string[]): Promise<string[]> {
    return this.serialize(async () => {
      const current = await this.readPayload();
      const allowedRoots = [...new Set(roots)];
      await this.persist({ ...current, allowedRoots });
      return allowedRoots;
    });
  }

  async saveAll(libraries: MediaLibraryRecord[]): Promise<MediaLibraryRecord[]> {
    return this.serialize(async () => {
      const current = await this.readPayload();
      await this.persist({ ...current, libraries });
      return libraries;
    });
  }

  async update(
    mutator: (
      current: MediaLibraryRecord[],
    ) => MediaLibraryRecord[] | Promise<MediaLibraryRecord[]>,
  ): Promise<MediaLibraryRecord[]> {
    return this.serialize(async () => {
      const current = await this.readPayload();
      const libraries = await mutator(current.libraries);
      await this.persist({ ...current, libraries });
      return libraries;
    });
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async snapshot(): Promise<StorePayload> {
    if (this.memory) {
      return this.memory;
    }
    const payload = await this.readPayload();
    this.memory = payload;
    return payload;
  }

  private async readPayload(): Promise<StorePayload> {
    const fromFile = await this.readFile();
    if (fromFile.libraries.length > 0 || !databaseReadsEnabled()) {
      return normalizePayload(fromFile);
    }
    const stored = (await this.readDatabase()) ?? fromFile;
    return normalizePayload(stored);
  }

  private async persist(payload: StorePayload): Promise<void> {
    const next = normalizePayload(payload);
    await this.writeFile(next);
    this.memory = next;
    this.revision += 1;
    void this.writeDatabase(next);
  }

  dataDir(): string {
    return (
      this.configService.get<string>('ATOMIX_DATA_DIR')?.trim() ||
      path.join(process.cwd(), 'data')
    );
  }

  private filePath() {
    return path.join(this.dataDir(), 'libraries.json');
  }

  private async readFile(): Promise<StorePayload> {
    try {
      const raw = await readFile(this.filePath(), 'utf8');
      return JSON.parse(raw) as StorePayload;
    } catch {
      return { libraries: [], allowedRoots: [] };
    }
  }

  private async writeFile(payload: StorePayload): Promise<void> {
    await mkdir(this.dataDir(), { recursive: true });
    await writeFile(this.filePath(), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  }

  private store() {
    return (
      this.prisma as unknown as {
        appSetting?: {
          findUnique: (args: {
            where: { id: string };
          }) => Promise<{ payload: unknown } | null>;
          upsert: (args: {
            where: { id: string };
            update: { payload: StorePayload };
            create: { id: string; payload: StorePayload };
          }) => Promise<unknown>;
        };
      }
    )?.appSetting;
  }

  private async readDatabase(): Promise<StorePayload | null> {
    if (!databaseReadsEnabled()) {
      return null;
    }
    try {
      const row = await withDeadline(
        this.store()?.findUnique({ where: { id: STORE_ID } }) ?? Promise.resolve(null),
        800,
      );
      if (row?.payload && typeof row.payload === 'object') {
        return row.payload as StorePayload;
      }
    } catch (error) {
      noteDatabaseError(error);
      return null;
    }
    return null;
  }

  private async writeDatabase(payload: StorePayload): Promise<void> {
    if (!databaseReadsEnabled()) {
      return;
    }
    try {
      await withDeadline(
        this.store()?.upsert({
          where: { id: STORE_ID },
          update: { payload },
          create: { id: STORE_ID, payload },
        }) ?? Promise.resolve(null),
        800,
      );
    } catch (error) {
      noteDatabaseError(error);
    }
  }
}

function normalizePayload(stored: StorePayload): StorePayload {
  return {
    libraries: Array.isArray(stored.libraries)
      ? hydrateLibraries(stored.libraries)
      : [],
    allowedRoots: Array.isArray(stored.allowedRoots) ? stored.allowedRoots : [],
  };
}

function hydrateLibraries(records: MediaLibraryRecord[]): MediaLibraryRecord[] {
  const used: string[] = [];
  return records.map((record) => {
    const kind =
      record.kind === 'series' ? 'series' : record.kind === 'both' ? 'both' : 'movie';
    const displayTargets = normalizeDisplayTargets(record, kind);
    const displayTarget = primaryDisplayTarget(displayTargets, kind);
    const slug =
      record.slug && !used.includes(record.slug)
        ? record.slug
        : uniqueLibrarySlug(record.name || 'biblioteca', used);
    used.push(slug);
    return {
      ...record,
      kind,
      displayTarget,
      displayTargets,
      slug,
      enabled: record.enabled !== false,
      accountId: record.accountId ?? null,
    };
  });
}

function normalizeDisplayTargets(
  record: MediaLibraryRecord,
  kind: 'movie' | 'series' | 'both',
): LibraryDisplayTarget[] {
  const raw = Array.isArray(record.displayTargets)
    ? record.displayTargets
    : record.displayTarget
      ? [record.displayTarget]
      : [];
  const allowed = new Set<LibraryDisplayTarget>(['home', 'own']);
  if (kind !== 'series') {
    allowed.add('movies');
  }
  if (kind !== 'movie') {
    allowed.add('series');
  }
  const unique: LibraryDisplayTarget[] = [];
  for (const item of raw) {
    const section = typeof item === 'string' && isSectionDisplayTarget(item);
    if ((allowed.has(item) || section) && !unique.includes(item)) {
      unique.push(item);
    }
  }
  if (unique.length === 0) {
    unique.push(kind === 'series' ? 'series' : 'movies');
  }
  return unique;
}

function primaryDisplayTarget(
  targets: LibraryDisplayTarget[],
  kind: 'movie' | 'series' | 'both',
): LibraryDisplayTarget {
  if (targets.includes('own') && targets.every((item) => item === 'own')) {
    return 'own';
  }
  if (targets.includes('own')) {
    return 'own';
  }
  return (
    targets.find((item) => item !== 'own') ??
    (kind === 'series' ? 'series' : 'movies')
  );
}
