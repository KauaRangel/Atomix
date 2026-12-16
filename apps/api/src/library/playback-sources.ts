import { isAddonPlayItemId } from '../addons/addon-ids.js';
import { isIptvPlayItemId } from '../iptv/iptv-ids.js';

export type PlaybackSourceOrigin = 'local' | 'iptv' | 'addon';

export type RankedPlaybackSource = {
  itemId: string;
  origin: PlaybackSourceOrigin;
  label: string;
  libraryId: string;
  libraryName: string;
  fileName: string;
  season: number | null;
  episode: number | null;
  title: string;
  qualityLabel: string | null;
};

export type SourceAvailability = {
  hasLocal: boolean;
  hasExternal: boolean;
  label: string;
};

/** Texto discreto para a página de detalhes. */
export function availabilityLabel(sources: Array<{ itemId: string }>): SourceAvailability {
  let hasLocal = false;
  let hasExternal = false;
  for (const source of sources) {
    if (isIptvPlayItemId(source.itemId) || isAddonPlayItemId(source.itemId)) {
      hasExternal = true;
    } else {
      hasLocal = true;
    }
  }
  if (hasLocal && hasExternal) {
    return {
      hasLocal,
      hasExternal,
      label: 'Biblioteca local + Fontes externas',
    };
  }
  if (hasLocal) {
    return { hasLocal, hasExternal, label: 'Disponível na biblioteca' };
  }
  if (hasExternal) {
    return { hasLocal, hasExternal, label: 'Disponível em fonte externa' };
  }
  return { hasLocal: false, hasExternal: false, label: '' };
}

/**
 * Prioridade: local primeiro; entre externas, melhor qualidade verificável;
 * empate por nome da fonte / arquivo.
 */
export function rankPlaybackSources<T extends RankedPlaybackSource>(sources: T[]): T[] {
  return [...sources].sort((left, right) => {
    const leftLocal = left.origin === 'local' ? 0 : 1;
    const rightLocal = right.origin === 'local' ? 0 : 1;
    if (leftLocal !== rightLocal) {
      return leftLocal - rightLocal;
    }
    const quality = qualityScore(right.qualityLabel) - qualityScore(left.qualityLabel);
    if (quality !== 0) {
      return quality;
    }
    const season = (left.season ?? 0) - (right.season ?? 0);
    if (season !== 0) {
      return season;
    }
    const episode = (left.episode ?? 0) - (right.episode ?? 0);
    if (episode !== 0) {
      return episode;
    }
    return left.label.localeCompare(right.label, 'pt-BR');
  });
}

export function preferredPlaybackSource<T extends RankedPlaybackSource>(
  sources: T[],
): T | null {
  const ranked = rankPlaybackSources(sources);
  return ranked[0] ?? null;
}

/** Extrai resolução só de padrões verificáveis no texto (1080p, 4K, etc.). */
export function qualityLabelFromText(...values: Array<string | null | undefined>) {
  const text = values.filter(Boolean).join(' ');
  if (!text.trim()) {
    return null;
  }
  if (/\b(2160p|4k|uhd)\b/i.test(text)) {
    return '4K';
  }
  if (/\b1440p\b/i.test(text)) {
    return '1440p';
  }
  if (/\b(1080p|fhd|full\s*hd)\b/i.test(text)) {
    return '1080p';
  }
  if (/\b(720p|hd)\b/i.test(text)) {
    return '720p';
  }
  if (/\b(480p|sd)\b/i.test(text)) {
    return '480p';
  }
  return null;
}

export function sourceDisplayLabel(input: {
  origin: PlaybackSourceOrigin;
  libraryName: string;
  qualityLabel?: string | null;
}) {
  const base =
    input.origin === 'local'
      ? input.libraryName?.trim() || 'Biblioteca local'
      : input.origin === 'addon'
        ? input.libraryName?.trim()
          ? `Addon ${input.libraryName.trim()}`
          : 'Addon'
        : input.libraryName?.trim()
          ? `Fonte ${input.libraryName.trim()}`
          : 'Fonte externa';
  if (input.qualityLabel) {
    return `${base} — ${input.qualityLabel}`;
  }
  return base;
}

/**
 * Ordem para trecho (Hero / ficha): local → addon progressive → addon HLS.
 * Assistir continua em preferredPlaybackSource (melhor qualidade).
 */
export function clipSourceIds(
  sources: Array<{
    itemId: string;
    origin: string;
    streamKind?: string | null;
  }>,
  limit = 4,
) {
  const local = sources.filter((source) => source.origin === 'local');
  const progressive = sources.filter(
    (source) =>
      source.origin === 'addon' &&
      (source.streamKind === 'progressive' || source.streamKind == null),
  );
  const hls = sources.filter(
    (source) => source.origin === 'addon' && source.streamKind === 'hls',
  );
  const ordered = [...local, ...progressive, ...hls];
  const unique: string[] = [];
  for (const source of ordered) {
    if (!unique.includes(source.itemId)) {
      unique.push(source.itemId);
    }
    if (unique.length >= limit) {
      break;
    }
  }
  return unique;
}

function qualityScore(label: string | null | undefined) {
  switch (label) {
    case '4K':
      return 4000;
    case '1440p':
      return 1440;
    case '1080p':
      return 1080;
    case '720p':
      return 720;
    case '480p':
      return 480;
    default:
      return 0;
  }
}
