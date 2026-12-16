import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CatalogTitleRecord } from './catalog.types.js';
import { TitleRecordCache } from './title-record-cache.js';

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('cache de detalhes do título', () => {
  it('grava e relê o registro sem a senha ou outro campo extra', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-title-'));
    dirs.push(dir);
    const cache = new TitleRecordCache(dir);
    const record = { tmdbId: 671, type: 'movie', title: 'Harry Potter' } as CatalogTitleRecord;
    await cache.write('movie', 671, record);
    const stored = await cache.read('movie', 671);
    expect(stored?.record.title).toBe('Harry Potter');
    expect(stored?.savedAt).toBeGreaterThan(0);
    const raw = await readFile(path.join(dir, 'movie-671.json'), 'utf8');
    expect(raw.includes('password')).toBe(false);
  });

  it('ignora um arquivo que não corresponde ao título', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-title-'));
    dirs.push(dir);
    const cache = new TitleRecordCache(dir);
    await cache.write('series', 10, { tmdbId: 99, type: 'series', title: 'Outra' } as CatalogTitleRecord);
    expect(await cache.read('series', 10)).toBeNull();
  });
});
