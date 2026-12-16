import { describe, expect, it } from 'vitest';
import {
  analyzeLogoUrl,
  movieYearFromM3uName,
  tmdbPosterPathFromUrl,
} from './tmdb-logo-path.js';

describe('tmdbPosterPathFromUrl', () => {
  it('extrai o path do poster TMDB do tvg-logo', () => {
    expect(
      tmdbPosterPathFromUrl(
        'https://image.tmdb.org/t/p/w600_and_h900_bestv2/k1sUHYBO8heFYs0ni1bE8K3ioFq.jpg',
      ),
    ).toBe('/k1sUHYBO8heFYs0ni1bE8K3ioFq.jpg');
  });

  it('ignora logos que não são do TMDB', () => {
    expect(tmdbPosterPathFromUrl('https://cdn.example/poster.jpg')).toBeNull();
  });

  it('separa id do arquivo de imagem do id do filme', () => {
    const logo = analyzeLogoUrl(
      'https://image.tmdb.org/t/p/w600_and_h900_bestv2/7pXoGVgYSLQpc4N3fGBcDzJHiL.jpg',
    );
    expect(logo.provider).toBe('tmdb');
    expect(logo.imageFileId).toBe('7pXoGVgYSLQpc4N3fGBcDzJHiL');
    expect(logo.posterPath).toBe('/7pXoGVgYSLQpc4N3fGBcDzJHiL.jpg');
    expect(Number(logo.imageFileId)).toBeNaN();
  });
});

describe('movieYearFromM3uName', () => {
  it('usa ano entre parênteses', () => {
    expect(movieYearFromM3uName('Homem-Aranha (2002)')).toBe(2002);
  });

  it('usa ano no final do nome', () => {
    expect(movieYearFromM3uName('Spider-Man 2002')).toBe(2002);
  });

  it('não trata ano histórico no meio do título como estreia', () => {
    expect(movieYearFromM3uName('A Rebelião de 1907')).toBeNull();
  });
});
