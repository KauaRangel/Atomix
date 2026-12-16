import { Injectable } from '@nestjs/common';
import type { IptvEntry } from '@prisma/client';
import type { CatalogItem, CatalogMediaType } from '../catalog/catalog.types.js';
import { catalogLocalId } from '../library/library-id.js';
import type { LibraryFileRecord } from '../library/library.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  qualityLabelFromText,
  sourceDisplayLabel,
} from '../library/playback-sources.js';
import { iptvPlayItemId, parseIptvPlayItemId } from './iptv-ids.js';
import {
  parseSeriesMarks,
  seriesCatalogId,
  seriesDisplayTitle,
  seriesGroupKey,
} from './iptv-series-title.js';
import { tmdbPosterPathFromUrl } from './tmdb-logo-path.js';

@Injectable()
export class IptvCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async vodEntries(kind: CatalogMediaType) {
    return this.prisma.iptvEntry.findMany({
      where: {
        available: true,
        hidden: false,
        contentType: kind,
        source: { enabled: true, kind: 'managed' },
        OR: [{ feedId: null }, { feed: { enabled: true } }],
      },
      include: { source: { select: { id: true, name: true } } },
      orderBy: [{ name: 'asc' }, { season: 'asc' }, { episode: 'asc' }],
    });
  }

  async playableSourcesForTitle(kind: CatalogMediaType, titleId: number) {
    const contentType = kind === 'series' ? 'series' : 'movie';
    let entries: Array<
      IptvEntry & {
        source: { id: string; name: string };
        feed: { id: string; name: string } | null;
      }
    >;

    const feedFilter = { OR: [{ feedId: null }, { feed: { enabled: true } }] };
    if (titleId > 0) {
      entries = await this.prisma.iptvEntry.findMany({
        where: {
          available: true,
          hidden: false,
          contentType,
          tmdbId: titleId,
          source: { enabled: true, kind: 'managed' },
          ...feedFilter,
        },
        include: {
          source: { select: { id: true, name: true } },
          feed: { select: { id: true, name: true } },
        },
        orderBy: [{ season: 'asc' }, { episode: 'asc' }, { name: 'asc' }],
      });
    } else if (kind === 'series') {
      // ID sintético da série (agrupa todos os episódios) ou ID de uma entrada isolada.
      const all = await this.prisma.iptvEntry.findMany({
        where: {
          available: true,
          hidden: false,
          contentType: 'series',
          source: { enabled: true, kind: 'managed' },
          ...feedFilter,
        },
        include: {
          source: { select: { id: true, name: true } },
          feed: { select: { id: true, name: true } },
        },
        orderBy: [{ season: 'asc' }, { episode: 'asc' }, { name: 'asc' }],
      });
      entries = all.filter(
        (entry) =>
          seriesCatalogId(entry.name, entry.groupTitle) === titleId ||
          catalogLocalId(entry.id) === titleId,
      );
    } else {
      // Id sintético (hash do entry.id). Resolve em um único passe.
      const all = await this.prisma.iptvEntry.findMany({
        where: {
          available: true,
          hidden: false,
          contentType,
          source: { enabled: true, kind: 'managed' },
          ...feedFilter,
        },
        include: {
          source: { select: { id: true, name: true } },
          feed: { select: { id: true, name: true } },
        },
      });
      const hit = all.find((entry) => catalogLocalId(entry.id) === titleId);
      entries = hit ? [hit] : [];
    }

    return entries.map((entry) => {
      const marks = resolveEntryMarks(entry);
      const feedName = entry.feed?.name;
      const libraryName = feedName
        ? `${entry.source.name} · ${feedName}`
        : entry.source.name;
      const qualityLabel = qualityLabelFromText(
        entry.name,
        entry.groupTitle,
        libraryName,
      );
      return {
        itemId: iptvPlayItemId(entry.id),
        libraryId: entry.sourceId,
        libraryName,
        fileName: entry.name,
        season: marks.season,
        episode: marks.episode,
        title: episodeDisplayTitle(entry, marks),
        origin: 'iptv' as const,
        label: sourceDisplayLabel({
          origin: 'iptv',
          libraryName,
          qualityLabel,
        }),
        qualityLabel,
      };
    });
  }

  async findPlayableItem(itemId: string): Promise<{
    item: LibraryFileRecord;
    kind: CatalogMediaType;
    logoUrl: string | null;
    sourceName: string;
  } | null> {
    const entryId = parseIptvPlayItemId(itemId);
    if (!entryId) {
      return null;
    }
    const entry = await this.prisma.iptvEntry.findFirst({
      where: {
        id: entryId,
        available: true,
        hidden: false,
        contentType: { in: ['movie', 'series'] },
        source: { enabled: true, kind: 'managed' },
      },
      include: { source: { select: { name: true } } },
    });
    if (!entry) {
      return null;
    }
    const kind: CatalogMediaType = entry.contentType === 'series' ? 'series' : 'movie';
    const marks = resolveEntryMarks(entry);
    const playId = iptvPlayItemId(entry.id);
    return {
      kind,
      logoUrl: entry.logoUrl,
      sourceName: entry.source.name,
      item: {
        id: playId,
        relativePath: entry.streamUrl,
        absolutePath: entry.streamUrl,
        fileName: entry.name,
        title:
          kind === 'series'
            ? seriesDisplayTitle(entry.name, entry.groupTitle)
            : entry.name,
        year: entry.year,
        season: marks.season,
        episode: marks.episode,
        tmdbId: entry.tmdbId,
        overview: '',
        posterPath: null,
        backdropPath: null,
        identified: entry.tmdbId != null && entry.tmdbId > 0,
        addedAt: entry.createdAt.toISOString(),
      },
    };
  }

  async matchedTmdbIds(kind: CatalogMediaType): Promise<number[]> {
    const rows = await this.prisma.iptvEntry.findMany({
      where: {
        available: true,
        contentType: kind,
        tmdbId: { not: null },
        source: { enabled: true },
      },
      select: { tmdbId: true },
      distinct: ['tmdbId'],
    });
    return rows
      .map((row) => row.tmdbId)
      .filter((id): id is number => typeof id === 'number' && id > 0);
  }

  async liveChannels(options: { q?: string; group?: string; limit?: number } = {}) {
    const limit = Math.min(Math.max(options.limit ?? 500, 1), 2000);
    const where = {
      available: true,
      hidden: false,
      contentType: 'live' as const,
      source: { enabled: true, kind: 'managed' },
      ...(options.group?.trim()
        ? { groupTitle: { equals: options.group.trim(), mode: 'insensitive' as const } }
        : {}),
      ...(options.q?.trim()
        ? {
            OR: [
              { name: { contains: options.q.trim(), mode: 'insensitive' as const } },
              { groupTitle: { contains: options.q.trim(), mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [items, groups] = await Promise.all([
      this.prisma.iptvEntry.findMany({
        where,
        orderBy: [{ groupTitle: 'asc' }, { name: 'asc' }],
        take: limit,
        include: { source: { select: { id: true, name: true } } },
      }),
      this.prisma.iptvEntry.findMany({
        where: { available: true, contentType: 'live', source: { enabled: true } },
        distinct: ['groupTitle'],
        select: { groupTitle: true },
        orderBy: { groupTitle: 'asc' },
      }),
    ]);
    return {
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        groupTitle: item.groupTitle,
        logoUrl: item.logoUrl,
        tvgId: item.tvgId,
        sourceId: item.sourceId,
        sourceName: item.source.name,
        playItemId: iptvPlayItemId(item.id),
      })),
      groups: groups
        .map((item) => item.groupTitle)
        .filter((value): value is string => Boolean(value?.trim())),
    };
  }

  catalogItemFromEntry(entry: IptvEntry): CatalogItem {
    const type: CatalogMediaType = entry.contentType === 'series' ? 'series' : 'movie';
    const marks = resolveEntryMarks(entry);
    const displayTitle =
      type === 'series' ? seriesDisplayTitle(entry.name, entry.groupTitle) : entry.name;
    const identified = entry.tmdbId != null && entry.tmdbId > 0;
    const syntheticId =
      type === 'series'
        ? seriesCatalogId(entry.name, entry.groupTitle)
        : catalogLocalId(entry.id);
    const posterPath = tmdbPosterPathFromUrl(entry.logoUrl);
    return {
      tmdbId: identified ? entry.tmdbId! : syntheticId,
      type,
      title: displayTitle,
      overview: '',
      releaseDate: entry.year ? `${entry.year}-01-01` : null,
      year: entry.year ? String(entry.year) : null,
      rating: null,
      voteCount: null,
      popularity: null,
      posterPath,
      backdropPath: null,
      posterUrl: entry.logoUrl,
      backdropUrl: null,
      landscapeUrl: null,
      logoUrl: entry.logoUrl,
      originalLanguage: null,
      genreIds: [],
      // Sem gêneros ainda — enrich preenche a partir do TMDB quando houver id.
      genreIdsKnown: false,
      availableLocally: false,
      // Identidade sintética (id < 0) ainda não vinculada ao TMDB.
      localOnly: !identified,
      origin: 'iptv',
      iptvEntryId: entry.id,
      playItemId: iptvPlayItemId(entry.id),
      libraryItemId: null,
      season: type === 'series' ? null : marks.season,
      kind: type,
      addedAt: entry.createdAt.toISOString(),
      versions: [
        {
          itemId: iptvPlayItemId(entry.id),
          label: sourceDisplayLabel({
            origin: 'iptv',
            libraryName: 'externa',
            qualityLabel: qualityLabelFromText(entry.name, entry.groupTitle),
          }),
        },
      ],
    };
  }

  async mergeVodIntoCatalog(kind: CatalogMediaType, localItems: CatalogItem[]): Promise<CatalogItem[]> {
    const entries = await this.vodEntries(kind);
    if (entries.length === 0) {
      return localItems.map((item) => ({ ...item, origin: item.origin ?? 'local' }));
    }

    const byTmdb = new Map<number, CatalogItem>();
    const bySeriesKey = new Map<string, CatalogItem>();
    const result: CatalogItem[] = [];

    for (const item of localItems) {
      const next = { ...item, origin: item.origin ?? ('local' as const) };
      result.push(next);
      if (item.tmdbId) {
        byTmdb.set(item.tmdbId, next);
      }
    }

    if (kind === 'series') {
      const bestOrder = new Map<string, { season: number; episode: number }>();
      for (const entry of entries) {
        const playId = iptvPlayItemId(entry.id);
        const marks = resolveEntryMarks(entry);
        const groupKey = seriesGroupKey(entry.name, entry.groupTitle);
        const tmdbId = entry.tmdbId && entry.tmdbId > 0 ? entry.tmdbId : null;
        const orderKey = tmdbId ? `tmdb:${tmdbId}` : `key:${groupKey}`;
        const candidateOrder = {
          season: marks.season ?? Number.MAX_SAFE_INTEGER,
          episode: marks.episode ?? Number.MAX_SAFE_INTEGER,
        };

        if (tmdbId && byTmdb.has(tmdbId)) {
          const local = byTmdb.get(tmdbId)!;
          attachVersion(local, playId, entry.id, entry);
          // Card local: não troca playItemId para IPTV.
          if (local.origin !== 'local' && !local.libraryItemId) {
            maybePreferPlayItem(local, playId, orderKey, candidateOrder, bestOrder);
          }
          continue;
        }

        const existing = bySeriesKey.get(groupKey);
        if (existing) {
          attachVersion(existing, playId, entry.id, entry);
          if (preferLogo(entry.logoUrl, existing.logoUrl)) {
            existing.logoUrl = entry.logoUrl;
            existing.posterUrl = entry.logoUrl;
            existing.posterPath = tmdbPosterPathFromUrl(entry.logoUrl);
          }
          maybePreferPlayItem(existing, playId, orderKey, candidateOrder, bestOrder);
          // Episódio identificado promove o card sintético para o TMDB real —
          // sem isso a lista fica com id negativo e a ficha/enrich não entram.
          if (tmdbId) {
            const promoted = promoteCatalogIdentity(existing, tmdbId);
            if (promoted.conflict) {
              // IDs divergentes no mesmo grupo: não mistura capas/nomes.
              existing.localOnly = true;
            } else {
              byTmdb.set(tmdbId, existing);
            }
          }
          continue;
        }

        const card = this.catalogItemFromEntry(entry);
        result.push(card);
        bySeriesKey.set(groupKey, card);
        bestOrder.set(orderKey, candidateOrder);
        if (tmdbId) {
          byTmdb.set(tmdbId, card);
        }
      }
      return result;
    }

    for (const entry of entries) {
      const iptvItem = this.catalogItemFromEntry(entry);
      if (entry.tmdbId && byTmdb.has(entry.tmdbId)) {
        attachVersion(
          byTmdb.get(entry.tmdbId)!,
          iptvPlayItemId(entry.id),
          entry.id,
          entry,
        );
        continue;
      }
      result.push(iptvItem);
      if (entry.tmdbId) {
        byTmdb.set(entry.tmdbId, iptvItem);
      }
    }

    return result;
  }
}

function resolveEntryMarks(entry: Pick<IptvEntry, 'name' | 'groupTitle' | 'season' | 'episode'>) {
  if (entry.season != null || entry.episode != null) {
    return { season: entry.season, episode: entry.episode };
  }
  return parseSeriesMarks(entry.name, entry.groupTitle);
}

function episodeDisplayTitle(
  entry: Pick<IptvEntry, 'name' | 'groupTitle'>,
  marks: { season: number | null; episode: number | null },
) {
  if (marks.episode != null && marks.episode > 0) {
    return `Episódio ${marks.episode}`;
  }
  const series = seriesDisplayTitle(entry.name, entry.groupTitle);
  const trimmed = entry.name.replace(series, '').trim().replace(/^[-–—:|]+/, '').trim();
  return trimmed || entry.name;
}

function attachVersion(
  item: CatalogItem,
  playId: string,
  entryId: string,
  entry?: Pick<IptvEntry, 'name' | 'groupTitle'> & { source?: { name?: string } },
) {
  const versions = item.versions ?? [];
  if (!versions.some((version) => version.itemId === playId)) {
    const qualityLabel = qualityLabelFromText(
      entry?.name,
      entry?.groupTitle,
      entry?.source?.name,
    );
    const label = sourceDisplayLabel({
      origin: 'iptv',
      libraryName: entry?.source?.name || 'externa',
      qualityLabel,
    });
    item.versions = [...versions, { itemId: playId, label }];
  }
  item.iptvEntryId = item.iptvEntryId ?? entryId;
  // Card nascido na biblioteca local continua "local" mesmo com IPTV anexado.
  if (item.origin !== 'local' && !item.libraryItemId) {
    item.origin = 'iptv';
  }
}

function preferLogo(next: string | null | undefined, current: string | null | undefined) {
  if (!next?.trim()) {
    return false;
  }
  if (!current?.trim()) {
    return true;
  }
  return next.includes('image.tmdb.org') && !current.includes('image.tmdb.org');
}

/** Promove card com id sintético (<0) para o TMDB confirmado de um episódio do grupo. */
export function promoteCatalogIdentity(item: CatalogItem, tmdbId: number): {
  item: CatalogItem;
  conflict: boolean;
} {
  if (!(tmdbId > 0)) {
    return { item, conflict: false };
  }
  if (item.tmdbId > 0 && item.tmdbId !== tmdbId) {
    // Já vinculado a outra obra — não sobrescreve silenciosamente.
    return { item, conflict: true };
  }
  item.tmdbId = tmdbId;
  item.localOnly = false;
  return { item, conflict: false };
}

function maybePreferPlayItem(
  item: CatalogItem,
  playId: string,
  orderKey: string,
  candidate: { season: number; episode: number },
  bestOrder: Map<string, { season: number; episode: number }>,
) {
  const current = bestOrder.get(orderKey);
  if (
    !current ||
    candidate.season < current.season ||
    (candidate.season === current.season && candidate.episode < current.episode)
  ) {
    bestOrder.set(orderKey, candidate);
    item.playItemId = playId;
  }
}

