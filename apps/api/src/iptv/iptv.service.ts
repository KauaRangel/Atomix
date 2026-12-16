import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppStateService } from '../experience/app-state.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { IptvCatalogService } from './iptv-catalog.service.js';
import { IptvIdentifyService } from './iptv-identify.service.js';
import { buildOwnedM3uPlaylist } from './iptv-owned-playlist.js';

import { iptvUploadMaxBytes } from './iptv-import-config.js';

/** Limite configurável (ATOMIX_IPTV_UPLOAD_MAX_BYTES). Upload vai para disco. */
export const IPTV_UPLOAD_MAX_BYTES = iptvUploadMaxBytes();

@Injectable()
export class IptvService implements OnModuleInit {
  private readonly logger = new Logger(IptvService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: IptvCatalogService,
    private readonly identify: IptvIdentifyService,
    private readonly appState: AppStateService,
  ) {}

  async onModuleInit() {
    // Sync interrompido por OOM/kill não pode ficar preso em "running".
    const stuck = await this.prisma.iptvSource.updateMany({
      where: { lastSyncStatus: { in: ['running', 'queued'] } },
      data: {
        lastSyncStatus: 'error',
        lastError:
          'Sincronização interrompida (processo reiniciado). Remova a lista ou sincronize de novo.',
      },
    });
    if (stuck.count > 0) {
      this.logger.warn(`IPTV: ${stuck.count} fonte(s) com sync interrompido marcadas como erro.`);
    }
    await this.promoteLegacySourcesToOwned();
  }

  /**
   * Transição segura: listas url/file antigas passam a ser listas próprias.
   * Mantém as IptvEntry (streamUrl) e remove dependência operacional da origem.
   */
  private async promoteLegacySourcesToOwned() {
    const legacy = await this.prisma.iptvSource.findMany({
      where: { kind: { in: ['url', 'file'] } },
      select: { id: true, name: true, kind: true, url: true },
    });
    if (legacy.length === 0) {
      return;
    }
    for (const source of legacy) {
      await this.prisma.iptvSource.update({
        where: { id: source.id },
        data: {
          kind: 'managed',
          // Origem deixa de ser espelho sincronizável; histórico fica em IptvImportRun.
          url: null,
          filePath: null,
          lastSyncStatus: source.kind === 'url' || source.kind === 'file' ? 'ok' : null,
          lastError: null,
        },
      });
      try {
        await this.rebuildOwnedPlaylist(source.id);
      } catch (error) {
        this.logger.warn(
          `Lista própria "${source.name}": M3U derivado não regenerado (${error instanceof Error ? error.message : 'erro'}).`,
        );
      }
    }
    this.logger.log(
      `IPTV: ${legacy.length} lista(s) url/file convertida(s) em listas próprias Atomix (entradas preservadas).`,
    );
  }

  /**
   * Somente listas próprias Atomix — a origem M3U nunca aparece aqui.
   * Inclui contagens para a tela principal (conteúdos / disponíveis).
   */
  async listSources() {
    const sources = await this.prisma.iptvSource.findMany({
      where: { kind: 'managed' },
      orderBy: { createdAt: 'asc' },
    });
    return Promise.all(
      sources.map(async (source) => {
        const [contentCount, availableCount, pendingIdentify] = await Promise.all([
          this.prisma.iptvEntry.count({
            where: {
              sourceId: source.id,
              available: true,
              hidden: false,
              OR: [
                { contentType: 'live' },
                { contentType: { in: ['movie', 'series'] }, tmdbId: { not: null } },
              ],
            },
          }),
          this.prisma.iptvEntry.count({
            where: {
              sourceId: source.id,
              available: true,
              hidden: false,
              OR: [
                { integrityStatus: 'ok' },
                { integrityStatus: null },
              ],
            },
          }),
          this.prisma.iptvEntry.count({
            where: {
              sourceId: source.id,
              available: true,
              hidden: false,
              contentType: { in: ['movie', 'series'] },
              tmdbId: null,
            },
          }),
        ]);
        return {
          ...source,
          contentCount,
          availableCount,
          pendingIdentify,
          playbackSourceCount: source.entryCount,
        };
      }),
    );
  }

  async getSource(id: string) {
    const source = await this.prisma.iptvSource.findUnique({ where: { id } });
    if (!source || source.kind !== 'managed') {
      throw new NotFoundException({ status: 'error', message: 'Lista própria não encontrada.' });
    }
    return source;
  }

  /** Cria lista própria Atomix (sem depender de URL/arquivo externo para reprodução). */
  async createManagedList(input: { name: string; enabled?: boolean }) {
    const name = input.name.trim() || 'Minha lista';
    const source = await this.prisma.iptvSource.create({
      data: {
        name,
        kind: 'managed',
        enabled: input.enabled !== false,
        lastSyncStatus: null,
        lastError: null,
        entryCount: 0,
      },
    });
    await this.rebuildOwnedPlaylist(source.id).catch(() => undefined);
    return source;
  }

  /**
   * @deprecated Listas originais não são mais cadastradas. Use lista própria + importação.
   */
  async createUrlSource(_input: { name: string; url: string; enabled?: boolean }) {
    throw new BadRequestException({
      status: 'error',
      message:
        'A lista original não é cadastrada no Atomix. Crie uma lista própria e importe a URL nela.',
    });
  }

  /**
   * @deprecated Upload avulso não cria lista permanente. Use lista própria + import/file.
   */
  async importFileSource(_input: { name: string; content: string | Buffer; enabled?: boolean }) {
    throw new BadRequestException({
      status: 'error',
      message:
        'O arquivo M3U é só fonte temporária de importação. Crie uma lista própria e importe o arquivo nela.',
    });
  }

  async updateSource(
    id: string,
    patch: { name?: string; enabled?: boolean },
  ) {
    await this.getSource(id);
    const data: { name?: string; enabled?: boolean } = {};
    if (typeof patch.name === 'string' && patch.name.trim()) {
      data.name = patch.name.trim();
    }
    if (typeof patch.enabled === 'boolean') {
      data.enabled = patch.enabled;
    }
    return this.prisma.iptvSource.update({ where: { id }, data });
  }

  async deleteSource(id: string) {
    await this.getSource(id);
    await this.prisma.iptvSource.delete({ where: { id } });
    return { status: 'ok' as const };
  }

  /** Sync da origem externa não se aplica a listas próprias. */
  async syncSource(_id: string) {
    throw new BadRequestException({
      status: 'error',
      message:
        'Listas próprias não sincronizam a origem. Use Importar para novas fontes ou Nova varredura nas URLs já importadas.',
    });
  }

  /**
   * Regenera o arquivo M3U da lista própria a partir do banco (fonte de verdade).
   * Não usa nem copia a playlist original do usuário.
   */
  async rebuildOwnedPlaylist(sourceId: string) {
    const source = await this.getSource(sourceId);
    const entries = await this.prisma.iptvEntry.findMany({
      where: { sourceId, available: true, hidden: false },
      orderBy: [{ contentType: 'asc' }, { name: 'asc' }, { season: 'asc' }, { episode: 'asc' }],
      select: {
        name: true,
        streamUrl: true,
        groupTitle: true,
        tvgId: true,
        logoUrl: true,
        season: true,
        episode: true,
      },
    });
    const body = buildOwnedM3uPlaylist(entries, { listName: source.name });
    const dir = path.join(this.appState.dataDir(), 'iptv', 'owned');
    await mkdir(dir, { recursive: true });
    const filePath = path.join(dir, `${sourceId}.m3u8`);
    await writeFile(filePath, body, 'utf8');
    // filePath aponta para o M3U derivado Atomix — nunca para o arquivo original do usuário.
    await this.prisma.iptvSource.update({
      where: { id: sourceId },
      data: { filePath, entryCount: entries.length },
    });
    return { filePath, entryCount: entries.length };
  }

  async getOwnedPlaylistText(sourceId: string) {
    await this.getSource(sourceId);
    await this.rebuildOwnedPlaylist(sourceId);
    const entries = await this.prisma.iptvEntry.findMany({
      where: { sourceId, available: true, hidden: false },
      orderBy: [{ contentType: 'asc' }, { name: 'asc' }, { season: 'asc' }, { episode: 'asc' }],
      select: {
        name: true,
        streamUrl: true,
        groupTitle: true,
        tvgId: true,
        logoUrl: true,
        season: true,
        episode: true,
      },
    });
    const source = await this.getSource(sourceId);
    return buildOwnedM3uPlaylist(entries, { listName: source.name });
  }

  channels(query: { q?: string; group?: string; limit?: number }) {
    return this.catalog.liveChannels(query);
  }

  async updateEntry(
    id: string,
    patch: { contentType?: 'live' | 'movie' | 'series' | 'unknown'; name?: string },
  ) {
    const entry = await this.prisma.iptvEntry.findUnique({ where: { id } });
    if (!entry) {
      throw new NotFoundException({ status: 'error', message: 'Entrada não encontrada.' });
    }
    const typeChanged =
      patch.contentType &&
      patch.contentType !== entry.contentType &&
      (patch.contentType === 'movie' || patch.contentType === 'series');
    return this.prisma.iptvEntry.update({
      where: { id },
      data: {
        ...(patch.contentType ? { contentType: patch.contentType } : {}),
        ...(patch.name?.trim() ? { name: patch.name.trim().slice(0, 500) } : {}),
        // Recoloca na fila de identificação ao corrigir o tipo manualmente.
        ...(typeChanged && entry.tmdbId == null ? { identifyStatus: null } : {}),
      },
    });
  }

  async getEntry(id: string) {
    const entry = await this.prisma.iptvEntry.findUnique({
      where: { id },
      include: { source: true },
    });
    if (
      !entry ||
      !entry.available ||
      entry.hidden ||
      !entry.source.enabled ||
      entry.source.kind !== 'managed'
    ) {
      throw new NotFoundException({ status: 'error', message: 'Canal ou título IPTV indisponível.' });
    }
    return entry;
  }

  identifyPending(options: { retryMisses?: boolean; moviesOnly?: boolean; seriesOnly?: boolean } = {}) {
    return this.identify.enrichPending(undefined, options);
  }

  startMovieReprocess(sourceId?: string) {
    return this.identify.startMovieReprocess(sourceId);
  }

  assignEntryTmdb(entryId: string, tmdbId: number) {
    return this.identify.assignTmdbToEntry(entryId, tmdbId);
  }

  async identificationStats() {
    const vodWhere = {
      available: true,
      contentType: { in: ['movie', 'series'] },
      source: { enabled: true },
    };
    const [available, byType, withTmdb, miss, conflict, pending] = await Promise.all([
      this.prisma.iptvEntry.count({
        where: { available: true, source: { enabled: true } },
      }),
      this.prisma.iptvEntry.groupBy({
        by: ['contentType'],
        where: { available: true, source: { enabled: true } },
        _count: { _all: true },
      }),
      this.prisma.iptvEntry.count({
        where: { ...vodWhere, tmdbId: { not: null } },
      }),
      this.prisma.iptvEntry.count({
        where: { ...vodWhere, tmdbId: null, identifyStatus: 'miss' },
      }),
      this.prisma.iptvEntry.count({
        where: { ...vodWhere, identifyStatus: 'conflict' },
      }),
      this.prisma.iptvEntry.count({
        where: { ...vodWhere, tmdbId: null, identifyStatus: null },
      }),
    ]);
    const typeCounts = Object.fromEntries(
      byType.map((row) => [row.contentType, row._count._all]),
    );
    return {
      available,
      byType: typeCounts,
      vodIdentified: withTmdb,
      vodPending: pending,
      vodMiss: miss,
      vodConflict: conflict,
      vodMovies: typeCounts.movie ?? 0,
      vodSeries: typeCounts.series ?? 0,
      live: typeCounts.live ?? 0,
    };
  }

}
