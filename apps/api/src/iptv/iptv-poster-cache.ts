import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizePosterPath, type IdentifyMethod } from './iptv-poster-match.js';

export type PosterCacheHit = {
  type: 'movie' | 'series';
  tmdbId: number;
  method: IdentifyMethod;
  title?: string;
  updatedAt: string;
};

type PosterCacheFile = {
  version: 1;
  entries: Record<string, PosterCacheHit>;
};

/**
 * Cache em disco de poster path TMDB → obra.
 * Evita reconsultar a API quando a mesma imagem já foi associada com confiança.
 */
export class IptvPosterPathCache {
  private memory = new Map<string, PosterCacheHit>();
  private loaded = false;
  private dirty = false;
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly dataDir: string) {}

  private filePath() {
    return path.join(this.dataDir, 'cache', 'iptv-poster-paths.json');
  }

  async get(posterPath: string): Promise<PosterCacheHit | null> {
    await this.ensureLoaded();
    const key = normalizePosterPath(posterPath);
    return key ? (this.memory.get(key) ?? null) : null;
  }

  async set(posterPath: string, hit: Omit<PosterCacheHit, 'updatedAt'>) {
    await this.ensureLoaded();
    const key = normalizePosterPath(posterPath);
    if (!key || !(hit.tmdbId > 0)) {
      return;
    }
    this.memory.set(key, { ...hit, updatedAt: new Date().toISOString() });
    this.dirty = true;
    await this.scheduleFlush();
  }

  private async ensureLoaded() {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    try {
      const raw = await readFile(this.filePath(), 'utf8');
      const parsed = JSON.parse(raw) as PosterCacheFile;
      if (parsed?.version === 1 && parsed.entries && typeof parsed.entries === 'object') {
        for (const [key, value] of Object.entries(parsed.entries)) {
          if (value?.tmdbId > 0 && (value.type === 'movie' || value.type === 'series')) {
            this.memory.set(normalizePosterPath(key), value);
          }
        }
      }
    } catch {
      // Arquivo ausente ou inválido — começa vazio.
    }
  }

  private scheduleFlush() {
    this.writing = this.writing.then(async () => {
      if (!this.dirty) {
        return;
      }
      this.dirty = false;
      const payload: PosterCacheFile = {
        version: 1,
        entries: Object.fromEntries(this.memory.entries()),
      };
      const file = this.filePath();
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(payload));
    });
    return this.writing;
  }
}
