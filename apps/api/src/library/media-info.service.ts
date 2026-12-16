import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { FfmpegService } from './ffmpeg.service.js';
import { LibraryService } from './library.service.js';
import {
  appendExternalSubtitles,
  cacheFingerprintMatches,
  matchExternalSubtitles,
  parseTechnicalInfo,
  type TechnicalInfo,
  type TechnicalResponse,
} from './media-info.js';

type CacheEntry = {
  size: number;
  mtimeMs: number;
  info: TechnicalInfo | null;
  error: string | null;
};

type CacheFile = {
  version: 1;
  entries: Record<string, CacheEntry>;
};

@Injectable()
export class MediaInfoService {
  private readonly pending = new Map<string, { generation: number; promise: Promise<void> }>();
  private readonly generation = new Map<string, number>();
  private memory: CacheFile | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly config: ConfigService,
    private readonly libraries: LibraryService,
    private readonly ffmpeg: FfmpegService,
  ) {}

  async getForItem(itemId: string): Promise<TechnicalResponse> {
    const file = await this.libraries.resolvePlayback(itemId);
    return this.inspectPath(file.path, file.fileName, false);
  }

  async refreshItem(itemId: string): Promise<TechnicalResponse> {
    const file = await this.libraries.resolvePlayback(itemId);
    return this.inspectPath(file.path, file.fileName, true);
  }

  async inspectPath(
    filePath: string,
    fileName = path.basename(filePath),
    force = false,
  ): Promise<TechnicalResponse> {
    let fileStat;
    try {
      fileStat = await stat(filePath);
    } catch {
      throw new NotFoundException({
        status: 'error',
        message: 'O arquivo não está acessível para análise.',
      });
    }
    if (!fileStat.isFile()) {
      throw new NotFoundException({
        status: 'error',
        message: 'O arquivo não está acessível para análise.',
      });
    }
    const key = path.resolve(filePath);
    const fingerprint = { size: fileStat.size, mtimeMs: fileStat.mtimeMs };
    if (force) {
      this.generation.set(key, (this.generation.get(key) ?? 0) + 1);
      await this.removeEntry(key);
    } else {
      const cached = await this.readEntry(key);
      if (
        cached &&
        cacheFingerprintMatches(cached, fingerprint) &&
        (cached.info || cached.error)
      ) {
        return cached.info
          ? { status: 'ready', message: null, info: cached.info }
          : { status: 'error', message: cached.error, info: null };
      }
    }
    if (!this.ffmpeg.ffprobeAvailable()) {
      return {
        status: 'error',
        message: 'O FFprobe não está disponível neste servidor.',
        info: null,
      };
    }
    this.start(key, filePath, fileName, fingerprint, this.generation.get(key) ?? 0);
    return {
      status: 'analyzing',
      message: null,
      info: null,
    };
  }

  private start(
    key: string,
    filePath: string,
    fileName: string,
    fingerprint: { size: number; mtimeMs: number },
    generation: number,
  ) {
    const current = this.pending.get(key);
    if (current?.generation === generation) {
      return;
    }
    const job = (async () => {
      if (current) {
        await current.promise.catch(() => undefined);
      }
      if (!this.isCurrent(key, generation)) {
        return;
      }
      await this.analyze(key, filePath, fileName, fingerprint, generation);
    })().finally(() => {
      if (this.pending.get(key)?.promise === job) {
        this.pending.delete(key);
      }
    });
    this.pending.set(key, { generation, promise: job });
  }

  private async analyze(
    key: string,
    filePath: string,
    fileName: string,
    fingerprint: { size: number; mtimeMs: number },
    generation: number,
  ) {
    try {
      const payload = await this.ffmpeg.probeDocument(filePath);
      let info = parseTechnicalInfo(payload, {
        fileName,
        path: filePath,
        sizeBytes: fingerprint.size,
        modifiedAt: new Date(fingerprint.mtimeMs).toISOString(),
      });
      info = appendExternalSubtitles(
        info,
        matchExternalSubtitles(fileName, await this.siblingNames(filePath)),
      );
      if (!this.isCurrent(key, generation)) {
        return;
      }
      await this.writeEntry(key, { ...fingerprint, info, error: null });
    } catch {
      if (!this.isCurrent(key, generation)) {
        return;
      }
      await this.writeEntry(key, {
        ...fingerprint,
        info: null,
        error: 'Não foi possível ler as informações técnicas deste arquivo.',
      });
    }
  }

  private isCurrent(key: string, generation: number) {
    return (this.generation.get(key) ?? 0) === generation;
  }

  private async siblingNames(filePath: string) {
    try {
      return await readdir(path.dirname(filePath));
    } catch {
      return [];
    }
  }

  private async readEntry(key: string) {
    const cache = await this.load();
    return cache.entries[key] ?? null;
  }

  private async removeEntry(key: string) {
    const cache = await this.load();
    if (!cache.entries[key]) {
      return;
    }
    delete cache.entries[key];
    await this.persist(cache);
  }

  private async writeEntry(key: string, entry: CacheEntry) {
    const cache = await this.load();
    cache.entries[key] = entry;
    await this.persist(cache);
  }

  private async load(): Promise<CacheFile> {
    if (this.memory) {
      return this.memory;
    }
    try {
      const raw = await readFile(this.cachePath(), 'utf8');
      const parsed = JSON.parse(raw) as CacheFile;
      this.memory = {
        version: 1,
        entries: parsed.entries ?? {},
      };
    } catch {
      this.memory = { version: 1, entries: {} };
    }
    return this.memory;
  }

  private persist(cache: CacheFile) {
    this.memory = cache;
    this.writing = this.writing.then(async () => {
      await mkdir(path.dirname(this.cachePath()), { recursive: true });
      await writeFile(this.cachePath(), JSON.stringify(cache), 'utf8');
    });
    return this.writing;
  }

  private cachePath() {
    const dir =
      this.config.get<string>('ATOMIX_DATA_DIR')?.trim() ||
      path.join(process.cwd(), 'data');
    return path.join(dir, 'media-info.json');
  }
}
