import { HttpException, Injectable, Logger } from '@nestjs/common';
import { CatalogService } from '../catalog/catalog.service.js';
import { FacetLabelStore } from './facet-label-store.js';
import {
  collectFacetValues,
  parseFacetMedia,
  projectLibraryFacets,
  titlesNeedingLabels,
  type FacetLabels,
  type LibraryFacetPayload,
} from './library-facets.js';
import { AwardIndexService } from './award-index.service.js';
import { LibraryStoreService } from './library-store.service.js';

@Injectable()
export class LibraryFacetService {
  private readonly logger = new Logger(LibraryFacetService.name);
  private filling: Promise<void> | null = null;
  private retryAt = 0;

  constructor(
    private readonly store: LibraryStoreService,
    private readonly labels: FacetLabelStore,
    private readonly catalog: CatalogService,
    private readonly awards: AwardIndexService,
  ) {}

  async facets(mediaQuery?: string): Promise<LibraryFacetPayload> {
    const media = parseFacetMedia(mediaQuery);
    const libraries = await this.store.list();
    const collected = collectFacetValues(libraries, media);
    const labels = await this.ensureDictionaries(await this.labels.read(), collected, media);
    const missing = titlesNeedingLabels(collected, labels);
    if (missing.length > 0 && !this.filling && Date.now() >= this.retryAt) {
      const batch = missing.slice(0, 40);
      this.filling = this.fill(batch).finally(() => {
        this.filling = null;
      });
    }
    const projected = projectLibraryFacets(collected, labels, missing.length > 0);
    const awardView = this.awards.view(libraries, media);
    return {
      ...projected,
      awards: awardView.awards,
      awardsPending: awardView.pending,
    };
  }

  private async ensureDictionaries(
    labels: FacetLabels,
    collected: ReturnType<typeof collectFacetValues>,
    media: Array<'movie' | 'series'>,
  ) {
    const missingGenres = collected.genreIds.some((id) => !labels.genres[String(id)]);
    const missingLanguages = collected.languages.some((id) => !labels.languages[id]);
    if (!missingGenres && !missingLanguages) {
      return labels;
    }
    const genres: Array<{ id: number; name: string }> = [];
    const languages: Array<{ id: string; name: string }> = [];
    if (missingGenres) {
      for (const type of media) {
        try {
          genres.push(...(await this.catalog.getGenres(type)));
        } catch (error) {
          this.logger.warn(error instanceof Error ? error.message : 'Não foi possível nomear os gêneros.');
        }
      }
    }
    if (missingLanguages) {
      try {
        const listed = await this.catalog.getLanguages();
        languages.push(
          ...listed
            .filter((item) => collected.languages.includes(item.id))
            .map((item) => ({ id: item.id, name: item.name })),
        );
      } catch (error) {
        this.logger.warn(error instanceof Error ? error.message : 'Não foi possível nomear os idiomas.');
      }
    }
    if (genres.length === 0 && languages.length === 0) {
      return labels;
    }
    await this.labels.rememberNames({ genres, languages });
    return this.labels.read();
  }

  private async fill(
    titles: Array<{
      type: 'movie' | 'series';
      tmdbId: number;
      key: string;
      companyIds?: number[];
      personIds?: number[];
      collectionId?: number | null;
    }>,
  ) {
    let cursor = 0;
    let failed = 0;
    const providers = new Map<string, number[]>();
    const workers = Array.from({ length: Math.min(3, titles.length) }, async () => {
      while (cursor < titles.length) {
        const title = titles[cursor];
        cursor += 1;
        try {
          const record = await this.catalog.getTitleRecord(title.type, title.tmdbId);
          providers.set(title.key, record?.watchProviderIds ?? []);
          const foundCompanies = new Set((record?.companies ?? []).map((company) => company.id));
          const castIds = new Set((record?.cast ?? []).map((person) => person.id));
          await this.labels.rememberTitle(title.key, {
            genres: record?.genres ?? [],
            companies: record?.companies ?? [],
            companyLogos: (title.companyIds ?? [])
              .filter((id) => !foundCompanies.has(id))
              .map((id) => ({ id, logoUrl: null })),
            providers: record?.watchProviders ?? [],
            people: (record?.cast ?? []).map((person) => ({
              id: person.id,
              name: person.name,
              photoUrl: person.photoUrl,
            })),
            peoplePhotos: (title.personIds ?? [])
              .filter((id) => !castIds.has(id))
              .map((id) => ({ id, photoUrl: null })),
            collection:
              record?.collectionId && record.collectionName
                ? {
                    id: record.collectionId,
                    name: record.collectionName,
                    posterUrl: record.collectionPosterUrl,
                  }
                : null,
            collectionPosters:
              title.collectionId && title.collectionId !== record?.collectionId
                ? [{ id: title.collectionId, posterUrl: null }]
                : [],
          });
        } catch (error) {
          if (error instanceof HttpException && error.getStatus() === 404) {
            providers.set(title.key, []);
            await this.labels.rememberTitle(title.key, {
              companyLogos: (title.companyIds ?? []).map((id) => ({ id, logoUrl: null })),
              peoplePhotos: (title.personIds ?? []).map((id) => ({ id, photoUrl: null })),
              collectionPosters: title.collectionId
                ? [{ id: title.collectionId, posterUrl: null }]
                : [],
            });
            continue;
          }
          failed += 1;
          if (error instanceof HttpException && error.getStatus() === 429) {
            cursor = titles.length;
          }
        }
      }
    });
    await Promise.all(workers);
    if (providers.size > 0) {
      await this.store.update((libraries) =>
        libraries.map((library) => ({
          ...library,
          items: library.items.map((item) => {
            if (item.tmdbId == null) {
              return item;
            }
            const kind = library.kind === 'series' || item.season != null ? 'series' : 'movie';
            const ids = providers.get(`${kind}:${item.tmdbId}`);
            return ids === undefined ? item : { ...item, watchProviderIds: ids };
          }),
        })),
      );
    }
    if (failed > 0) {
      this.retryAt = Date.now() + 20_000;
    }
  }
}
