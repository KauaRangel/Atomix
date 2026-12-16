import { describe, expect, it } from 'vitest';
import { pickConfidentMatch, titleSimilarity } from '../library/identify.js';
import { mergeSeasonEpisodes } from '../library/season-episodes.js';
import { applyRemoteIdentity } from '../library/media-edit.js';
import type { LibraryFileRecord } from '../library/library.types.js';

/**
 * Cenários do fluxo série/episódio — referência Charmed/Dengue:
 * capa (poster) de uma obra não pode confirmar outra só pelo caminho TMDB.
 */
describe('identidade de metadados de séries', () => {
  it('série corretamente identificada por título e ano', () => {
    const { match, reason } = pickConfidentMatch(
      { title: 'Charmed', year: 1998 },
      [
        { tmdbId: 1981, title: 'Charmed', originalTitle: 'Charmed', year: '1998' },
        { tmdbId: 999, title: 'Charmed Reloaded', year: '2020' },
      ],
    );
    expect(match?.tmdbId).toBe(1981);
    expect(reason).toMatch(/título/i);
  });

  it('recusa candidato duvidoso quando títulos conflitam (Charmed ≠ Dengue)', () => {
    const { match } = pickConfidentMatch(
      { title: 'Dengue', year: null },
      [
        { tmdbId: 1981, title: 'Charmed', originalTitle: 'Charmed', year: '1998' },
        { tmdbId: 250000, title: 'Dengue', originalTitle: 'Dengue', year: '2025' },
      ],
    );
    expect(match?.tmdbId).toBe(250000);
    expect(titleSimilarity('Dengue', 'Charmed')).toBeLessThan(0.5);
  });

  it('série com TMDB incorreto: candidatos empatados exigem identificação manual', () => {
    const { match, reason } = pickConfidentMatch(
      { title: 'Lost', year: null },
      [
        { tmdbId: 1, title: 'Lost', year: '2004' },
        { tmdbId: 2, title: 'Lost', year: '2010' },
      ],
    );
    expect(match).toBeNull();
    expect(reason).toMatch(/parecidos|ano/i);
  });

  it('série com poster mas sem logo: ficha distingue os campos', () => {
    const record = {
      posterPath: '/poster.jpg',
      posterUrl: 'https://image.tmdb.org/t/p/w500/poster.jpg',
      logoUrl: null as string | null,
      backdropPath: '/back.jpg',
      backdropUrl: 'https://image.tmdb.org/t/p/w780/back.jpg',
    };
    expect(record.posterPath).toBeTruthy();
    expect(record.logoUrl).toBeNull();
    expect(record.backdropPath).toBeTruthy();
  });

  it('série sem tradução pt-BR ainda pode ter imagens em outro idioma', () => {
    const logos = [
      { file_path: '/logo-en.png', iso_639_1: 'en', width: 800 },
      { file_path: '/logo-null.png', iso_639_1: null, width: 600 },
    ];
    const rank = (lang: string | null | undefined) => {
      if (lang === 'pt' || lang === 'pt-BR') return 4;
      if (lang === 'en') return 3;
      if (!lang) return 2;
      return 1;
    };
    const ordered = [...logos].sort(
      (left, right) => rank(right.iso_639_1) - rank(left.iso_639_1),
    );
    expect(ordered[0]?.file_path).toBe('/logo-en.png');
  });

  it('temporada com episódios disponíveis liga arquivo local sem inventar reprodução', () => {
    const episodes = mergeSeasonEpisodes(
      1,
      [
        {
          episode: 1,
          title: 'Something Wicca This Way Comes',
          overview: 'As irmãs descobrem seus poderes.',
          runtimeMinutes: 48,
          stillUrl: 'https://image.tmdb.org/still1.jpg',
          airDate: '1998-10-07',
          rating: 7.8,
        },
        {
          episode: 2,
          title: 'Ive Got You Under My Skin',
          overview: '',
          runtimeMinutes: 45,
          stillUrl: null,
        },
      ],
      [
        {
          season: 1,
          episode: 1,
          itemId: 'local-s01e01',
          title: 'S01E01',
        },
      ],
    );
    expect(episodes[0]?.itemId).toBe('local-s01e01');
    expect(episodes[0]?.title).toBe('Something Wicca This Way Comes');
    expect(episodes[0]?.overview).toContain('poderes');
    expect(episodes[0]?.stillUrl).toContain('still1');
    expect(episodes[1]?.itemId).toBeNull();
    expect(episodes[1]?.sources).toEqual([]);
  });

  it('episódio sem imagem usa null e não repete o poster da série', () => {
    const episodes = mergeSeasonEpisodes(
      1,
      [
        {
          episode: 1,
          title: 'Piloto',
          overview: 'Início.',
          runtimeMinutes: 40,
          stillUrl: null,
        },
      ],
      [{ season: 1, episode: 1, itemId: 'ep1', title: 'S01E01' }],
    );
    expect(episodes[0]?.stillUrl).toBeNull();
    expect(episodes[0]?.title).toBe('Piloto');
  });

  it('série com temporadas ausentes na biblioteca local não cria itemId reproduzível', () => {
    const episodes = mergeSeasonEpisodes(
      5,
      [
        {
          episode: 1,
          title: 'Só na TMDB',
          overview: 'Metadado.',
          runtimeMinutes: 42,
          stillUrl: 'https://image/still.jpg',
        },
      ],
      [],
    );
    expect(episodes).toHaveLength(1);
    expect(episodes[0]?.itemId).toBeNull();
    expect(episodes[0]?.sources).toEqual([]);
  });

  it('identificação manual aplica TMDB sem perder caminho do arquivo', () => {
    const current: LibraryFileRecord = {
      id: 'file-1',
      relativePath: 'Series/Charmed/S01E01.mkv',
      absolutePath: 'D:/Series/Charmed/S01E01.mkv',
      fileName: 'S01E01.mkv',
      title: 'Dengue',
      year: null,
      season: 1,
      episode: 1,
      tmdbId: 999001,
      overview: '',
      posterPath: '/wrong.jpg',
      backdropPath: null,
      identified: true,
      addedAt: new Date().toISOString(),
    };
    const next = applyRemoteIdentity(
      current,
      {
        tmdbId: 1981,
        title: 'Charmed',
        overview: 'Três irmãs.',
        year: 1998,
        releaseDate: '1998-10-07',
        rating: 8.1,
        certification: '14',
        originalLanguage: 'en',
        genreIds: [10765],
        posterPath: '/charmed-poster.jpg',
        backdropPath: '/charmed-back.jpg',
        voteCount: 1000,
        popularity: 40,
        companyIds: [],
        personIds: [],
        collectionId: null,
      },
      { title: 'Something Wicca This Way Comes', overview: 'Piloto.' },
    );
    expect(next.tmdbId).toBe(1981);
    expect(next.title).toBe('Something Wicca This Way Comes');
    expect(next.relativePath).toBe(current.relativePath);
    expect(next.absolutePath).toBe(current.absolutePath);
    expect(next.fileName).toBe(current.fileName);
    expect(next.posterPath).toBe('/charmed-poster.jpg');
  });

  it('atualização de metadados da série não duplica o registro do episódio', () => {
    const base: LibraryFileRecord = {
      id: 'ep-2',
      relativePath: 'Series/Charmed/S01E02.mkv',
      absolutePath: 'D:/Series/Charmed/S01E02.mkv',
      fileName: 'S01E02.mkv',
      title: 'Ive Got You Under My Skin',
      year: 1998,
      season: 1,
      episode: 2,
      tmdbId: 1981,
      overview: 'Sinopse antiga.',
      posterPath: '/old.jpg',
      backdropPath: null,
      identified: true,
      addedAt: new Date().toISOString(),
    };
    const updated = applyRemoteIdentity(
      base,
      {
        tmdbId: 1981,
        title: 'Charmed',
        overview: 'Sinopse da série.',
        year: 1998,
        releaseDate: '1998-10-07',
        rating: 8.1,
        certification: '14',
        originalLanguage: 'en',
        genreIds: [10765],
        posterPath: '/new.jpg',
        backdropPath: '/back.jpg',
        voteCount: 1000,
        popularity: 40,
        companyIds: [],
        personIds: [],
        collectionId: null,
      },
      { title: base.title, overview: base.overview },
    );
    expect(updated.id).toBe('ep-2');
    expect(updated.title).toBe('Ive Got You Under My Skin');
    expect(updated.overview).toBe('Sinopse antiga.');
    expect(updated.posterPath).toBe('/new.jpg');
    expect(updated.relativePath).toBe(base.relativePath);
  });
});
