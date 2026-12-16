import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  clearTrickplayFiles,
  discardTrickplay,
  locateTrickplay,
  measureTrickplay,
  publishTrickplay,
  readTrickplayIndex,
  trickplayCachePaths,
  trickplayPaths,
  writeTrickplayIndex,
} from './trickplay-files.js';
import {
  TRICKPLAY_DEFAULTS,
  isTrickplayDirectory,
  normalizeTrickplaySettings,
  describeFfmpegFailure,
  ffmpegImageSequence,
  planSprites,
  safeSpriteName,
  spriteSheetArguments,
  thumbnailCount,
  trickplayIsCurrent,
  trickplayQueueDecision,
  trickplaySeriesKey,
  trickplaySlot,
  type TrickplayIndex,
} from './trickplay-plan.js';

const options = TRICKPLAY_DEFAULTS;

function sample(count: number, fileSize = 10, modifiedAt = '2026-01-01T00:00:00.000Z'): TrickplayIndex {
  return {
    version: 1,
    generator: 'atomix-trickplay',
    intervalSeconds: options.intervalSeconds,
    width: options.width,
    tileWidth: 320,
    tileHeight: 180,
    columns: options.columns,
    rows: options.rows,
    quality: options.quality,
    count,
    durationSeconds: count * options.intervalSeconds,
    fileSize,
    fileModifiedAt: modifiedAt,
    sprites: planSprites(count, options),
  };
}

describe('cálculo das miniaturas', () => {
  it('pede uma única imagem de saída para cada folha', () => {
    const args = spriteSheetArguments('thumbs/thumb-%05d.jpg', 'sprite-0001.jpg', {
      startIndex: 100,
      count: 100,
    }, options);
    expect(args[args.indexOf('-frames:v') + 1]).toBe('1');
    expect(args[args.indexOf('-update') + 1]).toBe('1');
    expect(args).toContain('tile=10x10:nb_frames=100:padding=0:margin=0:color=black');
    expect(args[args.indexOf('-start_number') + 1]).toBe('101');
  });

  it('preserva a sequência e escapa porcentagens do diretório', () => {
    expect(ffmpegImageSequence('/data/A%20B/Caf%C3%A9/thumbs/thumb-%05d.jpg')).toBe(
      '/data/A%%20B/Caf%%C3%%A9/thumbs/thumb-%05d.jpg',
    );
    expect(ffmpegImageSequence('C:\\data\\A%20B\\thumbs\\thumb-%05d.jpg')).toBe(
      'C:\\data\\A%%20B\\thumbs\\thumb-%05d.jpg',
    );
    expect(ffmpegImageSequence('/data/plain/thumbs/thumb-%05d.jpg')).toBe(
      '/data/plain/thumbs/thumb-%05d.jpg',
    );
    const args = spriteSheetArguments('/data/A%20B/thumbs/thumb-%05d.jpg', '/data/A%20B/sprite-0000.jpg', {
      startIndex: 0,
      count: 4,
    }, options);
    expect(args[args.indexOf('-i') + 1]).toBe('/data/A%%20B/thumbs/thumb-%05d.jpg');
    expect(args.at(-1)).toBe('/data/A%20B/sprite-0000.jpg');
  });

  it('explica a falha do FFmpeg sem o caminho do servidor', () => {
    const message = describeFfmpegFailure(
      'Falha ao montar as folhas de miniaturas.',
      "frame=    2 fps=0.0 q=3.0\n[image2 @ 0x1] Cannot write more than one file with the same name.\n/media/library-1/Filmes/titulo.mkv\nConversion failed!",
      1,
    );
    expect(message).toContain('Falha ao montar as folhas de miniaturas.');
    expect(message).toContain('código 1');
    expect(message).toContain('Cannot write more than one file with the same name.');
    const invalid = describeFfmpegFailure(
      'Falha durante a extração dos frames.',
      "[image2 @ 0x1] The specified filename '/data/A%20B/thumb-%05d.jpg' does not contain an image sequence pattern or a pattern is invalid.\nConversion failed!",
      234,
    );
    expect(invalid).toContain('padrão de imagens');
    expect(invalid).toContain('pattern is invalid');
    expect(invalid).not.toContain('/data/');
    expect(message).not.toContain('/media/');
    expect(message).not.toContain('titulo.mkv');
  });

  it('divide duas horas em oito folhas, a última incompleta', () => {
    expect(thumbnailCount(7200, 10)).toBe(720);
    const sprites = planSprites(720, options);
    expect(sprites).toHaveLength(8);
    expect(sprites[7]).toMatchObject({ file: 'sprite-0007.jpg', startIndex: 700, count: 20 });
  });

  it('cobre durações curtas e que não são múltiplas do intervalo', () => {
    expect(thumbnailCount(8, 10)).toBe(1);
    expect(thumbnailCount(25, 10)).toBe(3);
    expect(thumbnailCount(0, 10)).toBe(0);
    const slot = trickplaySlot(24, sample(3));
    expect(slot).toMatchObject({ file: 'sprite-0000.jpg', column: 2, row: 0, capturedAt: 20 });
  });

  it('encontra a célula mesmo com a lista fora de ordem', () => {
    const index = sample(720);
    index.sprites.reverse();
    expect(trickplaySlot(1000, index)).toMatchObject({
      file: 'sprite-0001.jpg',
      column: 0,
      row: 0,
      capturedAt: 1000,
    });
  });

  it('recusa um nome que tenta sair da pasta', () => {
    expect(safeSpriteName('sprite-0001.jpg')).toBe('sprite-0001.jpg');
    expect(safeSpriteName('../sprite-0001.jpg')).toBeNull();
    expect(safeSpriteName('sprite-0001.jpg/../../segredo.txt')).toBeNull();
  });

  it('reconhece as pastas auxiliares para o scanner ignorá-las', () => {
    expect(isTrickplayDirectory('Filme.mkv.trickplay')).toBe(true);
    expect(isTrickplayDirectory('Filme.mkv.trickplay-staging')).toBe(true);
    expect(isTrickplayDirectory('Temporada 01')).toBe(false);
  });

  it('aplica só valores que a geração realmente usa', () => {
    const next = normalizeTrickplaySettings(TRICKPLAY_DEFAULTS, {
      intervalSeconds: 1,
      width: 641,
      columns: 10,
      rows: 12,
      quality: 30,
      enabled: false,
    });
    expect(next.intervalSeconds).toBe(5);
    expect(next.width).toBe(640);
    expect(next.columns * next.rows).toBeLessThanOrEqual(100);
    expect(next.quality).toBe(8);
    expect(next.enabled).toBe(false);
    expect(next.showPreviews).toBe(true);
    expect(next.previewWidth).toBe(160);
    const display = normalizeTrickplaySettings(next, { previewWidth: 400 });
    expect(display.previewWidth).toBe(400);
    expect(display.width).toBe(next.width);
    expect(display.intervalSeconds).toBe(next.intervalSeconds);
    expect(normalizeTrickplaySettings(TRICKPLAY_DEFAULTS, { previewWidth: 12 }).previewWidth).toBe(120);
  });

  it('não coloca na fila uma mídia que já está em dia, nem depende da análise automática', () => {
    expect(trickplayQueueDecision({
      enabled: true,
      autoGenerate: false,
      manual: false,
      current: false,
    })).toBe('automatic-off');
    expect(trickplayQueueDecision({
      enabled: true,
      autoGenerate: false,
      manual: true,
      current: true,
    })).toBe('current');
    expect(trickplayQueueDecision({
      enabled: true,
      autoGenerate: true,
      manual: false,
      current: false,
    })).toBe('queue');
    expect(trickplayQueueDecision({
      enabled: false,
      autoGenerate: true,
      manual: true,
      current: false,
    })).toBe('disabled');
  });
});

describe('cache separado da biblioteca', () => {
  it('guarda o índice novo fora da pasta do vídeo e preserva o antigo', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-trickplay-cache-'));
    try {
      const media = path.join(root, 'Filmes', 'A.mkv');
      await mkdir(path.dirname(media), { recursive: true });
      await writeFile(media, 'video');
      const dataDir = path.join(root, 'data');
      const itemId = 'biblioteca:Filmes/A.mkv';
      await writeTrickplayIndex(trickplayPaths(media).root, sample(3));
      expect((await locateTrickplay(dataDir, itemId, media))?.kind).toBe('legacy');
      const cache = trickplayCachePaths(dataDir, itemId);
      expect(cache?.root.includes(`${path.sep}cache${path.sep}trickplay${path.sep}`)).toBe(true);
      await writeTrickplayIndex(cache!.root, sample(4));
      expect((await locateTrickplay(dataDir, itemId, media))?.kind).toBe('cache');
      expect((await readTrickplayIndex(media))?.count).toBe(3);
      expect(trickplayCachePaths(dataDir, '../segredo')).toBeNull();
      expect(trickplaySeriesKey('biblioteca', { season: 1, title: 'Ben 10', fileName: 'a.mkv', tmdbId: 4686 })).toBe(
        'biblioteca:tmdb:4686',
      );
      expect(trickplaySeriesKey('biblioteca', { season: null, title: 'Filme', fileName: 'a.mkv', tmdbId: 1 })).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('índice ao lado da mídia', () => {
  it('considera o índice atual só quando o arquivo e os parâmetros batem', () => {
    const index = sample(3, 50, '2026-01-01T00:00:00.000Z');
    expect(trickplayIsCurrent(index, { size: 50, modifiedAt: index.fileModifiedAt }, options)).toBe(true);
    expect(trickplayIsCurrent(index, { size: 80, modifiedAt: index.fileModifiedAt }, options)).toBe(false);
    expect(trickplayIsCurrent(index, { size: 50, modifiedAt: index.fileModifiedAt }, { ...options, width: 240 })).toBe(false);
    expect(trickplayIsCurrent({ ...index, count: 0 }, { size: 50, modifiedAt: index.fileModifiedAt }, options)).toBe(false);
  });

  it('não troca as miniaturas válidas se a publicação nova falha', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-trickplay-'));
    try {
      const media = path.join(root, 'Meu Filme (2014).mkv');
      await writeFile(media, 'video');
      const paths = trickplayPaths(media);
      await writeTrickplayIndex(paths.root, sample(3));
      await expect(publishTrickplay(paths.staging, paths.root)).rejects.toThrow();
      const saved = await readTrickplayIndex(media);
      expect(saved?.count).toBe(3);
      expect(await readFile(paths.index, 'utf8')).toContain('"count": 3');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('publica a geração nova e remove a anterior só depois do sucesso', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-trickplay-'));
    try {
      const media = path.join(root, 'Episódio 01.mkv');
      await writeFile(media, 'video');
      const paths = trickplayPaths(media);
      await writeTrickplayIndex(paths.root, sample(3, 10));
      await writeTrickplayIndex(paths.staging, sample(5, 20));
      await publishTrickplay(paths.staging, paths.root);
      expect((await readTrickplayIndex(media))?.count).toBe(5);
      await expect(readFile(path.join(paths.previous, 'index.json'), 'utf8')).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('ao remover a mídia apaga só os arquivos do trickplay', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-trickplay-'));
    try {
      const media = path.join(root, 'Curta.mp4');
      await writeFile(media, 'video');
      const paths = trickplayPaths(media);
      await writeTrickplayIndex(paths.root, sample(1));
      await writeFile(path.join(paths.root, 'sprite-0000.jpg'), 'jpg');
      await writeFile(path.join(paths.root, 'anotacao.txt'), 'manter');
      await discardTrickplay(media);
      await expect(readFile(path.join(paths.root, 'index.json'), 'utf8')).rejects.toThrow();
      await expect(readFile(path.join(paths.root, 'sprite-0000.jpg'), 'utf8')).rejects.toThrow();
      expect(await readFile(path.join(paths.root, 'anotacao.txt'), 'utf8')).toBe('manter');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('mede e limpa só arquivos Trickplay no cache, sem tocar no vídeo', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-trickplay-measure-'));
    try {
      const media = path.join(root, 'Filme.mkv');
      await writeFile(media, 'video-original');
      const dataDir = path.join(root, 'data');
      const itemId = 'biblioteca:Filme.mkv';
      const cache = trickplayCachePaths(dataDir, itemId)!;
      await writeTrickplayIndex(cache.root, sample(2));
      await writeFile(path.join(cache.root, 'sprite-0000.jpg'), 'a'.repeat(1200));
      await writeFile(path.join(cache.root, 'sprite-0001.jpg'), 'b'.repeat(800));
      await writeFile(path.join(cache.root, 'extra.txt'), 'ignorar');
      const measured = await measureTrickplay(dataDir, itemId, media);
      expect(measured.kind).toBe('cache');
      expect(measured.sprites).toBe(2);
      expect(measured.bytes).toBeGreaterThan(2000);
      const cleared = await clearTrickplayFiles(dataDir, itemId, media);
      expect(cleared.sprites).toBe(2);
      expect(await readFile(media, 'utf8')).toBe('video-original');
      expect((await measureTrickplay(dataDir, itemId, media)).bytes).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
