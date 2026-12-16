import {
  isBrazilianDubbedTrailer,
  pickBrazilianDubbedTrailer,
  pickOfficialTrailer,
} from './hero-trailer.js';

describe('hero-trailer', () => {
  it('aceita trailer dublado em português do Brasil', () => {
    expect(
      isBrazilianDubbedTrailer({
        site: 'YouTube',
        type: 'Trailer',
        key: 'abc123',
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        name: 'Trailer oficial dublado',
        official: true,
      }),
    ).toBe(true);
  });

  it('recusa trailer legendado mesmo em pt-BR', () => {
    expect(
      isBrazilianDubbedTrailer({
        site: 'YouTube',
        type: 'Trailer',
        key: 'xyz',
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        name: 'Trailer legendado',
      }),
    ).toBe(false);
  });

  it('aceita trailer pt-BR mesmo sem a palavra dublado no título', () => {
    expect(
      isBrazilianDubbedTrailer({
        site: 'YouTube',
        type: 'Trailer',
        key: 'ptbr',
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        name: 'Official Trailer',
      }),
    ).toBe(true);
  });

  it('recusa trailer cujo título diz dublado, mas o idioma informado não é pt-BR', () => {
    expect(
      isBrazilianDubbedTrailer({
        site: 'YouTube',
        type: 'Trailer',
        key: 'nome',
        iso_639_1: 'en',
        iso_3166_1: 'US',
        name: 'Trailer dublado',
      }),
    ).toBe(false);
  });

  it('recusa trailer em inglês', () => {
    expect(
      isBrazilianDubbedTrailer({
        site: 'YouTube',
        type: 'Trailer',
        key: 'eng',
        iso_639_1: 'en',
        iso_3166_1: 'US',
        name: 'Official Trailer',
      }),
    ).toBe(false);
  });

  it('prioriza o trailer oficial dublado', () => {
    const picked = pickBrazilianDubbedTrailer([
      {
        site: 'YouTube',
        type: 'Trailer',
        key: 'first',
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        name: 'Trailer dublado',
        official: false,
      },
      {
        site: 'YouTube',
        type: 'Trailer',
        key: 'official',
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        name: 'Trailer oficial dublado',
        official: true,
      },
    ]);

    expect(picked?.key).toBe('official');
  });

  it('escolhe a versão dublada com maior resolução quando o TMDB informa o tamanho', () => {
    const picked = pickBrazilianDubbedTrailer([
      {
        site: 'YouTube',
        type: 'Trailer',
        key: 'sd',
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        name: 'Trailer dublado',
        official: true,
        size: 720,
      },
      {
        site: 'YouTube',
        type: 'Trailer',
        key: 'hd',
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        name: 'Trailer dublado',
        official: false,
        size: 1080,
      },
    ]);

    expect(picked?.key).toBe('hd');
  });

  it('usa o nome do trailer quando o TMDB não informa uma resolução útil', () => {
    const picked = pickBrazilianDubbedTrailer([
      {
        site: 'YouTube',
        type: 'Trailer',
        key: 'named-sd',
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        name: 'Trailer dublado 720p',
        official: true,
        size: 0,
      },
      {
        site: 'YouTube',
        type: 'Trailer',
        key: 'named-hd',
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        name: 'Trailer oficial dublado 1080p',
        official: false,
        size: 0,
      },
    ]);

    expect(picked?.key).toBe('named-hd');
  });

  it('prioriza trailer oficial em português do Brasil', () => {
    const picked = pickOfficialTrailer([
      {
        site: 'YouTube',
        type: 'Teaser',
        key: 'teaser',
        official: true,
        iso_639_1: 'en',
      },
      {
        site: 'YouTube',
        type: 'Trailer',
        key: 'oficial-br',
        official: true,
        iso_639_1: 'pt',
        iso_3166_1: 'BR',
        size: 1080,
      },
      {
        site: 'Vimeo',
        type: 'Trailer',
        key: 'outro',
        official: true,
      },
    ]);
    expect(picked?.key).toBe('oficial-br');
  });
});
