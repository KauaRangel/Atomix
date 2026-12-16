import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type FavoriteEntry = {
  type: 'movie' | 'series';
  tmdbId: number;
  title: string;
  addedAt: string;
};

type FavoriteFile = {
  profiles: Record<string, FavoriteEntry[]>;
};

@Injectable()
export class FavoritesService {
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly config: ConfigService) {}

  async list(profileId: string) {
    const file = await this.read();
    return file.profiles[profileId] ?? [];
  }

  async add(profileId: string, entry: Omit<FavoriteEntry, 'addedAt'>) {
    await this.update(profileId, (current) => {
      const key = `${entry.type}:${entry.tmdbId}`;
      const next = current.filter((item) => `${item.type}:${item.tmdbId}` !== key);
      next.unshift({ ...entry, addedAt: new Date().toISOString() });
      return next.slice(0, 200);
    });
    return this.list(profileId);
  }

  async remove(profileId: string, type: string, tmdbId: number) {
    await this.update(profileId, (current) =>
      current.filter((item) => !(item.type === type && item.tmdbId === tmdbId)),
    );
    return { ok: true };
  }

  private filePath() {
    return path.join(this.config.get<string>('ATOMIX_DATA_DIR')?.trim() || path.join(process.cwd(), 'data'), 'favorites.json');
  }

  private async read(): Promise<FavoriteFile> {
    try {
      const parsed = JSON.parse(await readFile(this.filePath(), 'utf8')) as FavoriteFile;
      return parsed?.profiles ? parsed : { profiles: {} };
    } catch {
      return { profiles: {} };
    }
  }

  private update(profileId: string, change: (current: FavoriteEntry[]) => FavoriteEntry[]) {
    const run = this.chain.then(async () => {
      const file = await this.read();
      file.profiles[profileId] = change(file.profiles[profileId] ?? []);
      await mkdir(path.dirname(this.filePath()), { recursive: true });
      await writeFile(this.filePath(), `${JSON.stringify(file, null, 2)}\n`, 'utf8');
    });
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
