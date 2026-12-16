import { Injectable, Logger } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CatalogService } from '../catalog/catalog.service.js';
import { CatalogItem } from '../catalog/catalog.types.js';
import { AppStateService } from './app-state.service.js';
import {
  CatalogArea,
  CachedTrailer,
  eligibleHeroPageIds,
  heroServesPage,
  HeroSettings,
  MediaKind,
} from './experience.types.js';
import { HeroCacheService } from './hero-cache.service.js';
import {
  pickBrazilianDubbedTrailer,
  pickOfficialTrailer,
  TmdbVideo,
} from './hero-trailer.js';
import { LibraryService } from '../library/library.service.js';
import { clipSourceIds, preferredPlaybackSource } from '../library/playback-sources.js';
import { withDeadline } from '../common/with-deadline.js';
import { MediaService } from './media.service.js';

type VideoPayload = { results?: TmdbVideo[] };

@Injectable()
export class HeroService {
  private readonly logger = new Logger(HeroService.name);

  constructor(
    private readonly appState: AppStateService,
    private readonly catalog: CatalogService,
    private readonly cache: HeroCacheService,
    private readonly media: MediaService,
    private readonly libraries: LibraryService,
  ) {}

  async options() {
    const hero = (await this.appState.getState()).hero;
    return {
      playbackMode: hero.playbackMode,
      playSeconds: hero.playSeconds,
      clipSeconds: hero.clipSeconds,
      volume: hero.volume,
      audioEnabled: hero.audioEnabled !== false,
      titlePresentation: hero.titlePresentation === 'image' ? 'image' : 'excerpt',
    };
  }

  async getPlaylist(area: CatalogArea, sectionId?: string) {
    const state = await this.appState.getState();
    const pageId = sectionId ? `section:${sectionId}` : area;
    const enabled = heroServesPage(
      state.hero.sectionIds,
      pageId,
      eligibleHeroPageIds(state.navigation),
    );
    if (!enabled) {
      return {
        enabled: false,
        playbackMode: state.hero.playbackMode,
        playSeconds: state.hero.playSeconds,
        clipSeconds: state.hero.clipSeconds,
        gapSeconds: state.hero.gapSeconds,
        volume: state.hero.volume,
        audioEnabled: state.hero.audioEnabled !== false,
        items: [],
      };
    }
    const owned = await this.ownedCandidates(pageId, {
      includePopular: state.hero.playbackMode === 'clip',
    });
    if (state.hero.playbackMode === 'clip') {
      return this.clipPlaylist(pageId.startsWith('section:') ? 'home' : area, state.hero, owned);
    }
    const fingerprint = this.fingerprint(pageId, state.hero, owned);
    if (owned.length === 0) {
      return this.toPlaylist([], state.hero);
    }

    const cached = await this.cache.list();
    const matching = cached.filter((entry) => entry.fingerprint === fingerprint);
    if (matching.length >= 5) {
      return this.toPlaylist(matching, state.hero);
    }

    try {
      const filled = await this.fillFromTmdb(
        pageId.startsWith('section:') ? 'home' : area,
        state.hero,
        fingerprint,
        matching,
        owned,
      );
      return this.toPlaylist(filled, state.hero);
    } catch (error) {
      this.logger.warn(
        error instanceof Error ? error.message : 'falha ao montar a hero da biblioteca',
      );
    }

    return this.toPlaylist(matching, state.hero);
  }

  /**
   * Hero de uma coleção personalizada: só títulos do pool já filtrado
   * (biblioteca / IPTV / fonte confirmada), ordenados por popularidade.
   */
  async playlistFromCandidates(candidates: CatalogItem[]) {
    const state = await this.appState.getState();
    // 12 candidatos bastam para achar 5 trailers; 40 getVideos em série engasgava a coleção.
    const owned = [...candidates]
      .filter((item) => item.tmdbId > 0 && (item.type === 'movie' || item.type === 'series'))
      .sort((left, right) => (right.popularity ?? 0) - (left.popularity ?? 0))
      .slice(0, 12);
    if (owned.length === 0) {
      return {
        enabled: true,
        playbackMode: state.hero.playbackMode,
        playSeconds: state.hero.playSeconds,
        clipSeconds: state.hero.clipSeconds,
        gapSeconds: state.hero.gapSeconds,
        volume: state.hero.volume,
        audioEnabled: state.hero.audioEnabled !== false,
        items: [],
      };
    }
    if (state.hero.playbackMode === 'clip') {
      return this.clipPlaylist('home', state.hero, owned);
    }
    const pageId = `collection:${owned
      .map((item) => `${item.type}:${item.tmdbId}`)
      .sort()
      .join(',')}`;
    const fingerprint = this.fingerprint(pageId, state.hero, owned);
    const cached = await this.cache.list();
    const matching = cached.filter((entry) => entry.fingerprint === fingerprint);
    if (matching.length >= 5) {
      return this.toPlaylist(matching, state.hero);
    }
    try {
      const filled = await this.fillFromTmdb('home', state.hero, fingerprint, matching, owned);
      return this.toPlaylist(filled, state.hero);
    } catch (error) {
      this.logger.warn(
        error instanceof Error ? error.message : 'falha ao montar a hero da coleção',
      );
    }
    return this.toPlaylist(matching, state.hero);
  }

  private async fillFromTmdb(
    area: CatalogArea,
    hero: HeroSettings,
    fingerprint: string,
    seed: CachedTrailer[],
    candidates: CatalogItem[],
  ) {
    const known = new Set(seed.map((item) => `${item.mediaType}:${item.tmdbId}`));
    let entries = [...seed];
    const queue = candidates.filter((candidate) => {
      const key = `${candidate.type}:${candidate.tmdbId}`;
      return candidate.tmdbId > 0 && !known.has(key);
    });

    // Lotes em paralelo — a Hero da coleção não precisa esperar getVideos um a um.
    for (let index = 0; index < queue.length && entries.length < 5; index += 4) {
      const batch = queue.slice(index, index + 4);
      const hits = await Promise.all(
        batch.map(async (candidate) => {
          if (!(await this.acceptCandidate(area, candidate))) {
            return null;
          }
          try {
            const payload = (await this.catalog.getVideos(
              candidate.type,
              candidate.tmdbId,
            )) as VideoPayload;
            const videos = payload.results ?? [];
            const trailer =
              pickBrazilianDubbedTrailer(videos) ?? pickOfficialTrailer(videos);
            if (!trailer?.key) {
              return null;
            }
            const decorated = await this.media.decorate(candidate);
            return { candidate, trailer, decorated };
          } catch {
            return null;
          }
        }),
      );

      for (const hit of hits) {
        if (!hit || entries.length >= 5) {
          continue;
        }
        const key = `${hit.candidate.type}:${hit.candidate.tmdbId}`;
        if (known.has(key)) {
          continue;
        }
        const entry: CachedTrailer = {
          tmdbId: hit.candidate.tmdbId,
          mediaType: hit.candidate.type,
          title: hit.candidate.title,
          overview: hit.candidate.overview,
          youtubeKey: hit.trailer.key!,
          trailerName: hit.trailer.name ?? 'Trailer',
          backdropUrl: hit.decorated.backdropUrl ?? hit.decorated.landscapeUrl,
          fingerprint,
          savedAt: new Date().toISOString(),
        };
        await this.persistBackdrop(
          entry,
          hit.decorated.backdropUrl ?? hit.decorated.landscapeUrl,
        );
        entries = await this.cache.remember(entry);
        known.add(key);
      }
    }

    return entries.filter((entry) => entry.fingerprint === fingerprint).slice(0, 5);
  }

  /**
   * Candidatos da Hero: catálogo unificado (local + IPTV), deduplicado por
   * type:tmdbId. Em modo clip, inclui populares do catálogo para cobrir
   * títulos só disponíveis via add-on.
   */
  private async ownedCandidates(
    pageId: string,
    options?: { includePopular?: boolean },
  ) {
    const state = await this.appState.getState();
    const kinds = this.kindsForPage(pageId, state.hero.mediaTypes);
    if (kinds.length === 0) {
      return [];
    }
    const kindSet = new Set(kinds);
    const lists = await Promise.all(
      kinds.map((kind) => this.libraries.catalogItems(kind)),
    );
    const unique = new Map<string, CatalogItem>();
    for (const item of lists.flat()) {
      if (item.localOnly || item.tmdbId <= 0) {
        continue;
      }
      const key = `${item.type}:${item.tmdbId}`;
      if (!unique.has(key)) {
        unique.set(key, item);
      }
    }
    if (options?.includePopular) {
      try {
        const home = await this.catalog.getHome();
        const popular = [
          ...(kindSet.has('movie') ? home.popularMovies ?? [] : []),
          ...(kindSet.has('series') ? home.popularSeries ?? [] : []),
        ];
        for (const item of popular) {
          if (item.localOnly || item.tmdbId <= 0 || !kindSet.has(item.type)) {
            continue;
          }
          const key = `${item.type}:${item.tmdbId}`;
          if (!unique.has(key)) {
            unique.set(key, item);
          }
        }
      } catch {
        // populares opcionais — biblioteca local/IPTV já basta
      }
    }
    return [...unique.values()].slice(0, 60);
  }

  private kindsForPage(pageId: string, mediaTypes: MediaKind[]): MediaKind[] {
    const allowed = new Set(
      (mediaTypes?.length ? mediaTypes : (['movie', 'series'] as MediaKind[])).filter(
        (kind): kind is MediaKind => kind === 'movie' || kind === 'series',
      ),
    );
    if (pageId === 'movies') {
      return allowed.has('movie') ? ['movie'] : [];
    }
    if (pageId === 'series' || pageId === 'animes') {
      return allowed.has('series') ? ['series'] : [];
    }
    return [...allowed];
  }

  private async acceptCandidate(area: CatalogArea, candidate: CatalogItem) {
    const requireAnime = area === 'animes';
    if (!requireAnime) {
      return true;
    }

    let record: Awaited<ReturnType<CatalogService['getTitleRecord']>> = null;
    try {
      record = await withDeadline(
        this.catalog.getTitleRecord(candidate.type, candidate.tmdbId),
        2_500,
      );
    } catch {
      record = null;
    }
    if (!record) {
      return false;
    }

    const genreIds = new Set(record.genreIds ?? []);
    for (const genre of record.genres ?? []) {
      genreIds.add(genre.id);
    }
    if (requireAnime && !genreIds.has(16)) {
      return false;
    }
    return true;
  }

  private fingerprint(
    pageId: string,
    hero: HeroSettings,
    owned: CatalogItem[],
  ) {
    return [
      'catalog-page-v3',
      pageId,
      [...hero.genreKeys].sort().join(','),
      [...hero.mediaTypes].sort().join(','),
      owned
        .map((item) => `${item.type}:${item.tmdbId}`)
        .sort()
        .join(','),
    ].join('|');
  }

  private async persistBackdrop(entry: CachedTrailer, remoteUrl: string | null) {
    if (!remoteUrl) {
      return;
    }

    try {
      const response = await fetch(remoteUrl);
      if (!response.ok) {
        return;
      }
      const target = this.cache.absoluteFile(entry, 'backdrop');
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      this.logger.debug(
        error instanceof Error ? error.message : 'falha ao cachear arte da hero',
      );
    }
  }

  private async toPlaylist(entries: CachedTrailer[], hero: HeroSettings) {
    const items = await Promise.all(
      entries.map(async (entry) => {
        const videoPath = this.cache.absoluteFile(entry, 'video');
        const backdropPath = this.cache.absoluteFile(entry, 'backdrop');
        const hasVideo = existsSync(videoPath);
        const hasBackdrop = existsSync(backdropPath);

        const extras = await this.heroExtras(entry.mediaType, entry.tmdbId);
        return {
          tmdbId: entry.tmdbId,
          type: entry.mediaType,
          title: extras.title ?? entry.title,
          overview: extras.overview || entry.overview,
          youtubeKey: entry.youtubeKey,
          trailerName: entry.trailerName,
          cachedVideoUrl: hasVideo
            ? `${this.media.publicBase()}${this.cache.fileUrl(entry, 'video')}`
            : null,
          backdropUrl:
            extras.backdropUrl ??
            (hasBackdrop
              ? `${this.media.publicBase()}${this.cache.fileUrl(entry, 'backdrop')}`
              : entry.backdropUrl),
          logoUrl: extras.logoUrl,
          year: extras.year,
          genres: extras.genres,
          kindLabel: extras.kindLabel,
          seasonCount: extras.seasonCount,
          episodeCount: extras.episodeCount,
          runtimeMinutes: extras.runtimeMinutes,
          certification: extras.certification,
          playable: extras.playable,
          playItemId: extras.playItemId,
        };
      }),
    );

    return {
      enabled: true,
      playbackMode: hero.playbackMode,
      playSeconds: hero.playSeconds,
      clipSeconds: hero.clipSeconds,
      gapSeconds: hero.gapSeconds,
      volume: hero.volume,
      audioEnabled: hero.audioEnabled !== false,
      items,
    };
  }

  private async clipPlaylist(area: CatalogArea, hero: HeroSettings, owned: CatalogItem[]) {
    const items = [];
    for (const candidate of owned) {
      if (items.length >= 5) {
        break;
      }
      if (!(await this.acceptCandidate(area, candidate))) {
        continue;
      }
      // Preferência: arquivo local; se não houver, fonte de addon HTTP/HLS.
      const extras = await this.heroExtras(candidate.type, candidate.tmdbId, {
        clipPreview: true,
      });
      if (!extras.playItemId) {
        continue;
      }
      items.push({
        tmdbId: candidate.tmdbId,
        type: candidate.type,
        title: extras.title ?? candidate.title,
        overview: extras.overview || candidate.overview,
        youtubeKey: '',
        trailerName: '',
        cachedVideoUrl: null,
        backdropUrl: extras.backdropUrl ?? candidate.backdropUrl,
        logoUrl: extras.logoUrl,
        year: extras.year,
        genres: extras.genres,
        kindLabel: extras.kindLabel,
        seasonCount: extras.seasonCount,
        episodeCount: extras.episodeCount,
        runtimeMinutes: extras.runtimeMinutes,
        certification: extras.certification,
        playable: true,
        playItemId: extras.playItemId,
        playItemIds: extras.playItemIds,
      });
    }
    return {
      enabled: true,
      playbackMode: 'clip' as const,
      playSeconds: hero.playSeconds,
      clipSeconds: hero.clipSeconds,
      gapSeconds: hero.gapSeconds,
      volume: hero.volume,
      audioEnabled: hero.audioEnabled !== false,
      items,
    };
  }

  private async heroExtras(
    type: MediaKind,
    tmdbId: number,
    options?: { clipPreview?: boolean },
  ) {
    const empty = {
      logoUrl: null as string | null,
      backdropUrl: null as string | null,
      year: null as string | null,
      genres: [] as string[],
      kindLabel: type === 'movie' ? 'Filme' : 'Série',
      seasonCount: null as number | null,
      episodeCount: null as number | null,
      runtimeMinutes: null as number | null,
      certification: null as string | null,
      playable: false,
      playItemId: null as string | null,
      playItemIds: [] as string[],
      title: null as string | null,
      overview: '',
    };
    if (tmdbId <= 0) {
      return empty;
    }
    try {
      let season: number | null = null;
      let episode: number | null = null;
      if (options?.clipPreview && type === 'series') {
        const episodeHint = await this.firstClipEpisode(type, tmdbId);
        season = episodeHint.season;
        episode = episodeHint.episode;
      }
      const sources = await this.libraries
        .playableSources(type, tmdbId, {
          season,
          episode,
          addonStopAfterFirst: false,
        })
        .catch(() => []);
      const preferred = preferredPlaybackSource(sources);
      const clipIds = options?.clipPreview
        ? clipSourceIds(sources)
        : preferred?.itemId
          ? [preferred.itemId]
          : [];
      const clipSourceId = clipIds[0] ?? null;
      const local = await this.libraries.artworkFor(type, tmdbId).catch(() => null);
      let record: Awaited<ReturnType<CatalogService['getTitleRecord']>> = null;
      try {
        record = await withDeadline(this.catalog.getTitleRecord(type, tmdbId), 2_500);
      } catch {
        record = null;
      }
      const anime =
        type === 'series' &&
        record?.originalLanguage === 'ja' &&
        (record.genres.some((genre) => genre.id === 16) ||
          record.genreIds.includes(16));
      return {
        logoUrl: local?.logoUrl ?? record?.logoUrl ?? null,
        backdropUrl: local?.backdropUrl ?? record?.backdropUrl ?? null,
        year: record?.year ?? null,
        genres: (record?.genres ?? []).slice(0, 2).map((genre) => genre.name),
        kindLabel: type === 'movie' ? 'Filme' : anime ? 'Anime' : 'Série',
        seasonCount: type === 'series' ? (record?.seasonCount ?? null) : null,
        episodeCount:
          type === 'series'
            ? (() => {
                const total = (record?.seasonSummaries ?? []).reduce(
                  (sum, seasonItem) => sum + (seasonItem.episodeCount || 0),
                  0,
                );
                return total > 0 ? total : null;
              })()
            : null,
        runtimeMinutes:
          type === 'movie' ? (record?.runtimeMinutes ?? null) : null,
        certification: record?.certification ?? null,
        playable: sources.length > 0,
        playItemId: clipSourceId,
        playItemIds: clipIds,
        title: record?.title ?? null,
        overview: record?.overview ?? '',
      };
    } catch {
      return empty;
    }
  }

  private async firstClipEpisode(type: MediaKind, tmdbId: number) {
    if (type !== 'series') {
      return { season: null as number | null, episode: null as number | null };
    }
    try {
      const localSources = await this.libraries.playableSources(type, tmdbId, {
        addonStopAfterFirst: true,
      });
      const localEpisode = localSources.find(
        (source) =>
          source.origin === 'local' &&
          source.season != null &&
          source.episode != null,
      );
      if (localEpisode?.season != null && localEpisode.episode != null) {
        return { season: localEpisode.season, episode: localEpisode.episode };
      }
    } catch {
      // segue para metadados
    }
    try {
      const record = await withDeadline(this.catalog.getTitleRecord(type, tmdbId), 2_000);
      const season = (record?.seasonSummaries ?? []).find(
        (item) => item.season > 0 && (item.episodeCount ?? 0) > 0,
      );
      if (season) {
        return { season: season.season, episode: 1 };
      }
    } catch {
      // fallback S1E1
    }
    return { season: 1, episode: 1 };
  }
}
