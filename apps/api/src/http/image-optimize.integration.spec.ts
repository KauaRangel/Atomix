import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { rm } from 'node:fs/promises';
import { optimizeImageFile } from './image-optimize.js';

describe('otimização sob demanda', () => {
  let dir = '';

  afterEach(async () => {
    if (dir) {
      await rm(dir, { recursive: true, force: true });
      dir = '';
    }
  });

  it('gera webp menor que o jpeg original e reaproveita o cache', async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-img-'));
    const source = path.join(dir, 'poster.jpg');
    const cacheRoot = path.join(dir, 'cache');
    const jpeg = await sharp({
      create: {
        width: 800,
        height: 1200,
        channels: 3,
        background: { r: 32, g: 64, b: 96 },
      },
    })
      .jpeg({ quality: 90 })
      .toBuffer();
    await writeFile(source, jpeg);

    const first = await optimizeImageFile(source, cacheRoot, { width: 342, format: 'webp' });
    const second = await optimizeImageFile(source, cacheRoot, { width: 342, format: 'webp' });
    const outStat = await stat(first.filePath);
    const srcStat = await stat(source);

    expect(first.transformed).toBe(true);
    expect(first.contentType).toBe('image/webp');
    expect(first.filePath).toBe(second.filePath);
    expect(outStat.size).toBeLessThan(srcStat.size);
    expect((await readFile(source)).equals(jpeg)).toBe(true);
  });
});
