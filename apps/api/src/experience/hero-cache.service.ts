import { Injectable } from '@nestjs/common';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppStateService } from './app-state.service.js';
import { CachedTrailer, HERO_CACHE_LIMIT } from './experience.types.js';

@Injectable()
export class HeroCacheService {
  constructor(private readonly appState: AppStateService) {}

  async list(): Promise<CachedTrailer[]> {
    try {
      const raw = await readFile(this.indexPath(), 'utf8');
      const parsed = JSON.parse(raw) as CachedTrailer[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async remember(entry: CachedTrailer): Promise<CachedTrailer[]> {
    const current = await this.list();
    const without = current.filter(
      (item) =>
        !(item.tmdbId === entry.tmdbId && item.mediaType === entry.mediaType),
    );
    const next = [entry, ...without];

    while (next.length > HERO_CACHE_LIMIT) {
      const removed = next.pop();
      if (removed) {
        await this.removeFiles(removed);
      }
    }

    await this.writeIndex(next);
    return next;
  }

  cacheDir(): string {
    return path.join(this.appState.dataDir(), 'cache', 'hero');
  }

  fileUrl(entry: CachedTrailer, kind: 'video' | 'backdrop'): string | null {
    const fileName = this.fileName(entry, kind);
    return `/media/cache/hero/${fileName}`;
  }

  absoluteFile(entry: CachedTrailer, kind: 'video' | 'backdrop'): string {
    return path.join(this.cacheDir(), this.fileName(entry, kind));
  }

  private fileName(entry: CachedTrailer, kind: 'video' | 'backdrop'): string {
    const ext = kind === 'video' ? 'mp4' : 'jpg';
    return `${entry.mediaType}-${entry.tmdbId}.${kind}.${ext}`;
  }

  private indexPath(): string {
    return path.join(this.cacheDir(), 'index.json');
  }

  private async writeIndex(entries: CachedTrailer[]): Promise<void> {
    await mkdir(this.cacheDir(), { recursive: true });
    await writeFile(this.indexPath(), `${JSON.stringify(entries, null, 2)}\n`, 'utf8');
  }

  private async removeFiles(entry: CachedTrailer): Promise<void> {
    await rm(this.absoluteFile(entry, 'video'), { force: true });
    await rm(this.absoluteFile(entry, 'backdrop'), { force: true });
  }
}
