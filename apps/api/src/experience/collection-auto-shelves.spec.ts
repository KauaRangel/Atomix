import { deriveCollectionShelves, flatCollectionShelf } from './collection-auto-shelves.js';
import type { CatalogItem } from '../catalog/catalog.types.js';

function item(
  id: number,
  partial: Partial<CatalogItem> = {},
): CatalogItem {
  return {
    tmdbId: id,
    type: 'movie',
    title: `Title ${id}`,
    overview: '',
    releaseDate: null,
    year: partial.year ?? '2020',
    rating: partial.rating ?? 7,
    voteCount: partial.voteCount ?? 100,
    popularity: partial.popularity ?? id,
    posterPath: null,
    backdropPath: null,
    posterUrl: null,
    backdropUrl: null,
    landscapeUrl: null,
    originalLanguage: 'en',
    genreIds: partial.genreIds ?? [16],
    ...partial,
  };
}

describe('deriveCollectionShelves', () => {
  it('monta destaque, nota, lançamentos e gêneros com pool suficiente', () => {
    const pool = Array.from({ length: 20 }, (_, index) =>
      item(index + 1, {
        popularity: 20 - index,
        rating: 5 + (index % 5),
        voteCount: 50 + index,
        year: String(2005 + index),
        genreIds: index % 2 === 0 ? [16, 35] : [16, 12],
      }),
    );
    const shelves = deriveCollectionShelves(pool, { limit: 8 });
    expect(shelves.map((shelf) => shelf.id)).toEqual(
      expect.arrayContaining(['featured', 'rated', 'recent']),
    );
    expect(shelves.some((shelf) => shelf.id.startsWith('genre-'))).toBe(true);
    for (const shelf of shelves) {
      expect(shelf.items.length).toBeGreaterThanOrEqual(4);
      expect(shelf.items.length).toBeLessThanOrEqual(8);
    }
  });

  it('cai para uma prateleira única quando o pool é pequeno', () => {
    const shelves = deriveCollectionShelves([item(1), item(2)], {
      limit: 10,
      title: 'Pixar',
    });
    expect(shelves).toEqual([
      expect.objectContaining({ id: 'all', name: 'Pixar', items: expect.any(Array) }),
    ]);
    expect(shelves[0]?.items).toHaveLength(2);
  });

  it('descarta linhas quase iguais', () => {
    const pool = Array.from({ length: 8 }, (_, index) =>
      item(index + 1, {
        popularity: 8 - index,
        rating: 8 - index * 0.1,
        voteCount: 200,
        year: '2024',
        genreIds: [16],
      }),
    );
    const shelves = deriveCollectionShelves(pool, { limit: 8 });
    const ids = shelves.map((shelf) => shelf.id);
    expect(ids.filter((id) => id === 'featured' || id === 'rated').length).toBeLessThanOrEqual(2);
  });
});

describe('flatCollectionShelf', () => {
  it('devolve uma única linha limitada', () => {
    const pool = Array.from({ length: 12 }, (_, index) => item(index + 1));
    const shelves = flatCollectionShelf(pool, { limit: 5, title: 'Pixar' });
    expect(shelves).toHaveLength(1);
    expect(shelves[0]?.name).toBe('Pixar');
    expect(shelves[0]?.items).toHaveLength(5);
  });
});
