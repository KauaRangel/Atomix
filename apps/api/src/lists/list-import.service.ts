import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { AppStateService } from '../experience/app-state.service.js';
import {
  defaultShelfCriteria,
  type ShelfConfig,
} from '../experience/experience.types.js';
import { TraktService } from '../trakt/trakt.service.js';
import type { ListProviderId } from './providers/list-provider.js';

@Injectable()
export class ListImportService {
  private readonly logger = new Logger(ListImportService.name);

  constructor(
    private readonly trakt: TraktService,
    private readonly appState: AppStateService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  /**
   * Importa uma lista externa como prateleira nativa.
   * Etapa 1: só Trakt (por URL pública).
   */
  async importList(input: {
    provider: ListProviderId;
    listUrl?: string;
    /** Nome de exibição (ex.: já traduzido na descoberta). */
    displayName?: string;
    areas?: Array<'home' | 'movies' | 'series' | 'animes'>;
  }) {
    if (input.provider !== 'trakt') {
      throw new BadRequestException({
        status: 'error',
        code: 'provider_unsupported',
        message: 'Nesta etapa só é possível importar listas do Trakt.',
      });
    }
    const listUrl = input.listUrl?.trim() ?? '';
    if (!listUrl) {
      throw new BadRequestException({
        status: 'error',
        code: 'list_url_required',
        message: 'Informe a URL da lista Trakt.',
      });
    }

    const resolved = await this.trakt.resolveListUrl(listUrl);
    const external = resolved.externalSource;
    const state = await this.appState.getState();

    const already = state.shelves.find(
      (shelf) =>
        shelf.externalSource?.provider === 'trakt' &&
        (shelf.externalSource.listUrl === external.listUrl ||
          shelf.externalSource.listId === external.listId),
    );
    if (already) {
      throw new ConflictException({
        status: 'error',
        code: 'already_imported',
        message: `Esta lista já está na prateleira “${already.name}”.`,
        shelfId: already.id,
      });
    }

    const areas = input.areas?.length ? input.areas : (['home'] as const);
    const displayName =
      input.displayName?.trim() || external.listName || 'Lista Trakt';
    const shelf: ShelfConfig = {
      id: `shelf-${randomUUID()}`,
      name: displayName,
      mode: 'catalog',
      pageIds: [],
      cards: [],
      areas: [...areas],
      mediaTypes: ['movie', 'series'],
      cardLayout: 'vertical',
      sort: 'trakt',
      limit: 24,
      matchAll: false,
      criteria: defaultShelfCriteria({ localLibraryOnly: false }),
      source: 'both',
      imageSource: 'local-then-tmdb',
      libraryId: null,
      ownPage: false,
      hidden: false,
      position: state.shelves.length,
      disabledAreas: [],
      areaPositions: {},
      optionalFilters: {
        genres: false,
        platforms: false,
        year: false,
        rating: false,
        votes: false,
        language: false,
        country: false,
        certification: false,
        people: false,
        collection: false,
        studios: false,
        awards: false,
      },
      externalSource: {
        ...external,
        listName: displayName,
        nameEditedByUser: Boolean(input.displayName?.trim()),
      },
    };

    await this.appState.patchState({
      shelves: [...state.shelves, shelf],
    });

    if (this.prisma) {
      try {
        await this.prisma.importedList.create({
          data: {
            provider: 'trakt',
            externalId: external.listId,
            listUrl: external.listUrl,
            originalName: external.listName,
            creatorName: external.username,
            contentKind: 'mixed',
            shelfId: shelf.id,
            syncMode: 'manual',
            lastSyncedAt: external.lastSyncedAt
              ? new Date(external.lastSyncedAt)
              : new Date(),
            lastSyncStatus: 'ok',
            itemCount: external.itemCount,
          },
        });
      } catch (error) {
        this.logger.warn(
          `ImportedList row: ${error instanceof Error ? error.message : 'falha'}`,
        );
      }
    }

    return {
      shelfId: shelf.id,
      name: shelf.name,
      externalSource: shelf.externalSource,
      itemCount: resolved.itemCount,
    };
  }
}
