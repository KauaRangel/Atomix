import { describe, expect, it } from 'vitest';
import type { CatalogItem } from '../catalog/catalog.types.js';
import { promoteCatalogIdentity } from './iptv-catalog.service.js';

function card(partial: Partial<CatalogItem> & Pick<CatalogItem, 'tmdbId' | 'title'>): CatalogItem {
  return {
    type: 'series',
    overview: '',
    releaseDate: null,
    year: null,
    rating: null,
    voteCount: null,
    popularity: null,
    posterPath: null,
    backdropPath: null,
    posterUrl: null,
    backdropUrl: null,
    landscapeUrl: null,
    originalLanguage: null,
    genreIds: [],
    localOnly: partial.tmdbId < 0,
    origin: 'iptv',
    ...partial,
  };
}

describe('promoteCatalogIdentity', () => {
  it('promove id sintético para o TMDB confirmado', () => {
    const item = card({ tmdbId: -12345, title: 'Dengue' });
    const result = promoteCatalogIdentity(item, 345);
    expect(result.conflict).toBe(false);
    expect(result.item.tmdbId).toBe(345);
    expect(result.item.localOnly).toBe(false);
  });

  it('detecta conflito quando o grupo já tem outro TMDB (ex.: Charmed vs Dengue)', () => {
    const item = card({
      tmdbId: 1981,
      title: 'Charmed',
      posterPath: '/charmed.jpg',
      localOnly: false,
    });
    const result = promoteCatalogIdentity(item, 999001);
    expect(result.conflict).toBe(true);
    expect(result.item.tmdbId).toBe(1981);
  });

  it('é idempotente para o mesmo TMDB', () => {
    const item = card({ tmdbId: 1981, title: 'Charmed', localOnly: false });
    const result = promoteCatalogIdentity(item, 1981);
    expect(result.conflict).toBe(false);
    expect(result.item.tmdbId).toBe(1981);
  });
});
