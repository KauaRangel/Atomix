import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { TraktListRef, TraktListSnapshot } from './trakt.types.js';
import { traktCacheKey } from './trakt-url.js';

/** Cache persistente de listas Trakt (evita bater na API a cada abertura). */
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000;

@Injectable()
export class TraktListCacheService {
  constructor(private readonly config: ConfigService) {}

  ttlMs() {
    const raw = Number(this.config.get<string>('TRAKT_LIST_CACHE_TTL_MS'));
    return Number.isFinite(raw) && raw >= 60_000 ? raw : DEFAULT_TTL_MS;
  }

  async read(ref: TraktListRef): Promise<TraktListSnapshot | null> {
    try {
      const text = await readFile(this.filePath(ref), 'utf8');
      const parsed = JSON.parse(text) as TraktListSnapshot;
      if (!parsed?.ref || !Array.isArray(parsed.items) || !parsed.fetchedAt) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  async write(snapshot: TraktListSnapshot) {
    const dir = this.dir();
    await mkdir(dir, { recursive: true });
    const target = this.filePath(snapshot.ref);
    const temp = `${target}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(snapshot, null, 2), 'utf8');
    await rename(temp, target);
  }

  isFresh(snapshot: TraktListSnapshot | null) {
    if (!snapshot?.fetchedAt) {
      return false;
    }
    const at = Date.parse(snapshot.fetchedAt);
    if (!Number.isFinite(at)) {
      return false;
    }
    return Date.now() - at < this.ttlMs();
  }

  private dataDir() {
    return (
      this.config.get<string>('ATOMIX_DATA_DIR')?.trim() ||
      path.join(process.cwd(), 'data')
    );
  }

  private dir() {
    return path.join(this.dataDir(), 'trakt', 'lists');
  }

  private filePath(ref: TraktListRef) {
    const key = traktCacheKey(ref);
    const hash = createHash('sha1').update(key).digest('hex').slice(0, 24);
    return path.join(this.dir(), `${hash}.json`);
  }
}
