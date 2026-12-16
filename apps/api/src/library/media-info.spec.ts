import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { existsSync } from 'node:fs';
import { FfmpegService } from './ffmpeg.service.js';
import { LibraryService } from './library.service.js';
import {
  cacheFingerprintMatches,
  classifyResolution,
  matchExternalSubtitles,
  parseTechnicalInfo,
} from './media-info.js';
import { MediaInfoService } from './media-info.service.js';

const require = createRequire(import.meta.url);

describe('classificação da resolução', () => {
  it('identifica 1920×1080 como 1080p e não usa só a altura', () => {
    expect(classifyResolution(1920, 1080)).toBe('1080p');
    expect(classifyResolution(1920, 800)).toBe('1080p');
    expect(classifyResolution(1280, 720)).toBe('720p');
    expect(classifyResolution(3840, 2160)).toBe('2160p');
    expect(classifyResolution(null, null)).toBeNull();
  });

  it('não reaproveita o cache quando o arquivo muda', () => {
    expect(
      cacheFingerprintMatches(
        { size: 10, mtimeMs: 20 },
        { size: 10, mtimeMs: 20 },
      ),
    ).toBe(true);
    expect(
      cacheFingerprintMatches(
        { size: 10, mtimeMs: 20 },
        { size: 11, mtimeMs: 20 },
      ),
    ).toBe(false);
  });
});

describe('leitura do FFprobe', () => {
  it('classifica um Full HD cortado como 1080p, ignorando o nome do arquivo', () => {
    const info = parseTechnicalInfo(
      {
        format: {
          format_name: 'matroska,webm',
          duration: '8157.6',
          bit_rate: '9254278',
        },
        streams: [
          {
            index: 0,
            codec_type: 'video',
            codec_name: 'h264',
            profile: 'High',
            level: 40,
            width: 1920,
            height: 800,
            sample_aspect_ratio: '1:1',
            display_aspect_ratio: '12:5',
            pix_fmt: 'yuv420p',
            bits_per_raw_sample: '8',
            avg_frame_rate: '24000/1001',
            tags: { BPS: '7852702' },
          },
          {
            index: 1,
            codec_type: 'audio',
            codec_name: 'eac3',
            channels: 6,
            sample_rate: '48000',
            tags: { language: 'por', BPS: '640000', title: 'Português' },
            disposition: { default: 1 },
          },
          {
            index: 2,
            codec_type: 'subtitle',
            codec_name: 'subrip',
            tags: { language: 'por', BPS: '0' },
            disposition: { default: 1, forced: 1 },
          },
        ],
      },
      {
        fileName: 'filme.720p.mkv',
        path: 'C:/biblioteca/filme.720p.mkv',
        sizeBytes: 100,
        modifiedAt: '2026-01-01T00:00:00.000Z',
      },
    );
    expect(info.videos[0]).toMatchObject({
      width: 1920,
      height: 800,
      resolutionClass: '1080p',
      codec: 'H.264',
      profile: 'High',
      level: '4.0',
      frameRate: 23.976,
      bitrate: 7852702,
      aspectRatio: '12:5',
      bitDepth: 8,
      hdr: null,
    });
    expect(info.container).toBe('MKV');
    expect(info.audios[0]).toMatchObject({
      codec: 'E-AC-3',
      language: 'por',
      channels: 6,
      sampleRate: 48000,
      bitrate: 640000,
      isDefault: true,
    });
    expect(info.subtitles[0]).toMatchObject({
      codec: 'SubRip',
      language: 'por',
      isForced: true,
      source: 'embedded',
    });
    expect(info.playbackHint).toContain('áudio pode exigir conversão');
  });

  it('distingue 720p, 1080p e 2160p e deixa vazio o que não veio no arquivo', () => {
    expect(videoClass(1280, 720)).toBe('720p');
    expect(videoClass(1920, 1080)).toBe('1080p');
    expect(videoClass(3840, 2160)).toBe('2160p');
    const missing = parseTechnicalInfo(
      { streams: [{ codec_type: 'video', codec_name: 'h264' }] },
      { fileName: 'sem-dados.mp4', path: 'sem-dados.mp4', sizeBytes: null, modifiedAt: null },
    );
    expect(missing.videos[0]?.resolutionClass).toBeNull();
    expect(missing.videos[0]?.bitrate).toBeNull();
    expect(missing.videos[0]?.width).toBeNull();
  });

  it('corrige a apresentação anamórfica e identifica HDR', () => {
    const info = parseTechnicalInfo(
      {
        format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '2' },
        streams: [
          {
            codec_type: 'video',
            codec_name: 'hevc',
            width: 1440,
            height: 1080,
            sample_aspect_ratio: '4:3',
            profile: 'Main 10',
            level: 120,
            pix_fmt: 'yuv420p10le',
            color_transfer: 'smpte2084',
            side_data_list: [{ side_data_type: 'DOVI configuration record' }],
          },
        ],
      },
      { fileName: 'hdr.mp4', path: 'hdr.mp4', sizeBytes: 10, modifiedAt: null },
    );
    expect(info.videos[0]).toMatchObject({
      width: 1920,
      height: 1080,
      resolutionClass: '1080p',
      codec: 'H.265/HEVC',
      level: '4.0',
      bitDepth: 10,
      hdr: 'Dolby Vision, HDR10',
    });
  });

  it('encontra legenda externa pelo arquivo vizinho, sem inventar idioma', () => {
    const matches = matchExternalSubtitles('Filme.1080p.mkv', [
      'Filme.1080p.mkv',
      'Filme.1080p.pt-BR.srt',
      'outra.srt',
      'Filme.1080p.en.forced.ass',
    ]);
    expect(matches).toEqual([
      { fileName: 'Filme.1080p.pt-BR.srt', codec: 'SubRip', language: 'pt-BR', isForced: false },
      { fileName: 'Filme.1080p.en.forced.ass', codec: 'ASS', language: 'en', isForced: true },
    ]);
  });
});

describe('análise de arquivos reais', () => {
  const ffmpeg = ffmpegPath();
  const directory = mkdtemp(path.join(os.tmpdir(), 'atomix-media-info-'));
  const configDir = mkdtemp(path.join(os.tmpdir(), 'atomix-media-cache-'));
  let service: MediaInfoService | null = null;

  afterAll(async () => {
    await ffmpegService?.onModuleDestroy();
    await rm(await directory, { recursive: true, force: true });
    await rm(await configDir, { recursive: true, force: true });
  });

  it('lê 1080p, 720p e 2160p gerados e atualiza o cache quando o arquivo muda', async () => {
    const root = await directory;
    const fullHd = path.join(root, 'filme.720p.mp4');
    const hd = path.join(root, 'hd.mp4');
    const ultra = path.join(root, 'ultra.mp4');
    await encode(ffmpeg, fullHd, '1920x1080');
    await encode(ffmpeg, hd, '1280x720');
    await encode(ffmpeg, ultra, '3840x2160');
    await writeFile(path.join(root, 'filme.720p.pt-BR.srt'), '1\n00:00:00,000 --> 00:00:01,000\nOi\n');
    service = createService(await configDir);

    const full = await waitReady(service, fullHd);
    const regular = await waitReady(service, hd);
    const uhd = await waitReady(service, ultra);
    expect(full.info?.videos[0]).toMatchObject({
      width: 1920,
      height: 1080,
      resolutionClass: '1080p',
    });
    expect(full.info?.subtitles.some((track) => track.source === 'external' && track.language === 'pt-BR')).toBe(true);
    expect(regular.info?.videos[0]?.resolutionClass).toBe('720p');
    expect(uhd.info?.videos[0]?.resolutionClass).toBe('2160p');

    const cached = await service.inspectPath(fullHd);
    expect(cached.status).toBe('ready');

    await encode(ffmpeg, fullHd, '1280x720');
    const replaced = await waitReady(service, fullHd);
    expect(replaced.info?.videos[0]?.resolutionClass).toBe('720p');

    const broken = path.join(root, 'quebrado.mp4');
    await writeFile(broken, 'isto nao e um video');
    const failed = await waitReady(service, broken);
    expect(failed.status).toBe('error');
    expect(failed.info).toBeNull();
  }, 60_000);

  it('confirma um arquivo 1920×800 da biblioteca como 1080p', async () => {
    const real =
      'C:/Users/kauar/Downloads/Atomix/Filmes/Dungeons and Dragons Honor Among Thieves (2023)/Dungeons.and.Dragons.Honor.Among.Thieves.2023.1080p.AMZN.WEB-DL.DDP5.1.H.264.DUAL-alfaHD.mkv';
    if (!existsSync(real)) {
      return;
    }
    const local = service ?? createService(await configDir);
    const result = await waitReady(local, real);
    expect(result.info?.videos[0]).toMatchObject({
      width: 1920,
      height: 800,
      resolutionClass: '1080p',
      codec: 'H.264',
    });
    expect(result.info?.audios.map((track) => track.language)).toEqual(
      expect.arrayContaining(['por', 'eng']),
    );
    expect(result.info?.container).toBe('MKV');

    const fullHd =
      'C:/Users/kauar/Downloads/Atomix/Filmes/Ace Ventura When Nature Calls (1995)/Ace.Ventura.When.Nature.Calls.1995.mp4';
    if (!existsSync(fullHd)) {
      return;
    }
    const full = await waitReady(local, fullHd);
    expect(full.info?.videos[0]).toMatchObject({
      width: 1920,
      height: 1080,
      resolutionClass: '1080p',
    });
  }, 30_000);
});

function videoClass(width: number, height: number) {
  return parseTechnicalInfo(
    {
      format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2' },
      streams: [{ codec_type: 'video', codec_name: 'h264', width, height, pix_fmt: 'yuv420p' }],
    },
    { fileName: 'video.mp4', path: 'video.mp4', sizeBytes: 1, modifiedAt: null },
  ).videos[0]?.resolutionClass;
}

function ffmpegPath() {
  const packed = require('ffmpeg-static') as string | null;
  if (!packed || !existsSync(packed)) {
    throw new Error('O binário do FFmpeg não está disponível para o teste.');
  }
  return packed;
}

function createService(dataDir: string) {
  const config = {
    get: (key: string) => (key === 'ATOMIX_DATA_DIR' ? dataDir : undefined),
  } as ConfigService;
  ffmpegService = new FfmpegService(config);
  return new MediaInfoService(config, {} as LibraryService, ffmpegService);
}

let ffmpegService: FfmpegService | null = null;

function encode(binary: string, destination: string, size: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      binary,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `testsrc=size=${size}:rate=24`,
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000',
        '-t',
        '0.2',
        '-shortest',
        '-pix_fmt',
        'yuv420p',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-c:a',
        'aac',
        destination,
      ],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(stderr.slice(-500) || `ffmpeg encerrou com código ${code}`));
    });
  });
}

async function waitReady(service: MediaInfoService, filePath: string) {
  let response = await service.inspectPath(filePath);
  for (let attempt = 0; attempt < 50 && response.status === 'analyzing'; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    response = await service.inspectPath(filePath);
  }
  return response;
}
