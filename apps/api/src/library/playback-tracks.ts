export type SubtitleTrackInfo = {
  id: string;
  index: number | null;
  language: string | null;
  codec: string;
  title: string | null;
  supported: boolean;
  source: 'embedded' | 'external';
  fileName: string | null;
};

const TEXT_SUBTITLES = new Set([
  'subrip',
  'srt',
  'ass',
  'ssa',
  'webvtt',
  'mov_text',
  'text',
]);

export function embeddedSubtitles(
  streams: Array<{
    index: number;
    codecType: string;
    codecName: string;
    language: string | null;
  }>,
): SubtitleTrackInfo[] {
  return streams
    .filter((stream) => stream.codecType === 'subtitle')
    .map((stream) => ({
      id: `e${stream.index}`,
      index: stream.index,
      language: stream.language,
      codec: stream.codecName,
      title: null,
      supported: TEXT_SUBTITLES.has(stream.codecName),
      source: 'embedded' as const,
      fileName: null,
    }));
}

export function externalSubtitles(
  files: Array<{ fileName: string; codec: string; language: string | null }>,
): SubtitleTrackInfo[] {
  return files.map((file, index) => ({
    id: `x${index}`,
    index: null,
    language: file.language,
    codec: file.codec.toLowerCase(),
    title: file.fileName,
    supported: /\.(srt|vtt|ass|ssa)$/i.test(file.fileName),
    source: 'external' as const,
    fileName: file.fileName,
  }));
}

export function preferredSubtitleId(tracks: SubtitleTrackInfo[]): string | null {
  const usable = tracks.filter((track) => track.supported);
  const portuguese = usable.find((track) => isPortuguese(track.language));
  return portuguese?.id ?? usable[0]?.id ?? null;
}

export function subtitleFileName(trackId: string) {
  return /^[a-z0-9]+$/i.test(trackId) ? `sub_${trackId}.vtt` : null;
}

function isPortuguese(language: string | null) {
  const value = language?.toLowerCase() ?? '';
  return value === 'por' || value === 'pt' || value === 'pob' || value.startsWith('pt');
}
