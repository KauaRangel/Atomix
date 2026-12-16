import { describe, expect, it } from 'vitest';
import { localSimilarIds } from './similar-local.js';

describe('localSimilarIds', () => {
  const local = [
    { tmdbId: 671, genreIds: [14, 12, 10751], collectionId: 1241 },
    { tmdbId: 672, genreIds: [14, 12, 10751], collectionId: 1241 },
    { tmdbId: 673, genreIds: [14, 12], collectionId: 1241 },
    { tmdbId: 120, genreIds: [14, 12, 28], collectionId: 119 },
    { tmdbId: 122, genreIds: [14, 12, 28], collectionId: 119 },
    { tmdbId: 550, genreIds: [18], collectionId: null },
    { tmdbId: 13, genreIds: [35, 18], collectionId: null },
    { tmdbId: 999, genreIds: [14, 12], localOnly: true },
  ];

  it('prioriza filmes com mais gêneros em comum e exclui o atual', () => {
    expect(
      localSimilarIds({
        currentId: 120,
        currentGenreIds: [14, 12, 28],
        currentCollectionId: 119,
        local,
      }),
    ).toEqual([671, 672, 673]);
  });

  it('exclui a franquia atual quando a coleção está disponível', () => {
    expect(
      localSimilarIds({
        currentId: 671,
        currentGenreIds: [14, 12, 10751],
        currentCollectionId: 1241,
        local,
      }),
    ).toEqual([120, 122]);
  });

  it('aceita pelo menos um gênero em comum e ignora arquivo sem identificação', () => {
    expect(
      localSimilarIds({
        currentId: 550,
        currentGenreIds: [18],
        local,
      }),
    ).toEqual([13]);
  });

  it('retorna vazio quando não há gêneros atuais ou correspondências', () => {
    expect(
      localSimilarIds({
        currentId: 550,
        currentGenreIds: [],
        local,
      }),
    ).toEqual([]);
    expect(
      localSimilarIds({
        currentId: 550,
        currentGenreIds: [99],
        local,
      }),
    ).toEqual([]);
  });
});
