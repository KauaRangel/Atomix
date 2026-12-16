import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type {
  ShelfExternalSource,
  TraktListRef,
  TraktListSnapshot,
} from './trakt.types.js';
import { TraktClientService } from './trakt-client.service.js';
import { TraktListCacheService } from './trakt-list-cache.service.js';
import { parseTraktListUrl } from './trakt-url.js';

@Injectable()
export class TraktService {
  private readonly logger = new Logger(TraktService.name);
  private readonly syncing = new Map<string, Promise<TraktListSnapshot>>();

  constructor(
    private readonly client: TraktClientService,
    private readonly cache: TraktListCacheService,
  ) {}

  /**
   * Valida URL, busca meta+itens (com cache) e devolve dados para o wizard.
   */
  async resolveListUrl(url: string, options?: { force?: boolean }) {
    const parsed = parseTraktListUrl(url);
    if (!parsed.ok) {
      throw new BadRequestException({
        status: 'error',
        code: parsed.code,
        message: parsed.message,
      });
    }
    if (!this.client.isConfigured()) {
      throw new ServiceUnavailableException({
        status: 'error',
        code: 'trakt_not_configured',
        message:
          'A integração Trakt não está configurada. Defina TRAKT_CLIENT_ID no ambiente da API.',
      });
    }

    const snapshot = await this.getSnapshot(parsed.ref, options?.force === true);
    return {
      externalSource: toExternalSource(snapshot),
      listName: snapshot.listName,
      itemCount: snapshot.itemCount,
      itemsPreview: snapshot.items.slice(0, 12).map((item) => ({
        type: item.type,
        tmdbId: item.tmdbId,
        title: item.title,
        year: item.year,
      })),
      lastSyncedAt: snapshot.fetchedAt,
    };
  }

  async getSnapshotForShelf(
    external: ShelfExternalSource,
    options?: { force?: boolean },
  ): Promise<TraktListSnapshot | null> {
    if (external.provider !== 'trakt') {
      return null;
    }
    const parsed = parseTraktListUrl(external.listUrl);
    const ref: TraktListRef = parsed.ok
      ? parsed.ref
      : {
          kind: external.listKind,
          username: external.username,
          listId: external.listId,
          listUrl: external.listUrl,
        };
    try {
      return await this.getSnapshot(ref, options?.force === true);
    } catch (error) {
      const stale = await this.cache.read(ref);
      if (stale) {
        this.logger.warn(
          `Sync Trakt falhou; usando cache anterior (${stale.itemCount} itens).`,
        );
        return stale;
      }
      throw error;
    }
  }

  private async getSnapshot(ref: TraktListRef, force: boolean) {
    const cached = await this.cache.read(ref);
    if (!force && this.cache.isFresh(cached)) {
      return cached!;
    }

    const key = `${ref.kind}:${ref.username ?? '-'}:${ref.listId}`;
    const inflight = this.syncing.get(key);
    if (inflight) {
      return inflight;
    }

    const job = (async () => {
      try {
        const fresh = await this.client.fetchListSnapshot(ref);
        await this.cache.write(fresh);
        return fresh;
      } catch (error) {
        if (cached) {
          this.logger.warn(
            `Falha ao atualizar lista Trakt; preservando cache de ${cached.fetchedAt}.`,
          );
          return cached;
        }
        throw error;
      } finally {
        this.syncing.delete(key);
      }
    })();

    this.syncing.set(key, job);
    return job;
  }
}

function toExternalSource(snapshot: TraktListSnapshot): ShelfExternalSource {
  return {
    provider: 'trakt',
    listUrl: snapshot.ref.listUrl,
    listKind: snapshot.ref.kind,
    username: snapshot.ref.username,
    listId: snapshot.ref.listId,
    listName: snapshot.listName,
    nameEditedByUser: false,
    itemCount: snapshot.itemCount,
    lastSyncedAt: snapshot.fetchedAt,
  };
}
