import { describe, expect, it } from 'vitest';
import {
  buildMovieSearchQueries,
  isAbbreviationOf,
  pickMovieMatch,
  scoreMovieCandidate,
} from './iptv-movie-match.js';

describe('iptv movie multi-strategy match', () => {
  const morteNovaPoster = '/rJBtPRoHb5d7irfipr1hDGNbimJ.jpg';

  it('reconhece Morte Nova como abreviação de Ano Novo, Morte Nova', () => {
    expect(isAbbreviationOf('Morte Nova', 'Ano Novo, Morte Nova')).toBe(true);
    expect(isAbbreviationOf('Morte Nova', 'Minutes to Midnight')).toBe(false);
  });

  it('identifica Morte Nova pelo pôster TMDB + abreviação (caso real)', () => {
    const decision = pickMovieMatch({
      queryTitle: 'Morte Nova',
      year: null,
      m3uPosterPath: morteNovaPoster,
      candidates: [
        {
          tmdbId: 365651,
          title: 'Ano Novo, Morte Nova',
          originalTitle: 'Minutes to Midnight',
          year: '2018',
          posterPath: morteNovaPoster,
        },
        {
          tmdbId: 75832,
          title: 'O Grande Mestre da Morte',
          originalTitle: '蔡李佛小子',
          year: '1976',
          posterPath: '/lnbqU4TcSP3FhuEmkycBn2y5gdk.jpg',
        },
      ],
    });
    expect(decision.kind).toBe('match');
    if (decision.kind === 'match') {
      expect(decision.candidate.tmdbId).toBe(365651);
      expect(decision.evidence.posterExact).toBe(true);
      expect(decision.evidence.titleAbbreviation).toBe(true);
      expect(decision.confidence).toBe('high');
      expect(['poster_title', 'poster_exact']).toContain(decision.method);
    }
  });

  it('identifica por título alternativo sem pôster', () => {
    const scored = scoreMovieCandidate({
      queryTitle: 'Minutes Midnight',
      year: 2018,
      candidate: {
        tmdbId: 365651,
        title: 'Ano Novo, Morte Nova',
        originalTitle: 'Minutes to Midnight',
        year: '2018',
        posterPath: null,
        altTitles: ['Minutes Midnight', 'New Year Death'],
      },
    });
    expect(scored.evidence.altTitleMatch || scored.evidence.titleAbbreviation).toBe(true);
    expect(scored.score).toBeGreaterThanOrEqual(0.8);
  });

  it('não associa automaticamente candidatos ambíguos com nomes parecidos', () => {
    const decision = pickMovieMatch({
      queryTitle: 'Batman',
      year: null,
      candidates: [
        {
          tmdbId: 1,
          title: 'Batman',
          originalTitle: 'Batman',
          year: '1989',
          posterPath: '/a.jpg',
        },
        {
          tmdbId: 2,
          title: 'Batman',
          originalTitle: 'The Batman',
          year: '2022',
          posterPath: '/b.jpg',
        },
      ],
    });
    expect(decision.kind).not.toBe('match');
  });

  it('não promove token único curto sem outras evidências', () => {
    const decision = pickMovieMatch({
      queryTitle: 'Duna',
      year: null,
      candidates: [
        {
          tmdbId: 1,
          title: 'Duna: Parte Dois',
          originalTitle: 'Dune: Part Two',
          year: '2024',
          posterPath: null,
        },
      ],
    });
    expect(decision.kind).not.toBe('match');
  });

  it('com pôster TMDB promove token contido no título oficial', () => {
    const decision = pickMovieMatch({
      queryTitle: 'o Bárbaro',
      year: null,
      m3uPosterPath: '/7pXoGVgYSLQpc4N3fGBcDzJHiL.jpg',
      candidates: [
        {
          tmdbId: 9387,
          title: 'Conan, o Bárbaro',
          originalTitle: 'Conan the Barbarian',
          year: '1982',
          posterPath: '/7pXoGVgYSLQpc4N3fGBcDzJHiL.jpg',
        },
      ],
    });
    expect(decision.kind).toBe('match');
    if (decision.kind === 'match') {
      expect(decision.evidence.titleContained).toBe(true);
      expect(decision.method).toBe('poster_title');
    }
  });

  it('aceita nome+ano com correspondência forte', () => {
    const decision = pickMovieMatch({
      queryTitle: 'Interestelar',
      year: 2014,
      candidates: [
        {
          tmdbId: 157336,
          title: 'Interestelar',
          originalTitle: 'Interstellar',
          year: '2014',
          posterPath: '/x.jpg',
        },
      ],
    });
    expect(decision.kind).toBe('match');
    if (decision.kind === 'match') {
      expect(decision.method).toBe('name_year');
    }
  });

  it('gera variantes de busca úteis', () => {
    const queries = buildMovieSearchQueries('Ano Novo, Morte Nova');
    expect(queries[0]).toBe('Ano Novo, Morte Nova');
    expect(queries.some((q) => !q.includes(','))).toBe(true);
  });

  it('sinaliza divergência forte entre pôster e nome', () => {
    const decision = pickMovieMatch({
      queryTitle: 'Dengue',
      year: null,
      m3uPosterPath: '/charmed.jpg',
      candidates: [
        {
          tmdbId: 1981,
          title: 'Charmed',
          originalTitle: 'Charmed',
          year: '1998',
          posterPath: '/charmed.jpg',
        },
      ],
    });
    expect(decision.kind).toBe('ambiguous');
  });
});
