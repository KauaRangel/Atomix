import { forwardRef, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CatalogItem } from '../catalog/catalog.types.js';
import { TitleRecordCache } from '../catalog/title-record-cache.js';
import { publicApiBase } from '../http/public-base.js';
import { LibraryService } from '../library/library.service.js';
import { AppStateService } from './app-state.service.js';
import { ImageSource, MediaKind } from './experience.types.js';
import { PictoriumService } from './pictorium.service.js';

export type ImageKind = 'poster' | 'landscape';

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly titleCache = TitleRecordCache.fromEnv();

  constructor(
    private readonly configService: ConfigService,
    private readonly appState: AppStateService,
    private readonly pictorium: PictoriumService,
    @Inject(forwardRef(() => LibraryService))
    private readonly libraries: LibraryService,
  ) {}

  async decorate(
    item: CatalogItem,
    imageSource: ImageSource = 'local-then-tmdb',
  ): Promise<CatalogItem> {
    const local = await this.libraries.artworkFor(item.type, item.tmdbId).catch(() => null);
    // Preferência manual de título só-catálogo/add-on (sem arquivo na biblioteca).
    const catalogArt =
      item.tmdbId > 0
        ? await this.libraries.catalogArtworkUrls(item.type, item.tmdbId).catch(() => null)
        : null;
    const originalPoster =
      local?.posterUrl ??
      catalogArt?.posterUrl ??
      (await this.resolveImage(item, 'poster', imageSource)) ??
      item.posterUrl ??
      null;
    const originalLandscape =
      local?.landscapeUrl ??
      local?.bannerUrl ??
      catalogArt?.landscapeUrl ??
      catalogArt?.bannerUrl ??
      item.landscapeUrl ??
      null;
    const backdropUrl =
      local?.backdropUrl ??
      catalogArt?.backdropUrl ??
      (imageSource === 'local' ? null : item.backdropUrl ?? null);

    let posterUrl = originalPoster;
    let landscapeUrl = originalLandscape;

    // Pictorium como fonte externa — proxy do Atomix faz cache/fallback sem apagar arte local.
    // Se o usuário já escolheu arte de catálogo, mantém a escolha.
    if (item.tmdbId > 0 && !catalogArt?.posterUrl && !catalogArt?.landscapeUrl && (await this.pictorium.isEnabled())) {
      const base = this.publicBase();
      const pictoriumPoster = this.pictorium.proxyPublicUrl(
        base,
        item.type,
        item.tmdbId,
        'poster',
      );
      const pictoriumLandscape = this.pictorium.proxyPublicUrl(
        base,
        item.type,
        item.tmdbId,
        'landscape',
      );
      if (pictoriumPoster) {
        posterUrl = pictoriumPoster;
      }
      if (pictoriumLandscape) {
        landscapeUrl = pictoriumLandscape;
      }
    }

    const withArt: CatalogItem = {
      ...item,
      posterUrl,
      landscapeUrl,
      backdropUrl,
      logoUrl: local?.logoUrl ?? catalogArt?.logoUrl ?? item.logoUrl ?? null,
    };
    return this.attachCachedDisplayMeta(withArt);
  }

  /** Só lê cache local de título — sem chamada extra ao TMDB. */
  private async attachCachedDisplayMeta(item: CatalogItem): Promise<CatalogItem> {
    try {
      const cached = await this.titleCache.read(item.type, item.tmdbId);
      const record = cached?.record;
      if (!record) {
        return withQualityFallback(item);
      }
      const episodeCount =
        record.seasonSummaries?.reduce(
          (sum, season) => sum + (season.episodeCount > 0 ? season.episodeCount : 0),
          0,
        ) || null;
      return withQualityFallback({
        ...item,
        genres:
          item.genres?.length
            ? item.genres
            : record.genres?.length
              ? record.genres
              : item.genres,
        runtimeMinutes: item.runtimeMinutes ?? record.runtimeMinutes ?? null,
        seasonCount: item.seasonCount ?? record.seasonCount ?? null,
        episodeCount: item.episodeCount ?? episodeCount,
        certification: item.certification ?? record.certification ?? null,
        voteCount: item.voteCount ?? record.voteCount ?? null,
        watchProviders:
          item.watchProviders?.length
            ? item.watchProviders
            : record.watchProviders?.length
              ? record.watchProviders
              : item.watchProviders,
        watchProviderIds:
          item.watchProviderIds?.length
            ? item.watchProviderIds
            : record.watchProviderIds?.length
              ? record.watchProviderIds
              : item.watchProviderIds,
      });
    } catch {
      return withQualityFallback(item);
    }
  }

  async decorateMany(
    items: CatalogItem[],
    imageSource: ImageSource = 'local-then-tmdb',
  ): Promise<CatalogItem[]> {
    return Promise.all(items.map((item) => this.decorate(item, imageSource)));
  }

  resolveFile(type: MediaKind, id: number, kind: ImageKind): string {
    const local = this.localPath(type, id, kind);
    if (local && existsSync(local)) {
      return local;
    }

    const cached = this.cachePath(type, id, kind);
    if (existsSync(cached)) {
      return cached;
    }

    throw new NotFoundException({
      status: 'error',
      code: 'image_not_cached',
      message: 'Imagem não encontrada no cache.',
    });
  }

  /** URL remota original (TMDB/arte local pública) para fallback do Pictorium. */
  async originalRemoteUrl(
    type: MediaKind,
    id: number,
    kind: ImageKind,
  ): Promise<string | null> {
    if (id <= 0) {
      return null;
    }
    try {
      this.resolveFile(type, id, kind);
      return this.publicUrl(type, id, kind);
    } catch {
      // continua
    }
    const art = await this.libraries.artworkFor(type, id).catch(() => null);
    if (kind === 'poster' && art?.posterUrl) {
      return art.posterUrl;
    }
    if (kind === 'landscape') {
      const landscape = art?.landscapeUrl ?? art?.bannerUrl ?? null;
      if (landscape) {
        return landscape;
      }
    }
    try {
      const cached = await this.titleCache.read(type, id);
      const record = cached?.record;
      if (kind === 'poster') {
        return tmdbFileUrl(record?.posterPath, 'w342');
      }
      return (
        record?.landscapeUrl ??
        tmdbFileUrl(record?.backdropPath, 'w780') ??
        null
      );
    } catch {
      return null;
    }
  }

  createStream(filePath: string) {
    return createReadStream(filePath);
  }

  publicBase(): string {
    return publicApiBase(
      this.configService.get<string>('PUBLIC_API_URL') ?? process.env.PUBLIC_API_URL,
      this.configService.get<string>('PORT') ?? process.env.PORT,
    );
  }

  libraryRoot(): string | null {
    const root = this.configService.get<string>('MEDIA_LIBRARY_PATH')?.trim();
    return root || null;
  }

  private async resolveImage(
    item: CatalogItem,
    kind: ImageKind,
    imageSource: ImageSource,
  ): Promise<string | null> {
    const local = this.localPath(item.type, item.tmdbId, kind);
    const preferLocal =
      imageSource === 'local' || imageSource === 'local-then-tmdb';
    if (preferLocal && local && existsSync(local)) {
      return this.publicUrl(item.type, item.tmdbId, kind);
    }

    if (imageSource === 'local') {
      return null;
    }

    const cached = this.cachePath(item.type, item.tmdbId, kind);
    if (existsSync(cached)) {
      return this.publicUrl(item.type, item.tmdbId, kind);
    }

    const remote =
      kind === 'poster'
        ? item.posterUrl ?? tmdbFileUrl(item.posterPath, 'w342')
        : item.landscapeUrl ??
          item.backdropUrl ??
          tmdbFileUrl(item.backdropPath, 'w780');
    if (remote) {
      void this.downloadToCache(item, kind, remote);
    }

    return remote;
  }

  private async downloadToCache(
    item: CatalogItem,
    kind: ImageKind,
    remote: string,
  ): Promise<void> {
    try {
      const response = await fetch(remote);
      if (!response.ok) {
        return;
      }

      const bytes = Buffer.from(await response.arrayBuffer());
      const target = this.cachePath(item.type, item.tmdbId, kind);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes);
    } catch (error) {
      this.logger.debug(
        error instanceof Error ? error.message : 'falha ao cachear imagem',
      );
    }
  }

  private publicUrl(type: MediaKind, id: number, kind: ImageKind): string {
    return `${this.publicBase()}/media/images/${type}/${id}/${kind}`;
  }

  private localPath(
    type: MediaKind,
    id: number,
    kind: ImageKind,
  ): string | null {
    const root = this.libraryRoot();
    if (!root) {
      return null;
    }

    const folder = type === 'movie' ? 'movies' : 'series';
    const file = kind === 'poster' ? 'poster.jpg' : 'landscape.jpg';
    return path.join(root, folder, String(id), file);
  }

  private cachePath(type: MediaKind, id: number, kind: ImageKind): string {
    return path.join(
      this.appState.dataDir(),
      'cache',
      'images',
      type,
      String(id),
      `${kind}.jpg`,
    );
  }
}

function tmdbFileUrl(filePath: string | null | undefined, size: string) {
  if (!filePath) {
    return null;
  }
  const normalized = filePath.startsWith('/') ? filePath : `/${filePath}`;
  return `https://image.tmdb.org/t/p/${size}${normalized}`;
}

function withQualityFallback(item: CatalogItem): CatalogItem {
  if (item.qualityLabel?.trim()) {
    return item;
  }
  const fromVersions = item.versions?.find((version) => version.label?.trim())?.label?.trim();
  const fromTags = item.tags?.find((tag) => /(?:4k|2160|1080|720|hdr|uhd|hd)/i.test(tag));
  const label = fromVersions || fromTags || null;
  return label ? { ...item, qualityLabel: label } : item;
}
