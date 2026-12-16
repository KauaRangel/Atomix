import { Injectable } from '@nestjs/common';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { mkdir, open, readdir, rm, stat } from 'node:fs/promises';
import { FfmpegService } from './ffmpeg.service.js';
import { locateTrickplay, publishTrickplay, trickplayCachePaths, trickplayItemIsCurrent, writeTrickplayIndex } from './trickplay-files.js';
import { TrickplaySettingsService } from './trickplay-settings.service.js';
import {
  TRICKPLAY_DEFAULTS,
  describeFfmpegFailure,
  ffmpegImageSequence,
  planSprites,
  spriteSheetArguments,
  thumbnailCount,
  type TrickplayOptions,
} from './trickplay-plan.js';

@Injectable()
export class TrickplayService {
  constructor(
    private readonly ffmpeg: FfmpegService,
    private readonly settings: TrickplaySettingsService,
  ) {}

  matches(itemId: string, mediaPath: string, options: TrickplayOptions = TRICKPLAY_DEFAULTS) {
    return trickplayItemIsCurrent(this.settings.dataDir(), itemId, mediaPath, options);
  }

  async inspect(itemId: string, mediaPath: string, options: TrickplayOptions = TRICKPLAY_DEFAULTS) {
    if (await this.matches(itemId, mediaPath, options)) {
      return 'ready' as const;
    }
    const saved = await locateTrickplay(this.settings.dataDir(), itemId, mediaPath);
    return saved ? ('outdated' as const) : ('missing' as const);
  }

  async generate(input: {
    itemId: string;
    mediaPath: string;
    signal: AbortSignal;
    onProgress?: (fraction: number) => void;
    options?: TrickplayOptions;
  }) {
    const ffmpeg = this.ffmpeg.toolPath('ffmpeg');
    const ffprobe = this.ffmpeg.toolPath('ffprobe');
    if (!ffmpeg || !ffprobe) {
      throw new Error('O FFmpeg não está disponível para gerar as miniaturas.');
    }
    return generateTrickplay({
      ...input,
      dataDir: this.settings.dataDir(),
      ffmpeg,
      ffprobe,
      options: input.options ?? TRICKPLAY_DEFAULTS,
    });
  }
}

export async function generateTrickplay(input: {
  itemId: string;
  mediaPath: string;
  dataDir: string;
  ffmpeg: string;
  ffprobe: string;
  signal: AbortSignal;
  onProgress?: (fraction: number) => void;
  options?: TrickplayOptions;
}) {
  const options = input.options ?? TRICKPLAY_DEFAULTS;
  if (!options.enabled) {
    return 'disabled' as const;
  }
  throwIfCancelled(input.signal);
  if (await trickplayItemIsCurrent(input.dataDir, input.itemId, input.mediaPath, options)) {
    input.onProgress?.(1);
    return 'skipped' as const;
  }

  const probed = await probeMedia(input.ffprobe, input.mediaPath, input.signal);
  if (probed.durationSeconds == null || probed.durationSeconds <= 0) {
    throw new Error('Não foi possível ler a duração do vídeo.');
  }
  const expected = thumbnailCount(probed.durationSeconds, options.intervalSeconds);
  if (expected <= 0) {
    throw new Error('O vídeo é curto demais para gerar miniaturas.');
  }

  const info = await stat(input.mediaPath).catch(() => null);
  if (!info?.isFile()) {
    throw new Error('O arquivo de vídeo não está acessível.');
  }
  const paths = trickplayCachePaths(input.dataDir, input.itemId);
  if (!paths) {
    throw new Error('Não foi possível preparar a pasta de miniaturas.');
  }
  const thumbs = path.join(paths.staging, 'thumbs');
  await rm(paths.staging, { recursive: true, force: true });
  await mkdir(thumbs, { recursive: true });

  try {
    throwIfCancelled(input.signal);
    await runFfmpeg(
      input.ffmpeg,
      [
        '-hide_banner',
        '-y',
        '-threads',
        '2',
        '-i',
        input.mediaPath,
        '-map',
        '0:v:0',
        '-an',
        '-sn',
        '-dn',
        '-vf',
        `fps=1/${options.intervalSeconds}:start_time=0:round=down:eof_action=pass,scale=${options.width}:-2`,
        '-q:v',
        String(options.quality),
        ffmpegImageSequence(path.join(thumbs, 'thumb-%05d.jpg')),
      ],
      input.signal,
      (seconds) => input.onProgress?.(Math.min(0.84, seconds / probed.durationSeconds!)),
      false,
      'Falha durante a extração dos frames.',
    );

    const names = (await readdir(thumbs))
      .filter((name) => /^thumb-\d+\.jpg$/i.test(name))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
    const extracted: string[] = [];
    for (const name of names) {
      if (!(await jpegIsReadable(path.join(thumbs, name)))) {
        continue;
      }
      extracted.push(name);
      if (extracted.length === expected) {
        break;
      }
    }
    if (extracted.length !== expected) {
      throw new Error(
        `A extração gerou ${extracted.length} imagens válidas, mas este vídeo precisava de ${expected}.`,
      );
    }
    const sprites = planSprites(extracted.length, options);
    for (let sheet = 0; sheet < sprites.length; sheet += 1) {
      throwIfCancelled(input.signal);
      const sprite = sprites[sheet];
      if (!sprite) {
        continue;
      }
      await runFfmpeg(
        input.ffmpeg,
        spriteSheetArguments(
          path.join(thumbs, 'thumb-%05d.jpg'),
          path.join(paths.staging, sprite.file),
          sprite,
          options,
        ),
        input.signal,
        undefined,
        false,
        `Falha ao montar as folhas de miniaturas. ${extracted.length} imagens extraídas, folha ${sheet + 1} de ${sprites.length}.`,
      );
      input.onProgress?.(0.84 + ((sheet + 1) / sprites.length) * 0.15);
    }

    const sheetSize = await probeImage(input.ffprobe, path.join(paths.staging, sprites[0]?.file ?? ''), input.signal);
    const tileWidth = Math.round(sheetSize.width / options.columns);
    const tileHeight = Math.round(sheetSize.height / options.rows);
    if (!(tileWidth > 0) || !(tileHeight > 0)) {
      throw new Error('Falha ao validar o índice das miniaturas.');
    }
    await rm(thumbs, { recursive: true, force: true });
    try {
      await writeTrickplayIndex(paths.staging, {
        version: 1,
        generator: 'atomix-trickplay',
        intervalSeconds: options.intervalSeconds,
        width: options.width,
        tileWidth,
        tileHeight,
        columns: options.columns,
        rows: options.rows,
        quality: options.quality,
        count: extracted.length,
        durationSeconds: probed.durationSeconds,
        fileSize: info.size,
        fileModifiedAt: info.mtime.toISOString(),
        sprites,
      });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Falha ao')) {
        throw error;
      }
      throw new Error('Falha ao gravar o índice das miniaturas.');
    }
    throwIfCancelled(input.signal);
    try {
      await publishTrickplay(paths.staging, paths.root);
    } catch {
      throw new Error('Falha ao publicar os arquivos gerados.');
    }
    input.onProgress?.(1);
    return 'ready' as const;
  } catch (error) {
    await rm(paths.staging, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

function probeMedia(ffprobe: string, mediaPath: string, signal: AbortSignal) {
  return runFfmpeg(
    ffprobe,
    ['-hide_banner', '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', mediaPath],
    signal,
    undefined,
    true,
    'Falha ao ler a duração do vídeo.',
  ).then((stdout) => {
    const payload = JSON.parse(stdout) as { format?: { duration?: string } };
    const duration = Number(payload.format?.duration);
    return { durationSeconds: Number.isFinite(duration) ? duration : null };
  });
}

function probeImage(ffprobe: string, filePath: string, signal: AbortSignal) {
  return runFfmpeg(
    ffprobe,
    ['-hide_banner', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', filePath],
    signal,
    undefined,
    true,
    'Falha ao medir as folhas geradas.',
  ).then((stdout) => {
    const payload = JSON.parse(stdout) as { streams?: Array<{ width?: number; height?: number }> };
    return {
      width: payload.streams?.[0]?.width ?? 0,
      height: payload.streams?.[0]?.height ?? 0,
    };
  });
}

function runFfmpeg(
  binary: string,
  args: string[],
  signal: AbortSignal,
  onTime?: (seconds: number) => void,
  capture = false,
  stage = 'Falha ao gerar as miniaturas.',
) {
  return new Promise<string>((resolve, reject) => {
    throwIfCancelled(signal);
    const child = spawn(binary, args, {
      windowsHide: true,
      stdio: ['ignore', capture ? 'pipe' : 'ignore', 'pipe'],
    });
    if (child.pid) {
      try {
        os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        // A prioridade baixa é só uma cortesia. A geração continua se o sistema recusar.
      }
    }
    const stop = () => child.kill('SIGTERM');
    signal.addEventListener('abort', stop, { once: true });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 12_000) {
        stderr = stderr.slice(-6000);
      }
      const marks = stderr.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g);
      const last = marks?.at(-1);
      if (!last || !onTime) {
        return;
      }
      const [hours, minutes, seconds] = last.slice(5).split(':').map(Number);
      onTime((hours ?? 0) * 3600 + (minutes ?? 0) * 60 + (seconds ?? 0));
    });
    child.on('error', () => {
      signal.removeEventListener('abort', stop);
      reject(new Error(`${stage} Não foi possível iniciar o processo.`));
    });
    child.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) {
        reject(new Error('Geração de miniaturas cancelada.'));
        return;
      }
      if (code === 0) {
        resolve(stdout);
        return;
      }
      reject(new Error(describeFfmpegFailure(stage, stderr, code)));
    });
  });
}

function throwIfCancelled(signal: AbortSignal) {
  if (signal.aborted) {
    throw new Error('Geração de miniaturas cancelada.');
  }
}

async function jpegIsReadable(file: string) {
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    const info = await stat(file);
    if (info.size < 128) {
      return false;
    }
    handle = await open(file, 'r');
    const header = Buffer.alloc(2);
    const ending = Buffer.alloc(2);
    await handle.read(header, 0, 2, 0);
    await handle.read(ending, 0, 2, info.size - 2);
    return header[0] === 0xff && header[1] === 0xd8 && ending[0] === 0xff && ending[1] === 0xd9;
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}
