import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type PersonRecord = {
  profilePath: string;
  source: 'tmdb' | 'custom';
  fileName?: string;
};

type PeopleIndex = {
  people: Record<string, PersonRecord>;
};

const MISS_MS = 10 * 60 * 1000;

@Injectable()
export class PeopleImageService {
  private readonly logger = new Logger(PeopleImageService.name);
  private index: PeopleIndex | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly inflight = new Map<number, Promise<string | null>>();
  private readonly misses = new Map<number, number>();

  constructor(private readonly configService: ConfigService) {}

  remember(personId: number, profilePath: string | null | undefined) {
    if (!Number.isInteger(personId) || personId <= 0 || !this.safeProfilePath(profilePath)) {
      return;
    }
    const index = this.load();
    const current = index.people[String(personId)];
    if (current?.source === 'custom' || current?.profilePath === profilePath) {
      return;
    }
    index.people[String(personId)] = {
      profilePath,
      source: current?.source === 'tmdb' || !current ? 'tmdb' : current.source,
      fileName: current?.profilePath === profilePath ? current.fileName : undefined,
    };
    this.scheduleFlush();
  }

  async localFile(personId: number) {
    const running = this.inflight.get(personId);
    if (running) {
      return running;
    }
    const job = this.resolve(personId).finally(() => {
      this.inflight.delete(personId);
    });
    this.inflight.set(personId, job);
    return job;
  }

  private async resolve(personId: number) {
    const record = this.load().people[String(personId)];
    if (!record?.profilePath) {
      return null;
    }
    const existing = record.fileName ? path.join(this.directory(), record.fileName) : null;
    if (existing && existsSync(existing) && this.validImage(existing)) {
      return existing;
    }
    const missedAt = this.misses.get(personId) ?? 0;
    if (Date.now() - missedAt < MISS_MS) {
      return null;
    }
    return this.download(personId, record.profilePath);
  }

  private async download(personId: number, profilePath: string) {
    const url = new URL(`https://image.tmdb.org/t/p/w185${profilePath}`);
    if (url.hostname !== 'image.tmdb.org') {
      return null;
    }
    try {
      const response = await fetch(url);
      if (!response.ok) {
        this.misses.set(personId, Date.now());
        return null;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      const extension = extensionFor(bytes);
      if (!extension || bytes.length < 32 || bytes.length > 2 * 1024 * 1024) {
        this.misses.set(personId, Date.now());
        return null;
      }
      const directory = this.directory();
      mkdirSync(directory, { recursive: true });
      const fileName = `${personId}${extension}`;
      const destination = path.join(directory, fileName);
      const temporary = `${destination}.part`;
      writeFileSync(temporary, bytes);
      renameSync(temporary, destination);
      const index = this.load();
      const current = index.people[String(personId)];
      if (current?.source !== 'custom') {
        index.people[String(personId)] = {
          profilePath,
          source: 'tmdb',
          fileName,
        };
        this.flush();
      }
      this.misses.delete(personId);
      return destination;
    } catch (error) {
      this.misses.set(personId, Date.now());
      this.logger.warn(
        `Imagem da pessoa ${personId} não foi salva: ${error instanceof Error ? error.message : 'falha'}`,
      );
      return null;
    }
  }

  private validImage(filePath: string) {
    try {
      return extensionFor(readFileSync(filePath).subarray(0, 16)) !== null;
    } catch {
      return false;
    }
  }

  private load(): PeopleIndex {
    if (this.index) {
      return this.index;
    }
    try {
      const raw = JSON.parse(readFileSync(this.indexPath(), 'utf8')) as PeopleIndex;
      this.index = { people: raw.people && typeof raw.people === 'object' ? raw.people : {} };
    } catch {
      this.index = { people: {} };
    }
    return this.index;
  }

  private scheduleFlush() {
    if (this.flushTimer) {
      return;
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, 40);
  }

  private flush() {
    if (!this.index) {
      return;
    }
    const destination = this.indexPath();
    mkdirSync(path.dirname(destination), { recursive: true });
    const temporary = `${destination}.part`;
    writeFileSync(temporary, `${JSON.stringify(this.index)}\n`);
    renameSync(temporary, destination);
  }

  private directory() {
    return path.join(this.dataDir(), 'people');
  }

  private indexPath() {
    return path.join(this.directory(), 'index.json');
  }

  private dataDir() {
    return this.configService.get<string>('ATOMIX_DATA_DIR')?.trim() || path.join(process.cwd(), 'data');
  }

  private safeProfilePath(value: string | null | undefined): value is string {
    return typeof value === 'string' && value.startsWith('/') && !value.includes('..') && !value.includes('\\');
  }
}

function extensionFor(bytes: Buffer) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return '.jpg';
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return '.png';
  }
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    return '.webp';
  }
  if (bytes.length >= 6 && (bytes.toString('ascii', 0, 6) === 'GIF87a' || bytes.toString('ascii', 0, 6) === 'GIF89a')) {
    return '.gif';
  }
  return null;
}
