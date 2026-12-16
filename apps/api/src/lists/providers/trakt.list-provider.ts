import { Injectable, Logger } from '@nestjs/common';
import { TraktClientService } from '../../trakt/trakt-client.service.js';
import type { TraktDiscoverList } from '../../trakt/trakt-client.service.js';
import {
  listDescriptionToPt,
  listTitleToPt,
} from '../list-title-pt.js';
import type {
  DiscoverBrowseParams,
  DiscoverBrowseResult,
  DiscoverListCard,
  DiscoverSearchParams,
  ListDetail,
  ListProvider,
  ListProviderStatus,
  NormalizedTitleRef,
} from './list-provider.js';

/** Descoberta pública Trakt (Etapa 1). Importação por URL já existia no wizard. */
@Injectable()
export class TraktListProvider implements ListProvider {
  readonly id = 'trakt' as const;
  readonly label = 'Trakt';
  private readonly logger = new Logger(TraktListProvider.name);
  private readonly previewCache = new Map<
    number,
    {
      at: number;
      urls: string[];
      movieCount: number | null;
      seriesCount: number | null;
    }
  >();

  constructor(private readonly client: TraktClientService) {}

  status(): ListProviderStatus {
    const available = this.client.isConfigured();
    return {
      id: this.id,
      label: this.label,
      description:
        'Listas públicas da comunidade Trakt (filmes e séries). Já usada no wizard por URL.',
      available,
      connected: available,
      unavailableReason: available
        ? null
        : 'Defina TRAKT_CLIENT_ID no ambiente da API.',
      comingSoon: false,
      capabilities: {
        discoverPublic: true,
        userLists: false,
        oauth: false,
        sync: true,
      },
    };
  }

  async search(params: DiscoverSearchParams): Promise<DiscoverListCard[]> {
    if (!this.client.isConfigured()) {
      return [];
    }
    const query = params.query?.trim() ?? '';
    if (!query) {
      return [];
    }
    try {
      const rows = await this.client.discoverLists('search', {
        query,
        limit: params.limit ?? 24,
      });
      return this.localizeAndEnrich(rows.map(toCard));
    } catch (error) {
      this.logger.warn(
        `Trakt search falhou: ${error instanceof Error ? error.message : 'erro'}`,
      );
      return [];
    }
  }

  async featured(
    kind: 'popular' | 'recent' | 'recommended',
  ): Promise<DiscoverListCard[]> {
    if (!this.client.isConfigured()) {
      return [];
    }
    try {
      // Trakt: popular e trending. "recent" usa trending (atividade recente).
      // "recommended" reusa popular com página 2 para variar um pouco.
      let rows: TraktDiscoverList[];
      if (kind === 'popular') {
        rows = await this.client.discoverLists('popular', { limit: 8 });
      } else if (kind === 'recent') {
        rows = await this.client.discoverLists('trending', { limit: 8 });
      } else {
        rows = await this.client.discoverLists('popular', {
          page: 2,
          limit: 8,
        });
      }
      return this.localizeAndEnrich(rows.map(toCard));
    } catch (error) {
      this.logger.warn(
        `Trakt featured(${kind}) falhou: ${error instanceof Error ? error.message : 'erro'}`,
      );
      return [];
    }
  }

  async browse(params: DiscoverBrowseParams): Promise<DiscoverBrowseResult> {
    if (!this.client.isConfigured()) {
      return { items: [], page: 1, pageCount: 1, total: 0 };
    }
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(Math.max(params.limit ?? 30, 1), 100);
    const sort = params.sort === 'trending' ? 'trending' : 'popular';
    try {
      const result = await this.client.discoverListsPage(sort, { page, limit });
      const items = await this.localizeAndEnrich(result.items.map(toCard));
      return {
        items,
        page: result.page,
        pageCount: Math.max(1, result.pageCount),
        total: result.itemCount,
      };
    } catch (error) {
      this.logger.warn(
        `Trakt browse falhou: ${error instanceof Error ? error.message : 'erro'}`,
      );
      return { items: [], page, pageCount: 1, total: 0 };
    }
  }

  private async localizeAndEnrich(cards: DiscoverListCard[]) {
    const concurrency = 6;
    const out = [...cards];
    let index = 0;

    const worker = async () => {
      while (index < out.length) {
        const current = index;
        index += 1;
        const card = out[current];
        if (!card) {
          continue;
        }
        const [namePt, descriptionPt, preview] = await Promise.all([
          listTitleToPt(card.name),
          listDescriptionToPt(card.description),
          this.previewEnrichment(Number(card.externalId)),
        ]);
        const posters = preview.urls;
        const movieCount = preview.movieCount;
        const seriesCount = preview.seriesCount;
        const knownSplit =
          movieCount != null &&
          seriesCount != null &&
          (movieCount > 0 || seriesCount > 0);
        const contentKind = knownSplit
          ? movieCount > 0 && seriesCount === 0
            ? 'movie'
            : seriesCount > 0 && movieCount === 0
              ? 'series'
              : 'mixed'
          : card.contentKind;
        out[current] = {
          ...card,
          name: namePt || card.name,
          description: descriptionPt,
          movieCount,
          seriesCount,
          contentKind,
          posterUrls: posters.length > 0 ? posters : card.posterUrls,
          coverUrl: posters[0] ?? card.coverUrl,
        };
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, out.length) }, () => worker()),
    );
    return out;
  }

  async getDetail(externalId: string): Promise<ListDetail | null> {
    if (!this.client.isConfigured()) {
      return null;
    }
    const traktListId = Number(externalId);
    if (!Number.isFinite(traktListId) || traktListId <= 0) {
      return null;
    }
    try {
      const [meta, detailed] = await Promise.all([
        this.client.fetchListMetaById(traktListId),
        this.client.fetchListItemsDetailed(traktListId, { limit: 200 }),
      ]);
      if (!meta) {
        return null;
      }
      const [namePt, descriptionPt] = await Promise.all([
        listTitleToPt(meta.name),
        listDescriptionToPt(meta.description),
      ]);
      const posters = detailed
        .map((item) => item.posterUrl)
        .filter((url): url is string => Boolean(url))
        .filter((url, index, all) => all.indexOf(url) === index)
        .slice(0, 5);
      const movieCount = detailed.filter((item) => item.type === 'movie').length;
      const seriesCount = detailed.filter(
        (item) => item.type === 'series',
      ).length;
      const contentKind =
        movieCount > 0 && seriesCount === 0
          ? 'movie'
          : seriesCount > 0 && movieCount === 0
            ? 'series'
            : 'mixed';
      const card: DiscoverListCard = {
        provider: this.id,
        externalId: String(traktListId),
        name: namePt || meta.name,
        description: descriptionPt,
        author: meta.username,
        itemCount: meta.itemCount ?? movieCount + seriesCount,
        movieCount,
        seriesCount,
        contentKind,
        coverUrl: posters[0] ?? null,
        posterUrls: posters,
        updatedAt: meta.updatedAt,
        popularity: meta.likes,
        listUrl: meta.listUrl,
      };
      const items: NormalizedTitleRef[] = detailed.map((item) => ({
        mediaType: item.type,
        tmdbId: item.tmdbId,
        imdbId: null,
        malId: null,
        anilistId: null,
        title: item.title,
        year: item.year,
        rank: item.rank,
        posterUrl: item.posterUrl,
      }));
      return { card, items, itemsPreview: items.slice(0, 24) };
    } catch (error) {
      this.logger.warn(
        `Trakt getDetail(${externalId}) falhou: ${
          error instanceof Error ? error.message : 'erro'
        }`,
      );
      return null;
    }
  }

  private async previewEnrichment(traktListId: number) {
    const cached = this.previewCache.get(traktListId);
    if (cached && Date.now() - cached.at < 6 * 60 * 60 * 1000) {
      return cached;
    }
    try {
      const preview = await this.client.fetchListPreview(traktListId);
      const entry = {
        at: Date.now(),
        urls: preview.posters,
        movieCount: preview.movieCount,
        seriesCount: preview.seriesCount,
      };
      this.previewCache.set(traktListId, entry);
      return entry;
    } catch (error) {
      this.logger.debug(
        `prévia lista ${traktListId}: ${error instanceof Error ? error.message : 'falha'}`,
      );
      return { at: Date.now(), urls: [], movieCount: null, seriesCount: null };
    }
  }
}

function toCard(row: TraktDiscoverList): DiscoverListCard {
  return {
    provider: 'trakt',
    externalId: String(row.traktId),
    name: row.name,
    description: row.description,
    author: row.username,
    itemCount: row.itemCount,
    movieCount: null,
    seriesCount: null,
    contentKind: 'mixed',
    coverUrl: null,
    posterUrls: [],
    updatedAt: row.updatedAt,
    popularity: row.likes,
    listUrl: row.listUrl,
  };
}
