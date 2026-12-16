import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import path from 'node:path';
import { LibraryActivity } from './library-activity.js';
import { LibraryStoreService } from './library-store.service.js';
import { describeMovieRemoval, deleteDescribed, MovieRemovalError } from './movie-removal.js';
import { PlaybackProgressService } from './playback-progress.service.js';
import { SegmentStoreService } from './segment-store.service.js';
import { discardTrickplayCache } from './trickplay-files.js';
import { TrickplaySettingsService } from './trickplay-settings.service.js';
import type { LibraryFileRecord, MediaLibraryRecord } from './library.types.js';

@Injectable()
export class MovieRemovalService {
  private readonly logger = new Logger(MovieRemovalService.name);
  private readonly active = new Set<string>();

  constructor(
    private readonly store: LibraryStoreService,
    private readonly progress: PlaybackProgressService,
    private readonly segments: SegmentStoreService,
    private readonly activity: LibraryActivity,
    private readonly trickplaySettings: TrickplaySettingsService,
  ) {}

  async plan(itemId: string) {
    const found = await this.locate(itemId);
    const described = await this.describe(found);
    return {
      title: found.item.title?.trim() || found.item.fileName,
      libraryName: found.library.name,
      folder: displayFolder(found.library.rootPath, described.folder, found.library.name),
      mode: described.mode,
      files: described.mode === 'files' ? described.names : [],
    };
  }

  async remove(itemId: string) {
    if (this.active.has(itemId)) {
      throw new ConflictException({ status: 'error', message: 'Este filme já está sendo excluído.' });
    }
    this.active.add(itemId);
    try {
      const found = await this.locate(itemId);
      const described = await this.describe(found);
      try {
        await deleteDescribed(described, found.library.rootPath);
      } catch (error) {
        const message = error instanceof MovieRemovalError
          ? error.message
          : 'Não foi possível apagar os arquivos do filme.';
        this.logger.error(`falha ao remover ${found.item.id}: ${message}`);
        throw new BadRequestException({ status: 'error', message });
      }
      await discardTrickplayCache(this.trickplaySettings.dataDir(), found.item.id).catch(() => undefined);
      await this.progress.forgetItem(found.item.id);
      await this.segments.forgetItem(found.item.id);
      await this.store.update((libraries) => {
        const index = libraries.findIndex((library) => library.id === found.library.id);
        if (index < 0) {
          return libraries;
        }
        const items = libraries[index].items.filter((item) => item.id !== found.item.id);
        const matchedCount = items.filter((item) => item.identified && item.tmdbId).length;
        libraries[index] = {
          ...libraries[index],
          items,
          foundCount: items.length,
          matchedCount,
          pendingCount: items.length - matchedCount,
          updatedAt: new Date().toISOString(),
        };
        return libraries;
      });
      this.activity.publish(found.library.id, 'remoção');
      return { removed: true };
    } finally {
      this.active.delete(itemId);
    }
  }

  private async locate(itemId: string) {
    const libraries = await this.store.list();
    for (const library of libraries) {
      const item = library.items.find((entry) => entry.id === itemId);
      if (!item) {
        continue;
      }
      if (item.season != null || library.kind === 'series') {
        throw new BadRequestException({
          status: 'error',
          message: 'Só é possível remover um filme por aqui.',
        });
      }
      return { library, item };
    }
    throw new NotFoundException({ status: 'error', message: 'Filme não encontrado.' });
  }

  private async describe(found: { library: MediaLibraryRecord; item: LibraryFileRecord }) {
    const others = (await this.store.list()).flatMap((library) =>
      library.items
        .filter((item) => item.id !== found.item.id)
        .map((item) => item.absolutePath),
    );
    try {
      return await describeMovieRemoval({
        libraryRoot: found.library.rootPath,
        movieFile: found.item.absolutePath,
        otherItemFiles: others,
      });
    } catch (error) {
      const message = error instanceof MovieRemovalError
        ? error.message
        : 'Não foi possível preparar a exclusão do filme.';
      throw new BadRequestException({ status: 'error', message });
    }
  }
}

function displayFolder(root: string, folder: string, libraryName: string) {
  const relative = path.relative(root, folder);
  if (!relative || relative === '.') {
    return `Raiz da biblioteca ${libraryName}`;
  }
  return `${libraryName} / ${relative.split(path.sep).join(' / ')}`;
}
