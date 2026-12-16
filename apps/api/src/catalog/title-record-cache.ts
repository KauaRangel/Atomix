import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CatalogMediaType, CatalogTitleRecord } from './catalog.types.js';

export const TITLE_FRESH_MS = 6 * 60 * 60 * 1000;

type StoredTitle = {
  savedAt: number;
  record: CatalogTitleRecord;
};

export class TitleRecordCache {
  constructor(private readonly directory: string) {}

  static fromEnv() {
    const root = process.env.ATOMIX_DATA_DIR?.trim() || path.join(process.cwd(), 'data');
    return new TitleRecordCache(path.join(root, 'cache', 'titles'));
  }

  async read(type: CatalogMediaType, id: number): Promise<StoredTitle | null> {
    try {
      const raw = JSON.parse(await readFile(this.file(type, id), 'utf8')) as StoredTitle;
      if (!raw?.record || typeof raw.savedAt !== 'number' || raw.record.tmdbId !== id) {
        return null;
      }
      return raw;
    } catch {
      return null;
    }
  }

  async write(type: CatalogMediaType, id: number, record: CatalogTitleRecord) {
    await mkdir(this.directory, { recursive: true });
    const payload: StoredTitle = { savedAt: Date.now(), record };
    await writeFile(this.file(type, id), JSON.stringify(payload));
  }

  async invalidate(type: CatalogMediaType, id: number) {
    try {
      const { unlink } = await import('node:fs/promises');
      await unlink(this.file(type, id));
    } catch {
      // Arquivo ausente — nada a limpar.
    }
  }

  private file(type: CatalogMediaType, id: number) {
    return path.join(this.directory, `${type}-${id}.json`);
  }
}
