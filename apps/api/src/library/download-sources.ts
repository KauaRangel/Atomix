import type { PlaybackSourceOrigin } from './playback-sources.js';

export type DownloadableSourceDto = {
  itemId: string;
  origin: 'local' | 'addon';
  label: string;
  libraryName: string;
  qualityLabel: string | null;
  format: string | null;
  languageHint: string | null;
  subtitleCount: number | null;
  sizeBytes: number | null;
  /** true = Atomix consegue baixar como arquivo único. */
  downloadable: boolean;
  /** Motivo curto quando downloadable=false; null quando baixável. */
  unavailableReason: string | null;
};

const VIDEO_FORMATS = new Set(['mp4', 'webm', 'ogg', 'ogv', 'm4v', 'mkv', 'avi', 'mov']);

/** Extensão de vídeo a partir do nome/URL, sem inventar. */
export function formatFromName(name: string | null | undefined) {
  if (!name?.trim()) {
    return null;
  }
  const clean = name.split('?')[0]?.split('#')[0] ?? name;
  const base = clean.split(/[/\\]/).pop() ?? clean;
  const match = /\.([a-z0-9]{1,8})$/i.exec(base);
  if (!match) {
    return null;
  }
  const ext = match[1]!.toLowerCase();
  return VIDEO_FORMATS.has(ext) ? ext : null;
}

export function isDownloadableOrigin(origin: PlaybackSourceOrigin | string) {
  return origin === 'local' || origin === 'addon';
}

/** Mantém só progressive; local sempre elegível. */
export function isDownloadableStreamKind(
  origin: PlaybackSourceOrigin | string,
  streamKind: string | null | undefined,
) {
  if (origin === 'local') {
    return true;
  }
  if (origin !== 'addon') {
    return false;
  }
  return streamKind === 'progressive';
}

/** Copy curta para fontes listadas mas não baixáveis. */
export function downloadUnavailableReason(
  origin: PlaybackSourceOrigin | string,
  streamKind: string | null | undefined,
) {
  if (isDownloadableStreamKind(origin, streamKind)) {
    return null;
  }
  if (origin === 'iptv') {
    return 'Só streaming — IPTV';
  }
  const kind = (streamKind || '').toLowerCase();
  if (kind === 'hls') {
    return 'Só streaming — HLS';
  }
  if (kind === 'dash') {
    return 'Só streaming — DASH';
  }
  if (kind === 'torrent') {
    return 'Não baixável (torrent)';
  }
  if (kind === 'incompatible') {
    return 'Não baixável';
  }
  if (origin === 'addon') {
    return 'Só streaming';
  }
  return 'Não baixável';
}

/**
 * Remove duplicatas: local por itemId; addon por URL (quando houver) ou itemId.
 */
export function dedupeDownloadSources<
  T extends { itemId: string; origin: string; streamUrl?: string | null },
>(sources: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const source of sources) {
    const key =
      source.origin === 'addon' && source.streamUrl
        ? `url:${normalizeStreamUrl(source.streamUrl)}`
        : `id:${source.itemId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(source);
  }
  return out;
}

/** Baixáveis primeiro; mantém ordem relativa dentro de cada grupo. */
export function sortDownloadSources<T extends { downloadable: boolean }>(sources: T[]): T[] {
  return [...sources].sort((left, right) => {
    if (left.downloadable === right.downloadable) {
      return 0;
    }
    return left.downloadable ? -1 : 1;
  });
}

function normalizeStreamUrl(url: string) {
  try {
    const parsed = new URL(url);
    // Tokens/assinaturas na query não distinguem o arquivo — só origem+caminho.
    parsed.hash = '';
    parsed.search = '';
    return parsed.toString();
  } catch {
    return url.trim().split('?')[0] ?? url.trim();
  }
}

/** Remove campos nulos/vazios da resposta pública. */
export function compactDownloadSource(source: DownloadableSourceDto): DownloadableSourceDto {
  return {
    itemId: source.itemId,
    origin: source.origin,
    label: source.label,
    libraryName: source.libraryName,
    qualityLabel: source.qualityLabel?.trim() || null,
    format: source.format?.trim() || null,
    languageHint: source.languageHint?.trim() || null,
    subtitleCount:
      source.subtitleCount != null && source.subtitleCount > 0 ? source.subtitleCount : null,
    sizeBytes: source.sizeBytes != null && source.sizeBytes > 0 ? source.sizeBytes : null,
    downloadable: source.downloadable === true,
    unavailableReason: source.downloadable
      ? null
      : source.unavailableReason?.trim() || 'Não baixável',
  };
}
