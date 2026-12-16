import { describe, expect, it } from 'vitest';
import type { CatalogItem } from '../catalog/catalog.types.js';
import { mergeTraktItemWithTitleRecord } from './trakt-shelf-fill.js';

function stub(partial: Partial<CatalogItem> & Pick<CatalogItem, 'tmdbId' | 'title'>): CatalogItem {
  return {
    type: 'movie',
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
    ...partial,
  };
}

describe('mergeTraktItemWithTitleRecord', () => {
  it('preenche posterPath do TMDB quando o stub Trakt está sem arte', () => {
    const item = stub({ tmdbId: 100, title: 'Filme Trakt' });
    const record = stub({
      tmdbId: 100,
      title: 'Filme Completo',
      posterPath: '/abc.jpg',
      posterUrl: 'https://image.tmdb.org/t/p/w342/abc.jpg',
      backdropPath: '/bg.jpg',
      overview: 'Sinopse',
      rating: 7.2,
    });
    const merged = mergeTraktItemWithTitleRecord(item, record);
    expect(merged.posterPath).toBe('/abc.jpg');
    expect(merged.posterUrl).toBe('https://image.tmdb.org/t/p/w342/abc.jpg');
    expect(merged.backdropPath).toBe('/bg.jpg');
    expect(merged.overview).toBe('Sinopse');
    expect(merged.title).toBe('Filme Trakt');
  });

  it('não sobrescreve arte local já presente (ex.: Nesa 2)', () => {
    const item = stub({
      tmdbId: 200,
      title: 'Nesa 2',
      posterPath: '/local.jpg',
      posterUrl: 'http://localhost:3001/media/images/movie/200/poster',
      origin: 'local',
    });
    const record = stub({
      tmdbId: 200,
      title: 'Outro nome',
      posterPath: '/tmdb.jpg',
      posterUrl: 'https://image.tmdb.org/t/p/w342/tmdb.jpg',
    });
    const merged = mergeTraktItemWithTitleRecord(item, record);
    expect(merged.posterPath).toBe('/local.jpg');
    expect(merged.posterUrl).toContain('/media/images/');
    expect(merged.title).toBe('Nesa 2');
  });
});
