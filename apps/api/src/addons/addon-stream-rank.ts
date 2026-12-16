import { qualityLabelFromText } from '../library/playback-sources.js';
import type { StremioStream } from './stremio-protocol.client.js';

export type StreamPlaybackKind = 'progressive' | 'hls' | 'dash' | 'incompatible' | 'torrent';

export type RankedAddonStream = {
  stream: StremioStream;
  url: string;
  kind: StreamPlaybackKind;
  qualityLabel: string | null;
  score: number;
  label: string;
  languageHint: string | null;
  hasSubtitlesHint: boolean;
  proxyHeaders: Record<string, string>;
};

export type AddonStreamPreferences = {
  preferredQuality?: 'auto' | '4K' | '1080p' | '720p' | '480p' | null;
  preferredAudioLanguage?: string | null;
  preferSubtitles?: boolean;
  preferProgressive?: boolean;
};

export function isTorrentStream(stream: StremioStream) {
  if (stream.infoHash) {
    return true;
  }
  const url = stream.url?.trim() ?? '';
  return /^magnet:/i.test(url) || /[?&]xt=urn:btih:/i.test(url);
}

export function classifyStreamUrl(url: string): StreamPlaybackKind {
  const clean = url.split('?')[0]?.toLowerCase() ?? '';
  if (!/^https?:\/\//i.test(url)) {
    return 'incompatible';
  }
  if (/\.m3u8$/i.test(clean) || /\/hls\//i.test(url)) {
    return 'hls';
  }
  if (/\.mpd$/i.test(clean)) {
    return 'dash';
  }
  if (/\.(mp4|webm|ogg|ogv)$/i.test(clean)) {
    return 'progressive';
  }
  if (/\.(mkv|avi|ts|m2ts)$/i.test(clean)) {
    return 'incompatible';
  }
  // URL sem extensão: assume progressive HTTP (comum em CDNs).
  return 'progressive';
}

export function extractProxyHeaders(stream: StremioStream): Record<string, string> {
  const request = stream.behaviorHints?.proxyHeaders?.request ?? {};
  const allow = new Set(['user-agent', 'referer', 'cookie', 'origin', 'accept', 'accept-language']);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(request)) {
    if (typeof value !== 'string' || !value.trim()) {
      continue;
    }
    if (!allow.has(key.toLowerCase())) {
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function languageHintFromText(...values: Array<string | null | undefined>) {
  const text = values.filter(Boolean).join(' ').toLowerCase();
  if (!text) {
    return null;
  }
  if (/\b(pt-br|ptbr|portugu[eê]s|brazilian|dublado)\b/i.test(text)) {
    return 'pt';
  }
  if (/\b(en|english|ingl[eê]s)\b/i.test(text)) {
    return 'en';
  }
  if (/\b(es|espanhol|spanish)\b/i.test(text)) {
    return 'es';
  }
  return null;
}

export type AddonStreamFilterStats = {
  raw: number;
  kept: number;
  torrent: number;
  noHttpUrl: number;
  dash: number;
  incompatible: number;
};

export function emptyAddonStreamFilterStats(): AddonStreamFilterStats {
  return {
    raw: 0,
    kept: 0,
    torrent: 0,
    noHttpUrl: 0,
    dash: 0,
    incompatible: 0,
  };
}

export function rankAddonStreams(
  streams: StremioStream[],
  prefs: AddonStreamPreferences = {},
): RankedAddonStream[] {
  return rankAddonStreamsWithStats(streams, prefs).ranked;
}

/** Rankeia streams HTTP elegíveis e devolve contagem de descartes por motivo. */
export function rankAddonStreamsWithStats(
  streams: StremioStream[],
  prefs: AddonStreamPreferences = {},
): { ranked: RankedAddonStream[]; stats: AddonStreamFilterStats } {
  const stats = emptyAddonStreamFilterStats();
  stats.raw = streams.length;
  const ranked: RankedAddonStream[] = [];
  for (const stream of streams) {
    if (isTorrentStream(stream)) {
      stats.torrent += 1;
      continue;
    }
    const url = stream.url?.trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      stats.noHttpUrl += 1;
      continue;
    }
    // notWebReady no Stremio significa "precisa de proxy/headers" — o Atomix
    // já faz proxy restrito, então HTTP/HTTPS continua elegível.
    const kind = classifyStreamUrl(url);
    if (kind === 'torrent') {
      stats.torrent += 1;
      continue;
    }
    if (kind === 'dash') {
      // DASH fica fora nesta versão (player atual não cobre).
      stats.dash += 1;
      continue;
    }
    if (kind === 'incompatible') {
      stats.incompatible += 1;
      continue;
    }
    const title = [stream.name, stream.title, stream.description]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' · ');
    const qualityLabel = qualityLabelFromText(
      stream.name,
      stream.title,
      stream.description,
    );
    const languageHint = languageHintFromText(title, stream.description);
    const hasSubtitlesHint =
      Array.isArray(stream.subtitles) && stream.subtitles.some((item) => Boolean(item.url));
    let score = 0;
    if (kind === 'progressive') {
      score += prefs.preferProgressive === false ? 40 : 80;
    } else if (kind === 'hls') {
      score += prefs.preferProgressive === false ? 70 : 55;
    }
    score += qualityScore(qualityLabel);
    if (prefs.preferredQuality && prefs.preferredQuality !== 'auto' && qualityLabel) {
      if (qualityLabel === prefs.preferredQuality) {
        score += 25;
      }
    }
    if (prefs.preferredAudioLanguage && languageHint) {
      if (languageHint === prefs.preferredAudioLanguage.toLowerCase()) {
        score += 20;
      }
    }
    if (prefs.preferSubtitles && hasSubtitlesHint) {
      score += 10;
    }
    ranked.push({
      stream,
      url,
      kind,
      qualityLabel,
      score,
      label: title || qualityLabel || (kind === 'hls' ? 'HLS' : 'HTTP'),
      languageHint,
      hasSubtitlesHint,
      proxyHeaders: extractProxyHeaders(stream),
    });
  }
  ranked.sort((left, right) => right.score - left.score);
  stats.kept = ranked.length;
  return { ranked, stats };
}

function qualityScore(label: string | null) {
  if (label === '4K') {
    return 40;
  }
  if (label === '1440p') {
    return 32;
  }
  if (label === '1080p') {
    return 28;
  }
  if (label === '720p') {
    return 18;
  }
  if (label === '480p') {
    return 8;
  }
  // Qualidade desconhecida: neutro — não inventar.
  return 0;
}
