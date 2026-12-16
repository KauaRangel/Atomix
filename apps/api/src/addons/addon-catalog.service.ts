import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CatalogService } from '../catalog/catalog.service.js';
import { CatalogMediaType } from '../catalog/catalog.types.js';
import { AddonStoreService } from './addon-store.service.js';
import { StremioProtocolClient } from './stremio-protocol.client.js';

const SEARCH_TIMEOUT_MS = 8_000;
const SEARCH_LIMIT = 24;

type AddonCatalogRow = {
  type?: string;
  id?: string;
  name?: string;
  extra?: unknown[];
  extraSupported?: string[];
};

export type AddonSearchItem = {
  tmdbId: number;
  type: CatalogMediaType;
  title: string;
  overview: string;
  releaseDate: string | null;
  year: string | null;
  rating: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  landscapeUrl: string | null;
  logoUrl: string | null;
  originalLanguage: string | null;
  genreIds: number[];
  origin: 'addon';
  addonId: string;
  addonName: string;
  stremioId: string;
  availableLocally: boolean;
};

@Injectable()
export class AddonCatalogService {
  private readonly logger = new Logger(AddonCatalogService.name);

  constructor(
    private readonly store: AddonStoreService,
    private readonly protocol: StremioProtocolClient,
    private readonly catalog: CatalogService,
  ) {}

  async discoverEnabled() {
    const addons = await this.store.listEnabled();
    return {
      addons: addons
        .filter((addon) => {
          const resources = Array.isArray(addon.resources) ? addon.resources : [];
          const names = resources.map((item) =>
            typeof item === 'string'
              ? item
              : item && typeof item === 'object' && 'name' in item
                ? String((item as { name?: string }).name ?? '')
                : '',
          );
          return names.includes('catalog');
        })
        .map((addon) => ({
          id: addon.id,
          name: addon.name,
          description: addon.description,
          logo: addon.logo,
          catalogs: Array.isArray(addon.catalogs)
            ? addon.catalogs.map((item) => {
                const row = item as AddonCatalogRow;
                return {
                  type: row.type ?? '',
                  id: row.id ?? '',
                  name: row.name ?? row.id ?? '',
                };
              })
            : [],
        })),
    };
  }

  async search(query: string): Promise<{ items: AddonSearchItem[] }> {
    const q = query.trim();
    if (q.length < 1) {
      return { items: [] };
    }
    const addons = await this.store.listEnabled();
    const collected: AddonSearchItem[] = [];
    const seen = new Set<string>();

    await Promise.all(
      addons.map(async (addon) => {
        const catalogs = Array.isArray(addon.catalogs)
          ? (addon.catalogs as AddonCatalogRow[])
          : [];
        const searchable = catalogs.filter(
          (catalog) =>
            Boolean(catalog.type && catalog.id) && catalogSupportsSearch(catalog),
        );
        if (searchable.length === 0) {
          return;
        }
        await Promise.all(
          searchable.slice(0, 4).map(async (catalog) => {
            try {
              const payload = await withTimeout(
                this.protocol.fetchCatalog(
                  addon.transportUrl,
                  catalog.type as string,
                  catalog.id as string,
                  `search=${q}`,
                ),
                SEARCH_TIMEOUT_MS,
              );
              const metas = Array.isArray(payload.metas) ? payload.metas : [];
              for (const meta of metas.slice(0, 12)) {
                const mapped = await this.mapMeta(meta);
                if (!mapped?.tmdbId || mapped.tmdbId <= 0) {
                  continue;
                }
                const key = `${mapped.type}:${mapped.tmdbId}`;
                if (seen.has(key)) {
                  continue;
                }
                seen.add(key);
                collected.push({
                  tmdbId: mapped.tmdbId,
                  type: mapped.type,
                  title: mapped.title,
                  overview: mapped.overview,
                  releaseDate: null,
                  year: mapped.year,
                  rating: null,
                  posterPath: null,
                  backdropPath: null,
                  posterUrl: mapped.poster,
                  backdropUrl: mapped.background,
                  landscapeUrl: mapped.background,
                  logoUrl: null,
                  originalLanguage: null,
                  genreIds: [],
                  origin: 'addon',
                  addonId: addon.id,
                  addonName: addon.name,
                  stremioId: mapped.stremioId,
                  availableLocally: false,
                });
              }
            } catch (error) {
              this.logger.debug(
                `pesquisa addon ${addon.name}/${catalog.id}: ${
                  error instanceof Error ? error.message : 'falhou'
                }`,
              );
            }
          }),
        );
      }),
    );

    collected.sort((left, right) => left.title.localeCompare(right.title, 'pt-BR'));
    return { items: collected.slice(0, SEARCH_LIMIT) };
  }

  async listCatalogs(addonId: string) {
    const addon = await this.store.get(addonId);
    const catalogs = Array.isArray(addon.catalogs) ? addon.catalogs : [];
    return {
      addonId: addon.id,
      name: addon.name,
      catalogs: catalogs.map((item) => {
        const row = item as { type?: string; id?: string; name?: string };
        return {
          type: row.type ?? '',
          id: row.id ?? '',
          name: row.name ?? row.id ?? '',
        };
      }),
    };
  }

  async readCatalog(addonId: string, type: string, catalogId: string) {
    const addon = await this.store.get(addonId);
    if (!addon.enabled) {
      throw new NotFoundException({
        status: 'error',
        message: 'Este addon está desativado.',
      });
    }
    const payload = await this.protocol.fetchCatalog(
      addon.transportUrl,
      type,
      catalogId,
    );
    const metas = Array.isArray(payload.metas) ? payload.metas : [];
    const items = [];
    for (const meta of metas.slice(0, 40)) {
      const mapped = await this.mapMeta(meta);
      if (mapped) {
        items.push(mapped);
      }
    }
    return {
      addonId: addon.id,
      type,
      catalogId,
      items,
    };
  }

  private async mapMeta(meta: Record<string, unknown>): Promise<{
    stremioId: string;
    type: CatalogMediaType;
    title: string;
    overview: string;
    year: string | null;
    poster: string | null;
    background: string | null;
    tmdbId: number | null;
    inLibrary: boolean;
  } | null> {
    const id = typeof meta.id === 'string' ? meta.id : '';
    const name = typeof meta.name === 'string' ? meta.name : '';
    const typeRaw = typeof meta.type === 'string' ? meta.type : '';
    const type: CatalogMediaType =
      typeRaw === 'series' || typeRaw === 'tv' ? 'series' : 'movie';
    if (!id || !name) {
      return null;
    }
    let tmdbId: number | null = null;
    const imdbMatch = id.match(/^(tt\d+)/i);
    const tmdbMatch = id.match(/^tmdb:(\d+)/i);
    if (tmdbMatch) {
      tmdbId = Number(tmdbMatch[1]);
    } else if (imdbMatch) {
      try {
        const found = await this.catalog.findByImdb(imdbMatch[1], type);
        tmdbId = found?.tmdbId ?? null;
      } catch {
        tmdbId = null;
      }
    }
    return {
      stremioId: id,
      type,
      title: name,
      overview: typeof meta.description === 'string' ? meta.description : '',
      year:
        typeof meta.releaseInfo === 'string'
          ? meta.releaseInfo.slice(0, 4)
          : typeof meta.year === 'number'
            ? String(meta.year)
            : null,
      poster: typeof meta.poster === 'string' ? meta.poster : null,
      background: typeof meta.background === 'string' ? meta.background : null,
      tmdbId,
      inLibrary: false,
    };
  }
}

function catalogSupportsSearch(catalog: AddonCatalogRow) {
  if (Array.isArray(catalog.extraSupported)) {
    return catalog.extraSupported.includes('search');
  }
  if (!Array.isArray(catalog.extra) || catalog.extra.length === 0) {
    return true;
  }
  return catalog.extra.some((item) => {
    if (typeof item === 'string') {
      return item === 'search';
    }
    if (item && typeof item === 'object' && 'name' in item) {
      return String((item as { name?: string }).name) === 'search';
    }
    return false;
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
