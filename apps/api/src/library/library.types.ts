import { CatalogMediaType } from '../catalog/catalog.types.js';
import type { AllocationMode, MediaArrivalState } from './media-arrival.js';

export type LibraryKind = CatalogMediaType | 'both';
export type LibraryStatus = 'ready' | 'scanning' | 'error';
export type LibraryDisplayTarget = 'home' | 'movies' | 'series' | 'own' | `section:${string}`;

export function isSectionDisplayTarget(value: string): value is `section:${string}` {
  return /^section:[a-z0-9-]{1,40}$/.test(value);
}

export type LibraryFileRecord = {
  id: string;
  relativePath: string;
  absolutePath: string;
  fileName: string;
  title: string;
  year: number | null;
  season: number | null;
  episode: number | null;
  tmdbId: number | null;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  identified: boolean;
  genreIds?: number[];
  rating?: number | null;
  voteCount?: number | null;
  popularity?: number | null;
  originalLanguage?: string | null;
  releaseDate?: string | null;
  releaseDateExact?: boolean;
  companyIds?: number[];
  watchProviderIds?: number[];
  personIds?: number[];
  collectionId?: number | null;
  collectionKnown?: boolean;
  certification?: string | null;
  certificationKnown?: boolean;
  fileSize?: number | null;
  fileModifiedAt?: string | null;
  /** complete = biblioteca normal; arriving/provisional = download em andamento. */
  arrivalState?: MediaArrivalState;
  allocationMode?: AllocationMode | null;
  contiguousPrefixLength?: number | null;
  /** Menor tamanho observado enquanto arriving — prova de crescimento real. */
  minObservedSize?: number | null;
  /**
   * Caminho relativo real no disco quando difere do canônico (`relativePath`),
   * ex.: `Filme.mkv.part` enquanto `relativePath` é `Filme.mkv`.
   */
  sourceRelativePath?: string | null;
  device?: number | null;
  inode?: number | null;
  metadataRetryAt?: string | null;
  metadataRetries?: number;
  addedAt?: string | null;
  tags?: string[];
  manualTitle?: boolean;
  manualOverview?: boolean;
  manualFields?: string[];
  tagIds?: string[];
  localArtwork?: {
    poster?: string | null;
    backdrop?: string | null;
    logo?: string | null;
    banner?: string | null;
    landscape?: string | null;
    still?: string | null;
    seasonPoster?: string | null;
    extraBackdrops?: string[];
    notes?: string[];
    preferred?: Partial<
      Record<'poster' | 'backdrop' | 'logo' | 'banner' | 'landscape' | 'still' | 'seasonPoster', string>
    >;
  };
};

export type MediaLibraryRecord = {
  id: string;
  accountId?: string | null;
  name: string;
  kind: LibraryKind;
  rootPath: string;
  displayTarget: LibraryDisplayTarget;
  displayTargets: LibraryDisplayTarget[];
  slug: string;
  enabled: boolean;
  status: LibraryStatus;
  errorMessage: string | null;
  foundCount: number;
  matchedCount: number;
  pendingCount: number;
  lastScanAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: LibraryFileRecord[];
};

export type LibraryPublic = Omit<MediaLibraryRecord, 'items'> & {
  itemCount: number;
};

export type LibraryItemPublic = Omit<LibraryFileRecord, 'absolutePath' | 'localArtwork'>;

export type LibraryFolderEntry = {
  name: string;
  path: string;
  source?: 'env' | 'saved' | 'drive';
};

export type LibraryFolderPage = {
  path: string;
  parent: string | null;
  locations: boolean;
  directories: LibraryFolderEntry[];
};

export type LibraryRootsPage = {
  directories: LibraryFolderEntry[];
  notice: string | null;
};
