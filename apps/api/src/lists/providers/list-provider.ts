/**
 * Contrato comum para fontes externas de listas (Trakt, MDBList, AniList…).
 * Cada provider é independente; falhas isoladas não derrubam o catálogo.
 */

export type ListProviderId =
  | 'trakt'
  | 'mdblist'
  | 'anilist'
  | 'myanimelist'
  | 'simkl'
  | 'letterboxd';

export type ListContentKind =
  | 'movie'
  | 'series'
  | 'anime'
  | 'documentary'
  | 'mixed'
  | 'unknown';

export type DiscoverCategory =
  | 'all'
  | 'movies'
  | 'series'
  | 'animes'
  | 'documentaries'
  | 'franchises'
  | 'genres'
  | 'thematic';

export type ListProviderCapabilities = {
  /** Busca/listagem de listas públicas da comunidade. */
  discoverPublic: boolean;
  /** Listas da conta conectada do usuário. */
  userLists: boolean;
  /** Exige OAuth (ou token de usuário) para parte das operações. */
  oauth: boolean;
  /** Sync periódico suportado pelo provider. */
  sync: boolean;
};

export type ListProviderStatus = {
  id: ListProviderId;
  label: string;
  description: string;
  /** Provider pronto para uso nesta instalação (credenciais de app). */
  available: boolean;
  /** Usuário/servidor já autenticado quando aplicável. */
  connected: boolean;
  /** Motivo curto quando indisponível (ex.: falta TRAKT_CLIENT_ID). */
  unavailableReason: string | null;
  comingSoon: boolean;
  capabilities: ListProviderCapabilities;
};

export type DiscoverListCard = {
  provider: ListProviderId;
  externalId: string;
  name: string;
  description: string | null;
  author: string | null;
  itemCount: number | null;
  /** Contagem de filmes quando a fonte separa tipos. */
  movieCount: number | null;
  /** Contagem de séries quando a fonte separa tipos. */
  seriesCount: number | null;
  contentKind: ListContentKind;
  coverUrl: string | null;
  posterUrls: string[];
  updatedAt: string | null;
  popularity: number | null;
  listUrl: string | null;
};

export type DiscoverSearchParams = {
  query?: string;
  category?: DiscoverCategory;
  contentKind?: ListContentKind;
  provider?: ListProviderId;
  limit?: number;
};

export type NormalizedTitleRef = {
  mediaType: 'movie' | 'series';
  tmdbId: number | null;
  imdbId: string | null;
  malId: number | null;
  anilistId: number | null;
  title: string | null;
  year: number | null;
  rank: number | null;
  posterUrl: string | null;
};

export type ListDetail = {
  card: DiscoverListCard;
  /** Itens com pôster para o popup da descoberta (até ~200). */
  items: NormalizedTitleRef[];
  /** @deprecated use `items` — mantido para compatibilidade. */
  itemsPreview: NormalizedTitleRef[];
};

/**
 * Implementações concretas vivem em providers/*.provider.ts.
 * Etapa 0: status/capabilities; descoberta real entra nas etapas seguintes.
 */
export type DiscoverBrowseParams = {
  page?: number;
  limit?: number;
  /** popular ≈ curtidas/posição; trending ≈ atualizado. */
  sort?: 'popular' | 'trending';
};

export type DiscoverBrowseResult = {
  items: DiscoverListCard[];
  page: number;
  pageCount: number;
  total: number | null;
};

export interface ListProvider {
  readonly id: ListProviderId;
  readonly label: string;
  status(): Promise<ListProviderStatus> | ListProviderStatus;
  search?(params: DiscoverSearchParams): Promise<DiscoverListCard[]>;
  featured?(kind: 'popular' | 'recent' | 'recommended'): Promise<DiscoverListCard[]>;
  browse?(params: DiscoverBrowseParams): Promise<DiscoverBrowseResult>;
  getDetail?(externalId: string): Promise<ListDetail | null>;
  getItems?(externalId: string): Promise<NormalizedTitleRef[]>;
}
