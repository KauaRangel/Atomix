import { Injectable } from '@nestjs/common';
import { CatalogItem } from '../catalog/catalog.types.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { LibraryService } from '../library/library.service.js';
import { MediaService } from './media.service.js';

@Injectable()
export class PeopleService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly libraries: LibraryService,
    private readonly media: MediaService,
  ) {}

  async libraryPerson(personId: number) {
    const person = await this.catalog.getPerson(personId);
    const [movieCredits, seriesCredits, localMovies, localSeries] = await Promise.all([
      this.catalog.getPersonTitles(personId, 'movie', 'Acting'),
      this.catalog.getPersonTitles(personId, 'series', 'Acting'),
      this.libraries.catalogItems('movie'),
      this.libraries.catalogItems('series'),
    ]);
    const movies = await this.media.decorateMany(
      this.owned(movieCredits, localMovies),
      'local-then-tmdb',
    );
    const series = await this.media.decorateMany(
      this.owned(seriesCredits, localSeries),
      'local-then-tmdb',
    );
    return { person, movies, series };
  }

  private owned(credits: CatalogItem[], local: CatalogItem[]) {
    const ids = new Set(
      local.filter((item) => !item.localOnly && item.tmdbId > 0).map((item) => item.tmdbId),
    );
    const seen = new Set<number>();
    return credits.filter((item) => {
      if (!ids.has(item.tmdbId) || seen.has(item.tmdbId)) {
        return false;
      }
      seen.add(item.tmdbId);
      return true;
    });
  }
}
