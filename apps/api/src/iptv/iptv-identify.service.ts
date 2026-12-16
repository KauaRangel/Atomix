import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { CatalogService } from '../catalog/catalog.service.js';
import { AppStateService } from '../experience/app-state.service.js';
import { ensureIptvSchema } from './iptv-ensure-schema.js';
import {
  cleanTitle,
  imdbIdFrom,
  normalizeTitle,
  tmdbIdFrom,
} from '../library/filename-parse.js';
import { pickConfidentMatch } from '../library/identify.js';
import type { ActivityTask } from '../library/segment-store.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { classifyM3uEntry } from './m3u-classify.js';
import { IptvPosterPathCache } from './iptv-poster-cache.js';
import {
  evaluatePosterEvidence,
  methodFromTitleMatch,
  normalizePosterPath,
  type IdentifyConfidence,
  type IdentifyMethod,
  type PosterCandidate,
} from './iptv-poster-match.js';
import {
  buildMovieSearchQueries,
  pickMovieMatch,
  type MovieCandidate,
} from './iptv-movie-match.js';
import { seriesDisplayTitle, seriesGroupKey } from './iptv-series-title.js';
import {
  buildIdentifyDiagnostics,
  formatIdentifyDiagnostics,
  type IdentifyDiagnostics,
} from './iptv-identify-diagnostics.js';
import { analyzeLogoUrl, movieYearFromM3uName, tmdbPosterPathFromUrl } from './tmdb-logo-path.js';

const BATCH_GROUPS = 40;

export type MovieReprocessReport = {
  analyzed: number;
  identified: number;
  byPoster: number;
  byAltTitle: number;
  byNameYear: number;
  byName: number;
  stillPending: number;
  needsReview: number;
  errors: number;
  methods: Record<string, number>;
};

type ResolveOk = {
  status: 'ok';
  match: { tmdbId: number; year: string | null; title?: string };
  method: IdentifyMethod;
  confidence: IdentifyConfidence;
  diagnostics?: IdentifyDiagnostics;
};

type ResolveResult =
  | ResolveOk
  | { status: 'miss'; match: null; diagnostics?: IdentifyDiagnostics }
  | { status: 'ambiguous'; match: null; reason: string; diagnostics?: IdentifyDiagnostics }
  | { status: 'error'; match: null; diagnostics?: IdentifyDiagnostics };

@Injectable()
export class IptvIdentifyService implements OnModuleInit {
  private readonly logger = new Logger(IptvIdentifyService.name);
  private running = false;
  private readonly posterCache: IptvPosterPathCache;

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly appState: AppStateService,
    private readonly moduleRef: ModuleRef,
  ) {
    this.posterCache = new IptvPosterPathCache(this.appState.dataDir());
  }

  async onModuleInit() {
    await ensureIptvSchema(this.prisma, this.logger);
  }

  /**
   * Enfileira reidentificação dos filmes M3U pendentes (miss/ambiguous/null)
   * sem reimportar a lista. Preserva streamUrl e demais dados.
   */
  async startMovieReprocess(sourceId?: string) {
    const { SegmentTaskService } = await import('../library/segment-task.service.js');
    const tasks = this.moduleRef.get(SegmentTaskService, { strict: false });
    const task = await tasks.enqueue({
      type: 'iptv-identify-movies',
      name: sourceId
        ? 'Reidentificar filmes M3U pendentes (lista)'
        : 'Reidentificar filmes M3U pendentes',
      libraryId: null,
      itemId: sourceId ?? null,
      seriesKey: sourceId ?? 'all',
    });
    return { ok: true, taskId: task.id, status: task.status };
  }

  async runMovieReprocessTask(task: ActivityTask, signal: AbortSignal) {
    const sourceId = task.itemId || undefined;
    const sourceFilter = {
      enabled: true,
      ...(sourceId ? { id: sourceId } : {}),
    };
    const feedFilter = { OR: [{ feedId: null }, { feed: { enabled: true } }] };
    const moviePendingWhere = {
      available: true,
      contentType: 'movie' as const,
      tmdbId: null,
      source: sourceFilter,
      ...feedFilter,
    };

    // Reabre miss/ambiguous para a nova pontuação (não apaga streams).
    await this.prisma.iptvEntry.updateMany({
      where: {
        ...moviePendingWhere,
        identifyStatus: { in: ['miss', 'ambiguous', 'low_confidence'] },
      },
      data: { identifyStatus: null, identifyMethod: null, identifyConfidence: null },
    });

    const movieTotal = await this.prisma.iptvEntry.count({
      where: { ...moviePendingWhere, identifyStatus: null },
    });
    const seriesTotal = await this.prisma.iptvEntry.count({
      where: {
        available: true,
        contentType: 'series',
        tmdbId: null,
        source: sourceFilter,
        ...feedFilter,
        identifyStatus: null,
      },
    });
    const total = movieTotal + seriesTotal;
    task.total = total;
    task.processed = 0;
    task.progress = 0;
    task.result = null;

    const report: MovieReprocessReport = {
      analyzed: 0,
      identified: 0,
      byPoster: 0,
      byAltTitle: 0,
      byNameYear: 0,
      byName: 0,
      stillPending: 0,
      needsReview: 0,
      errors: 0,
      methods: {},
    };

    const applyRound = async (
      result: Awaited<ReturnType<IptvIdentifyService['enrichPending']>>,
      label: string,
      round: number,
    ) => {
      const batch = result.updated + result.missed + result.ambiguous + result.errors;
      report.analyzed += batch;
      report.identified += result.updated;
      report.needsReview += result.ambiguous;
      report.errors += result.errors;
      for (const [method, count] of Object.entries(result.methods ?? {})) {
        report.methods[method] = (report.methods[method] ?? 0) + count;
        if (method === 'poster_exact' || method === 'poster_title') {
          report.byPoster += count;
        } else if (method === 'alt_title') {
          report.byAltTitle += count;
        } else if (method === 'name_year') {
          report.byNameYear += count;
        } else if (method === 'name' || method === 'external_id') {
          report.byName += count;
        }
      }
      task.processed = Math.min(Math.max(total, report.analyzed), report.analyzed);
      task.progress =
        total > 0 ? Math.min(99, Math.round((report.analyzed / Math.max(total, 1)) * 100)) : 100;
      task.currentFile = `${label} rodada ${round + 1}: +${result.updated}`;
      task.summary = {
        eligible: total,
        analyzed: report.analyzed,
        introDetected: report.identified,
        creditsDetected: report.byPoster,
        inconclusive: report.byNameYear + report.byName + report.byAltTitle,
        notFound: report.stillPending,
        failed: report.errors,
        manualPreserved: report.needsReview,
        durationSeconds: task.summary?.durationSeconds ?? null,
        totalFound: total,
        imported: report.analyzed,
        identified: report.identified,
        pendingIdentify: report.stillPending,
        identifyFailed: report.errors + report.needsReview,
        byPoster: report.byPoster,
        byNameYear: report.byNameYear,
        byName: report.byName + report.byAltTitle,
      } as ActivityTask['summary'];
      const { SegmentStoreService } = await import('../library/segment-store.service.js');
      const store = this.moduleRef.get(SegmentStoreService, { strict: false });
      await store.saveTask(task);
      return batch;
    };

    // Séries primeiro (1 busca por grupo), depois filmes.
    await this.prisma.iptvEntry.updateMany({
      where: {
        available: true,
        contentType: 'series',
        tmdbId: null,
        identifyStatus: { in: ['miss', 'ambiguous', 'low_confidence'] },
        source: { enabled: true, ...(sourceId ? { id: sourceId } : {}) },
      },
      data: { identifyStatus: null, identifyMethod: null, identifyConfidence: null },
    });

    for (let round = 0; round < 40; round++) {
      if (signal.aborted) break;
      const result = await this.enrichPending(60, {
        seriesOnly: true,
        sourceId,
      });
      if (result.skipped) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      if ((await applyRound(result, 'Séries', round)) === 0) break;
    }

    // Até 50×80 = 4000 filmes por tarefa — cobre listas grandes sem um único enrichPending(80).
    for (let round = 0; round < 50; round++) {
      if (signal.aborted) break;
      const result = await this.enrichPending(80, {
        moviesOnly: true,
        retryMisses: false,
        sourceId,
      });
      if (result.skipped) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      if ((await applyRound(result, 'Filmes', round)) === 0) break;
    }

    report.stillPending = await this.prisma.iptvEntry.count({
      where: {
        available: true,
        contentType: { in: ['movie', 'series'] },
        tmdbId: null,
        source: { enabled: true, ...(sourceId ? { id: sourceId } : {}) },
        OR: [{ feedId: null }, { feed: { enabled: true } }],
      },
    });

    task.progress = 100;
    task.processed = report.analyzed;
    task.total = Math.max(total, report.analyzed);
    task.currentFile = null;
    task.summary = {
      eligible: total,
      analyzed: report.analyzed,
      introDetected: report.identified,
      creditsDetected: report.byPoster,
      inconclusive: report.byNameYear + report.byName + report.byAltTitle,
      notFound: report.stillPending,
      failed: report.errors,
      manualPreserved: report.needsReview,
      durationSeconds: task.summary?.durationSeconds ?? null,
      totalFound: total,
      imported: report.analyzed,
      identified: report.identified,
      pendingIdentify: report.stillPending,
      identifyFailed: report.errors + report.needsReview,
      byPoster: report.byPoster,
      byNameYear: report.byNameYear,
      byName: report.byName + report.byAltTitle,
    } as ActivityTask['summary'];
    task.result = [
      `Analisados: ${report.analyzed}`,
      `Identificados: ${report.identified}`,
      `Por imagem: ${report.byPoster}`,
      `Por título alternativo: ${report.byAltTitle}`,
      `Por nome+ano: ${report.byNameYear}`,
      `Por nome: ${report.byName}`,
      `Ainda pendentes: ${report.stillPending}`,
      `Revisão: ${report.needsReview}`,
    ].join(' · ');

    return report;
  }

  async enrichPending(
    limit = BATCH_GROUPS,
    options: {
      retryMisses?: boolean;
      seriesOnly?: boolean;
      moviesOnly?: boolean;
      sourceId?: string;
    } = {},
  ) {
    if (this.running) {
      return {
        skipped: true,
        updated: 0,
        missed: 0,
        ambiguous: 0,
        errors: 0,
        reclassified: 0,
        methods: {} as Record<string, number>,
      };
    }
    this.running = true;
    let updated = 0;
    let missed = 0;
    let ambiguous = 0;
    let errors = 0;
    const methods: Record<string, number> = {};
    try {
      const reclassified = options.moviesOnly ? 0 : await this.reclassifyMistypedLive();
      if (options.retryMisses) {
        const cleared = await this.prisma.iptvEntry.updateMany({
          where: {
            available: true,
            tmdbId: null,
            identifyStatus: { in: ['miss', 'ambiguous', 'low_confidence'] },
            contentType: {
              in: options.moviesOnly
                ? ['movie']
                : options.seriesOnly
                  ? ['series']
                  : ['movie', 'series'],
            },
            source: {
              enabled: true,
              ...(options.sourceId ? { id: options.sourceId } : {}),
            },
          },
          data: { identifyStatus: null, identifyMethod: null, identifyConfidence: null },
        });
        this.logger.log(
          `Identify IPTV: reabrindo ${cleared.count} registro(s) marcados para revisão`,
        );
      }

      const pendingBase = {
        available: true as const,
        tmdbId: null,
        identifyStatus: null,
        source: {
          enabled: true,
          ...(options.sourceId ? { id: options.sourceId } : {}),
        },
        OR: [{ feedId: null }, { feed: { enabled: true } }],
      };

      // Séries primeiro e com lote próprio — não competem com milhares de filmes.
      const seriesPending = options.moviesOnly
        ? []
        : await this.prisma.iptvEntry.findMany({
        where: { ...pendingBase, contentType: 'series' },
        take: Math.max(limit * 100, 1_000),
        orderBy: { updatedAt: 'desc' },
      });

      const seriesGroups = new Map<
        string,
        {
          sourceId: string;
          groupKey: string;
          title: string;
          year: number | null;
          sample: {
            id: string;
            name: string;
            groupTitle: string | null;
            sourceId: string;
          };
          hints: string[];
        }
      >();

      for (const entry of seriesPending) {
        const title = seriesTitleFromEntry(entry);
        if (normalizeTitle(title).length < 2) {
          await this.markEntries([entry.id], {
            identifyStatus: 'miss',
            identifyMethod: null,
            identifyConfidence: null,
          });
          missed += 1;
          continue;
        }
        const groupKey = seriesGroupKey(entry.name, entry.groupTitle);
        const mapKey = `${entry.sourceId}::${groupKey}`;
        const hints = [
          entry.name,
          tvgNameFromAttrs(entry.rawAttrs),
          entry.groupTitle,
          entry.tvgId,
        ].filter((value): value is string => Boolean(value?.trim()));
        const group = seriesGroups.get(mapKey) ?? {
          sourceId: entry.sourceId,
          groupKey,
          title,
          year: entry.year,
          sample: {
            id: entry.id,
            name: entry.name,
            groupTitle: entry.groupTitle,
            sourceId: entry.sourceId,
          },
          hints: [] as string[],
        };
        group.year = group.year ?? entry.year;
        group.hints.push(...hints);
        seriesGroups.set(mapKey, group);
      }

      // Orçamento: em seriesOnly, usa o limit inteiro para grupos de série.
      const seriesBudget = options.moviesOnly
        ? 0
        : options.seriesOnly
          ? Math.max(1, limit)
          : Math.max(1, Math.ceil(limit * 0.7));
      let seriesDone = 0;

      for (const group of seriesGroups.values()) {
        if (seriesDone >= seriesBudget) {
          break;
        }
        seriesDone += 1;

        // Reaproveita TMDB já gravado em outro episódio do mesmo grupo.
        const siblings = await this.seriesGroupEntries(group.sample);
        const knownIds = [
          ...new Set(
            siblings
              .map((item) => item.tmdbId)
              .filter((id): id is number => typeof id === 'number' && id > 0),
          ),
        ];
        if (knownIds.length === 1) {
          const tmdbId = knownIds[0]!;
          const count = await this.applyTmdbToEntries(
            siblings.map((item) => item.id),
            tmdbId,
            group.year,
            'name',
            'high',
          );
          this.catalog.prepareTitles([{ type: 'series', id: tmdbId }]);
          updated += count;
          continue;
        }
        if (knownIds.length > 1) {
          await this.markEntries(
            siblings.map((item) => item.id),
            {
              identifyStatus: 'conflict',
              identifyMethod: null,
              identifyConfidence: null,
            },
          );
          ambiguous += siblings.length;
          continue;
        }

        // Mesmo mecanismo do identify sob demanda / manual: searchSeries + pickConfidentMatch.
        // Capa M3U NÃO entra como prova de identificação de série.
        const outcome = await this.resolveMatch(
          'series',
          group.title,
          group.year,
          group.hints,
          null,
        );
        const ids = siblings.map((item) => item.id);
        const applied = await this.applyResolve(ids, group.year, outcome, {
          prepareType: 'series',
        });
        if (applied.updated > 0) {
          if (outcome.status === 'ok') {
            methods[outcome.method] = (methods[outcome.method] ?? 0) + applied.updated;
          }
          this.logger.debug(
            `Identify IPTV ok série="${group.title}" tmdb=${outcome.status === 'ok' ? outcome.match.tmdbId : '-'} method=${outcome.status === 'ok' ? outcome.method : '-'} episódios=${applied.updated}`,
          );
        } else if (outcome.status === 'miss') {
          this.logger.debug(`Identify IPTV miss série="${group.title}"`);
        } else if (outcome.status === 'ambiguous') {
          this.logger.debug(
            `Identify IPTV ambígua série="${group.title}": ${'reason' in outcome ? outcome.reason : ''}`,
          );
        }
        updated += applied.updated;
        missed += applied.missed;
        ambiguous += applied.ambiguous;
        errors += applied.errors;
      }

      let moviesDone = 0;
      if (!options.seriesOnly) {
        const movieBudget = options.moviesOnly
          ? Math.max(1, limit)
          : Math.max(1, limit - Math.min(seriesBudget, seriesDone));
        const moviePending = await this.prisma.iptvEntry.findMany({
          where: { ...pendingBase, contentType: 'movie' },
          take: Math.max(movieBudget * 4, 200),
          orderBy: { updatedAt: 'desc' },
        });

        for (const entry of moviePending) {
          if (moviesDone >= movieBudget) {
            break;
          }
          moviesDone += 1;
          const title = movieSearchTitle(
            tvgNameFromAttrs(entry.rawAttrs) || entry.name,
            entry.groupTitle,
          );
          if (normalizeTitle(title).length < 2) {
            await this.markEntries([entry.id], {
              identifyStatus: 'miss',
              identifyMethod: null,
              identifyConfidence: null,
            });
            missed += 1;
            continue;
          }
          const year = movieYearFromM3uName(entry.name) ?? entry.year;
          const hints = [
            entry.name,
            tvgNameFromAttrs(entry.rawAttrs),
            entry.groupTitle,
            entry.tvgId,
          ].filter((value): value is string => Boolean(value?.trim()));
          const outcome = await this.resolveMatch(
            'movie',
            title,
            year,
            hints,
            tmdbPosterPathFromUrl(entry.logoUrl),
            entry.logoUrl,
          );
          const applied = await this.applyResolve([entry.id], year, outcome, {
            prepareType: 'movie',
          });
          if (outcome.diagnostics) {
            this.logger.debug(
              `Identify IPTV diagnóstico\n${formatIdentifyDiagnostics(outcome.diagnostics)}`,
            );
          }
          if (applied.updated && outcome.status === 'ok') {
            methods[outcome.method] = (methods[outcome.method] ?? 0) + 1;
            this.logger.debug(
              `Identify IPTV ok filme="${title}" tmdb=${outcome.match.tmdbId} method=${outcome.method}`,
            );
          } else if (outcome.status === 'miss') {
            this.logger.debug(
              `Identify IPTV miss filme="${title}" year=${year ?? '-'}`,
            );
          }
          updated += applied.updated;
          missed += applied.missed;
          ambiguous += applied.ambiguous;
          errors += applied.errors;
        }
      }

      this.logger.log(
        `Identify IPTV: atualizados=${updated} miss=${missed} ambiguous=${ambiguous} erros_rede=${errors} reclassificados=${reclassified} (séries=${seriesDone} filmes=${moviesDone})`,
      );
      return { skipped: false, updated, missed, ambiguous, errors, reclassified, methods };
    } finally {
      this.running = false;
    }
  }

  async identifyEntryById(entryId: string): Promise<{
    tmdbId: number | null;
    status: 'ok' | 'miss' | 'error' | 'skipped' | 'conflict' | 'ambiguous';
    method?: IdentifyMethod | null;
    confidence?: IdentifyConfidence | null;
  }> {
    const entry = await this.prisma.iptvEntry.findFirst({
      where: {
        id: entryId,
        available: true,
        contentType: { in: ['movie', 'series'] },
        source: { enabled: true },
      },
    });
    if (!entry) {
      return { tmdbId: null, status: 'skipped' };
    }

    if (entry.contentType === 'series') {
      const group = await this.seriesGroupEntries(entry);
      const knownIds = [
        ...new Set(
          group
            .map((item) => item.tmdbId)
            .filter((id): id is number => typeof id === 'number' && id > 0),
        ),
      ];
      if (knownIds.length > 1) {
        await this.markEntries(
          group.map((item) => item.id),
          {
            identifyStatus: 'conflict',
            identifyMethod: null,
            identifyConfidence: null,
          },
        );
        this.logger.warn(
          `Identify IPTV conflito no grupo "${seriesDisplayTitle(entry.name, entry.groupTitle)}": tmdbIds=${knownIds.join(',')}`,
        );
        return { tmdbId: null, status: 'conflict' };
      }
      if (knownIds.length === 1) {
        const tmdbId = knownIds[0]!;
        await this.applyTmdbToEntries(
          group.map((item) => item.id),
          tmdbId,
          entry.year,
          'manual',
          'high',
        );
        return { tmdbId, status: 'ok', method: 'manual', confidence: 'high' };
      }
    } else if (entry.tmdbId != null && entry.tmdbId > 0) {
      return {
        tmdbId: entry.tmdbId,
        status: 'ok',
        method: (entry.identifyMethod as IdentifyMethod | null) ?? null,
        confidence: (entry.identifyConfidence as IdentifyConfidence | null) ?? null,
      };
    }

    const type = entry.contentType === 'series' ? 'series' : 'movie';
    const title =
      type === 'series'
        ? seriesTitleFromEntry(entry)
        : movieSearchTitle(entry.name, entry.groupTitle);
    const year =
      type === 'movie'
        ? movieYearFromM3uName(entry.name) ?? entry.year
        : entry.year;
    const hints = [
      entry.name,
      tvgNameFromAttrs(entry.rawAttrs),
      entry.groupTitle,
      entry.tvgId,
    ].filter((value): value is string => Boolean(value?.trim()));
    // Séries: capa M3U não prova identidade TMDB. Filmes: poster continua como evidência.
    const posterPath =
      type === 'series' ? null : tmdbPosterPathFromUrl(entry.logoUrl);

    if (normalizeTitle(title).length < 2) {
      await this.markEntries([entry.id], {
        identifyStatus: 'miss',
        identifyMethod: null,
        identifyConfidence: null,
      });
      return { tmdbId: null, status: 'miss' };
    }

    const outcome = await this.resolveMatch(
      type,
      title,
      year,
      hints,
      posterPath,
      entry.logoUrl,
    );
    const ids =
      type === 'series'
        ? (await this.seriesGroupEntries(entry)).map((item) => item.id)
        : [entry.id];

    if (outcome.diagnostics) {
      this.logger.debug(
        `Identify IPTV diagnóstico\n${formatIdentifyDiagnostics(outcome.diagnostics)}`,
      );
    }

    if (outcome.status === 'error') {
      return { tmdbId: null, status: 'error' };
    }
    if (outcome.status === 'ambiguous') {
      await this.markEntries(ids, {
        identifyStatus: 'ambiguous',
        identifyMethod: null,
        identifyConfidence: null,
      });
      return { tmdbId: null, status: 'ambiguous' };
    }
    if (outcome.status === 'miss' || !outcome.match) {
      await this.markEntries(ids, {
        identifyStatus: 'miss',
        identifyMethod: null,
        identifyConfidence: null,
      });
      return { tmdbId: null, status: 'miss' };
    }

    await this.applyTmdbToEntries(
      ids,
      outcome.match.tmdbId,
      year ?? (outcome.match.year ? Number(outcome.match.year) : null),
      outcome.method,
      outcome.confidence,
    );
    this.catalog.prepareTitles([{ type, id: outcome.match.tmdbId }]);
    if (posterPath) {
      await this.posterCache.set(posterPath, {
        type,
        tmdbId: outcome.match.tmdbId,
        method: outcome.method,
        title: outcome.match.title,
      });
    }
    this.logger.log(
      `Identify IPTV sob demanda: "${title}" → tmdb=${outcome.match.tmdbId} method=${outcome.method} (entradas=${ids.length})`,
    );
    return {
      tmdbId: outcome.match.tmdbId,
      status: 'ok',
      method: outcome.method,
      confidence: outcome.confidence,
    };
  }

  async assignTmdbToEntry(
    entryId: string,
    tmdbId: number,
  ): Promise<{ tmdbId: number; updated: number }> {
    if (!(tmdbId > 0)) {
      throw new Error('TMDB ID inválido');
    }
    const entry = await this.prisma.iptvEntry.findFirst({
      where: {
        id: entryId,
        available: true,
        contentType: { in: ['movie', 'series'] },
        source: { enabled: true },
      },
    });
    if (!entry) {
      throw new Error('Entrada IPTV não encontrada');
    }
    const type = entry.contentType === 'series' ? 'series' : 'movie';
    const remote =
      type === 'series'
        ? await this.catalog.getSeries(tmdbId)
        : await this.catalog.getMovie(tmdbId);
    if (!remote) {
      throw new Error('Título não encontrado no TMDB');
    }
    const ids =
      type === 'series'
        ? (await this.seriesGroupEntries(entry)).map((item) => item.id)
        : [entry.id];
    const year = remote.year ? Number(remote.year) : entry.year;
    const updated = await this.applyTmdbToEntries(ids, tmdbId, year, 'manual', 'high');
    const posterPath = tmdbPosterPathFromUrl(entry.logoUrl);
    if (posterPath) {
      await this.posterCache.set(posterPath, {
        type,
        tmdbId,
        method: 'manual',
        title: remote.title,
      });
    }
    this.catalog.prepareTitles([{ type, id: tmdbId }]);
    this.logger.log(
      `Identify IPTV manual: "${seriesDisplayTitle(entry.name, entry.groupTitle) || entry.name}" → tmdb=${tmdbId} (entradas=${updated})`,
    );
    return { tmdbId, updated };
  }

  private async applyResolve(
    ids: string[],
    year: number | null,
    outcome: ResolveResult,
    options: { prepareType?: 'movie' | 'series' } = {},
  ): Promise<{ updated: number; missed: number; ambiguous: number; errors: number }> {
    if (outcome.status === 'error') {
      return { updated: 0, missed: 0, ambiguous: 0, errors: 1 };
    }
    if (outcome.status === 'ambiguous') {
      await this.markEntries(ids, {
        identifyStatus: 'ambiguous',
        identifyMethod: null,
        identifyConfidence: null,
      });
      return { updated: 0, missed: 0, ambiguous: ids.length, errors: 0 };
    }
    if (outcome.status === 'miss' || !outcome.match) {
      await this.markEntries(ids, {
        identifyStatus: 'miss',
        identifyMethod: null,
        identifyConfidence: null,
      });
      return { updated: 0, missed: ids.length, ambiguous: 0, errors: 0 };
    }
    const count = await this.applyTmdbToEntries(
      ids,
      outcome.match.tmdbId,
      year ?? (outcome.match.year ? Number(outcome.match.year) : null),
      outcome.method,
      outcome.confidence,
    );
    if (options.prepareType && outcome.match.tmdbId > 0) {
      // Mesmo aquecimento de metadados da identificação manual.
      this.catalog.prepareTitles([{ type: options.prepareType, id: outcome.match.tmdbId }]);
    }
    return { updated: count, missed: 0, ambiguous: 0, errors: 0 };
  }

  private async seriesGroupEntries(entry: {
    id: string;
    name: string;
    groupTitle: string | null;
    sourceId: string;
  }) {
    const key = seriesGroupKey(entry.name, entry.groupTitle);
    const siblings = await this.prisma.iptvEntry.findMany({
      where: {
        available: true,
        contentType: 'series',
        sourceId: entry.sourceId,
        source: { enabled: true },
      },
    });
    const group = siblings.filter(
      (item) => seriesGroupKey(item.name, item.groupTitle) === key,
    );
    return group.length > 0 ? group : [entry as (typeof siblings)[number]];
  }

  private async applyTmdbToEntries(
    ids: string[],
    tmdbId: number,
    year: number | null | undefined,
    method: IdentifyMethod,
    confidence: IdentifyConfidence,
  ) {
    const result = await this.prisma.iptvEntry.updateMany({
      where: { id: { in: ids } },
      data: {
        tmdbId,
        ...(year != null && Number.isFinite(year) ? { year: Number(year) } : {}),
        identifyStatus: confidence === 'low' ? 'low_confidence' : null,
        identifyMethod: method,
        identifyConfidence: confidence,
      },
    });
    return result.count;
  }

  private async markEntries(
    ids: string[],
    data: {
      identifyStatus: string | null;
      identifyMethod: string | null;
      identifyConfidence: string | null;
    },
  ) {
    if (ids.length === 0) {
      return;
    }
    await this.prisma.iptvEntry.updateMany({
      where: { id: { in: ids } },
      data,
    });
  }

  private async reclassifyMistypedLive() {
    const lives = await this.prisma.iptvEntry.findMany({
      where: {
        available: true,
        contentType: 'live',
        source: { enabled: true },
      },
      take: 1_500,
      orderBy: { updatedAt: 'desc' },
    });
    let fixed = 0;
    for (const entry of lives) {
      const classified = classifyM3uEntry({
        name: entry.name,
        streamUrl: entry.streamUrl,
        groupTitle: entry.groupTitle,
        tvgId: entry.tvgId,
        logoUrl: entry.logoUrl,
        duration: null,
        attrs: entry.tvgId ? { 'tvg-id': entry.tvgId } : {},
      });
      if (classified.contentType !== 'movie' && classified.contentType !== 'series') {
        continue;
      }
      try {
        await this.prisma.iptvEntry.update({
          where: { id: entry.id },
          data: {
            contentType: classified.contentType,
            season: classified.season,
            episode: classified.episode,
            year: classified.year ?? entry.year,
            catalogKey: classified.catalogKey,
            identifyStatus: null,
            identifyMethod: null,
            identifyConfidence: null,
          },
        });
        fixed += 1;
      } catch {
        // Conflito de catalogKey — deixa para o próximo sync.
      }
    }
    if (fixed > 0) {
      this.logger.log(`Identify IPTV: reclassificados ${fixed} live → filme/série`);
    }
    return fixed;
  }

  private async resolveMatch(
    type: 'movie' | 'series',
    title: string,
    year: number | null,
    hints: string[],
    posterPath: string | null = null,
    logoUrlForDiag: string | null = null,
  ): Promise<ResolveResult> {
    try {
      const fromIds = await this.matchByExternalIds(type, hints);
      if (fromIds) {
        return {
          status: 'ok',
          match: fromIds,
          method: 'external_id',
          confidence: 'high',
          diagnostics: buildIdentifyDiagnostics({
            contentLabel: title,
            originalName: title,
            logoUrl: logoUrlForDiag,
            titleSearch: 'dispensada',
            imageAnalysis: 'dispensada',
            matchFound: true,
            finalTitle: fromIds.title,
            tmdbId: fromIds.tmdbId,
            method: 'external_id',
            confidence: 'high',
            notes: ['identificado_por_id_externo'],
          }),
        };
      }

      if (posterPath) {
        const cached = await this.posterCache.get(posterPath);
        if (cached && cached.type === type) {
          const remote =
            type === 'movie'
              ? await this.catalog.getMovie(cached.tmdbId)
              : await this.catalog.getSeries(cached.tmdbId);
          if (remote) {
            const evidence = evaluatePosterEvidence({
              title,
              year,
              posterPath,
              candidates: [
                {
                  tmdbId: remote.tmdbId,
                  title: remote.title,
                  originalTitle: remote.originalTitle,
                  year: remote.year,
                  posterPath: remote.posterPath ?? null,
                },
              ],
            });
            if (evidence.kind === 'match') {
              return {
                status: 'ok',
                match: remote,
                method: evidence.method,
                confidence: evidence.confidence,
              };
            }
            if (evidence.kind === 'ambiguous') {
              return { status: 'ambiguous', match: null, reason: evidence.reason };
            }
          }
        }

        // Reaproveita identificação anterior no banco para o mesmo poster path.
        const prior = await this.findPriorPosterIdentification(type, posterPath);
        if (prior) {
          const evidence = evaluatePosterEvidence({
            title,
            year,
            posterPath,
            candidates: [prior],
          });
          if (evidence.kind === 'match') {
            await this.posterCache.set(posterPath, {
              type,
              tmdbId: evidence.candidate.tmdbId,
              method: evidence.method,
              title: evidence.candidate.title,
            });
            return {
              status: 'ok',
              match: {
                tmdbId: evidence.candidate.tmdbId,
                year: evidence.candidate.year,
                title: evidence.candidate.title,
              },
              method: evidence.method,
              confidence: evidence.confidence,
            };
          }
          if (evidence.kind === 'ambiguous') {
            return { status: 'ambiguous', match: null, reason: evidence.reason };
          }
        }
      }

      const searched = await this.searchMatch(type, title, year, posterPath, logoUrlForDiag);
      if (searched.status === 'ok') {
        if (posterPath && (searched.method === 'poster_exact' || searched.method === 'poster_title')) {
          await this.posterCache.set(posterPath, {
            type,
            tmdbId: searched.match.tmdbId,
            method: searched.method,
            title: searched.match.title,
          });
        }
        return searched;
      }
      if (searched.status === 'ambiguous') {
        return searched;
      }
      if (year != null) {
        const withoutYear = await this.searchMatch(
          type,
          title,
          null,
          posterPath,
          logoUrlForDiag,
        );
        if (withoutYear.status === 'ok') {
          if (
            posterPath &&
            (withoutYear.method === 'poster_exact' || withoutYear.method === 'poster_title')
          ) {
            await this.posterCache.set(posterPath, {
              type,
              tmdbId: withoutYear.match.tmdbId,
              method: withoutYear.method,
              title: withoutYear.match.title,
            });
          }
          return withoutYear;
        }
        if (withoutYear.status === 'ambiguous') {
          return withoutYear;
        }
      }
      return {
        status: 'miss',
        match: null,
        diagnostics: searched.diagnostics,
      };
    } catch (error) {
      this.logger.debug(
        `Identify IPTV ${type} ${title}: ${
          error instanceof Error ? error.message : 'erro'
        }`,
      );
      return { status: 'error', match: null };
    }
  }

  private async findPriorPosterIdentification(
    type: 'movie' | 'series',
    posterPath: string,
  ): Promise<PosterCandidate | null> {
    const normalized = normalizePosterPath(posterPath);
    if (!normalized) {
      return null;
    }
    const rows = await this.prisma.iptvEntry.findMany({
      where: {
        contentType: type,
        tmdbId: { not: null },
        logoUrl: { contains: normalized },
        identifyMethod: { in: ['poster_exact', 'poster_title', 'manual', 'external_id'] },
      },
      take: 20,
      orderBy: { updatedAt: 'desc' },
    });
    for (const row of rows) {
      if (!row.tmdbId) continue;
      const path = tmdbPosterPathFromUrl(row.logoUrl);
      if (!path || normalizePosterPath(path) !== normalized) continue;
      const remote =
        type === 'movie'
          ? await this.catalog.getMovie(row.tmdbId)
          : await this.catalog.getSeries(row.tmdbId);
      if (remote) {
        return {
          tmdbId: remote.tmdbId,
          title: remote.title,
          originalTitle: remote.originalTitle,
          year: remote.year,
          posterPath: remote.posterPath ?? null,
        };
      }
    }
    return null;
  }

  private async matchByExternalIds(type: 'movie' | 'series', hints: string[]) {
    for (const hint of hints) {
      const tmdb = tmdbIdFrom(hint);
      if (tmdb) {
        const found =
          type === 'movie'
            ? await this.catalog.getMovie(tmdb)
            : await this.catalog.getSeries(tmdb);
        if (found) {
          return found;
        }
      }
      const imdb = imdbIdFrom(hint);
      if (imdb) {
        const found = await this.catalog.findByImdb(imdb, type);
        if (found) {
          return found;
        }
      }
    }
    return null;
  }

  private async searchMatch(
    type: 'movie' | 'series',
    title: string,
    year: number | null,
    posterPath: string | null = null,
    logoUrl: string | null = null,
  ): Promise<ResolveResult> {
    if (type === 'movie') {
      return this.searchMovieMatch(title, year, posterPath, logoUrl);
    }

    const queries = searchTitleVariants(title);
    const pages = await Promise.all(
      queries.map((query) => this.catalog.searchSeries(query, 1, year)),
    );
    const byId = new Map<number, PosterCandidate>();
    for (const page of pages) {
      for (const item of page.items) {
        if (!byId.has(item.tmdbId)) {
          byId.set(item.tmdbId, {
            tmdbId: item.tmdbId,
            title: item.title,
            originalTitle: item.originalTitle,
            year: item.year,
            posterPath: item.posterPath ?? null,
          });
        }
      }
    }
    const candidates = [...byId.values()];

    // Séries: capa M3U não entra aqui (resolveMatch já passa null). Mantém pickConfidentMatch.
    const { match } = pickConfidentMatch({ title, year }, candidates);
    if (!match) {
      return { status: 'miss', match: null };
    }
    const yearMatched =
      year != null &&
      match.year != null &&
      Number.isFinite(Number(match.year)) &&
      Math.abs(Number(match.year) - year) <= 1;
    const meta = methodFromTitleMatch({ year, yearMatched });
    return {
      status: 'ok',
      match: {
        tmdbId: match.tmdbId,
        year: match.year,
        title: match.title,
      },
      method: meta.method,
      confidence: meta.confidence,
    };
  }

  /**
   * Identificação de filmes M3U: busca TMDB (mesmo da manual) + pontuação multi-evidência
   * (pôster, abreviação, títulos alternativos, ano).
   */
  private async searchMovieMatch(
    title: string,
    year: number | null,
    posterPath: string | null,
    logoUrl: string | null = null,
  ): Promise<ResolveResult> {
    const logo = analyzeLogoUrl(logoUrl ?? (posterPath ? `https://image.tmdb.org/t/p/original${posterPath}` : null));
    const queries = buildMovieSearchQueries(title);
    const pages = await Promise.all(
      queries.map((query) => this.catalog.searchMovies(query, 1, year)),
    );
    const byId = new Map<number, MovieCandidate>();
    for (const page of pages) {
      for (const item of page.items) {
        if (!byId.has(item.tmdbId)) {
          byId.set(item.tmdbId, {
            tmdbId: item.tmdbId,
            title: item.title,
            originalTitle: item.originalTitle,
            year: item.year,
            posterPath: item.posterPath ?? null,
          });
        }
      }
    }

    // Se a busca com ano falhou em achar candidatos, tenta sem ano.
    if (byId.size === 0 && year != null) {
      const unyearPages = await Promise.all(
        queries.map((query) => this.catalog.searchMovies(query, 1, null)),
      );
      for (const page of unyearPages) {
        for (const item of page.items) {
          if (!byId.has(item.tmdbId)) {
            byId.set(item.tmdbId, {
              tmdbId: item.tmdbId,
              title: item.title,
              originalTitle: item.originalTitle,
              year: item.year,
              posterPath: item.posterPath ?? null,
            });
          }
        }
      }
    }

    let candidates = [...byId.values()];
    const notes: string[] = [
      `consultas=${queries.join(' | ') || '—'}`,
      `candidatos_busca=${candidates.length}`,
    ];
    if (candidates.length === 0) {
      return {
        status: 'miss',
        match: null,
        diagnostics: buildIdentifyDiagnostics({
          contentLabel: title,
          originalName: title,
          logoUrl,
          titleSearch: 'realizada',
          imageAnalysis: logo.provider === 'tmdb' ? 'falhou' : 'nao_aplicavel',
          matchFound: false,
          notes: [...notes, 'nenhum candidato TMDB para o título'],
        }),
      };
    }

    // Amplia pôster: se o path M3U estiver no álbum, anexa ao candidate.posterPath efetivo.
    let albumHits = 0;
    if (posterPath) {
      const normalized = normalizePosterPath(posterPath);
      for (const candidate of candidates.slice(0, 12)) {
        if (
          candidate.posterPath &&
          normalizePosterPath(candidate.posterPath) === normalized
        ) {
          continue;
        }
        try {
          const images = await this.catalog.listRemoteImages(
            'movie',
            candidate.tmdbId,
            'poster',
          );
          if (
            images.some(
              (image) =>
                image.filePath != null &&
                normalizePosterPath(image.filePath) === normalized,
            )
          ) {
            candidate.posterPath = normalized;
            albumHits += 1;
          }
        } catch {
          // Segue com os demais.
        }
      }
      notes.push(`hits_album_poster=${albumHits}`);
    }

    let decision = pickMovieMatch({
      queryTitle: title,
      year,
      candidates,
      m3uPosterPath: posterPath,
    });

    // Se ainda não fechou, busca títulos alternativos nos melhores candidatos.
    if (decision.kind !== 'match') {
      const top = candidates.slice(0, 6);
      await Promise.all(
        top.map(async (candidate) => {
          try {
            candidate.altTitles = await this.catalog.listMovieAlternativeTitles(
              candidate.tmdbId,
            );
          } catch {
            candidate.altTitles = [];
          }
        }),
      );
      candidates = [...byId.values()];
      decision = pickMovieMatch({
        queryTitle: title,
        year,
        candidates,
        m3uPosterPath: posterPath,
      });
      notes.push('reavaliado_com_titulos_alternativos');
    }

    if (decision.kind === 'match') {
      const diagnostics = buildIdentifyDiagnostics({
        contentLabel: title,
        originalName: title,
        logoUrl,
        titleSearch: 'realizada',
        imageAnalysis: posterPath ? 'realizada' : 'nao_aplicavel',
        matchFound: true,
        finalTitle: decision.candidate.title,
        tmdbId: decision.candidate.tmdbId,
        method: decision.method,
        confidence: decision.confidence,
        notes: [
          ...notes,
          `evidencia=${decision.evidence.matchedVia}`,
          `score=${Math.round(decision.score * 1000) / 1000}`,
          decision.evidence.posterExact ? 'poster_exato=sim' : 'poster_exato=nao',
          decision.evidence.titleContained ? 'tokens_contidos=sim' : 'tokens_contidos=nao',
        ],
      });
      return {
        status: 'ok',
        match: {
          tmdbId: decision.candidate.tmdbId,
          year: decision.candidate.year,
          title: decision.candidate.title,
        },
        method: decision.method,
        confidence: decision.confidence,
        diagnostics,
      };
    }
    if (decision.kind === 'ambiguous') {
      return {
        status: 'ambiguous',
        match: null,
        reason: decision.reason,
        diagnostics: buildIdentifyDiagnostics({
          contentLabel: title,
          originalName: title,
          logoUrl,
          titleSearch: 'realizada',
          imageAnalysis: posterPath ? 'realizada' : 'nao_aplicavel',
          matchFound: false,
          finalTitle: decision.candidate?.title ?? null,
          tmdbId: decision.candidate?.tmdbId ?? null,
          notes: [...notes, decision.reason],
        }),
      };
    }

    // Fallback legado por pôster (compatível com evaluatePosterEvidence).
    if (posterPath) {
      const evidence = evaluatePosterEvidence({
        title,
        year,
        posterPath,
        candidates,
      });
      if (evidence.kind === 'match') {
        return {
          status: 'ok',
          match: {
            tmdbId: evidence.candidate.tmdbId,
            year: evidence.candidate.year,
            title: evidence.candidate.title,
          },
          method: evidence.method,
          confidence: evidence.confidence,
          diagnostics: buildIdentifyDiagnostics({
            contentLabel: title,
            originalName: title,
            logoUrl,
            titleSearch: 'realizada',
            imageAnalysis: 'realizada',
            matchFound: true,
            finalTitle: evidence.candidate.title,
            tmdbId: evidence.candidate.tmdbId,
            method: evidence.method,
            confidence: evidence.confidence,
            notes: [...notes, 'fallback_evaluate_poster'],
          }),
        };
      }
      if (evidence.kind === 'ambiguous') {
        return {
          status: 'ambiguous',
          match: null,
          reason: evidence.reason,
          diagnostics: buildIdentifyDiagnostics({
            contentLabel: title,
            originalName: title,
            logoUrl,
            titleSearch: 'realizada',
            imageAnalysis: 'realizada',
            matchFound: false,
            finalTitle: evidence.candidate.title,
            tmdbId: evidence.candidate.tmdbId,
            notes: [...notes, evidence.reason],
          }),
        };
      }
    }

    return {
      status: 'miss',
      match: null,
      diagnostics: buildIdentifyDiagnostics({
        contentLabel: title,
        originalName: title,
        logoUrl,
        titleSearch: 'realizada',
        imageAnalysis: posterPath ? 'realizada' : 'nao_aplicavel',
        matchFound: false,
        notes: [...notes, decision.reason],
      }),
    };
  }
}

/** Variantes de busca: título completo e sem artigo inicial. */
function searchTitleVariants(title: string): string[] {
  const trimmed = title.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return [];
  }
  const variants = [trimmed];
  const withoutArticle = trimmed.replace(
    /^(o|a|os|as|um|uma|the|an|le|la|les|el|los|las)\s+/i,
    '',
  );
  if (withoutArticle && withoutArticle.toLowerCase() !== trimmed.toLowerCase()) {
    variants.push(withoutArticle);
  }
  return [...new Set(variants)];
}

/** Título de filme para busca: remove 1080p/4K e usa group se o nome for ruído. */
export function movieSearchTitle(name: string, groupTitle?: string | null) {
  const fromName = cleanTitle(name);
  if (fromName.length >= 2) {
    return fromName;
  }
  const fromGroup = cleanTitle(groupTitle ?? '');
  if (
    fromGroup.length >= 2 &&
    !/^(filmes?|movies?|cinema|vod|4k|fhd|hd)$/i.test(fromGroup)
  ) {
    return fromGroup;
  }
  return cleanTitle(name) || name.trim() || 'Filme';
}

/** Nome da série para busca TMDB: display name + tvg-name quando disponível. */
export function seriesTitleFromEntry(entry: {
  name: string;
  groupTitle: string | null;
  rawAttrs?: unknown;
}) {
  const tvgName = tvgNameFromAttrs(entry.rawAttrs);
  const fromName = seriesDisplayTitle(entry.name, entry.groupTitle);
  if (tvgName) {
    const fromTvg = seriesDisplayTitle(tvgName, entry.groupTitle);
    if (
      normalizeTitle(fromTvg).length >= 2 &&
      normalizeTitle(fromTvg).length >= normalizeTitle(fromName).length
    ) {
      return fromTvg;
    }
  }
  return fromName;
}

function tvgNameFromAttrs(rawAttrs: unknown): string | null {
  if (!rawAttrs || typeof rawAttrs !== 'object') {
    return null;
  }
  const value = (rawAttrs as Record<string, unknown>)['tvg-name'];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
