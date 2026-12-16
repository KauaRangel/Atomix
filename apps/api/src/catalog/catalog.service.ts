import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import {
  CatalogGenre,
  CatalogHome,
  CatalogItem,
  CatalogList,
  CatalogMediaType,
  CatalogTitleRecord,
} from './catalog.types.js';
import { pickBrazilianDubbedTrailer } from '../experience/hero-trailer.js';
import { PeopleImageService } from './people-image.service.js';
import {
  describeSeriesProduction,
  mainCharacter,
  principalCredits,
  seasonSummariesFrom,
  todayStamp,
} from './series-production.js';
import { streamingProviders } from './streaming-providers.js';
import { TmdbService } from './tmdb.service.js';
import { TITLE_FRESH_MS, TitleRecordCache } from './title-record-cache.js';

type RemoteImage = {
  file_path?: string;
  width?: number;
  height?: number;
  iso_639_1?: string | null;
  vote_average?: number;
  vote_count?: number;
};

type TmdbListResponse = {
  page?: number;
  total_pages?: number;
  total_results?: number;
  results?: TmdbMedia[];
};

type TmdbMedia = {
  id?: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  job?: string;
  department?: string;
  runtime?: number;
  episode_run_time?: number[];
  number_of_seasons?: number;
  status?: string | null;
  seasons?: Array<{
    season_number?: number;
    name?: string;
    episode_count?: number;
    air_date?: string | null;
  }>;
  poster_path?: string | null;
  backdrop_path?: string | null;
  original_language?: string;
  genre_ids?: number[];
  genres?: { id?: number; name?: string }[];
  release_dates?: {
    results?: Array<{
      iso_3166_1?: string;
      release_dates?: Array<{ certification?: string }>;
    }>;
  };
  content_ratings?: {
    results?: Array<{ iso_3166_1?: string; rating?: string }>;
  };
  images?: {
    logos?: Array<{
      file_path?: string;
      iso_639_1?: string | null;
      width?: number;
      height?: number;
    }>;
  };
  credits?: {
    cast?: Array<{
      id?: number;
      name?: string;
      character?: string;
      profile_path?: string | null;
      order?: number;
    }>;
  };
  production_companies?: Array<{ id?: number; name?: string; logo_path?: string | null }>;
  'watch/providers'?: {
    results?: Record<
      string,
      {
        flatrate?: Array<{ provider_id?: number; provider_name?: string; logo_path?: string | null }>;
        free?: Array<{ provider_id?: number; provider_name?: string; logo_path?: string | null }>;
        ads?: Array<{ provider_id?: number; provider_name?: string; logo_path?: string | null }>;
      }
    >;
  };
  created_by?: Array<{ id?: number; name?: string }>;
  belongs_to_collection?: { id?: number; name?: string; poster_path?: string | null } | null;
  videos?: {
    results?: Array<{
      iso_639_1?: string;
      iso_3166_1?: string;
      name?: string;
      key?: string;
      site?: string;
      type?: string;
      official?: boolean;
      size?: number;
    }>;
  };
};

type TmdbGenreList = {
  genres?: { id?: number; name?: string }[];
};

type TmdbImageConfig = {
  images?: {
    secure_base_url?: string;
    poster_sizes?: string[];
    backdrop_sizes?: string[];
  };
};

@Injectable()
export class CatalogService {
  private readonly logger = new Logger(CatalogService.name);
  private readonly titleRecords = TitleRecordCache.fromEnv();
  private readonly titleLoads = new Map<string, Promise<CatalogTitleRecord | null>>();
  private readonly titleWarm: Array<{ type: CatalogMediaType; id: number }> = [];
  private titleWarming = false;

  constructor(
    private readonly tmdbService: TmdbService,
    @Optional() private readonly peopleImages?: PeopleImageService,
  ) {}

  async getHome(): Promise<CatalogHome> {
    const [movies, series, releases] = await Promise.all([
      this.mapList(this.tmdbService.getMoviePopular(1), 'movie'),
      this.mapList(this.tmdbService.getTvPopular(1), 'series'),
      this.mapList(this.tmdbService.getMovieNowPlaying(1), 'movie'),
    ]);

    const featuredCandidate =
      releases.items.find((item) => item.backdropPath) ??
      movies.items.find((item) => item.backdropPath) ??
      movies.items[0] ??
      null;

    return this.attachImages({
      featured: featuredCandidate,
      popularMovies: movies.items.slice(0, 12),
      popularSeries: series.items.slice(0, 12),
      nowPlaying: releases.items.slice(0, 12),
    });
  }

  async getPopularMovies(page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.getMoviePopular(page), 'movie'),
    );
  }

  async getNowPlayingMovies(page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.getMovieNowPlaying(page), 'movie'),
    );
  }

  async listRemoteImages(
    type: 'movie' | 'series',
    id: number,
    kind: 'poster' | 'backdrop' | 'logo' | 'banner' | 'landscape' | 'still' | 'seasonPoster',
    season?: number | null,
    episode?: number | null,
  ) {
    const images = await this.imageBase();
    const payload = (await this.remoteImagePayload(type, id, kind, season, episode)) as {
      posters?: RemoteImage[];
      backdrops?: RemoteImage[];
      logos?: RemoteImage[];
      stills?: RemoteImage[];
    };
    const source =
      kind === 'poster' || kind === 'seasonPoster'
        ? payload.posters
        : kind === 'logo'
          ? payload.logos
          : kind === 'still'
            ? payload.stills
            : payload.backdrops;
    return (source ?? [])
      .filter((image) => typeof image.file_path === 'string' && image.file_path.startsWith('/'))
      .slice(0, 24)
      .map((image) => ({
        filePath: image.file_path as string,
        width: typeof image.width === 'number' ? image.width : null,
        height: typeof image.height === 'number' ? image.height : null,
        language: image.iso_639_1 ?? null,
        voteAverage:
          typeof image.vote_average === 'number' ? Math.round(image.vote_average * 10) / 10 : null,
        voteCount: typeof image.vote_count === 'number' ? image.vote_count : null,
        thumbUrl: this.buildImageUrl(images.base, 'w342', image.file_path ?? null),
        previewUrl: this.buildImageUrl(images.base, 'w780', image.file_path ?? null),
      }));
  }

  private remoteImagePayload(
    type: 'movie' | 'series',
    id: number,
    kind: string,
    season?: number | null,
    episode?: number | null,
  ) {
    if (kind === 'still' && season != null && episode != null) {
      return this.tmdbService.getTvEpisodeImages(id, season, episode);
    }
    if (kind === 'seasonPoster' && season != null) {
      return this.tmdbService.getTvSeasonImages(id, season);
    }
    return type === 'movie' ? this.tmdbService.getMovieImages(id) : this.tmdbService.getTvImages(id);
  }

  async searchMovies(query: string, page: number, year?: number | null) {
    return this.attachImages(
      await this.mapList(this.tmdbService.searchMovies(query, page, year), 'movie'),
    );
  }

  async listMovieAlternativeTitles(id: number): Promise<string[]> {
    if (!(id > 0)) {
      return [];
    }
    try {
      const payload = (await this.tmdbService.getMovieAlternativeTitles(id)) as {
        titles?: Array<{ title?: string | null }>;
      };
      return [...new Set(
        (payload.titles ?? [])
          .map((row) => row.title?.trim())
          .filter((title): title is string => Boolean(title)),
      )];
    } catch {
      return [];
    }
  }

  async getMovie(id: number) {
    const payload = (await this.tmdbService.getMovie(id)) as TmdbMedia;
    const item = this.mapItem(payload, 'movie');
    return item ? this.attachImages(item) : null;
  }

  async getSimilarMovies(id: number, limit = 18): Promise<CatalogList> {
    const [similar, recommended] = await Promise.all([
      this.mapList(this.tmdbService.getMovieSimilar(id), 'movie'),
      this.mapList(this.tmdbService.getMovieRecommendations(id), 'movie'),
    ]);
    const seen = new Set<number>([id]);
    const merged: CatalogItem[] = [];
    for (const item of [...similar.items, ...recommended.items]) {
      if (seen.has(item.tmdbId)) {
        continue;
      }
      seen.add(item.tmdbId);
      merged.push(item);
    }
    merged.sort((left, right) => {
      const leftImage = left.posterPath || left.backdropPath ? 1 : 0;
      const rightImage = right.posterPath || right.backdropPath ? 1 : 0;
      return rightImage - leftImage;
    });
    const capped = Math.max(1, Math.floor(limit));
    return this.attachImages({
      page: 1,
      totalPages: 1,
      totalResults: merged.length,
      items: merged.slice(0, capped),
    });
  }

  async getSimilarSeries(id: number, limit = 18): Promise<CatalogList> {
    const [similar, recommended] = await Promise.all([
      this.mapList(this.tmdbService.getTvSimilar(id), 'series'),
      this.mapList(this.tmdbService.getTvRecommendations(id), 'series'),
    ]);
    const seen = new Set<number>([id]);
    const merged: CatalogItem[] = [];
    for (const item of [...similar.items, ...recommended.items]) {
      if (seen.has(item.tmdbId) || item.type !== 'series') {
        continue;
      }
      seen.add(item.tmdbId);
      merged.push(item);
    }
    merged.sort((left, right) => {
      const leftImage = left.posterPath || left.backdropPath ? 1 : 0;
      const rightImage = right.posterPath || right.backdropPath ? 1 : 0;
      return rightImage - leftImage;
    });
    const capped = Math.max(1, Math.floor(limit));
    return this.attachImages({
      page: 1,
      totalPages: 1,
      totalResults: merged.length,
      items: merged.slice(0, capped),
    });
  }

  prepareTitles(entries: Array<{ type: CatalogMediaType; id: number }>) {
    const queued = new Set(this.titleWarm.map((entry) => `${entry.type}:${entry.id}`));
    for (const entry of entries) {
      if (entry.id <= 0) {
        continue;
      }
      const key = `${entry.type}:${entry.id}`;
      if (queued.has(key)) {
        continue;
      }
      queued.add(key);
      this.titleWarm.push(entry);
    }
    void this.drainTitleWarm();
  }

  async getTitleRecord(
    type: CatalogMediaType,
    id: number,
    options: { force?: boolean } = {},
  ): Promise<CatalogTitleRecord | null> {
    if (id <= 0) {
      return null;
    }
    if (options.force) {
      await this.titleRecords.invalidate(type, id);
      return this.loadTitle(type, id);
    }
    const cached = await this.titleRecords.read(type, id);
    if (cached && Date.now() - cached.savedAt < TITLE_FRESH_MS) {
      return cached.record;
    }
    if (cached) {
      void this.loadTitle(type, id).catch(() => undefined);
      return cached.record;
    }
    return this.loadTitle(type, id);
  }

  private loadTitle(type: CatalogMediaType, id: number) {
    const key = `${type}:${id}`;
    const current = this.titleLoads.get(key);
    if (current) {
      return current;
    }
    const job = this.fetchTitleRecord(type, id).finally(() => {
      this.titleLoads.delete(key);
    });
    this.titleLoads.set(key, job);
    return job;
  }

  private async drainTitleWarm() {
    if (this.titleWarming) {
      return;
    }
    this.titleWarming = true;
    try {
      while (this.titleWarm.length > 0) {
        const next = this.titleWarm.shift();
        if (!next) {
          break;
        }
        const cached = await this.titleRecords.read(next.type, next.id);
        if (cached && Date.now() - cached.savedAt < TITLE_FRESH_MS) {
          continue;
        }
        try {
          await this.loadTitle(next.type, next.id);
        } catch (error) {
          this.logger.warn(
            `Detalhes de ${next.type} ${next.id} não preparados: ${error instanceof Error ? error.message : 'falha'}`,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    } finally {
      this.titleWarming = false;
      if (this.titleWarm.length > 0) {
        void this.drainTitleWarm();
      }
    }
  }

  private async fetchTitleRecord(
    type: CatalogMediaType,
    id: number,
  ): Promise<CatalogTitleRecord | null> {
    const payload = (await (type === 'movie'
      ? this.tmdbService.getMovie(id)
      : this.tmdbService.getTv(id))) as TmdbMedia;
    const item = this.mapItem(payload, type);
    if (!item) {
      return null;
    }
    const decorated = await this.attachImages(item);
    const runtime =
      type === 'movie'
        ? payload.runtime
        : payload.episode_run_time?.[0];
    const images = await this.imageBase();
    const logoPath = pickLogoPath(payload);
    const trailer = pickBrazilianDubbedTrailer(payload.videos?.results ?? []);
    const cast =
      type === 'series'
        ? await this.seriesCast(id, payload)
        : this.creditMembers(payload.credits?.cast ?? []);
    const seasonSummaries = type === 'series' ? seasonSummariesFrom(payload.seasons) : [];
    const production =
      type === 'series'
        ? describeSeriesProduction({
            status: typeof payload.status === 'string' ? payload.status : null,
            seasons: seasonSummaries,
            today: todayStamp(),
          })
        : null;
    const watchProviders = streamingProviders(payload['watch/providers']?.results).map((provider) => ({
      id: provider.id,
      name: provider.name,
      logoUrl: provider.logoPath
        ? this.buildImageUrl(images.base, 'w92', provider.logoPath)
        : null,
    }));
    const record = {
      ...decorated,
      runtimeMinutes: typeof runtime === 'number' && runtime > 0 ? runtime : null,
      certification: extractCertification(payload, type),
      genres: (payload.genres ?? [])
        .filter((genre) => typeof genre.id === 'number' && genre.name)
        .map((genre) => ({ id: genre.id as number, name: genre.name as string })),
      logoUrl: this.buildImageUrl(images.base, 'original', logoPath),
      seasonCount:
        type === 'series' &&
        typeof payload.number_of_seasons === 'number' &&
        payload.number_of_seasons > 0
          ? payload.number_of_seasons
          : null,
      youtubeKey: trailer?.key ?? null,
      trailerName: trailer?.name ?? null,
      cast,
      creators:
        type === 'series'
          ? (payload.created_by ?? [])
              .filter(
                (person) =>
                  typeof person.id === 'number' &&
                  person.id > 0 &&
                  Boolean(person.name?.trim()),
              )
              .map((person) => ({
                id: person.id as number,
                name: person.name!.trim(),
              }))
          : [],
      seasonSummaries,
      seriesStatus: production?.label ?? null,
      nextSeason: production?.nextSeason ?? null,
      companyIds: (payload.production_companies ?? [])
        .map((company) => company.id)
        .filter((id): id is number => typeof id === 'number' && id > 0),
      companies: (payload.production_companies ?? [])
        .filter((company) => typeof company.id === 'number' && company.id > 0 && company.name?.trim())
        .map((company) => ({
          id: company.id as number,
          name: company.name!.trim(),
          logoUrl: company.logo_path
            ? this.buildImageUrl(images.base, 'w92', company.logo_path)
            : null,
        })),
      watchProviders,
      watchProviderIds: watchProviders.map((provider) => provider.id),
      personIds: cast.map((person) => person.id),
      collectionId:
        typeof payload.belongs_to_collection?.id === 'number'
          ? payload.belongs_to_collection.id
          : null,
      collectionName: payload.belongs_to_collection?.name?.trim() || null,
      collectionPosterUrl: this.buildImageUrl(
        images.base,
        'w185',
        payload.belongs_to_collection?.poster_path ?? null,
      ),
    };
    await this.titleRecords.write(type, id, record).catch(() => undefined);
    return record;
  }

  async refreshSeriesMetadata(ids: number[], options: { force?: boolean } = {}) {
    const pending = [...new Set(ids.filter((id) => id > 0))];
    const deadline = Date.now() + 20_000;
    let cursor = 0;
    const worker = async () => {
      while (Date.now() < deadline) {
        const id = pending[cursor];
        cursor += 1;
        if (!id) {
          return;
        }
        try {
          await this.getTitleRecord('series', id, { force: options.force });
        } catch (error) {
          this.logger.warn(
            `Metadados da série ${id} não atualizados: ${error instanceof Error ? error.message : 'falha'}`,
          );
        }
      }
    };
    if (pending.length === 0) {
      return;
    }
    await Promise.all(Array.from({ length: Math.min(2, pending.length) }, () => worker()));
  }

  async getSeasonEpisodes(id: number, season: number) {
    const payload = (await this.tmdbService.getTvSeason(id, season)) as {
      episodes?: Array<{
        episode_number?: number;
        name?: string;
        overview?: string;
        runtime?: number;
        still_path?: string | null;
        air_date?: string | null;
        vote_average?: number | null;
      }>;
    };
    const images = await this.imageBase();
    return (payload.episodes ?? [])
      .filter((episode) => typeof episode.episode_number === 'number')
      .map((episode) => ({
        episode: episode.episode_number as number,
        title: episode.name?.trim() ?? '',
        overview: episode.overview?.trim() ?? '',
        runtimeMinutes:
          typeof episode.runtime === 'number' && episode.runtime > 0
            ? episode.runtime
            : null,
        airDate:
          typeof episode.air_date === 'string' && episode.air_date.trim()
            ? episode.air_date.trim()
            : null,
        rating:
          typeof episode.vote_average === 'number' && episode.vote_average > 0
            ? Math.round(episode.vote_average * 10) / 10
            : null,
        stillPath: episode.still_path ?? null,
        stillUrl: this.buildImageUrl(
          images.base,
          'w780',
          episode.still_path ?? null,
        ),
      }));
  }

  async getPopularSeries(page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.getTvPopular(page), 'series'),
    );
  }

  async searchSeries(query: string, page: number, year?: number | null) {
    return this.attachImages(
      await this.mapList(this.tmdbService.searchTv(query, page, year), 'series'),
    );
  }

  async findByImdb(imdbId: string, type: CatalogMediaType) {
    const payload = (await this.tmdbService.findByImdb(imdbId)) as {
      movie_results?: TmdbMedia[];
      tv_results?: TmdbMedia[];
    };
    const raw =
      type === 'movie' ? payload.movie_results?.[0] : payload.tv_results?.[0];
    if (!raw) {
      return null;
    }
    const item = this.mapItem(raw, type);
    return item ? this.attachImages(item) : null;
  }

  async getSeries(id: number) {
    const payload = (await this.tmdbService.getTv(id)) as TmdbMedia;
    const item = this.mapItem(payload, 'series');
    return item ? this.attachImages(item) : null;
  }

  async getPopularAnimes(page: number) {
    return this.attachImages(
      await this.mapList(this.tmdbService.discoverAnime(page), 'series'),
    );
  }

  async discoverMovies(params: Record<string, string>) {
    return this.attachImages(
      await this.mapList(this.tmdbService.discoverMovies(params), 'movie'),
    );
  }

  async discoverSeries(params: Record<string, string>) {
    return this.attachImages(
      await this.mapList(this.tmdbService.discoverTv(params), 'series'),
    );
  }

  async getVideos(type: CatalogMediaType, id: number) {
    return type === 'movie'
      ? this.tmdbService.getMovieVideos(id)
      : this.tmdbService.getTvVideos(id);
  }

  async catalogStatus() {
    const configured = this.tmdbService.isConfigured();
    return {
      tmdb: configured,
      imdb: false,
      message: configured
        ? 'TMDB configurado neste servidor. A chave fica só no backend.'
        : 'Configure TMDB_API_KEY no backend para buscar o catálogo.',
    };
  }

  async searchPeople(query: string) {
    const payload = (await this.tmdbService.searchPeople(query)) as {
      results?: Array<{
        id?: number;
        name?: string;
        profile_path?: string | null;
        known_for_department?: string | null;
      }>;
    };
    return (payload.results ?? [])
      .filter((item) => typeof item.id === 'number' && item.name)
      .slice(0, 12)
      .map((item) => ({
        id: item.id as number,
        name: item.name as string,
        photoUrl: this.personPhoto(item.id as number, item.profile_path ?? null),
        department: item.known_for_department ?? null,
      }));
  }

  async searchCollections(query: string) {
    const payload = (await this.tmdbService.searchCollections(query)) as {
      results?: Array<{
        id?: number;
        name?: string;
        poster_path?: string | null;
      }>;
    };
    const images = await this.imageBase();
    return (payload.results ?? [])
      .filter((item) => typeof item.id === 'number' && item.name)
      .slice(0, 12)
      .map((item) => ({
        id: item.id as number,
        name: item.name as string,
        photoUrl: this.buildImageUrl(
          images.base,
          'w92',
          item.poster_path ?? null,
        ),
        kind: 'collection' as const,
      }));
  }

  async getPerson(personId: number) {
    const payload = (await this.tmdbService.getPerson(personId)) as {
      id?: number;
      name?: string;
      profile_path?: string | null;
    };
    if (!payload?.id || !payload.name) {
      throw new NotFoundException({
        status: 'error',
        message: 'Pessoa não encontrada.',
      });
    }
    return {
      id: payload.id,
      name: payload.name,
      photoUrl: this.personPhoto(payload.id, payload.profile_path ?? null),
    };
  }

  async getShowSeasons(id: number) {
    const payload = (await this.tmdbService.getTvSummary(id)) as {
      seasons?: Array<{ season_number?: number; name?: string; air_date?: string | null }>;
    };
    return (payload.seasons ?? [])
      .filter((season) => typeof season.season_number === 'number')
      .map((season) => ({
        season: season.season_number as number,
        name: season.name?.trim() || `Temporada ${season.season_number}`,
        airDate: typeof season.air_date === 'string' && season.air_date ? season.air_date : null,
      }));
  }

  async getPersonTitles(
    personId: number,
    type: CatalogMediaType,
    department?: string | null,
  ): Promise<CatalogItem[]> {
    const payload = (await (type === 'movie'
      ? this.tmdbService.getPersonMovieCredits(personId)
      : this.tmdbService.getPersonTvCredits(personId))) as {
      cast?: TmdbMedia[];
      crew?: TmdbMedia[];
    };
    const picked = creditsForDepartment(payload, department);
    const mapped = picked
      .map((item) => this.mapItem(item, type))
      .filter((item): item is CatalogItem => item !== null);
    const list = await this.attachImages({
      page: 1,
      totalPages: 1,
      totalResults: mapped.length,
      items: this.uniqueItems(mapped),
    });
    return list.items;
  }

  async getCollectionMovies(id: number): Promise<CatalogItem[]> {
    const payload = (await this.tmdbService.getCollection(id)) as {
      parts?: TmdbMedia[];
    };
    const mapped = (payload.parts ?? [])
      .map((item) => this.mapItem(item, 'movie'))
      .filter((item): item is CatalogItem => item !== null);
    const list = await this.attachImages({
      page: 1,
      totalPages: 1,
      totalResults: mapped.length,
      items: mapped,
    });
    return list.items;
  }

  async searchCompanies(query: string) {
    const payload = (await this.tmdbService.searchCompanies(query)) as {
      results?: Array<{
        id?: number;
        name?: string;
        logo_path?: string | null;
      }>;
    };
    return this.mapCompanies(payload.results ?? []);
  }

  async featuredCompanies() {
    const settled = await Promise.all(
      FEATURED_COMPANY_IDS.map(async (id) => {
        try {
          return (await this.tmdbService.getCompany(id)) as {
            id?: number;
            name?: string;
            logo_path?: string | null;
          };
        } catch {
          return null;
        }
      }),
    );
    return this.mapCompanies(
      settled.filter((item): item is NonNullable<typeof item> => item != null),
    );
  }

  private async mapCompanies(
    items: Array<{ id?: number; name?: string; logo_path?: string | null }>,
  ) {
    const images = await this.imageBase();
    return items
      .filter((item) => typeof item.id === 'number' && item.name)
      .map((item) => ({
        id: item.id as number,
        name: item.name as string,
        logoUrl: this.buildImageUrl(images.base, 'w92', item.logo_path ?? null),
      }));
  }

  async getWatchProviders(type: CatalogMediaType, region = 'BR') {
    const payload = (await this.tmdbService.getWatchProviders(
      type === 'movie' ? 'movie' : 'tv',
      region,
    )) as {
      results?: Array<{
        provider_id?: number;
        provider_name?: string;
        logo_path?: string | null;
      }>;
    };
    const images = await this.imageBase();
    return (payload.results ?? [])
      .filter(
        (item) => typeof item.provider_id === 'number' && item.provider_name,
      )
      .slice(0, 48)
      .map((item) => ({
        id: item.provider_id as number,
        name: item.provider_name as string,
        logoUrl: this.buildImageUrl(images.base, 'w92', item.logo_path ?? null),
      }));
  }

  async getLanguages() {
    const payload = (await this.tmdbService.getLanguages()) as Array<{
      iso_639_1?: string;
      english_name?: string;
      name?: string;
    }>;
    return (Array.isArray(payload) ? payload : [])
      .filter((item) => item.iso_639_1)
      .map((item) => ({
        id: item.iso_639_1 as string,
        name: item.name || item.english_name || (item.iso_639_1 as string),
        englishName: item.english_name ?? null,
      }))
      .sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'));
  }

  async getGenres(type: CatalogMediaType): Promise<CatalogGenre[]> {
    const payload = (await (type === 'movie'
      ? this.tmdbService.getMovieGenres()
      : this.tmdbService.getTvGenres())) as TmdbGenreList;

    return (payload.genres ?? [])
      .filter((genre) => typeof genre.id === 'number' && genre.name)
      .map((genre) => ({ id: genre.id as number, name: genre.name as string }));
  }

  private async mapList(
    request: Promise<unknown>,
    type: CatalogMediaType,
  ): Promise<CatalogList> {
    const payload = (await request) as TmdbListResponse;
    const items = (payload.results ?? [])
      .map((item) => this.mapItem(item, type))
      .filter((item): item is CatalogItem => item !== null);

    return {
      page: payload.page ?? 1,
      totalPages: payload.total_pages ?? 1,
      totalResults: payload.total_results ?? items.length,
      items,
    };
  }

  private async imageBase(): Promise<{
    base: string;
    posterSize: string;
    backdropSize: string;
    landscapeSize: string;
  }> {
    try {
      const config = (await this.tmdbService.getConfiguration()) as TmdbImageConfig;
      const base =
        config.images?.secure_base_url ?? 'https://image.tmdb.org/t/p/';
      return {
        base,
        posterSize: this.pickSize(config.images?.poster_sizes, 'w342'),
        landscapeSize: this.pickSize(config.images?.backdrop_sizes, 'w780'),
        backdropSize: this.pickSize(config.images?.backdrop_sizes, 'w1280'),
      };
    } catch {
      return {
        base: 'https://image.tmdb.org/t/p/',
        posterSize: 'w342',
        landscapeSize: 'w780',
        backdropSize: 'w1280',
      };
    }
  }

  private pickSize(sizes: string[] | undefined, preferred: string) {
    if (sizes?.includes(preferred)) {
      return preferred;
    }

    return sizes?.[0] ?? preferred;
  }

  private mapItem(
    item: TmdbMedia,
    type: CatalogMediaType,
  ): CatalogItem | null {
    if (typeof item.id !== 'number') {
      return null;
    }

    const title = (type === 'movie' ? item.title : item.name)?.trim();

    if (!title) {
      return null;
    }

    const releaseDate =
      (type === 'movie' ? item.release_date : item.first_air_date) || null;

    return {
      tmdbId: item.id,
      type,
      title,
      originalTitle:
        (type === 'movie' ? item.original_title : item.original_name)?.trim() ??
        null,
      overview: item.overview?.trim() ?? '',
      releaseDate,
      year: releaseDate ? releaseDate.slice(0, 4) : null,
      rating:
        typeof item.vote_average === 'number'
          ? Math.round(item.vote_average * 10) / 10
          : null,
      voteCount:
        typeof item.vote_count === 'number' && item.vote_count >= 0
          ? item.vote_count
          : null,
      popularity:
        typeof item.popularity === 'number' ? item.popularity : null,
      posterPath: item.poster_path ?? null,
      backdropPath: item.backdrop_path ?? null,
      posterUrl: null,
      backdropUrl: null,
      landscapeUrl: null,
      originalLanguage: item.original_language ?? null,
      genreIds:
        item.genre_ids ??
        (item.genres ?? [])
          .map((genre) => genre.id)
          .filter((id): id is number => typeof id === 'number'),
    };
  }

  /**
   * Preenche overview/pôster/backdrop/logo/gêneros de itens da biblioteca/IPTV
   * a partir do cache de fichas TMDB — sem nova requisição por card.
   */
  async enrichOwnedItems(items: CatalogItem[]): Promise<CatalogItem[]> {
    // IPTV com tmdbId sempre passa pelo enrich: o título/logo do M3U podem
    // divergir da obra real (ex.: capa TMDB de uma série + nome de outra).
    const missing = items.filter(
      (item) =>
        item.tmdbId > 0 &&
        (item.origin === 'iptv' ||
          !item.overview?.trim() ||
          !item.posterPath ||
          !item.backdropPath ||
          item.genreIds.length === 0 ||
          item.rating == null),
    );
    if (missing.length === 0) {
      return items;
    }
    const cacheHits = await Promise.all(
      missing.map(async (item) => {
        const cached = await this.titleRecords.read(item.type, item.tmdbId);
        return cached?.record ?? null;
      }),
    );
    const byKey = new Map<string, CatalogTitleRecord>();
    missing.forEach((item, index) => {
      const record = cacheHits[index];
      if (record) {
        byKey.set(`${item.type}:${item.tmdbId}`, record);
      }
    });
    // Aquecer fichas ainda sem cache (em segundo plano).
    this.prepareTitles(
      missing
        .filter((item) => !byKey.has(`${item.type}:${item.tmdbId}`))
        .map((item) => ({ type: item.type, id: item.tmdbId })),
    );
    if (byKey.size === 0) {
      return items;
    }
    return items.map((item) => {
      const record = byKey.get(`${item.type}:${item.tmdbId}`);
      if (!record) {
        return item;
      }
      const fromIptv = item.origin === 'iptv';
      const keepProviderLogo =
        !fromIptv &&
        item.logoUrl &&
        !item.logoUrl.includes('image.tmdb.org') &&
        !record.logoUrl;
      const genreIds = item.genreIds.length > 0 ? item.genreIds : record.genreIds;
      // Com identidade TMDB, a ficha oficial prevalece sobre o texto cru do M3U
      // e sobre tvg-logo que pode apontar para outra obra.
      return {
        ...item,
        title: fromIptv ? record.title || item.title : item.title?.trim() || record.title,
        overview: fromIptv
          ? record.overview || item.overview
          : item.overview?.trim() || record.overview,
        releaseDate: item.releaseDate ?? record.releaseDate,
        year: item.year ?? record.year,
        rating: item.rating ?? record.rating,
        voteCount: item.voteCount ?? record.voteCount,
        popularity: item.popularity ?? record.popularity,
        posterPath: fromIptv
          ? record.posterPath || item.posterPath
          : item.posterPath || record.posterPath,
        backdropPath: fromIptv
          ? record.backdropPath || item.backdropPath
          : item.backdropPath || record.backdropPath,
        posterUrl: fromIptv
          ? record.posterUrl ?? item.posterUrl
          : item.posterPath
            ? item.posterUrl
            : record.posterUrl ?? item.posterUrl,
        backdropUrl: fromIptv
          ? record.backdropUrl ?? item.backdropUrl
          : item.backdropPath
            ? item.backdropUrl
            : record.backdropUrl ?? item.backdropUrl,
        landscapeUrl: fromIptv
          ? record.landscapeUrl ?? item.landscapeUrl
          : item.backdropPath
            ? item.landscapeUrl
            : record.landscapeUrl ?? item.landscapeUrl,
        logoUrl: keepProviderLogo ? item.logoUrl : record.logoUrl ?? item.logoUrl,
        originalLanguage: item.originalLanguage ?? record.originalLanguage,
        genreIds,
        genreIdsKnown: genreIds.length > 0 ? true : item.genreIdsKnown,
        certification: item.certification ?? record.certification,
        localOnly: false,
      };
    });
  }

  async attachImages<T extends CatalogItem | CatalogList | CatalogHome>(
    value: T,
  ): Promise<T> {
    const images = await this.imageBase();

    const withUrls = (item: CatalogItem | null): CatalogItem | null => {
      if (!item) {
        return null;
      }

      return {
        ...item,
        posterUrl:
          this.buildImageUrl(images.base, images.posterSize, item.posterPath) ??
          item.posterUrl ??
          null,
        landscapeUrl:
          this.buildImageUrl(images.base, images.landscapeSize, item.backdropPath) ??
          item.landscapeUrl ??
          null,
        backdropUrl:
          this.buildImageUrl(images.base, images.backdropSize, item.backdropPath) ??
          item.backdropUrl ??
          null,
      };
    };

    if ('items' in (value as CatalogList)) {
      const list = value as CatalogList;
      return {
        ...list,
        items: list.items
          .map((item) => withUrls(item))
          .filter((item): item is CatalogItem => item !== null),
      } as T;
    }

    if ('popularMovies' in (value as CatalogHome)) {
      const home = value as CatalogHome;
      return {
        featured: withUrls(home.featured),
        popularMovies: home.popularMovies
          .map((item) => withUrls(item))
          .filter((item): item is CatalogItem => item !== null),
        popularSeries: home.popularSeries
          .map((item) => withUrls(item))
          .filter((item): item is CatalogItem => item !== null),
        nowPlaying: home.nowPlaying
          .map((item) => withUrls(item))
          .filter((item): item is CatalogItem => item !== null),
      } as T;
    }

    return withUrls(value as CatalogItem) as T;
  }

  private async seriesCast(id: number, payload: TmdbMedia) {
    try {
      const aggregate = (await this.tmdbService.getTvAggregateCredits(id)) as {
        cast?: Array<{
          id?: number;
          name?: string;
          order?: number;
          profile_path?: string | null;
          roles?: Array<{ character?: string; episode_count?: number }>;
        }>;
      };
      const people = principalCredits(
        (aggregate.cast ?? []).map((person) => ({
          id: person.id,
          name: person.name,
          order: person.order,
          profilePath: person.profile_path ?? null,
          character: mainCharacter(person.roles),
        })),
      );
      if (people.length > 0) {
        return people.map((person) => ({
          id: person.id,
          name: person.name,
          character: person.character,
          photoUrl: this.personPhoto(person.id, person.profilePath),
        }));
      }
    } catch (error) {
      this.logger.warn(
        `Elenco da série ${id} indisponível: ${error instanceof Error ? error.message : 'falha'}`,
      );
    }
    return this.creditMembers(payload.credits?.cast ?? []);
  }

  private creditMembers(
    people: Array<{
      id?: number;
      name?: string;
      character?: string;
      profile_path?: string | null;
      order?: number;
    }>,
  ) {
    return principalCredits(
      people.map((person) => ({
        id: person.id,
        name: person.name,
        order: person.order,
        profilePath: person.profile_path ?? null,
        character: person.character,
      })),
    ).map((person) => ({
      id: person.id,
      name: person.name,
      character: person.character,
      photoUrl: this.personPhoto(person.id, person.profilePath),
    }));
  }

  private personPhoto(personId: number, profilePath: string | null) {
    if (!profilePath) {
      return null;
    }
    this.peopleImages?.remember(personId, profilePath);
    return this.peopleImages ? `/media/people/${personId}` : null;
  }

  private buildImageUrl(
    base: string,
    size: string,
    path: string | null,
  ): string | null {
    if (!path) {
      return null;
    }

    return `${base}${size}${path}`;
  }

  private uniqueItems(items: CatalogItem[]) {
    const seen = new Set<number>();
    return items.filter((item) => {
      if (seen.has(item.tmdbId)) {
        return false;
      }
      seen.add(item.tmdbId);
      return true;
    });
  }
}

function pickLogoPath(payload: TmdbMedia) {
  const logos = (payload.images?.logos ?? []).filter(
    (item) => typeof item.file_path === 'string' && item.file_path,
  );
  const rank = (lang: string | null | undefined) => {
    if (lang === 'pt' || lang === 'pt-BR') {
      return 4;
    }
    if (lang === 'en') {
      return 3;
    }
    if (!lang) {
      return 2;
    }
    return 1;
  };
  const ordered = [...logos].sort((left, right) => {
    const language = rank(right.iso_639_1) - rank(left.iso_639_1);
    if (language !== 0) {
      return language;
    }
    return (right.width ?? 0) - (left.width ?? 0);
  });
  return ordered[0]?.file_path ?? null;
}

const FEATURED_COMPANY_IDS = [
  420, 3, 174, 33, 2, 1, 521, 5, 4, 10342, 41077,
];

function creditsForDepartment(
  payload: { cast?: TmdbMedia[]; crew?: TmdbMedia[] },
  department?: string | null,
): TmdbMedia[] {
  const cast = payload.cast ?? [];
  const crew = payload.crew ?? [];
  if (department === 'Directing') {
    return crew.filter(
      (item) =>
        item.department === 'Directing' &&
        (item.job === 'Director' || item.job === 'Series Director'),
    );
  }
  if (department === 'Acting') {
    return cast;
  }
  if (department === 'Writing') {
    return crew.filter((item) => item.department === 'Writing');
  }
  if (department === 'Production') {
    return crew.filter((item) => item.department === 'Production');
  }
  return [...cast, ...crew];
}

function extractCertification(payload: TmdbMedia, type: CatalogMediaType) {
  if (type === 'movie') {
    const brazil = payload.release_dates?.results?.find(
      (item) => item.iso_3166_1 === 'BR',
    );
    const value = brazil?.release_dates?.find(
      (item) => item.certification && item.certification.trim(),
    )?.certification;
    return value?.trim() || null;
  }
  const rating = payload.content_ratings?.results?.find(
    (item) => item.iso_3166_1 === 'BR' && item.rating?.trim(),
  )?.rating;
  return rating?.trim() || null;
}
