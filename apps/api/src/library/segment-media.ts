import { spawn } from 'node:child_process';
import { introWindowSeconds, parseBlackDetect, parseFpcalc, type SpectralFrame, type TimeSpan } from './segment-plan.js';

const SAMPLE_RATE = 8000;
const BANDS = [80, 120, 170, 230, 320, 430, 560, 740, 960, 1240, 1580, 1980, 2460, 3000, 3500, 3900];
const ANALYSIS_SECONDS = 240;

let fpcalcLookup: Promise<string | null> | null = null;

export class SegmentToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SegmentToolError';
  }
}

export function analysisSeconds(duration: number) {
  return Math.min(ANALYSIS_SECONDS, Math.max(1, duration));
}

export function introAnalysisSeconds(duration: number) {
  return introWindowSeconds(duration);
}

export function locateFpcalc() {
  if (!fpcalcLookup) {
    const candidate = process.env.FPCALC_PATH?.trim() || 'fpcalc';
    fpcalcLookup = collect(candidate, ['-version'], 'stdout')
      .then(() => candidate)
      .catch(() => null);
  }
  return fpcalcLookup;
}

export async function readChromaprint(
  fpcalc: string,
  filePath: string,
  seconds: number,
  signal?: AbortSignal,
) {
  const stdout = await collect(
    fpcalc,
    ['-raw', '-length', String(Math.max(1, Math.round(seconds))), filePath],
    'stdout',
    signal,
    true,
  );
  return parseFpcalc(stdout.toString('utf8'), seconds);
}

export async function readRangeChromaprint(
  ffmpeg: string,
  filePath: string,
  startSeconds: number,
  seconds: number,
  signal?: AbortSignal,
) {
  const raw = await collect(
    ffmpeg,
    [
      '-hide_banner',
      '-nostats',
      '-loglevel',
      'error',
      '-ss',
      Math.max(0, startSeconds).toFixed(3),
      '-i',
      filePath,
      '-t',
      String(Math.max(1, Math.round(seconds))),
      '-vn',
      '-ac',
      '1',
      '-f',
      'chromaprint',
      '-fp_format',
      'raw',
      '-algorithm',
      '1',
      'pipe:1',
    ],
    'stdout',
    signal,
  );
  const hashes: number[] = [];
  for (let offset = 0; offset + 4 <= raw.length; offset += 4) {
    hashes.push(raw.readUInt32LE(offset));
  }
  if (hashes.length < 20) {
    return null;
  }
  return { hashes, secondsPerHash: seconds / hashes.length };
}

export async function readFingerprint(
  ffmpeg: string,
  filePath: string,
  seconds: number,
  signal?: AbortSignal,
) {
  const pcm = await readPcm(ffmpeg, filePath, seconds, signal, 0);
  return framesFromPcm(pcm);
}

export function framesFromPcm(pcm: Buffer): SpectralFrame[] {
  const frameSamples = SAMPLE_RATE;
  const frames: SpectralFrame[] = [];
  for (let start = 0; start + frameSamples <= pcm.length / 4; start += frameSamples) {
    frames.push(BANDS.map((frequency) => goertzel(pcm, start, frameSamples, frequency)));
  }
  return frames;
}

function goertzel(pcm: Buffer, sampleStart: number, count: number, frequency: number) {
  const coefficient = 2 * Math.cos((2 * Math.PI * frequency) / SAMPLE_RATE);
  let previous = 0;
  let older = 0;
  for (let index = 0; index < count; index += 1) {
    const sample = pcm.readFloatLE((sampleStart + index) * 4);
    const current = (Number.isFinite(sample) ? sample : 0) + coefficient * previous - older;
    older = previous;
    previous = current;
  }
  const power = previous * previous + older * older - coefficient * previous * older;
  return Math.log1p(Math.max(0, power));
}

export function rmsPerSecond(pcm: Buffer) {
  const bytesPerSecond = SAMPLE_RATE * 4;
  const envelope: number[] = [];
  for (let offset = 0; offset + bytesPerSecond <= pcm.length; offset += bytesPerSecond) {
    let energy = 0;
    for (let index = 0; index < SAMPLE_RATE; index += 1) {
      const value = pcm.readFloatLE(offset + index * 4);
      if (Number.isFinite(value)) {
        energy += value * value;
      }
    }
    envelope.push(Math.sqrt(energy / SAMPLE_RATE));
  }
  return envelope;
}

async function readPcm(
  ffmpeg: string,
  filePath: string,
  seconds: number,
  signal: AbortSignal | undefined,
  startSeconds: number,
) {
  const args = ['-hide_banner', '-nostats', '-loglevel', 'error'];
  if (startSeconds > 0) {
    args.push('-ss', startSeconds.toFixed(3));
  }
  args.push(
    '-i',
    filePath,
    '-t',
    String(Math.max(1, Math.round(seconds))),
    '-vn',
    '-ac',
    '1',
    '-ar',
    String(SAMPLE_RATE),
    '-f',
    'f32le',
    'pipe:1',
  );
  return collect(ffmpeg, args, 'stdout', signal);
}

export async function readCreditsSignals(
  ffmpeg: string,
  filePath: string,
  duration: number,
  signal?: AbortSignal,
): Promise<{ blacks: TimeSpan[]; energy: number[]; offset: number }> {
  const window = Math.min(duration, 8 * 60);
  const offset = Math.max(0, duration - window);
  const blackArgs = [
    '-hide_banner',
    '-nostats',
    '-ss',
    offset.toFixed(3),
    '-i',
    filePath,
    '-t',
    String(Math.ceil(window)),
    '-vf',
    'blackdetect=d=0.5:pic_th=0.98:pix_th=0.10',
    '-an',
    '-f',
    'null',
    '-',
  ];
  const [blackErr, pcm] = await Promise.all([
    collect(ffmpeg, blackArgs, 'stderr', signal),
    readPcm(ffmpeg, filePath, window, signal, offset),
  ]);
  return {
    offset,
    blacks: parseBlackDetect(blackErr.toString('utf8'), offset),
    energy: rmsPerSecond(pcm),
  };
}

function collect(
  binary: string,
  args: string[],
  channel: 'stdout' | 'stderr',
  signal?: AbortSignal,
  keepOutputOnError = false,
) {
  return new Promise<Buffer>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new SegmentToolError('Análise cancelada.'));
      return;
    }
    const child = spawn(binary, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks: Buffer[] = [];
    const selected = channel === 'stdout' ? child.stdout : child.stderr;
    const other = channel === 'stdout' ? child.stderr : child.stdout;
    selected.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    other.on('data', () => undefined);
    const abort = () => {
      child.kill('SIGTERM');
    };
    signal?.addEventListener('abort', abort, { once: true });
    child.on('error', (error) => {
      signal?.removeEventListener('abort', abort);
      reject(error);
    });
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) {
        reject(new SegmentToolError('Análise cancelada.'));
        return;
      }
      if (code === 0 || (keepOutputOnError && chunks.length > 0)) {
        resolve(Buffer.concat(chunks));
        return;
      }
      reject(new SegmentToolError('O FFmpeg não conseguiu ler este arquivo.'));
    });
  });
}
