import { describe, expect, it } from 'vitest';
import {
  buildIdentifyDiagnostics,
  formatIdentifyDiagnostics,
} from './iptv-identify-diagnostics.js';
import { pickMovieMatch, titleTokensContained } from './iptv-movie-match.js';
import { evaluatePosterEvidence } from './iptv-poster-match.js';
import { parseM3uPlaylist } from './m3u-parser.js';
import { classifyM3uEntry } from './m3u-classify.js';
import { analyzeLogoUrl, tmdbPosterPathFromUrl } from './tmdb-logo-path.js';

const BARBARO_M3U = `#EXTM3U
#EXTINF:-1 tvg-name="o Bárbaro" tvg-logo="https://image.tmdb.org/t/p/w600_and_h900_bestv2/7pXoGVgYSLQpc4N3fGBcDzJHiL.jpg" group-title="FILMES | Ação",o Bárbaro
http://servidor.com/movie/usuario/senha/5427.mp4
`;

const CONAN_POSTER = '/7pXoGVgYSLQpc4N3fGBcDzJHiL.jpg';

const SEARCH_POOL = [
  {
    tmdbId: 9387,
    title: 'Conan, o Bárbaro',
    originalTitle: 'Conan the Barbarian',
    year: '1982',
    posterPath: CONAN_POSTER,
  },
  {
    tmdbId: 10852,
    title: 'Zhang: O Bárbaro',
    originalTitle: '倚天屠龍記之魔教教主',
    year: '1984',
    posterPath: '/aeNKu189bR8rvb9uLzo8chO8VCW.jpg',
  },
  {
    tmdbId: 37430,
    title: 'Conan, o Bárbaro',
    originalTitle: 'Conan the Barbarian',
    year: '2011',
    posterPath: '/zbks565OOTYsO3Cd9capcGz5hXX.jpg',
  },
  {
    tmdbId: 79433,
    title: 'Ronal, O Bárbaro',
    originalTitle: 'Ronal Barbaren',
    year: '2011',
    posterPath: '/tRFR0kGBSNhZLGM74QcUy09QMUr.jpg',
  },
  {
    tmdbId: 65590,
    title: 'O Bárbaro e a Geisha',
    originalTitle: 'The Barbarian and the Geisha',
    year: '1958',
    posterPath: '/reavQ6J7uZNaj4e6bgCIVvv3yBV.jpg',
  },
];

describe('caso o Bárbaro → Conan, o Bárbaro (1982)', () => {
  it('interpreta o registro M3U e extrai tvg-logo TMDB', () => {
    const [entry] = parseM3uPlaylist(BARBARO_M3U);
    expect(entry).toMatchObject({
      name: 'o Bárbaro',
      groupTitle: 'FILMES | Ação',
      streamUrl: 'http://servidor.com/movie/usuario/senha/5427.mp4',
    });
    expect(entry!.attrs['tvg-name']).toBe('o Bárbaro');
    expect(entry!.logoUrl).toContain('image.tmdb.org');
    const classified = classifyM3uEntry(entry!);
    expect(classified.contentType).toBe('movie');
    // URL de reprodução preservada (credenciais intactas).
    expect(classified.streamUrl).toBe(entry!.streamUrl);

    const logo = analyzeLogoUrl(entry!.logoUrl);
    expect(logo.provider).toBe('tmdb');
    expect(logo.posterPath).toBe(CONAN_POSTER);
    expect(logo.imageFileId).toBe('7pXoGVgYSLQpc4N3fGBcDzJHiL');
    expect(tmdbPosterPathFromUrl(entry!.logoUrl)).toBe(CONAN_POSTER);
  });

  it('reconhece contenção de tokens e identifica pelo pôster + nome', () => {
    expect(titleTokensContained('o Bárbaro', 'Conan, o Bárbaro')).toBe(true);
    expect(titleTokensContained('Barbaro', 'Conan, o Bárbaro')).toBe(true);
    expect(titleTokensContained('Duna', 'Duna: Parte Dois')).toBe(false);

    const decision = pickMovieMatch({
      queryTitle: 'o Bárbaro',
      year: null,
      m3uPosterPath: CONAN_POSTER,
      candidates: SEARCH_POOL,
    });
    expect(decision.kind).toBe('match');
    if (decision.kind === 'match') {
      expect(decision.candidate.tmdbId).toBe(9387);
      expect(decision.candidate.title).toBe('Conan, o Bárbaro');
      expect(decision.candidate.year).toBe('1982');
      expect(decision.evidence.posterExact).toBe(true);
      expect(decision.evidence.titleContained).toBe(true);
      expect(decision.method).toBe('poster_title');
      expect(decision.confidence).toBe('high');
    }
  });

  it('aceita variações de nome com o mesmo pôster', () => {
    for (const query of ['o barbaro', 'Barbaro', 'O BÁRBARO']) {
      const decision = pickMovieMatch({
        queryTitle: query,
        year: null,
        m3uPosterPath: CONAN_POSTER,
        candidates: SEARCH_POOL,
      });
      expect(decision.kind, query).toBe('match');
      if (decision.kind === 'match') {
        expect(decision.candidate.tmdbId).toBe(9387);
      }
    }
  });

  it('não escolhe Conan 2011 quando o pôster é do de 1982', () => {
    const decision = pickMovieMatch({
      queryTitle: 'Conan',
      year: null,
      m3uPosterPath: CONAN_POSTER,
      candidates: SEARCH_POOL,
    });
    // "Conan" sozinho é curto demais para contenção; com pôster exato ainda pode bater
    // se similaridade + poster forem suficientes — o importante é o tmdbId 9387.
    if (decision.kind === 'match') {
      expect(decision.candidate.tmdbId).toBe(9387);
    }
  });

  it('rejeita pôster que não combina com o nome (imagem errada)', () => {
    const decision = pickMovieMatch({
      queryTitle: 'Dengue',
      year: null,
      m3uPosterPath: CONAN_POSTER,
      candidates: [
        {
          tmdbId: 9387,
          title: 'Conan, o Bárbaro',
          originalTitle: 'Conan the Barbarian',
          year: '1982',
          posterPath: CONAN_POSTER,
        },
      ],
    });
    expect(decision.kind).toBe('ambiguous');
  });

  it('sem tvg-logo não inventa match só com token genérico', () => {
    const decision = pickMovieMatch({
      queryTitle: 'o Bárbaro',
      year: null,
      m3uPosterPath: null,
      candidates: SEARCH_POOL,
    });
    expect(decision.kind).not.toBe('match');
  });

  it('imagem de outro provedor não vira path TMDB', () => {
    expect(analyzeLogoUrl('https://cdn.example/poster.jpg')).toMatchObject({
      provider: 'other',
      posterPath: null,
      imageFileId: null,
    });
    expect(analyzeLogoUrl(null).provider).toBe('none');
  });

  it('evaluatePosterEvidence confirma Conan pelo path da imagem', () => {
    const outcome = evaluatePosterEvidence({
      title: 'o Bárbaro',
      year: null,
      posterPath: CONAN_POSTER,
      candidates: SEARCH_POOL,
    });
    expect(outcome.kind).toBe('match');
    if (outcome.kind === 'match') {
      expect(outcome.candidate.tmdbId).toBe(9387);
      expect(outcome.method).toBe('poster_title');
      expect(outcome.confidence).toBe('high');
    }
  });

  it('gera diagnóstico legível sem URL de stream', () => {
    const diag = buildIdentifyDiagnostics({
      contentLabel: 'o Bárbaro',
      originalName: 'o Bárbaro',
      logoUrl:
        'https://image.tmdb.org/t/p/w600_and_h900_bestv2/7pXoGVgYSLQpc4N3fGBcDzJHiL.jpg',
      titleSearch: 'realizada',
      imageAnalysis: 'realizada',
      matchFound: true,
      finalTitle: 'Conan, o Bárbaro',
      tmdbId: 9387,
      method: 'poster_title',
      confidence: 'high',
    });
    const text = formatIdentifyDiagnostics(diag);
    expect(text).toContain('Imagem encontrada: Sim');
    expect(text).toContain('Provedor identificado: TMDB');
    expect(text).toContain('7pXoGVgYSLQpc4N3fGBcDzJHiL');
    expect(text).toContain('Conan, o Bárbaro');
    expect(text).toContain('Nome + metadados da imagem');
    expect(text).toContain('Confiança: Alta');
    expect(text).not.toContain('servidor.com/movie');
  });
});
