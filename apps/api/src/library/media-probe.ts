export type ProbeStream = {
  index: number;
  codecType: 'video' | 'audio' | 'subtitle' | 'other';
  codecName: string;
  pixelFormat: string | null;
  channels: number | null;
  language: string | null;
  isDefault: boolean;
  width: number | null;
  height: number | null;
};

export type AudioTrackInfo = {
  index: number;
  language: string | null;
  codec: string;
  channels: number | null;
};

export type ProbeResult = {
  formatName: string;
  durationSeconds: number | null;
  streams: ProbeStream[];
};

export type PlaybackStrategy =
  | 'direct'
  | 'remux'
  | 'transcode-audio'
  | 'transcode';

export type PlaybackDecision = {
  strategy: PlaybackStrategy;
  videoIndex: number;
  audioIndex: number | null;
  subtitleIndex: number | null;
  subtitleLanguage: string | null;
  videoCodec: string;
  audioCodec: string | null;
  container: string;
};

const DIRECT_VIDEO = new Set(['h264', 'avc1', 'vp8', 'vp9', 'av1']);
const DIRECT_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis']);
const DIRECT_CONTAINER = new Set([
  'mp4',
  'mov,mp4,m4a,3gp,3g2,mj2',
  'isom',
  'webm',
  'ogg',
]);

export function parseProbePayload(payload: unknown): ProbeResult {
  const data = payload as {
    format?: { format_name?: string; duration?: string };
    streams?: Array<{
      index?: number;
      codec_type?: string;
      codec_name?: string;
      pix_fmt?: string;
      channels?: number;
      width?: number;
      height?: number;
      sample_aspect_ratio?: string;
      duration?: string;
      tags?: { language?: string; LANGUAGE?: string };
      disposition?: { default?: number };
    }>;
  };
  const duration = Number(data.format?.duration);
  const streams = data.streams ?? [];
  return {
    formatName: data.format?.format_name ?? '',
    durationSeconds: chooseMediaDuration(
      Number.isFinite(duration) && duration > 0 ? duration : null,
      streams.map((stream) => ({
        codecType: stream.codec_type ?? '',
        duration: Number(stream.duration),
      })),
    ),
    streams: streams.map((stream, order) => ({
      index: typeof stream.index === 'number' ? stream.index : order,
      codecType: streamType(stream.codec_type),
      codecName: (stream.codec_name ?? '').toLowerCase(),
      pixelFormat: stream.pix_fmt ?? null,
      channels: typeof stream.channels === 'number' ? stream.channels : null,
      language:
        stream.tags?.language ?? stream.tags?.LANGUAGE ?? null,
      isDefault: stream.disposition?.default === 1,
      ...displayDimensions(
        positive(stream.width),
        positive(stream.height),
        stream.sample_aspect_ratio,
      ),
    })),
  };
}

export function decidePlayback(probe: ProbeResult): PlaybackDecision | null {
  const video = pickVideo(probe.streams);
  if (!video) {
    return null;
  }
  const audio = pickAudio(probe.streams);
  const subtitle = pickSubtitle(probe.streams);
  const videoOk = isDirectVideo(video);
  const audioOk = !audio || isDirectAudio(audio.codecName);
  const containerOk = isDirectContainer(probe.formatName);
  let strategy: PlaybackStrategy;
  if (videoOk && audioOk && containerOk) {
    strategy = 'direct';
  } else if (videoOk && audioOk) {
    strategy = 'remux';
  } else if (videoOk) {
    strategy = 'transcode-audio';
  } else {
    strategy = 'transcode';
  }
  return {
    strategy,
    videoIndex: video.index,
    audioIndex: audio?.index ?? null,
    subtitleIndex: subtitle?.index ?? null,
    subtitleLanguage: subtitle?.language ?? null,
    videoCodec: video.codecName,
    audioCodec: audio?.codecName ?? null,
    container: probe.formatName,
  };
}

export function listAudioTracks(probe: ProbeResult): AudioTrackInfo[] {
  return probe.streams
    .filter((stream) => stream.codecType === 'audio')
    .map((stream) => ({
      index: stream.index,
      language: stream.language,
      codec: stream.codecName,
      channels: stream.channels,
    }));
}

export function videoHeightOf(probe: ProbeResult): number | null {
  return videoSizeOf(probe).height;
}

export function videoSizeOf(probe: ProbeResult) {
  const video = pickVideo(probe.streams);
  return {
    width: video?.width ?? null,
    height: video?.height ?? null,
  };
}

export function displayDimensions(
  width: number | null,
  height: number | null,
  sampleAspectRatio?: string | null,
) {
  if (!width || !height) {
    return { width, height };
  }
  const ratio = sampleAspectRatio?.trim();
  if (!ratio || ratio === '1:1' || ratio === '0:1' || ratio === 'N/A') {
    return { width, height };
  }
  const [numerator, denominator] = ratio.split(':').map((part) => Number(part));
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    numerator <= 0 ||
    denominator <= 0
  ) {
    return { width, height };
  }
  return {
    width: Math.round((width * numerator) / denominator),
    height,
  };
}

export function chooseMediaDuration(
  formatDuration: number | null,
  streams: Array<{ codecType: string; duration: number }>,
): number | null {
  const usable = (value: number | null | undefined) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0.5 ? value : null;
  const longestOf = (type: string) => {
    const values = streams
      .filter((stream) => stream.codecType === type)
      .map((stream) => usable(stream.duration))
      .filter((value): value is number => value != null);
    return values.length > 0 ? Math.max(...values) : null;
  };
  const format = usable(formatDuration);
  const media = [longestOf('video'), longestOf('audio')].filter(
    (value): value is number => value != null,
  );
  const longest = media.length > 0 ? Math.max(...media) : null;
  if (format && longest && longest > 60 && format < longest * 0.5) {
    return longest;
  }
  return format ?? longest ?? longestOf('subtitle');
}

function positive(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function pickVideo(streams: ProbeStream[]) {
  const videos = streams.filter(
    (stream) =>
      stream.codecType === 'video' && stream.codecName !== 'mjpeg',
  );
  return videos.find((stream) => stream.isDefault) ?? videos[0] ?? null;
}

function pickAudio(streams: ProbeStream[]) {
  const audios = streams.filter((stream) => stream.codecType === 'audio');
  if (audios.length === 0) {
    return null;
  }
  const preferredLang = audios.find(
    (stream) => isPortuguese(stream.language) && stream.isDefault,
  );
  if (preferredLang) {
    return preferredLang;
  }
  const defaultTrack = audios.find((stream) => stream.isDefault);
  if (defaultTrack) {
    return defaultTrack;
  }
  const portuguese = audios.find((stream) => isPortuguese(stream.language));
  return portuguese ?? audios[0];
}

function pickSubtitle(streams: ProbeStream[]) {
  const text = streams.filter(
    (stream) =>
      stream.codecType === 'subtitle' &&
      ['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'mov_text'].includes(
        stream.codecName,
      ),
  );
  if (text.length === 0) {
    return null;
  }
  return (
    text.find((stream) => isPortuguese(stream.language) && stream.isDefault) ??
    text.find((stream) => isPortuguese(stream.language)) ??
    text.find((stream) => stream.isDefault) ??
    text[0]
  );
}

function isDirectVideo(stream: ProbeStream) {
  if (!DIRECT_VIDEO.has(stream.codecName)) {
    return false;
  }
  const pix = stream.pixelFormat ?? '';
  if (pix.includes('10') || pix.includes('12')) {
    return false;
  }
  return true;
}

function isDirectAudio(codec: string) {
  return DIRECT_AUDIO.has(codec);
}

function isDirectContainer(formatName: string) {
  const lower = formatName.toLowerCase();
  if (lower.includes('matroska')) {
    return false;
  }
  if (DIRECT_CONTAINER.has(lower)) {
    return true;
  }
  return lower.split(',').some((part) => part === 'mp4' || part === 'webm' || part === 'mov');
}

function isPortuguese(language: string | null) {
  const value = language?.toLowerCase() ?? '';
  return value === 'por' || value === 'pt' || value.startsWith('pt-');
}

function streamType(value?: string): ProbeStream['codecType'] {
  if (value === 'video' || value === 'audio' || value === 'subtitle') {
    return value;
  }
  return 'other';
}
