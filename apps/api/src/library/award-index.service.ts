import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CatalogItem } from '../catalog/catalog.types.js';
import {
  AWARD_CATALOG,
  collapseAwardFacts,
  isAwardId,
  type AwardFact,
  type AwardId,
  type AwardMedia,
} from './award-catalog.js';
import { LibraryStoreService } from './library-store.service.js';
import type { MediaLibraryRecord } from './library.types.js';

type AwardEntry = {
  checkedAt: string;
  awards: AwardFact[];
};

type AwardFile = {
  version: 1;
  entries: Record<string, AwardEntry>;
};

const FRESH_MS = 14 * 24 * 60 * 60 * 1000;
const BATCH = 15;

@Injectable()
export class AwardIndexService implements OnModuleInit {
  private readonly logger = new Logger(AwardIndexService.name);
  private entries = new Map<string, AwardEntry>();
  private loaded = false;
  private writing: Promise<void> = Promise.resolve();
  private queued = new Set<string>();
  private pumping = false;
  private retryAt = 0;

  constructor(
    private readonly config: ConfigService,
    private readonly libraries: LibraryStoreService,
  ) {}

  async onModuleInit() {
    await this.ensureLoaded();
    try {
      const libraries = await this.libraries.list();
      this.view(libraries, ['movie', 'series']);
    } catch (error) {
      this.logger.warn(
        error instanceof Error ? error.message : 'Não foi possível agendar a leitura de premiações.',
      );
    }
  }

  apply(items: CatalogItem[]): CatalogItem[] {
    const missing: string[] = [];
    const next = items.map((item) => {
      if (!item.tmdbId || item.tmdbId <= 0 || item.localOnly) {
        return { ...item, awardsKnown: false, awards: [] };
      }
      const key = `${item.type}:${item.tmdbId}`;
      const entry = this.entries.get(key);
      if (!entry) {
        // Só agenda busca quando o título já está na biblioteca local.
        if (item.libraryItemId) {
          missing.push(key);
        }
        return { ...item, awardsKnown: false, awards: [] };
      }
      if (this.stale(entry) && item.libraryItemId) {
        missing.push(key);
      }
      return { ...item, awardsKnown: true, awards: entry.awards };
    });
    this.note(missing);
    return next;
  }

  view(libraries: MediaLibraryRecord[], media: AwardMedia[]) {
    const allowed = new Set(media);
    const present = new Set<AwardId>();
    const missing: string[] = [];
    let pending = false;
    for (const library of libraries) {
      for (const item of library.items) {
        if (!item.tmdbId || item.tmdbId <= 0 || !item.identified) {
          continue;
        }
        const type: AwardMedia = library.kind === 'movie' ? 'movie' : library.kind === 'series' || item.season != null ? 'series' : 'movie';
        if (!allowed.has(type)) {
          continue;
        }
        const key = `${type}:${item.tmdbId}`;
        const entry = this.entries.get(key);
        if (!entry || this.stale(entry)) {
          pending = true;
          missing.push(key);
        }
        for (const award of entry?.awards ?? []) {
          const definition = AWARD_CATALOG.find((option) => option.id === award.id);
          if (definition && allowed.has(definition.media)) {
            present.add(award.id);
          }
        }
      }
    }
    this.note(missing);
    return {
      pending,
      awards: AWARD_CATALOG.filter((item) => present.has(item.id) && allowed.has(item.media)).map((item) => ({
        id: item.id,
        name: item.name,
        group: item.group,
        media: item.media,
      })),
    };
  }

  private note(keys: string[]) {
    for (const key of keys) {
      if (/^(movie|series):\d+$/.test(key)) {
        this.queued.add(key);
      }
    }
    if (Date.now() >= this.retryAt) {
      void this.pump();
    }
  }

  private async pump() {
    if (this.pumping) {
      return;
    }
    this.pumping = true;
    try {
      await this.ensureLoaded();
      while (this.queued.size > 0 && Date.now() >= this.retryAt) {
        const movie = [...this.queued].filter((key) => key.startsWith('movie:')).slice(0, BATCH);
        const batch = movie.length > 0 ? movie : [...this.queued].filter((key) => key.startsWith('series:')).slice(0, BATCH);
        if (batch.length === 0) {
          break;
        }
        for (const key of batch) {
          this.queued.delete(key);
        }
        const media: AwardMedia = batch[0].startsWith('series:') ? 'series' : 'movie';
        try {
          await this.fetchBatch(media, batch.map((key) => Number(key.split(':')[1])));
        } catch (error) {
          this.retryAt = Date.now() + 60_000;
          for (const key of batch) {
            this.queued.add(key);
          }
          setTimeout(() => {
            this.retryAt = 0;
            void this.pump();
          }, 60_000);
          this.logger.warn(
            error instanceof Error ? error.message : 'A consulta de premiações falhou.',
          );
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
    } finally {
      this.pumping = false;
    }
  }

  private async fetchBatch(media: AwardMedia, ids: number[]) {
    const property = media === 'movie' ? 'P4947' : 'P4983';
    const values = ids.filter((id) => Number.isInteger(id) && id > 0).map((id) => `"${id}"`).join(' ');
    if (!values) {
      return;
    }
    const query = `SELECT ?tmdb ?awardLabel ?role WHERE {
      VALUES ?tmdb { ${values} }
      ?work wdt:${property} ?tmdb .
      { ?work wdt:P166 ?award . BIND("won" AS ?role) }
      UNION
      { ?work wdt:P1411 ?award . BIND("nominated" AS ?role) }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }`;
    const url = new URL('https://query.wikidata.org/sparql');
    url.searchParams.set('query', query);
    const response = await fetch(url, {
      headers: {
        Accept: 'application/sparql-results+json',
        'User-Agent': 'Atomix/0.1 (local media server)',
      },
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) {
      throw new Error(`Wikidata respondeu ${response.status} ao consultar premiações.`);
    }
    const payload = (await response.json()) as {
      results?: { bindings?: Array<Record<string, { value?: string }>> };
    };
    const bindings = payload.results?.bindings ?? [];
    if (bindings.length > 0 && bindings.every((row) => (row.awardLabel?.value ?? '').startsWith('Q'))) {
      throw new Error('Wikidata não devolveu os nomes das premiações.');
    }
    const grouped = new Map<number, Array<{ label: string; won: boolean }>>();
    for (const id of ids) {
      grouped.set(id, []);
    }
    for (const row of bindings) {
      const tmdb = Number(row.tmdb?.value);
      const label = row.awardLabel?.value ?? '';
      if (!grouped.has(tmdb) || !label || label.startsWith('Q')) {
        continue;
      }
      grouped.get(tmdb)?.push({ label, won: row.role?.value === 'won' });
    }
    const checkedAt = new Date().toISOString();
    for (const [id, rows] of grouped) {
      this.entries.set(`${media}:${id}`, {
        checkedAt,
        awards: collapseAwardFacts(rows, media),
      });
    }
    await this.persist();
  }

  private stale(entry: AwardEntry) {
    const time = Date.parse(entry.checkedAt);
    return !Number.isFinite(time) || Date.now() - time > FRESH_MS;
  }

  private async ensureLoaded() {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    try {
      const raw = await readFile(this.filePath(), 'utf8');
      const parsed = JSON.parse(raw) as AwardFile;
      for (const [key, entry] of Object.entries(parsed.entries ?? {})) {
        if (!/^(movie|series):\d+$/.test(key) || !Array.isArray(entry?.awards)) {
          continue;
        }
        this.entries.set(key, {
          checkedAt: entry.checkedAt,
          awards: entry.awards.flatMap((award) =>
            award && isAwardId(award.id) && typeof award.won === 'boolean'
              ? [{ id: award.id, won: award.won }]
              : [],
          ),
        });
      }
    } catch {
      this.entries = new Map();
    }
  }

  private async persist() {
    const snapshot: AwardFile = {
      version: 1,
      entries: Object.fromEntries(this.entries),
    };
    const body = JSON.stringify(snapshot);
    this.writing = this.writing.then(async () => {
      await mkdir(path.dirname(this.filePath()), { recursive: true });
      await writeFile(this.filePath(), body);
    });
    await this.writing;
  }

  private filePath() {
    const root = this.config.get<string>('ATOMIX_DATA_DIR')?.trim() || path.join(process.cwd(), 'data');
    return path.join(root, 'award-facts.json');
  }
}
