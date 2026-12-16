import { sessionToken } from "@/lib/auth-session";
import { resolveDownloadBase } from "@/lib/api-origin";
import {
  normalizeCardAppearance,
  type CardAppearanceSettings,
} from "@/lib/card-appearance";
import { apiBase, apiFetch } from "@/lib/http";

export type CatalogMediaType = "movie" | "series";

export type CatalogGenre = {
  id: number;
  name: string;
};

export type CatalogItem = {
  tmdbId: number;
  type: CatalogMediaType;
  title: string;
  overview: string;
  releaseDate: string | null;
  year: string | null;
  rating: number | null;
  voteCount?: number | null;
  popularity?: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  landscapeUrl: string | null;
  logoUrl?: string | null;
  originalLanguage: string | null;
  genreIds: number[];
  availableLocally?: boolean;
  localOnly?: boolean;
  playItemId?: string | null;
  resumeSeconds?: number | null;
  progress?: number | null;
  libraryItemId?: string | null;
  addedAt?: string | null;
  versions?: Array<{ itemId: string; label: string }>;
  origin?: "local" | "iptv" | "addon";
  iptvEntryId?: string | null;
  genres?: CatalogGenre[];
  runtimeMinutes?: number | null;
  seasonCount?: number | null;
  episodeCount?: number | null;
  qualityLabel?: string | null;
  certification?: string | null;
  watchProviderIds?: number[];
  watchProviders?: Array<{ id: number; name: string; logoUrl: string | null }>;
};

export type CatalogList = {
  page: number;
  totalPages: number;
  totalResults: number;
  items: CatalogItem[];
};

export type TitlePlayableSource = {
  itemId: string;
  libraryId: string;
  libraryName: string;
  fileName: string;
  season: number | null;
  episode: number | null;
  title: string;
  origin?: "local" | "iptv" | "addon";
  label?: string;
  qualityLabel?: string | null;
  streamKind?: string | null;
};

/**
 * Ordem para trecho na ficha: local → addon progressive → HLS.
 * Diferente de Assistir (que prefere melhor qualidade).
 */
export function clipSourceIds(
  sources: Array<{
    itemId: string;
    origin?: string | null;
    streamKind?: string | null;
  }>,
  limit = 4,
) {
  const withOrigin = sources.map((source) => ({
    ...source,
    origin:
      source.origin ??
      (source.itemId.startsWith("addon:")
        ? "addon"
        : source.itemId.startsWith("iptv:")
          ? "iptv"
          : "local"),
  }));
  const local = withOrigin.filter((source) => source.origin === "local");
  const progressive = withOrigin.filter(
    (source) =>
      source.origin === "addon" &&
      (source.streamKind === "progressive" || source.streamKind == null),
  );
  const hls = withOrigin.filter(
    (source) => source.origin === "addon" && source.streamKind === "hls",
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

export type EpisodePlaybackSource = {
  itemId: string;
  origin: "local" | "iptv" | "addon";
  label: string;
  libraryName: string;
  qualityLabel: string | null;
};

export type TitleSeason = {
  season: number;
  episodes: Array<{
    itemId: string;
    episode: number | null;
    fileName: string;
    title: string;
  }>;
};

export type TitleSeasonSummary = {
  season: number;
  name: string;
  episodeCount: number;
  airDate?: string | null;
};

export type NextSeasonInfo = {
  season: number;
  name: string;
  airDate: string | null;
  confirmed: boolean;
};

export type SeasonEpisode = {
  episode: number;
  title: string;
  overview: string;
  runtimeMinutes: number | null;
  stillUrl: string | null;
  itemId: string | null;
  sources?: EpisodePlaybackSource[];
  progress?: number | null;
  resumeSeconds?: number | null;
};

export type TitleCastMember = {
  id: number;
  name: string;
  character: string | null;
  photoUrl: string | null;
};

export type TitleDetails = CatalogItem & {
  runtimeMinutes: number | null;
  seasonCount?: number | null;
  certification: string | null;
  genres: CatalogGenre[];
  logoUrl?: string | null;
  youtubeKey?: string | null;
  trailerName?: string | null;
  cast?: TitleCastMember[];
  seasonSummaries?: TitleSeasonSummary[];
  seriesStatus?: string | null;
  nextSeason?: NextSeasonInfo | null;
  playable: boolean;
  preferredItemId?: string | null;
  availabilityLabel?: string | null;
  hasLocalSource?: boolean;
  hasExternalSource?: boolean;
  sources: TitlePlayableSource[];
  seasons: TitleSeason[];
};

export function titleHref(item: {
  type: CatalogMediaType;
  tmdbId: number;
  origin?: "local" | "iptv" | "addon";
  playItemId?: string | null;
}) {
  // O card representa a identidade do conteúdo — nunca a URL/fonte.
  // Filmes e séries (locais, IPTV ou mistos) abrem a página de detalhes;
  // a reprodução começa só em Assistir.
  if (item.type === "series") {
    return `/series/${item.tmdbId}`;
  }
  return `/filmes/${item.tmdbId}`;
}

export function watchHref(itemId: string) {
  return `/assistir/${encodeURIComponent(itemId)}`;
}

export function playbackIptvUrl(streamPath: string) {
  const token = sessionToken();
  const base = streamPath.startsWith("http")
    ? streamPath
    : `${apiBase}${streamPath.startsWith("/") ? "" : "/"}${streamPath}`;
  if (!token) {
    return base;
  }
  const join = base.includes("?") ? "&" : "?";
  return `${base}${join}token=${encodeURIComponent(token)}`;
}

export function previewClipUrl(itemId: string, seconds: number) {
  const token = sessionToken();
  const params = new URLSearchParams();
  params.set("item", itemId);
  params.set("seconds", String(seconds));
  if (token) {
    params.set("token", token);
  }
  return `${apiBase}/playback/preview?${params.toString()}`;
}

export function playbackUrl(itemId: string) {
  const token = sessionToken();
  const params = new URLSearchParams();
  params.set("item", itemId);
  if (token) {
    params.set("token", token);
  }
  return `${apiBase}/playback?${params.toString()}`;
}

export function downloadUrl(itemId: string, episodeTitle?: string) {
  const token = sessionToken();
  const params = new URLSearchParams();
  params.set("item", itemId);
  const title = episodeTitle?.trim();
  if (title) {
    params.set("episodeTitle", title);
  }
  if (token) {
    params.set("token", token);
  }
  const page = typeof window === "undefined" ? null : window.location;
  const base = resolveDownloadBase(apiBase, page);
  return `${base}/playback/download?${params.toString()}`;
}

export function downloadSourcesUrl(itemId: string) {
  const token = sessionToken();
  const params = new URLSearchParams();
  params.set("item", itemId);
  if (token) {
    params.set("token", token);
  }
  return `${apiBase}/playback/download/sources?${params.toString()}`;
}

export type DownloadableSource = {
  itemId: string;
  origin: "local" | "addon";
  label: string;
  libraryName: string;
  qualityLabel: string | null;
  format: string | null;
  languageHint: string | null;
  subtitleCount: number | null;
  sizeBytes: number | null;
  /** Ausente em respostas antigas: assume baixável. */
  downloadable?: boolean;
  unavailableReason?: string | null;
};

export function playbackPlanUrl(
  itemId: string,
  audioIndex?: number,
  startSeconds?: number,
  playback?: { playId: string; seek: number },
) {
  const token = sessionToken();
  const params = new URLSearchParams();
  params.set("item", itemId);
  if (audioIndex != null) {
    params.set("audio", String(audioIndex));
  }
  if (startSeconds != null && startSeconds > 0) {
    params.set("start", String(startSeconds));
  }
  if (playback) {
    params.set("play", playback.playId);
    params.set("seek", String(playback.seek));
  }
  if (token) {
    params.set("token", token);
  }
  return `${apiBase}/playback/plan?${params.toString()}`;
}

export function playbackSourcesUrl(itemId: string) {
  const token = sessionToken();
  const params = new URLSearchParams();
  params.set("item", itemId);
  if (token) {
    params.set("token", token);
  }
  return `${apiBase}/playback/plan/sources?${params.toString()}`;
}

export type SourceAvailabilityStatus =
  | "pending"
  | "checking"
  | "available"
  | "unavailable"
  | "inconclusive";

export type PlaybackSourceOption = {
  itemId: string;
  origin: "local" | "iptv" | "addon";
  label: string;
  libraryName: string;
  qualityLabel: string | null;
  season: number | null;
  episode: number | null;
  availability?: SourceAvailabilityStatus;
};

export function playbackAudioUrl(
  sessionId: string,
  audioIndex: number,
  position: number,
  playback?: { playId: string; seek: number },
) {
  const token = sessionToken();
  const params = new URLSearchParams();
  params.set("session", sessionId);
  params.set("index", String(audioIndex));
  params.set("position", String(Math.max(0, position)));
  if (playback) {
    params.set("play", playback.playId);
    params.set("seek", String(playback.seek));
  }
  if (token) {
    params.set("token", token);
  }
  return `${apiBase}/playback/plan/audio?${params.toString()}`;
}

export function playbackSubtitleUrl(itemId: string, trackId: string) {
  const token = sessionToken();
  const params = new URLSearchParams();
  params.set("item", itemId);
  params.set("track", trackId);
  if (token) {
    params.set("token", token);
  }
  return `${apiBase}/playback/plan/subtitle?${params.toString()}`;
}

export function playbackHlsUrl(sessionId: string, asset = "index.m3u8") {
  const token = sessionToken();
  const params = new URLSearchParams();
  if (token) {
    params.set("token", token);
  }
  const query = params.toString();
  return `${apiBase}/playback/hls/${sessionId}/${asset}${query ? `?${query}` : ""}`;
}

export type PlaybackPlan = {
  mode: "direct" | "hls" | "remote-hls" | "remote-direct";
  strategy: "direct" | "remux" | "transcode-audio" | "transcode" | "remote";
  sessionId: string | null;
  durationSeconds: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  container: string | null;
  ffmpegAvailable: boolean;
  subtitleUrl: string | null;
  audioIndex?: number | null;
  startSeconds?: number;
  preferredSubtitleId?: string | null;
  audioTracks?: Array<{
    index: number;
    language: string | null;
    codec: string;
    channels?: number | null;
  }>;
  subtitles?: Array<{
    id: string;
    language: string | null;
    codec: string;
    title: string | null;
    supported: boolean;
    source: "embedded" | "external";
  }>;
  videoWidth?: number | null;
  videoHeight?: number | null;
  streamUrl?: string;
  live?: boolean;
  iptvEntryId?: string;
  title?: string;
};

export type CatalogHome = {
  featured: CatalogItem | null;
  popularMovies: CatalogItem[];
  popularSeries: CatalogItem[];
  nowPlaying: CatalogItem[];
};

export type CatalogArea = "home" | "movies" | "series" | "animes";

export type CardLayout =
  | "vertical"
  | "horizontal"
  | "top10-vertical"
  | "top10-horizontal";

export type HeroPlaylist = {
  enabled?: boolean;
  playbackMode?: "clip" | "trailer";
  playSeconds: number;
  clipSeconds?: number;
  gapSeconds: number;
  volume?: number;
  audioEnabled?: boolean;
  items: HeroPlaylistItem[];
};

export type HeroPlaylistItem = {
  tmdbId: number;
  type: CatalogMediaType;
  title: string;
  overview: string;
  youtubeKey: string;
  trailerName: string;
  cachedVideoUrl: string | null;
  backdropUrl: string | null;
  logoUrl: string | null;
  year: string | null;
  genres: string[];
  kindLabel: string;
  seasonCount: number | null;
  episodeCount: number | null;
  runtimeMinutes: number | null;
  certification: string | null;
  playable: boolean;
  playItemId: string | null;
  /** Alternativas de trecho (local/addon) para fallback na Hero. */
  playItemIds?: string[] | null;
};

export type FilterCardConfig = {
  id: string;
  name: string;
  format: "rectangle" | "circle";
  purpose: string;
  areas: CatalogArea[];
  pageIds?: string[];
  imageUrl: string | null;
  action: { kind: "genre"; genreId: number; mediaType?: CatalogMediaType } | null;
  enabled?: boolean;
  watchProviderIds?: number[];
  companyIds?: number[];
  characterIds?: number[];
  group: string;
  position: number;
};

export type ShelfSort =
  | "popularity"
  | "popularity-asc"
  | "rating"
  | "rating-asc"
  | "release"
  | "release-asc"
  | "title"
  | "title-desc"
  | "votes"
  | "votes-asc"
  | "random"
  | "trakt";

export type ShelfSource = "tmdb" | "local" | "both";
export type ShelfImageSource = "tmdb" | "local" | "local-then-tmdb";

export type ShelfExternalSource = {
  provider: "trakt";
  listUrl: string;
  listKind: "user" | "official" | "smart-official" | "smart-user";
  username: string | null;
  listId: string;
  listName: string;
  nameEditedByUser: boolean;
  itemCount: number | null;
  lastSyncedAt: string | null;
  availableCount?: number | null;
};

export type ShelfCriteria = {
  genreIds: number[];
  excludeGenreIds?: number[];
  yearFrom: number | null;
  yearTo: number | null;
  minRating: number | null;
  maxRating: number | null;
  minVotes: number | null;
  maxVotes: number | null;
  originalLanguage: string | null;
  originalLanguages?: string[];
  excludeLanguages?: string[];
  originCountry: string | null;
  certification: string | null;
  certifications?: string[];
  excludeCertifications?: string[];
  personIds: number[];
  excludePersonIds?: number[];
  personDepartment?: string | null;
  watchProviderIds: number[];
  excludeWatchProviderIds?: number[];
  watchRegion: string | null;
  collectionId: number | null;
  companyIds: number[];
  excludeCompanyIds?: number[];
  includeUnrated?: boolean;
  addedFrom?: string | null;
  addedTo?: string | null;
  releaseWindow?: "any" | "released" | "upcoming";
  awardIds?: string[];
  awardMatch?: "any" | "nominated" | "won";
  requirePoster: boolean;
  excludeUnmatched: boolean;
  localLibraryOnly: boolean;
};

export type ShelfOptionalFilters = {
  genres: boolean;
  platforms: boolean;
  year: boolean;
  rating: boolean;
  votes: boolean;
  language: boolean;
  country: boolean;
  certification: boolean;
  people: boolean;
  collection: boolean;
  studios?: boolean;
  libraryDate?: boolean;
  releaseWindow?: boolean;
  awards?: boolean;
};

export type CollectionCardConfig = {
  id: string;
  name: string;
  format: "rectangle" | "circle";
  imageUrl: string | null;
  mediaTypes: CatalogMediaType[];
  genreIds: number[];
  companyIds: number[];
  watchProviderIds: number[];
  matchAll?: boolean;
  /** Página do card em várias prateleiras derivadas (padrão: ligado). */
  autoShelves?: boolean;
  criteria?: ShelfCriteria;
  optionalFilters?: Partial<ShelfOptionalFilters>;
};

export type ShelfConfig = {
  id: string;
  name: string;
  areas: CatalogArea[];
  mediaTypes: CatalogMediaType[];
  cardLayout: CardLayout;
  sort: ShelfSort;
  limit: number;
  matchAll: boolean;
  criteria: ShelfCriteria;
  source: ShelfSource;
  imageSource?: ShelfImageSource;
  libraryId?: string | null;
  ownPage?: boolean;
  hidden?: boolean;
  position: number;
  disabledAreas?: string[];
  areaPositions?: Record<string, number>;
  optionalFilters?: Partial<ShelfOptionalFilters>;
  mode?: "catalog" | "recent" | "continue" | "favorites" | "collection";
  collectionFormat?: "rectangle" | "circle";
  pageIds?: string[];
  cards?: CollectionCardConfig[];
  externalSource?: ShelfExternalSource | null;
};

export function emptyShelfCriteria(
  partial: Partial<ShelfCriteria> = {},
): ShelfCriteria {
  return {
    genreIds: partial.genreIds ?? [],
    excludeGenreIds: partial.excludeGenreIds ?? [],
    yearFrom: partial.yearFrom ?? null,
    yearTo: partial.yearTo ?? null,
    minRating: partial.minRating ?? null,
    maxRating: partial.maxRating ?? null,
    minVotes: partial.minVotes ?? null,
    maxVotes: partial.maxVotes ?? null,
    originalLanguage: partial.originalLanguage ?? null,
    originalLanguages: partial.originalLanguages ?? [],
    excludeLanguages: partial.excludeLanguages ?? [],
    originCountry: partial.originCountry ?? null,
    certification: partial.certification ?? null,
    certifications: partial.certifications?.length
      ? partial.certifications
      : partial.certification
        ? [partial.certification]
        : [],
    excludeCertifications: partial.excludeCertifications ?? [],
    personIds: partial.personIds ?? [],
    excludePersonIds: partial.excludePersonIds ?? [],
    personDepartment: partial.personDepartment ?? null,
    watchProviderIds: partial.watchProviderIds ?? [],
    excludeWatchProviderIds: partial.excludeWatchProviderIds ?? [],
    watchRegion: partial.watchRegion ?? "BR",
    collectionId: partial.collectionId ?? null,
    companyIds: partial.companyIds ?? [],
    excludeCompanyIds: partial.excludeCompanyIds ?? [],
    includeUnrated: Boolean(partial.includeUnrated),
    addedFrom: partial.addedFrom ?? null,
    addedTo: partial.addedTo ?? null,
    releaseWindow:
      partial.releaseWindow === "released" || partial.releaseWindow === "upcoming"
        ? partial.releaseWindow
        : "any",
    awardIds: partial.awardIds ?? [],
    awardMatch:
      partial.awardMatch === "nominated" || partial.awardMatch === "won"
        ? partial.awardMatch
        : "any",
    requirePoster: Boolean(partial.requirePoster),
    excludeUnmatched: Boolean(partial.excludeUnmatched),
    localLibraryOnly: Boolean(partial.localLibraryOnly),
  };
}

export function resolveOptionalFilters(
  shelf: Pick<ShelfConfig, "criteria" | "optionalFilters">,
): ShelfOptionalFilters {
  const criteria = emptyShelfCriteria(shelf.criteria);
  const saved = shelf.optionalFilters ?? {};
  return {
    genres: saved.genres ?? (criteria.genreIds.length > 0 || (criteria.excludeGenreIds?.length ?? 0) > 0),
    platforms:
      saved.platforms ??
      (criteria.watchProviderIds.length > 0 ||
        (criteria.excludeWatchProviderIds?.length ?? 0) > 0),
    year: saved.year ?? (criteria.yearFrom != null || criteria.yearTo != null),
    rating: saved.rating ?? (criteria.minRating != null || criteria.maxRating != null),
    votes:
      saved.votes ??
      (criteria.minVotes != null || criteria.maxVotes != null),
    language:
      saved.language ??
      (Boolean(criteria.originalLanguage) ||
        (criteria.originalLanguages?.length ?? 0) > 0 ||
        (criteria.excludeLanguages?.length ?? 0) > 0),
    country: saved.country ?? Boolean(criteria.originCountry),
    certification:
      saved.certification ??
      (Boolean(criteria.certification) ||
        (criteria.certifications?.length ?? 0) > 0 ||
        (criteria.excludeCertifications?.length ?? 0) > 0),
    people: saved.people ?? (criteria.personIds.length > 0 || (criteria.excludePersonIds?.length ?? 0) > 0),
    collection: saved.collection ?? criteria.collectionId != null,
    studios: saved.studios ?? (criteria.companyIds.length > 0 || (criteria.excludeCompanyIds?.length ?? 0) > 0),
    libraryDate: saved.libraryDate ?? Boolean(criteria.addedFrom || criteria.addedTo),
    // Mantido no tipo por compatibilidade com prateleiras antigas; sempre desligado.
    releaseWindow: false,
    awards: saved.awards ?? (criteria.awardIds?.length ?? 0) > 0,
  };
}

export function appliedShelfCriteria(shelf: ShelfConfig): ShelfCriteria {
  const flags = resolveOptionalFilters(shelf);
  const criteria = emptyShelfCriteria(shelf.criteria);
  return {
    ...criteria,
    genreIds: flags.genres ? criteria.genreIds : [],
    excludeGenreIds: flags.genres ? criteria.excludeGenreIds ?? [] : [],
    watchProviderIds: flags.platforms ? criteria.watchProviderIds : [],
    excludeWatchProviderIds: flags.platforms ? criteria.excludeWatchProviderIds ?? [] : [],
    yearFrom: flags.year ? criteria.yearFrom : null,
    yearTo: flags.year ? criteria.yearTo : null,
    minRating: flags.rating ? criteria.minRating : null,
    maxRating: flags.rating ? criteria.maxRating : null,
    includeUnrated: flags.rating ? Boolean(criteria.includeUnrated) : false,
    minVotes: flags.votes ? criteria.minVotes : null,
    maxVotes: flags.votes ? criteria.maxVotes : null,
    originalLanguage: flags.language ? criteria.originalLanguage : null,
    originalLanguages: flags.language ? criteria.originalLanguages ?? [] : [],
    excludeLanguages: flags.language ? criteria.excludeLanguages ?? [] : [],
    originCountry: flags.country ? criteria.originCountry : null,
    certification: flags.certification ? criteria.certification : null,
    certifications: flags.certification
      ? (criteria.certifications?.length
          ? criteria.certifications
          : criteria.certification
            ? [criteria.certification]
            : [])
      : [],
    excludeCertifications: flags.certification ? criteria.excludeCertifications ?? [] : [],
    personIds: flags.people ? criteria.personIds : [],
    excludePersonIds: flags.people ? criteria.excludePersonIds ?? [] : [],
    personDepartment: flags.people ? criteria.personDepartment ?? null : null,
    collectionId: flags.collection ? criteria.collectionId : null,
    companyIds: flags.studios ? criteria.companyIds : [],
    excludeCompanyIds: flags.studios ? criteria.excludeCompanyIds ?? [] : [],
    addedFrom: flags.libraryDate ? criteria.addedFrom ?? null : null,
    addedTo: flags.libraryDate ? criteria.addedTo ?? null : null,
    releaseWindow: "any",
    awardIds: flags.awards ? criteria.awardIds ?? [] : [],
    awardMatch: flags.awards ? criteria.awardMatch ?? "any" : "any",
  };
}

export type ResolvedShelf = ShelfConfig & {
  items: CatalogItem[];
  matchCount?: number;
  refreshable?: boolean;
};

export type BrowsePage = {
  area: CatalogArea;
  filters: FilterCardConfig[];
  activeFilterId: string | null;
  filterNotice?: string | null;
  shelves: ResolvedShelf[];
};

export type AppSettings = {
  hero: {
    playSeconds: number;
    clipSeconds?: number;
    gapSeconds: number;
    volume?: number;
    audioEnabled?: boolean;
    titlePresentation?: "image" | "excerpt";
    mediaTypes: CatalogMediaType[];
    sectionIds: string[];
    genreKeys: Array<"comedy" | "action" | "anime">;
    playbackMode?: "clip" | "trailer";
  };
  features?: {
    watchParty: boolean;
  };
  images: {
    source: "tmdb";
    downloadArtwork?: boolean;
    saveArtworkToFolder?: boolean;
  };
  profile?: { avatarUpdatedAt: string | null };
  filters: FilterCardConfig[];
  shelves: ShelfConfig[];
  cardAppearance?: CardAppearanceSettings;
  pictorium?: {
    enabled: boolean;
    templateUrl: string;
  };
  options?: {
    heroGenres: Array<{ key: string; label: string }>;
    cardLayouts: CardLayout[];
    imageSources: string[];
  };
};

export class CatalogRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export type CatalogFetchOptions = {
  priority?: RequestInit["priority"];
};

export async function fetchCatalog<T>(
  path: string,
  signal?: AbortSignal,
  options?: CatalogFetchOptions,
): Promise<T> {
  const response = await apiFetch(path, {
    signal,
    ...(options?.priority ? { priority: options.priority } : {}),
  });
  const payload = (await response.json().catch(() => null)) as
    | { message?: string }
    | T
    | null;

  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "message" in payload
        ? String(payload.message)
        : "Não foi possível carregar o catálogo.";
    throw new CatalogRequestError(message, response.status);
  }

  return payload as T;
}

export function clampHeroVolume(value: number | undefined) {
  const volume = Number.isFinite(value) ? Math.round(value as number) : 35;
  return Math.min(100, Math.max(0, volume));
}

export function clampClipSeconds(value: number | undefined) {
  const seconds = Number.isFinite(value) ? Math.round(value as number) : 15;
  return Math.min(60, Math.max(5, seconds));
}

export function persistableSettings(settings: AppSettings) {
  return {
    hero: {
      playSeconds: settings.hero.playSeconds,
      clipSeconds: clampClipSeconds(settings.hero.clipSeconds),
      gapSeconds: settings.hero.gapSeconds,
      volume: clampHeroVolume(settings.hero.volume),
      audioEnabled: settings.hero.audioEnabled !== false,
      titlePresentation: settings.hero.titlePresentation === "image" ? "image" : "excerpt",
      mediaTypes: settings.hero.mediaTypes,
      sectionIds: settings.hero.sectionIds?.length ? settings.hero.sectionIds : ["*"],
      genreKeys: settings.hero.genreKeys,
      playbackMode: settings.hero.playbackMode === "clip" ? "clip" : "trailer",
    },
    features: {
      watchParty: settings.features?.watchParty !== false,
    },
    images: {
      source: settings.images.source,
      downloadArtwork: settings.images.downloadArtwork !== false,
      saveArtworkToFolder: settings.images.saveArtworkToFolder !== false,
    },
    filters: settings.filters.map(persistableFilter),
    shelves: settings.shelves.map(persistableShelf),
    ...(settings.cardAppearance
      ? { cardAppearance: normalizeCardAppearance(settings.cardAppearance) }
      : {}),
    ...(settings.pictorium
      ? {
          pictorium: {
            enabled: settings.pictorium.enabled === true,
            templateUrl: settings.pictorium.templateUrl?.trim() || "",
          },
        }
      : {}),
  };
}

function persistableFilter(filter: FilterCardConfig) {
  return {
    id: filter.id,
    name: filter.name,
    format: filter.format,
    purpose: filter.purpose,
    areas: filter.areas,
    pageIds: filter.pageIds ?? filter.areas,
    imageUrl: filter.imageUrl ?? null,
    enabled: filter.enabled !== false,
    watchProviderIds: filter.watchProviderIds ?? [],
    companyIds: filter.companyIds ?? [],
    characterIds: filter.characterIds ?? [],
    action: filter.action
      ? {
          kind: filter.action.kind,
          genreId: filter.action.genreId,
          ...(filter.action.mediaType
            ? { mediaType: filter.action.mediaType }
            : {}),
        }
      : null,
    group: filter.group,
    position: filter.position,
  };
}

function persistableShelf(shelf: ShelfConfig) {
  return {
    id: shelf.id,
    name: shelf.name,
    areas: shelf.areas,
    mediaTypes: shelf.mediaTypes,
    cardLayout: shelf.cardLayout,
    sort: shelf.sort,
    limit: shelf.limit,
    matchAll: shelf.matchAll,
    criteria: emptyShelfCriteria(shelf.criteria),
    source: shelf.source,
    imageSource: shelf.imageSource ?? "local-then-tmdb",
    libraryId: shelf.libraryId ?? null,
    ownPage: Boolean(shelf.ownPage),
    hidden: Boolean(shelf.hidden),
    position: shelf.position,
    disabledAreas: shelf.disabledAreas ?? [],
    areaPositions: shelf.areaPositions ?? {},
    optionalFilters: resolveOptionalFilters(shelf),
    mode:
      shelf.mode === "recent" ||
      shelf.mode === "continue" ||
      shelf.mode === "favorites" ||
      shelf.mode === "collection"
        ? shelf.mode
        : "catalog",
    pageIds: shelf.pageIds ?? [],
    cards: shelf.cards ?? [],
    ...(shelf.mode === "collection" &&
    (shelf.collectionFormat === "circle" || shelf.collectionFormat === "rectangle")
      ? { collectionFormat: shelf.collectionFormat }
      : {}),
    externalSource: shelf.externalSource?.provider === "trakt" ? shelf.externalSource : null,
  };
}

export function persistableShelfPayload(shelf: ShelfConfig) {
  return persistableShelf(shelf);
}

function apiErrorMessage(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object" || !("message" in payload)) {
    return fallback;
  }

  const message = payload.message;
  if (Array.isArray(message)) {
    return message.map(String).join(" ");
  }

  return typeof message === "string" && message.trim()
    ? message
    : fallback;
}

export async function patchSettings(body: AppSettings): Promise<AppSettings> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await apiFetch("/settings", {
      method: "PATCH",
      body: JSON.stringify(persistableSettings(body)),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => null)) as unknown;

    if (!response.ok) {
      throw new CatalogRequestError(
        apiErrorMessage(payload, "Não foi possível salvar as configurações."),
        response.status,
      );
    }

    return payload as AppSettings;
  } catch (error) {
    if (error instanceof CatalogRequestError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new CatalogRequestError(
        "O servidor demorou demais para confirmar o salvamento. Tente de novo.",
        408,
      );
    }
    throw new CatalogRequestError(
      "Não foi possível conectar à API para salvar as configurações.",
      0,
    );
  } finally {
    clearTimeout(timer);
  }
}

export type TraktListResolveResult = {
  externalSource: ShelfExternalSource;
  listName: string;
  itemCount: number;
  itemsPreview: Array<{
    type: CatalogMediaType;
    tmdbId: number;
    title: string | null;
    year: number | null;
  }>;
  lastSyncedAt: string;
};

/** Valida URL Trakt e devolve metadados da lista (cache no backend). */
export async function resolveTraktList(
  url: string,
  options?: { force?: boolean; signal?: AbortSignal },
): Promise<TraktListResolveResult> {
  const response = await apiFetch("/trakt/lists/resolve", {
    method: "POST",
    body: JSON.stringify({ url, force: options?.force === true }),
    signal: options?.signal,
  });
  const payload = (await response.json().catch(() => null)) as
    | (TraktListResolveResult & { message?: string })
    | null;
  if (!response.ok) {
    throw new CatalogRequestError(
      apiErrorMessage(payload, "Não foi possível ler a lista do Trakt."),
      response.status,
    );
  }
  if (!payload?.externalSource) {
    throw new CatalogRequestError("Resposta inválida da API Trakt.", 502);
  }
  return payload;
}

export async function previewShelf(
  area: CatalogArea,
  shelf: ShelfConfig,
  signal?: AbortSignal,
): Promise<CatalogItem[]> {
  const response = await apiFetch("/browse/preview", {
    method: "POST",
    body: JSON.stringify({
      area,
      shelf: persistableShelf({
        ...shelf,
        criteria: appliedShelfCriteria(shelf),
      }),
    }),
    signal,
  });
  const payload = (await response.json().catch(() => null)) as
    | { items?: CatalogItem[]; message?: string }
    | null;
  if (!response.ok) {
    throw new CatalogRequestError(
      apiErrorMessage(payload, "Não foi possível montar a prévia."),
      response.status,
    );
  }
  return payload?.items ?? [];
}
