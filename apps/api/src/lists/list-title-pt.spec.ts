import { describe, expect, it } from 'vitest';
import { knownListTitlePt } from './list-title-pt.js';

describe('knownListTitlePt', () => {
  it('traduz títulos comuns do Trakt', () => {
    expect(knownListTitlePt('IMDB: Top Rated Movies')).toBe(
      'IMDb: Filmes mais bem avaliados',
    );
    expect(knownListTitlePt('Christmas Movies')).toBe('Filmes de Natal');
    expect(knownListTitlePt('MARVEL Cinematic Universe')).toBe(
      'Universo Cinematográfico Marvel',
    );
  });

  it('devolve null quando não conhece', () => {
    expect(knownListTitlePt('Lista obscura xyz 999')).toBeNull();
  });
});
