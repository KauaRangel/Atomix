import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCachedTrickplayIndex, trickplayCachePaths } from './trickplay-files.js';
import { thumbnailCount, TRICKPLAY_DEFAULTS } from './trickplay-plan.js';
import { generateTrickplay } from './trickplay.service.js';

const ffmpeg = commandAvailable('ffmpeg');
const ffprobe = commandAvailable('ffprobe');
const canGenerate = Boolean(ffmpeg && ffprobe);

describe.skipIf(!canGenerate)('geração com FFmpeg', () => {
  it('grava sprites no cache, sem criar pasta ao lado do filme', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-trickplay-media-'));
    try {
      const movie = path.join(root, 'Filmes', 'Meu Filme (2014)', 'filme.mp4');
      const episodeOne = path.join(root, 'Séries', 'Show', 'Temporada 01', 'Show.S01E01.mp4');
      const episodeTwo = path.join(root, 'Séries', 'Show', 'Temporada 01', 'Show.S01E02.mp4');
      await encode(movie, 25, '800x600');
      await encode(episodeOne, 3, '640x360');
      await encode(episodeTwo, 3, '1280x536');

      const data = path.join(root, 'data');
      expect(await generateTrickplay(job(root, movie))).toBe('ready');
      expect(await generateTrickplay(job(root, movie))).toBe('skipped');
      const movieIndex = await readCachedTrickplayIndex(data, mediaId(root, movie));
      expect((await readdir(path.dirname(movie))).some((name) => name.toLowerCase().includes('trickplay'))).toBe(false);
      expect(movieIndex?.count).toBe(thumbnailCount(25, 10));
      expect(movieIndex?.tileWidth).toBe(320);
      expect(movieIndex?.tileHeight).toBe(240);
      expect(movieIndex?.sprites[0]?.file).toBe('sprite-0000.jpg');
      const movieSprite = await readFile(path.join(cacheFolder(root, movie), 'sprite-0000.jpg'));
      expect(movieSprite.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));

      const previous = movieIndex?.count;
      const controller = new AbortController();
      await encode(movie, 12, '640x360');
      const interrupted = generateTrickplay({
        ...job(root, movie),
        signal: controller.signal,
        onProgress: () => controller.abort(),
      });
      await expect(interrupted).rejects.toThrow(/cancelada/);
      expect((await savedIndex(root, movie))?.count).toBe(previous);

      expect(await generateTrickplay(job(root, movie))).toBe('ready');
      const updated = await savedIndex(root, movie);
      expect(updated?.count).toBe(thumbnailCount(12, 10));
      expect(updated?.tileHeight).toBe(180);

      expect(await generateTrickplay(job(root, episodeOne))).toBe('ready');
      expect(await generateTrickplay(job(root, episodeTwo))).toBe('ready');
      expect((await savedIndex(root, episodeOne))?.count).toBe(1);
      expect((await savedIndex(root, episodeTwo))?.count).toBe(1);
      const season = await readdir(path.dirname(episodeOne));
      expect(season.some((name) => name.toLowerCase().includes('trickplay'))).toBe(false);
      const seriesRoot = await readdir(path.join(root, 'Séries', 'Show'));
      expect(seriesRoot.some((name) => name.includes('trickplay'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);

  it('monta várias folhas quando há mais miniaturas do que cabem em uma', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-trickplay-sheets-'));
    const compact = { ...TRICKPLAY_DEFAULTS, intervalSeconds: 1, columns: 2, rows: 2 };
    try {
      const first = path.join(root, 'Filmes', 'Um', 'um.mp4');
      const second = path.join(root, 'Filmes', 'Dois', 'dois.mp4');
      const episode = path.join(root, 'Séries', 'Show', 'Temporada 01', 'Show.S01E01.mp4');
      await encode(first, 12, '640x360');
      await encode(second, 9, '800x600');
      await encode(episode, 5, '640x360');

      const marks: number[] = [];
      expect(await generateTrickplay({
        ...job(root, first),
        options: compact,
        onProgress: (value) => marks.push(value),
      })).toBe('ready');
      expect(marks.at(-1)).toBe(1);
      expect(marks.slice(0, -1).every((value) => value < 1)).toBe(true);

      const index = await savedIndex(root, first);
      expect(index?.count).toBe(thumbnailCount(12, 1));
      expect(index?.sprites).toHaveLength(3);
      const folder = await readdir(cacheFolder(root, first));
      expect(folder.filter((name) => name.startsWith('sprite-')).sort()).toEqual([
        'sprite-0000.jpg',
        'sprite-0001.jpg',
        'sprite-0002.jpg',
      ]);
      expect(JSON.parse(await readFile(path.join(cacheFolder(root, first), 'index.json'), 'utf8')).sprites).toHaveLength(3);

      expect(await generateTrickplay({ ...job(root, second), options: compact })).toBe('ready');
      expect((await savedIndex(root, second))?.sprites.length).toBeGreaterThan(1);
      expect(await generateTrickplay({ ...job(root, episode), options: compact })).toBe('ready');
      expect((await savedIndex(root, episode))?.count).toBe(thumbnailCount(5, 1));
      expect(await generateTrickplay({ ...job(root, first), options: compact })).toBe('skipped');

      const kept = (await savedIndex(root, first))?.count;
      await expect(generateTrickplay({
        ...job(root, first),
        ffmpeg: 'atomix-ffmpeg-ausente',
        options: { ...compact, width: 480 },
      })).rejects.toThrow(/Não foi possível iniciar o processo/);
      expect((await savedIndex(root, first))?.count).toBe(kept);

      await expect(generateTrickplay({
        ...job(root, first),
        options: { ...compact, columns: 0 },
      })).rejects.toThrow(/Falha ao medir as folhas geradas/);
      expect((await savedIndex(root, first))?.count).toBe(kept);
      const afterFailure = await readdir(path.dirname(first));
      expect(afterFailure.some((name) => name.endsWith('.trickplay-staging'))).toBe(false);
      expect(await generateTrickplay({ ...job(root, first), options: compact })).toBe('skipped');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);
});

function mediaId(root: string, file: string) {
  return `biblioteca:${path.relative(root, file).split(path.sep).join('/')}`;
}

function savedIndex(root: string, file: string) {
  return readCachedTrickplayIndex(path.join(root, 'data'), mediaId(root, file));
}

function cacheFolder(root: string, file: string) {
  return trickplayCachePaths(path.join(root, 'data'), mediaId(root, file))?.root ?? '';
}

function job(root: string, mediaPath: string) {
  return {
    mediaPath,
    itemId: mediaId(root, mediaPath),
    dataDir: path.join(root, 'data'),
    ffmpeg: ffmpeg as string,
    ffprobe: ffprobe as string,
    signal: new AbortController().signal,
  };
}

function commandAvailable(name: string) {
  const result = spawnSync(name, ['-version'], { encoding: 'utf8', windowsHide: true });
  return result.status === 0 ? name : null;
}

async function encode(file: string, seconds: number, size: string) {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(path.dirname(file), { recursive: true });
  const result = spawnSync(
    ffmpeg as string,
    [
      '-hide_banner',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=blue:s=${size}:r=25:d=${seconds}`,
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-t',
      String(seconds),
      file,
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || 'Não foi possível criar o vídeo de teste.');
  }
}
