import {
  decidePlayback,
  displayDimensions,
  parseProbePayload,
} from './media-probe.js';

export type VideoTechnical = {
  index: number;
  width: number | null;
  height: number | null;
  resolutionClass: string | null;
  codec: string | null;
  profile: string | null;
  level: string | null;
  frameRate: number | null;
  bitrate: number | null;
  aspectRatio: string | null;
  bitDepth: number | null;
  hdr: string | null;
  pixelFormat: string | null;
};

export type AudioTechnical = {
  index: number;
  codec: string | null;
  language: string | null;
  channels: number | null;
  channelLayout: string | null;
  sampleRate: number | null;
  bitrate: number | null;
  title: string | null;
  isDefault: boolean;
};

export type SubtitleTechnical = {
  index: number;
  codec: string | null;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  isForced: boolean;
  source: 'embedded' | 'external';
};

export type TechnicalInfo = {
  fileName: string;
  path: string;
  container: string | null;
  sizeBytes: number | null;
  modifiedAt: string | null;
  durationSeconds: number | null;
  bitrate: number | null;
  videoCount: number;
  audioCount: number;
  subtitleCount: number;
  videos: VideoTechnical[];
  audios: AudioTechnical[];
  subtitles: SubtitleTechnical[];
  playbackHint: string | null;
};

export type TechnicalFileMeta = {
  fileName: string;
  path: string;
  sizeBytes: number | null;
  modifiedAt: string | null;
};

export type TechnicalStatus = 'ready' | 'analyzing' | 'error';

export type TechnicalResponse = {
  status: TechnicalStatus;
  message: string | null;
  info: TechnicalInfo | null;
};

const CODEC_LABELS: Record<string, string> = {
  h264: 'H.264',
  avc: 'H.264',
  hevc: 'H.265/HEVC',
  h265: 'H.265/HEVC',
  av1: 'AV1',
  vp9: 'VP9',
  vp8: 'VP8',
  mpeg4: 'MPEG-4',
  mpeg2video: 'MPEG-2',
  aac: 'AAC',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  dts: 'DTS',
  truehd: 'TrueHD',
  flac: 'FLAC',
  opus: 'Opus',
  vorbis: 'Vorbis',
  mp3: 'MP3',
  subrip: 'SubRip',
  srt: 'SubRip',
  ass: 'ASS',
  ssa: 'SSA',
  webvtt: 'WebVTT',
  mov_text: 'MovText',
  hdmv_pgs_subtitle: 'PGS',
  dvd_subtitle: 'DVD',
};

const SUBTITLE_EXTENSIONS = new Set(['.srt', '.vtt', '.ass', '.ssa']);

type ProbeTag = Record<string, string | undefined>;

type ProbeStream = {
  index?: number;
  codec_name?: string;
  codec_type?: string;
  profile?: string;
  level?: number;
  width?: number;
  height?: number;
  sample_aspect_ratio?: string;
  display_aspect_ratio?: string;
  pix_fmt?: string;
  bits_per_raw_sample?: string | number;
  color_transfer?: string;
  codec_tag_string?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  bit_rate?: string | number;
  channels?: number;
  channel_layout?: string;
  sample_rate?: string | number;
  tags?: ProbeTag;
  disposition?: { default?: number; forced?: number; attached_pic?: number };
  side_data_list?: Array<{ side_data_type?: string }>;
};

type ProbeDocument = {
  format?: {
    format_name?: string;
    format_long_name?: string;
    duration?: string;
    size?: string;
    bit_rate?: string;
  };
  streams?: ProbeStream[];
};

export function classifyResolution(
  width: number | null | undefined,
  height: number | null | undefined,
) {
  const horizontal = finite(width);
  const vertical = finite(height);
  if (!horizontal && !vertical) {
    return null;
  }
  const longSide = Math.max(horizontal ?? 0, vertical ?? 0);
  const shortSide =
    horizontal && vertical ? Math.min(horizontal, vertical) : longSide;
  if (longSide >= 3800 || shortSide >= 2000) {
    return '2160p';
  }
  if (longSide >= 2500 || shortSide >= 1400) {
    return '1440p';
  }
  if (longSide >= 1900 || shortSide >= 1000) {
    return '1080p';
  }
  if (longSide >= 1270 || shortSide >= 700) {
    return '720p';
  }
  if (shortSide >= 450 || longSide >= 640) {
    return '480p';
  }
  if (shortSide >= 120) {
    return `${Math.round(shortSide)}p`;
  }
  return null;
}

export function cacheFingerprintMatches(
  saved: { size: number; mtimeMs: number },
  current: { size: number; mtimeMs: number },
) {
  return saved.size === current.size && saved.mtimeMs === current.mtimeMs;
}

export function parseTechnicalInfo(
  payload: unknown,
  file: TechnicalFileMeta,
): TechnicalInfo {
  const data = (payload ?? {}) as ProbeDocument;
  const streams = data.streams ?? [];
  const videos = streams
    .filter((stream) => stream.codec_type === 'video' && !isAttachedPicture(stream))
    .map((stream, order) => videoOf(stream, order));
  const audios = streams
    .filter((stream) => stream.codec_type === 'audio')
    .map((stream, order) => audioOf(stream, order));
  const subtitles = streams
    .filter((stream) => stream.codec_type === 'subtitle')
    .map((stream, order) => subtitleOf(stream, order));
  const decision = decidePlayback(parseProbePayload(payload));
  return {
    fileName: file.fileName,
    path: file.path,
    container: containerLabel(data.format?.format_name, data.format?.format_long_name),
    sizeBytes: file.sizeBytes,
    modifiedAt: file.modifiedAt,
    durationSeconds: positive(data.format?.duration),
    bitrate: positive(data.format?.bit_rate),
    videoCount: videos.length,
    audioCount: audios.length,
    subtitleCount: subtitles.length,
    videos,
    audios,
    subtitles,
    playbackHint: hintFor(decision?.strategy ?? null),
  };
}

export function matchExternalSubtitles(videoFileName: string, siblingNames: string[]) {
  const dot = videoFileName.lastIndexOf('.');
  const base = (dot > 0 ? videoFileName.slice(0, dot) : videoFileName).toLowerCase();
  const found: Array<{ fileName: string; codec: string; language: string | null; isForced: boolean }> = [];
  for (const name of siblingNames) {
    if (name.toLowerCase() === videoFileName.toLowerCase()) {
      continue;
    }
    const extension = extensionOf(name);
    if (!SUBTITLE_EXTENSIONS.has(extension) || !name.toLowerCase().startsWith(base)) {
      continue;
    }
    const suffix = name.slice(base.length, name.length - extension.length);
    const tokens = suffix.split(/[^a-z0-9]+/i).filter(Boolean);
    const language = suffix.match(
      /(?:^|[^a-z0-9])(pt-br|pt-pt|pt|por|pob|en|eng|es|spa|fr|fra|ja|jpn|ko|kor)(?=$|[^a-z0-9])/i,
    )?.[1];
    found.push({
      fileName: name,
      codec: codecLabel(extension.slice(1)) ?? extension.slice(1).toUpperCase(),
      language: language ?? null,
      isForced: tokens.some((token) => token.toLowerCase() === 'forced'),
    });
  }
  return found;
}

export function appendExternalSubtitles(
  info: TechnicalInfo,
  siblings: ReturnType<typeof matchExternalSubtitles>,
) {
  const next = siblings.map((item, offset) => ({
    index: info.subtitles.length + offset,
    codec: item.codec,
    language: item.language,
    title: item.fileName,
    isDefault: false,
    isForced: item.isForced,
    source: 'external' as const,
  }));
  const subtitles = [...info.subtitles, ...next];
  return {
    ...info,
    subtitles,
    subtitleCount: subtitles.length,
  };
}

function videoOf(stream: ProbeStream, order: number): VideoTechnical {
  const display = displayDimensions(
    positive(stream.width),
    positive(stream.height),
    stream.sample_aspect_ratio,
  );
  const codecName = stream.codec_name?.toLowerCase() ?? '';
  return {
    index: stream.index ?? order,
    width: display.width,
    height: display.height,
    resolutionClass: classifyResolution(display.width, display.height),
    codec: codecLabel(codecName),
    profile: textOrNull(stream.profile),
    level: codecLevel(codecName, stream.level),
    frameRate: frameRate(stream.avg_frame_rate) ?? frameRate(stream.r_frame_rate),
    bitrate: positive(stream.bit_rate) ?? positive(stream.tags?.BPS),
    aspectRatio: aspectRatio(stream.display_aspect_ratio, display.width, display.height),
    bitDepth: bitDepth(stream),
    hdr: hdrOf(stream),
    pixelFormat: textOrNull(stream.pix_fmt),
  };
}

function audioOf(stream: ProbeStream, order: number): AudioTechnical {
  return {
    index: stream.index ?? order,
    codec: codecLabel(stream.codec_name),
    language: textOrNull(stream.tags?.language ?? stream.tags?.LANGUAGE),
    channels: positive(stream.channels),
    channelLayout: textOrNull(stream.channel_layout),
    sampleRate: positive(stream.sample_rate),
    bitrate: positive(stream.bit_rate) ?? positive(stream.tags?.BPS),
    title: textOrNull(stream.tags?.title ?? stream.tags?.TITLE),
    isDefault: stream.disposition?.default === 1,
  };
}

function subtitleOf(stream: ProbeStream, order: number): SubtitleTechnical {
  return {
    index: stream.index ?? order,
    codec: codecLabel(stream.codec_name),
    language: textOrNull(stream.tags?.language ?? stream.tags?.LANGUAGE),
    title: textOrNull(stream.tags?.title ?? stream.tags?.TITLE),
    isDefault: stream.disposition?.default === 1,
    isForced: stream.disposition?.forced === 1,
    source: 'embedded',
  };
}

function isAttachedPicture(stream: ProbeStream) {
  const codec = stream.codec_name?.toLowerCase() ?? '';
  return codec === 'mjpeg' || codec === 'png' || stream.disposition?.attached_pic === 1;
}

function hintFor(strategy: string | null) {
  if (strategy === 'direct') {
    return 'O arquivo pode ser reproduzido diretamente neste navegador.';
  }
  if (strategy === 'remux') {
    return 'O vídeo e o áudio são compatíveis, mas o contêiner pode exigir remux.';
  }
  if (strategy === 'transcode-audio') {
    return 'O vídeo pode ser copiado, mas o áudio pode exigir conversão.';
  }
  if (strategy === 'transcode') {
    return 'O vídeo pode exigir conversão para ser reproduzido neste navegador.';
  }
  return null;
}

function containerLabel(formatName?: string, formatLongName?: string) {
  const name = (formatName ?? '').toLowerCase();
  if (!name && !formatLongName) {
    return null;
  }
  if (name.includes('matroska')) {
    return 'MKV';
  }
  if (name.includes('mp4') || name.split(',').includes('isom')) {
    return 'MP4';
  }
  if (name.includes('webm')) {
    return 'WebM';
  }
  if (name.includes('avi')) {
    return 'AVI';
  }
  if (name.includes('mpegts')) {
    return 'MPEG-TS';
  }
  return formatLongName || formatName || null;
}

function codecLabel(codec?: string | null) {
  const name = codec?.trim().toLowerCase();
  if (!name) {
    return null;
  }
  return CODEC_LABELS[name] ?? codec?.trim() ?? null;
}

function codecLevel(codec: string, level?: number) {
  if (!level || level <= 0) {
    return null;
  }
  if (codec === 'h264' || codec === 'avc') {
    return trimLevel(level / 10);
  }
  if (codec === 'hevc' || codec === 'h265') {
    return trimLevel(level / 30);
  }
  return String(level);
}

function trimLevel(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Number.isInteger(value) ? value.toFixed(1) : String(Math.round(value * 10) / 10);
}

function frameRate(value?: string) {
  if (!value || value === '0/0' || value === 'N/A') {
    return null;
  }
  const [numerator, denominator] = value.split('/').map((part) => Number(part));
  const rate = denominator ? numerator / denominator : numerator;
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1000) {
    return null;
  }
  return Math.round(rate * 1000) / 1000;
}

function bitDepth(stream: ProbeStream) {
  const declared = positive(stream.bits_per_raw_sample);
  if (declared) {
    return declared;
  }
  const pixel = stream.pix_fmt ?? '';
  const match = pixel.match(/p(\d{2})/);
  if (match) {
    return Number(match[1]);
  }
  if (/^yuv|^rgb|^gbr/.test(pixel)) {
    return 8;
  }
  return null;
}

function hdrOf(stream: ProbeStream) {
  const parts: string[] = [];
  const side = stream.side_data_list ?? [];
  const tag = stream.codec_tag_string ?? '';
  const dolby =
    side.some((item) => /dovi|dolby vision/i.test(item.side_data_type ?? '')) ||
    /^(dvhe|dvh1|dav1)/i.test(tag);
  if (dolby) {
    parts.push('Dolby Vision');
  }
  const transfer = (stream.color_transfer ?? '').toLowerCase();
  if (transfer === 'smpte2084') {
    parts.push('HDR10');
  } else if (transfer === 'arib-std-b67') {
    parts.push('HLG');
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

function aspectRatio(
  reported: string | undefined,
  width: number | null,
  height: number | null,
) {
  const value = reported?.trim();
  if (value && value !== '0:1' && value !== 'N/A') {
    return value;
  }
  if (!width || !height) {
    return null;
  }
  const divisor = gcd(width, height);
  return `${width / divisor}:${height / divisor}`;
}

function gcd(left: number, right: number): number {
  return right === 0 ? left : gcd(right, left % right);
}

function extensionOf(name: string) {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

function textOrNull(value?: string | null) {
  const text = value?.trim();
  if (!text || text === 'N/A' || text.toLowerCase() === 'unknown' || text === 'und') {
    return null;
  }
  return text;
}

function positive(value: unknown) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function finite(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}
