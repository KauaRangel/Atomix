export type RemoteEpisode = {
  episode: number;
  title: string;
  overview: string;
  runtimeMinutes: number | null;
  stillUrl: string | null;
  airDate?: string | null;
  rating?: number | null;
};

export type LocalEpisodeFile = {
  season: number | null;
  episode: number | null;
  itemId: string;
  title: string;
  stillUrl?: string | null;
  origin?: 'local' | 'iptv' | 'addon';
  label?: string;
  libraryName?: string;
  qualityLabel?: string | null;
};

export type EpisodePlaybackSource = {
  itemId: string;
  origin: 'local' | 'iptv' | 'addon';
  label: string;
  libraryName: string;
  qualityLabel: string | null;
};

export type SeasonEpisodeView = {
  episode: number;
  title: string;
  overview: string;
  runtimeMinutes: number | null;
  stillUrl: string | null;
  airDate?: string | null;
  rating?: number | null;
  /** Fonte preferida (local primeiro). */
  itemId: string | null;
  sources: EpisodePlaybackSource[];
};

export function mergeSeasonEpisodes(
  season: number,
  remote: RemoteEpisode[],
  local: LocalEpisodeFile[],
): SeasonEpisodeView[] {
  const remoteByEpisode = new Map<number, RemoteEpisode>();
  for (const item of remote) {
    if (!Number.isInteger(item.episode) || item.episode < 1 || remoteByEpisode.has(item.episode)) {
      continue;
    }
    remoteByEpisode.set(item.episode, item);
  }

  const sourcesByEpisode = new Map<number, EpisodePlaybackSource[]>();
  const stillByEpisode = new Map<number, string | null>();
  const localTitleByEpisode = new Map<number, string>();

  for (const item of local) {
    const itemSeason = item.season ?? 1;
    if (itemSeason !== season || item.episode == null || item.episode < 1 || !item.itemId) {
      continue;
    }
    const list = sourcesByEpisode.get(item.episode) ?? [];
    if (!list.some((source) => source.itemId === item.itemId)) {
      list.push({
        itemId: item.itemId,
        origin:
          item.origin ??
          (item.itemId.startsWith('addon:')
            ? 'addon'
            : item.itemId.startsWith('iptv:')
              ? 'iptv'
              : 'local'),
        label:
          item.label?.trim() ||
          item.libraryName?.trim() ||
          (item.itemId.startsWith('addon:')
            ? 'Addon'
            : item.itemId.startsWith('iptv:')
              ? 'Fonte externa'
              : 'Biblioteca local'),
        libraryName: item.libraryName?.trim() || '',
        qualityLabel: item.qualityLabel ?? null,
      });
      sourcesByEpisode.set(item.episode, list);
    }
    if (item.stillUrl && !stillByEpisode.has(item.episode)) {
      stillByEpisode.set(item.episode, item.stillUrl);
    }
    if (item.title.trim() && !localTitleByEpisode.has(item.episode)) {
      localTitleByEpisode.set(item.episode, item.title.trim());
    }
  }

  const byEpisode = new Map<number, SeasonEpisodeView>();

  for (const [episode, sources] of sourcesByEpisode) {
    const ranked = rankEpisodeSources(sources);
    const metadata = remoteByEpisode.get(episode);
    byEpisode.set(episode, {
      episode,
      title:
        metadata?.title.trim() ||
        localTitleByEpisode.get(episode) ||
        `Episódio ${episode}`,
      overview: metadata?.overview.trim() ?? '',
      runtimeMinutes: metadata?.runtimeMinutes ?? null,
      stillUrl: stillByEpisode.get(episode) || metadata?.stillUrl || null,
      airDate: metadata?.airDate ?? null,
      rating: metadata?.rating ?? null,
      itemId: ranked[0]?.itemId ?? null,
      sources: ranked,
    });
  }

  for (const [episode, metadata] of remoteByEpisode) {
    if (byEpisode.has(episode)) {
      continue;
    }
    // Metadado remoto sem arquivo local: informa existência, sem fonte reproduzível.
    byEpisode.set(episode, {
      episode,
      title: metadata.title.trim(),
      overview: metadata.overview.trim(),
      runtimeMinutes: metadata.runtimeMinutes,
      stillUrl: metadata.stillUrl,
      airDate: metadata.airDate ?? null,
      rating: metadata.rating ?? null,
      itemId: null,
      sources: [],
    });
  }

  return [...byEpisode.values()].sort((left, right) => left.episode - right.episode);
}

function rankEpisodeSources(sources: EpisodePlaybackSource[]) {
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
    return left.label.localeCompare(right.label, 'pt-BR');
  });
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
