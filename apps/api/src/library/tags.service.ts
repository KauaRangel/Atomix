import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tagKey } from './media-edit.js';

export type StoredTag = {
  id: string;
  name: string;
  key: string;
};

type TagFile = { tags: StoredTag[] };

@Injectable()
export class TagsService {
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly config: ConfigService) {}

  async search(query: string) {
    const key = tagKey(query);
    const tags = await this.read();
    const matched = key ? tags.filter((tag) => tag.key.includes(key)) : tags;
    return matched.slice(0, 30);
  }

  async create(name: string) {
    const clean = name.trim().replace(/\s+/g, ' ');
    const key = tagKey(clean);
    if (!key || clean.length > 40) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe uma tag de até 40 caracteres.',
      });
    }
    let created: StoredTag | null = null;
    await this.update((tags) => {
      const existing = tags.find((tag) => tag.key === key);
      if (existing) {
        created = existing;
        return tags;
      }
      created = { id: randomUUID(), name: clean, key };
      return [...tags, created];
    });
    return created;
  }

  async names(ids: string[]) {
    const wanted = new Set(ids);
    return (await this.read()).filter((tag) => wanted.has(tag.id));
  }

  private filePath() {
    return path.join(
      this.config.get<string>('ATOMIX_DATA_DIR')?.trim() || path.join(process.cwd(), 'data'),
      'tags.json',
    );
  }

  private async read() {
    try {
      const parsed = JSON.parse(await readFile(this.filePath(), 'utf8')) as TagFile;
      return Array.isArray(parsed.tags) ? parsed.tags : [];
    } catch {
      return [];
    }
  }

  private update(change: (tags: StoredTag[]) => StoredTag[]) {
    const run = this.chain.then(async () => {
      const tags = change(await this.read());
      await mkdir(path.dirname(this.filePath()), { recursive: true });
      await writeFile(this.filePath(), `${JSON.stringify({ tags }, null, 2)}\n`, 'utf8');
    });
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
