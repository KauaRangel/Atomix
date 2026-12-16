import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { AppStateService } from '../experience/app-state.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { classifyM3uEntry } from './m3u-classify.js';
import { iterateM3uFile } from './m3u-parser.js';
import { assertPublicHttp, redactUrlForLog } from './public-http.js';
import { iptvMaxImportEntries, iptvUploadMaxBytes } from './iptv-import-config.js';

const FETCH_TIMEOUT_MS = 10 * 60_000;
const MAX_BYTES = iptvUploadMaxBytes();
const UPSERT_BATCH = 200;

type SyncRow = {
  id: string;
  sourceId: string;
  contentType: string;
  name: string;
  groupTitle: string | null;
  tvgId: string | null;
  logoUrl: string | null;
  streamUrl: string;
  season: number | null;
  episode: number | null;
  year: number | null;
  catalogKey: string;
  available: boolean;
};

@Injectable()
export class IptvSyncService {
  private readonly logger = new Logger(IptvSyncService.name);
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly appState: AppStateService,
  ) {}

  maxEntries() {
    return iptvMaxImportEntries();
  }

  sourcesDir() {
    return path.join(this.appState.dataDir(), 'iptv', 'sources');
  }

  sourceFilePath(sourceId: string) {
    return path.join(this.sourcesDir(), `${sourceId}.m3u8`);
  }

  isRunning(sourceId: string) {
    return this.running.has(sourceId);
  }

  /** Dispara sync em segundo plano (não prende a requisição HTTP nem a UI). */
  enqueueSync(sourceId: string, onSuccess?: () => void) {
    if (this.running.has(sourceId)) {
      return;
    }
    void this.syncSource(sourceId)
      .then(() => {
        onSuccess?.();
      })
      .catch((error) => {
        this.logger.warn(
          `Sync IPTV em segundo plano falhou (${sourceId}): ${
            error instanceof Error ? error.message : 'erro'
          }`,
        );
      });
  }

  async syncSource(sourceId: string) {
    if (this.running.has(sourceId)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Esta lista já está sendo sincronizada.',
      });
    }
    const source = await this.prisma.iptvSource.findUnique({ where: { id: sourceId } });
    if (!source) {
      throw new BadRequestException({ status: 'error', message: 'Fonte IPTV não encontrada.' });
    }

    this.running.add(sourceId);
    await this.prisma.iptvSource.update({
      where: { id: sourceId },
      data: { lastSyncStatus: 'running', lastError: null },
    });

    try {
      const filePath = this.sourceFilePath(source.id);
      await mkdir(this.sourcesDir(), { recursive: true });

      if (source.kind === 'url' && source.url?.trim()) {
        await this.downloadPlaylistToFile(source.url.trim(), filePath);
      } else if (source.filePath && source.filePath !== filePath) {
        await copyFile(source.filePath, filePath);
      }

      const stillThere = await this.prisma.iptvSource.findUnique({
        where: { id: source.id },
        select: { id: true },
      });
      if (!stillThere) {
        return source;
      }

      const limit = this.maxEntries();
      const seen = new Set<string>();
      let batch: SyncRow[] = [];
      let stored = 0;
      let scanned = 0;
      let truncated = false;
      let skippedLive = 0;
      let skippedDuplicate = 0;
      const byType = { live: 0, movie: 0, series: 0, unknown: 0 };

      // Marca tudo indisponível; o upsert reativa o que ainda está na lista.
      // Preserva id/tmdbId/identifyStatus (não apaga linhas).
      await this.prisma.iptvEntry.updateMany({
        where: { sourceId: source.id },
        data: { available: false },
      });

      for await (const parsed of iterateM3uFile(filePath)) {
        scanned += 1;
        if (scanned % 2_000 === 0 && !(await this.sourceStillExists(source.id))) {
          break;
        }
        const entry = classifyM3uEntry(parsed);
        if (seen.has(entry.catalogKey)) {
          skippedDuplicate += 1;
          continue;
        }
        seen.add(entry.catalogKey);

        // No teto: ainda aceita filme/série; canais ao vivo são pulados.
        if (stored + batch.length >= limit) {
          if (entry.contentType === 'live' || entry.contentType === 'unknown') {
            skippedLive += 1;
            truncated = true;
            continue;
          }
          truncated = true;
          break;
        }

        byType[entry.contentType] += 1;
        batch.push({
          id: randomUUID(),
          sourceId: source.id,
          contentType: entry.contentType,
          name: entry.name.slice(0, 500),
          groupTitle: entry.groupTitle?.slice(0, 300) ?? null,
          tvgId: entry.tvgId?.slice(0, 200) ?? null,
          logoUrl: entry.logoUrl?.slice(0, 2000) ?? null,
          streamUrl: entry.streamUrl.slice(0, 4000),
          season: entry.season,
          episode: entry.episode,
          year: entry.year,
          catalogKey: entry.catalogKey,
          available: true,
        });
        if (batch.length >= UPSERT_BATCH) {
          await this.upsertEntryBatch(batch);
          stored += batch.length;
          batch = [];
          if (stored % 10_000 === 0) {
            this.logger.log(`IPTV ${source.id}: ${stored} entradas sincronizadas`);
          }
        }
      }

      if (batch.length > 0 && (await this.sourceStillExists(source.id))) {
        await this.upsertEntryBatch(batch);
        stored += batch.length;
        batch = [];
      }

      seen.clear();

      if (!(await this.sourceStillExists(source.id))) {
        return source;
      }

      const summary = `lidos=${scanned} gravados=${stored} (filme=${byType.movie} série=${byType.series} live=${byType.live}) duplicados=${skippedDuplicate} live_pulados=${skippedLive}`;
      const warning = truncated
        ? `Lista truncada no limite de ${limit.toLocaleString('pt-BR')} entradas (ATOMIX_IPTV_MAX_ENTRIES). ${summary}. Filmes/séries têm prioridade sobre canais ao vivo.`
        : null;
      this.logger.log(`IPTV ${source.id}: sync ok — ${summary}${truncated ? ' (truncado)' : ''}`);

      return this.prisma.iptvSource.update({
        where: { id: source.id },
        data: {
          entryCount: stored,
          filePath,
          lastSyncAt: new Date(),
          lastSyncStatus: truncated ? 'truncated' : 'ok',
          lastError: warning,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao sincronizar a lista.';
      this.logger.warn(`Sync IPTV ${source.id}: ${message}`);
      if (await this.sourceStillExists(source.id)) {
        await this.prisma.iptvSource.update({
          where: { id: source.id },
          data: {
            lastSyncAt: new Date(),
            lastSyncStatus: 'error',
            lastError: message.slice(0, 500),
          },
        });
      }
      throw new BadRequestException({
        status: 'error',
        message: humanSyncError(message),
      });
    } finally {
      this.running.delete(sourceId);
    }
  }

  private async sourceStillExists(sourceId: string) {
    const row = await this.prisma.iptvSource.findUnique({
      where: { id: sourceId },
      select: { id: true },
    });
    return Boolean(row);
  }

  /**
   * Upsert por (sourceId, catalogKey): atualiza URL/nome/S-E, reativa available,
   * e preserva tmdbId/identifyStatus/id da linha existente.
   */
  private async upsertEntryBatch(rows: SyncRow[]) {
    if (rows.length === 0) {
      return;
    }
    const values = rows.map(
      (row) => Prisma.sql`(
        ${row.id},
        ${row.sourceId},
        ${row.contentType},
        ${row.name},
        ${row.groupTitle},
        ${row.tvgId},
        ${row.logoUrl},
        ${row.streamUrl},
        ${row.season},
        ${row.episode},
        ${row.year},
        ${row.catalogKey},
        ${row.available},
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      )`,
    );
    await this.prisma.$executeRaw`
      INSERT INTO "IptvEntry" (
        "id",
        "sourceId",
        "contentType",
        "name",
        "groupTitle",
        "tvgId",
        "logoUrl",
        "streamUrl",
        "season",
        "episode",
        "year",
        "catalogKey",
        "available",
        "createdAt",
        "updatedAt"
      )
      VALUES ${Prisma.join(values)}
      ON CONFLICT ("sourceId", "catalogKey") DO UPDATE SET
        "contentType" = EXCLUDED."contentType",
        "name" = EXCLUDED."name",
        "groupTitle" = EXCLUDED."groupTitle",
        "tvgId" = EXCLUDED."tvgId",
        "logoUrl" = EXCLUDED."logoUrl",
        "streamUrl" = EXCLUDED."streamUrl",
        "season" = EXCLUDED."season",
        "episode" = EXCLUDED."episode",
        "year" = COALESCE(EXCLUDED."year", "IptvEntry"."year"),
        "available" = true,
        "updatedAt" = CURRENT_TIMESTAMP
    `;
  }

  async downloadPlaylistToFile(urlText: string, destination: string) {
    let url: URL;
    try {
      url = new URL(normalizePlaylistUrl(urlText));
    } catch {
      throw new Error('URL inválida.');
    }
    await assertPublicHttp(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const tempPath = `${destination}.part`;
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Atomix/1.0 (+iptv-sync)',
          Accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, text/plain, */*',
        },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const declared = Number(response.headers.get('content-length') ?? 0);
      if (Number.isFinite(declared) && declared > MAX_BYTES) {
        throw new Error(
          `Lista M3U grande demais (${formatMb(declared)}). O limite atual é ${formatMb(MAX_BYTES)}.`,
        );
      }
      if (!response.body) {
        throw new Error('Resposta sem corpo.');
      }
      await mkdir(path.dirname(destination), { recursive: true });
      let total = 0;
      const nodeStream = Readable.fromWeb(
        response.body as import('node:stream/web').ReadableStream,
      );
      const counter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          total += chunk.byteLength;
          if (total > MAX_BYTES) {
            callback(
              new Error(
                `Lista M3U grande demais (${formatMb(total)}). O limite atual é ${formatMb(MAX_BYTES)}.`,
              ),
            );
            return;
          }
          callback(null, chunk);
        },
      });
      await pipeline(nodeStream, counter, createWriteStream(tempPath));
      await rename(tempPath, destination);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      const reason = error instanceof Error ? error.message : 'erro';
      throw new Error(`Falha ao baixar ${redactUrlForLog(urlText)}: ${reason}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async saveUploadedPlaylist(sourceId: string, content: string | Buffer) {
    await mkdir(this.sourcesDir(), { recursive: true });
    const filePath = this.sourceFilePath(sourceId);
    await writeFile(filePath, content);
    return filePath;
  }
}

function normalizePlaylistUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.hostname === 'github.com') {
      const match = url.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:raw|blob)\/(.+)$/);
      if (match) {
        const [, owner, repo, rest] = match;
        return `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
      }
    }
  } catch {
    return value;
  }
  return value;
}

function formatMb(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function humanSyncError(message: string) {
  if (message.includes('grande demais') || message.includes('limite')) {
    return message;
  }
  if (message.includes('rede') || message.includes('host') || message.includes('protocolo')) {
    return 'Esta URL não pode ser usada (host privado, inválido ou bloqueado pela checagem de rede).';
  }
  if (message.includes('Falha ao baixar')) {
    return message;
  }
  return 'Não foi possível sincronizar esta lista M3U.';
}
