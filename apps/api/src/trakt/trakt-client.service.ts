import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { TraktListItem, TraktListRef, TraktListSnapshot } from './trakt.types.js';

const TRAKT_API = 'https://api.trakt.tv';
const PAGE_LIMIT = 100;
const MAX_PAGES = 100;
const CONNECT_MS = 20_000;

type TraktListMeta = {
  name?: string;
  privacy?: string;
  item_count?: number;
  ids?: { trakt?: number; slug?: string };
};

type TraktItemRow = {
  rank?: number;
  type?: string;
  movie?: {
    title?: string;
    year?: number;
    ids?: { tmdb?: number; trakt?: number };
  };
  show?: {
    title?: string;
    year?: number;
    ids?: { tmdb?: number; trakt?: number };
  };
};

@Injectable()
export class TraktClientService {
  private readonly logger = new Logger(TraktClientService.name);
  private lastRequestAt = 0;

  constructor(private readonly config: ConfigService) {}

  clientId() {
    return this.config.get<string>('TRAKT_CLIENT_ID')?.trim() || '';
  }

  isConfigured() {
    return Boolean(this.clientId());
  }

  /**
   * Descoberta pública: trending / popular / search de listas.
   * Não baixa os itens — só metadados para cards.
   */
  async discoverLists(
    kind: 'trending' | 'popular' | 'search',
    options?: { query?: string; page?: number; limit?: number },
  ): Promise<TraktDiscoverList[]> {
    const page = await this.discoverListsPage(kind, options);
    return page.items;
  }

  /**
   * Mesma descoberta, com metadados de paginação (x-pagination-*).
   */
  async discoverListsPage(
    kind: 'trending' | 'popular' | 'search',
    options?: { query?: string; page?: number; limit?: number },
  ): Promise<{
    items: TraktDiscoverList[];
    page: number;
    pageCount: number;
    itemCount: number | null;
  }> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException({
        status: 'error',
        code: 'trakt_not_configured',
        message:
          'A integração Trakt não está configurada. Defina TRAKT_CLIENT_ID no ambiente da API.',
      });
    }
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(Math.max(options?.limit ?? 30, 1), 100);
    let path: string;
    if (kind === 'search') {
      const query = options?.query?.trim() ?? '';
      if (!query) {
        return { items: [], page, pageCount: 1, itemCount: 0 };
      }
      path = `/search/list?query=${encodeURIComponent(query)}&page=${page}&limit=${limit}`;
    } else {
      path = `/lists/${kind}?page=${page}&limit=${limit}`;
    }

    const response = await this.request(path);
    if (!response.ok) {
      throw new BadGatewayException({
        status: 'error',
        code: 'trakt_upstream',
        message: `O Trakt respondeu com erro (${response.status}) na descoberta.`,
      });
    }
    const body = (await response.json()) as unknown;
    const items = mapDiscoverRows(body);
    const headerPages = Number(response.headers.get('x-pagination-page-count'));
    const headerItems = Number(response.headers.get('x-pagination-item-count'));
    const pageCount =
      Number.isFinite(headerPages) && headerPages > 0
        ? headerPages
        : items.length > 0
          ? page
          : Math.max(1, page - 1) || 1;
    return {
      items,
      page,
      pageCount,
      itemCount:
        Number.isFinite(headerItems) && headerItems >= 0 ? headerItems : null,
    };
  }

  /**
   * Prévia da lista: até 5 pôsteres + contagem filme/série (amostra até 100).
   */
  async fetchListPreview(traktListId: number): Promise<{
    posters: string[];
    movieCount: number;
    seriesCount: number;
    sampled: number;
  }> {
    const items = await this.fetchListItemsDetailed(traktListId, { limit: 100 });
    const posters: string[] = [];
    let movieCount = 0;
    let seriesCount = 0;
    for (const item of items) {
      if (item.type === 'movie') {
        movieCount += 1;
      } else if (item.type === 'series') {
        seriesCount += 1;
      }
      if (
        item.posterUrl &&
        !posters.includes(item.posterUrl) &&
        posters.length < 5
      ) {
        posters.push(item.posterUrl);
      }
    }
    return {
      posters,
      movieCount,
      seriesCount,
      sampled: items.length,
    };
  }

  /** @deprecated use fetchListPreview */
  async fetchListPreviewPosters(traktListId: number): Promise<string[]> {
    const preview = await this.fetchListPreview(traktListId);
    return preview.posters.slice(0, 4);
  }

  /**
   * Itens da lista com pôster (popup da descoberta).
   * Pagina até `limit` (máx. 200) com extended=images.
   */
  async fetchListItemsDetailed(
    traktListId: number,
    options?: { limit?: number },
  ): Promise<TraktListDetailItem[]> {
    if (!this.isConfigured() || !Number.isFinite(traktListId) || traktListId <= 0) {
      return [];
    }
    const max = Math.min(Math.max(options?.limit ?? 100, 1), 200);
    const pageSize = Math.min(100, max);
    const out: TraktListDetailItem[] = [];
    let page = 1;
    let pageCount = 1;

    while (out.length < max && page <= pageCount && page <= 5) {
      const response = await this.request(
        `/lists/${traktListId}/items?page=${page}&limit=${pageSize}&extended=images`,
      );
      if (!response.ok) {
        break;
      }
      const rows = (await response.json()) as TraktDetailItemRow[];
      if (!Array.isArray(rows) || rows.length === 0) {
        break;
      }
      for (const row of rows) {
        const mapped = mapDetailItemRow(row, out.length + 1);
        if (mapped) {
          out.push(mapped);
        }
        if (out.length >= max) {
          break;
        }
      }
      const headerCount = Number(response.headers.get('x-pagination-page-count'));
      pageCount =
        Number.isFinite(headerCount) && headerCount > 0 ? headerCount : page;
      if (rows.length < pageSize) {
        break;
      }
      page += 1;
    }
    return out;
  }

  async fetchListMetaById(traktListId: number): Promise<{
    name: string;
    description: string | null;
    itemCount: number | null;
    likes: number | null;
    updatedAt: string | null;
    username: string | null;
    listUrl: string;
  } | null> {
    if (!this.isConfigured() || !Number.isFinite(traktListId) || traktListId <= 0) {
      return null;
    }
    const response = await this.request(`/lists/${traktListId}`);
    if (!response.ok) {
      return null;
    }
    const list = (await response.json()) as {
      name?: string;
      description?: string;
      item_count?: number;
      likes?: number;
      updated_at?: string;
      share_link?: string;
      ids?: { trakt?: number; slug?: string };
      user?: { username?: string; ids?: { slug?: string } };
    };
    const username =
      list.user?.username?.trim() || list.user?.ids?.slug?.trim() || null;
    const slug = list.ids?.slug?.trim() || null;
    const share = list.share_link?.trim() || null;
    const listUrl =
      share ||
      (username && slug
        ? `https://trakt.tv/users/${encodeURIComponent(username)}/lists/${encodeURIComponent(slug)}`
        : `https://trakt.tv/lists/${traktListId}`);
    return {
      name: list.name?.trim() || `Lista ${traktListId}`,
      description: list.description?.trim() || null,
      itemCount:
        typeof list.item_count === 'number' && Number.isFinite(list.item_count)
          ? list.item_count
          : null,
      likes:
        typeof list.likes === 'number' && Number.isFinite(list.likes)
          ? list.likes
          : null,
      updatedAt: list.updated_at?.trim() || null,
      username,
      listUrl,
    };
  }

  async fetchListSnapshot(ref: TraktListRef): Promise<TraktListSnapshot> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException({
        status: 'error',
        code: 'trakt_not_configured',
        message:
          'A integração Trakt não está configurada. Defina TRAKT_CLIENT_ID no ambiente da API.',
      });
    }

    const meta = await this.fetchListMeta(ref);
    if (meta.privacy && meta.privacy !== 'public') {
      throw new BadGatewayException({
        status: 'error',
        code: 'trakt_private',
        message:
          'Esta lista é privada ou exige autenticação. O Atomix só importa listas públicas.',
      });
    }

    const items = await this.fetchAllItems(ref);
    return {
      ref,
      listName: meta.name?.trim() || ref.listId,
      privacy: meta.privacy ?? null,
      itemCount: items.length,
      fetchedAt: new Date().toISOString(),
      items,
    };
  }

  private async fetchListMeta(ref: TraktListRef): Promise<TraktListMeta> {
    const path = this.metaPath(ref);
    const response = await this.request(path);
    if (response.status === 404) {
      throw new BadGatewayException({
        status: 'error',
        code: 'trakt_not_found',
        message: 'Lista não encontrada no Trakt.',
      });
    }
    if (response.status === 401 || response.status === 403) {
      throw new BadGatewayException({
        status: 'error',
        code: 'trakt_private',
        message:
          'Esta lista é privada ou exige autenticação. O Atomix só importa listas públicas.',
      });
    }
    if (!response.ok) {
      throw new BadGatewayException({
        status: 'error',
        code: 'trakt_upstream',
        message: `O Trakt respondeu com erro (${response.status}).`,
      });
    }
    const body = (await response.json()) as TraktListMeta;
    return body ?? {};
  }

  private async fetchAllItems(ref: TraktListRef): Promise<TraktListItem[]> {
    const base = this.itemsPath(ref);
    const out: TraktListItem[] = [];
    let page = 1;
    let pageCount = 1;

    while (page <= pageCount && page <= MAX_PAGES) {
      const response = await this.request(
        `${base}?page=${page}&limit=${PAGE_LIMIT}`,
      );
      if (response.status === 404 && page === 1) {
        throw new BadGatewayException({
          status: 'error',
          code: 'trakt_not_found',
          message: 'Itens da lista não encontrados no Trakt.',
        });
      }
      if (response.status === 401 || response.status === 403) {
        throw new BadGatewayException({
          status: 'error',
          code: 'trakt_private',
          message:
            'Esta lista é privada ou exige autenticação. O Atomix só importa listas públicas.',
        });
      }
      if (!response.ok) {
        throw new BadGatewayException({
          status: 'error',
          code: 'trakt_upstream',
          message: `Falha ao ler itens do Trakt (${response.status}).`,
        });
      }

      const rows = (await response.json()) as TraktItemRow[];
      if (!Array.isArray(rows) || rows.length === 0) {
        break;
      }
      for (const row of rows) {
        const mapped = mapItemRow(row, out.length + 1);
        if (mapped) {
          out.push(mapped);
        }
      }

      const headerCount = Number(response.headers.get('x-pagination-page-count'));
      pageCount = Number.isFinite(headerCount) && headerCount > 0 ? headerCount : page;
      if (rows.length < PAGE_LIMIT && !Number.isFinite(headerCount)) {
        break;
      }
      page += 1;
    }

    return out;
  }

  private metaPath(ref: TraktListRef) {
    if (ref.kind === 'user' && ref.username) {
      return `/users/${encodeURIComponent(ref.username)}/lists/${encodeURIComponent(ref.listId)}`;
    }
    if (ref.kind === 'smart-official') {
      return `/smart-lists/${encodeURIComponent(ref.listId)}`;
    }
    if (ref.kind === 'smart-user' && ref.username) {
      return `/users/${encodeURIComponent(ref.username)}/smart-lists/${encodeURIComponent(ref.listId)}`;
    }
    return `/lists/${encodeURIComponent(ref.listId)}`;
  }

  private itemsPath(ref: TraktListRef) {
    return `${this.metaPath(ref)}/items`;
  }

  private async request(path: string) {
    await this.throttle();
    const headers = {
      'Content-Type': 'application/json',
      'User-Agent': 'Atomix/1.0 (+trakt-lists)',
      'trakt-api-version': '2',
      'trakt-api-key': this.clientId(),
    };
    try {
      return await fetch(`${TRAKT_API}${path}`, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(CONNECT_MS),
        redirect: 'follow',
      });
    } catch (error) {
      this.logger.warn(
        `Trakt request failed ${path}: ${error instanceof Error ? error.message : 'erro'}`,
      );
      throw new BadGatewayException({
        status: 'error',
        code: 'trakt_unreachable',
        message: 'Não foi possível contatar a API do Trakt.',
      });
    }
  }

  private async throttle() {
    const elapsed = Date.now() - this.lastRequestAt;
    if (elapsed < 350) {
      await new Promise((resolve) => setTimeout(resolve, 350 - elapsed));
    }
    this.lastRequestAt = Date.now();
  }
}

export type TraktDiscoverList = {
  traktId: number;
  slug: string | null;
  name: string;
  description: string | null;
  itemCount: number | null;
  likes: number | null;
  updatedAt: string | null;
  username: string | null;
  listUrl: string;
  privacy: string | null;
};

export type TraktListDetailItem = {
  type: 'movie' | 'series';
  tmdbId: number | null;
  title: string;
  year: number | null;
  posterUrl: string | null;
  rank: number;
};

type TraktDetailItemRow = {
  rank?: number;
  type?: string;
  movie?: {
    title?: string;
    year?: number;
    ids?: { tmdb?: number };
    images?: { poster?: string[] };
  };
  show?: {
    title?: string;
    year?: number;
    ids?: { tmdb?: number };
    images?: { poster?: string[] };
  };
};

type TraktDiscoverRow = {
  like_count?: number;
  list?: {
    name?: string;
    description?: string;
    privacy?: string;
    share_link?: string;
    item_count?: number;
    likes?: number;
    updated_at?: string;
    ids?: { trakt?: number; slug?: string };
    user?: { username?: string; ids?: { slug?: string } };
  };
  type?: string;
};

function absolutizeTraktImage(value: string | null | undefined) {
  const raw = value?.trim();
  if (!raw) {
    return null;
  }
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  return `https://${raw.replace(/^\/+/, '')}`;
}

function mapDetailItemRow(
  row: TraktDetailItemRow,
  fallbackRank: number,
): TraktListDetailItem | null {
  const type =
    row.type === 'show' || row.show
      ? 'series'
      : row.type === 'movie' || row.movie
        ? 'movie'
        : null;
  if (!type) {
    return null;
  }
  const media = type === 'series' ? row.show : row.movie;
  const title = media?.title?.trim();
  if (!title) {
    return null;
  }
  const tmdbRaw = Number(media?.ids?.tmdb);
  return {
    type,
    tmdbId: Number.isFinite(tmdbRaw) && tmdbRaw > 0 ? tmdbRaw : null,
    title,
    year: Number.isFinite(Number(media?.year)) ? Number(media?.year) : null,
    posterUrl: absolutizeTraktImage(media?.images?.poster?.[0]),
    rank: Number.isFinite(Number(row.rank)) ? Number(row.rank) : fallbackRank,
  };
}

function mapDiscoverRows(body: unknown): TraktDiscoverList[] {
  if (!Array.isArray(body)) {
    return [];
  }
  const out: TraktDiscoverList[] = [];
  for (const raw of body) {
    const row = raw as TraktDiscoverRow;
    // /search/list devolve { type: 'list', list: {...} }; trending/popular usam { list, like_count }
    const list = row.list;
    if (!list) {
      continue;
    }
    const traktId = Number(list.ids?.trakt);
    if (!Number.isFinite(traktId) || traktId <= 0) {
      continue;
    }
    const username =
      list.user?.username?.trim() ||
      list.user?.ids?.slug?.trim() ||
      null;
    const slug = list.ids?.slug?.trim() || null;
    const share = list.share_link?.trim() || null;
    const listUrl =
      share ||
      (username && slug
        ? `https://trakt.tv/users/${encodeURIComponent(username)}/lists/${encodeURIComponent(slug)}`
        : `https://trakt.tv/lists/${traktId}`);
    out.push({
      traktId,
      slug,
      name: list.name?.trim() || `Lista ${traktId}`,
      description: list.description?.trim() || null,
      itemCount:
        typeof list.item_count === 'number' && Number.isFinite(list.item_count)
          ? list.item_count
          : null,
      likes:
        typeof list.likes === 'number' && Number.isFinite(list.likes)
          ? list.likes
          : typeof row.like_count === 'number' && Number.isFinite(row.like_count)
            ? row.like_count
            : null,
      updatedAt: list.updated_at?.trim() || null,
      username,
      listUrl,
      privacy: list.privacy?.trim() || null,
    });
  }
  return out;
}

function mapItemRow(row: TraktItemRow, fallbackRank: number): TraktListItem | null {
  const type = row.type === 'show' || row.show ? 'series' : row.type === 'movie' || row.movie ? 'movie' : null;
  if (!type) {
    return null;
  }
  const media = type === 'series' ? row.show : row.movie;
  const tmdbId = Number(media?.ids?.tmdb);
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
    return null;
  }
  return {
    type,
    tmdbId,
    traktId: Number.isFinite(Number(media?.ids?.trakt)) ? Number(media?.ids?.trakt) : null,
    title: media?.title?.trim() || null,
    year: Number.isFinite(Number(media?.year)) ? Number(media?.year) : null,
    rank: Number.isFinite(Number(row.rank)) ? Number(row.rank) : fallbackRank,
  };
}
