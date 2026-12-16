import { evaluatePosterEvidence, normalizePosterPath } from './iptv-poster-match.js';
import { tmdbPosterPathFromUrl } from './tmdb-logo-path.js';

describe('iptv poster path identification', () => {
  const poster =
    'https://image.tmdb.org/t/p/w600_and_h900_bestv2/2UMu5YDcrj5Jhu0ZlQcceAR6pOf.jpg';
  const path = tmdbPosterPathFromUrl(poster)!;

  it('extrai o path independente da resolução', () => {
    expect(path).toBe('/2UMu5YDcrj5Jhu0ZlQcceAR6pOf.jpg');
    expect(
      normalizePosterPath(
        tmdbPosterPathFromUrl(
          'https://image.tmdb.org/t/p/original/2UMu5YDcrj5Jhu0ZlQcceAR6pOf.jpg',
        )!,
      ),
    ).toBe(path);
  });

  it('associa com confiança alta quando poster e título batem', () => {
    const outcome = evaluatePosterEvidence({
      title: 'Interestelar',
      year: 2014,
      posterPath: path,
      candidates: [
        {
          tmdbId: 157336,
          title: 'Interestelar',
          originalTitle: 'Interstellar',
          year: '2014',
          posterPath: path,
        },
        {
          tmdbId: 999,
          title: 'Outro filme',
          year: '2020',
          posterPath: '/outro.jpg',
        },
      ],
    });
    expect(outcome.kind).toBe('match');
    if (outcome.kind === 'match') {
      expect(outcome.candidate.tmdbId).toBe(157336);
      expect(outcome.method).toBe('poster_title');
      expect(outcome.confidence).toBe('high');
    }
  });

  it('sinaliza ambiguidade quando a imagem não pertence ao nome indicado', () => {
    const outcome = evaluatePosterEvidence({
      title: 'Dengue',
      year: null,
      posterPath: path,
      candidates: [
        {
          tmdbId: 1981,
          title: 'Charmed',
          originalTitle: 'Charmed',
          year: '1998',
          posterPath: path,
        },
      ],
    });
    expect(outcome.kind).toBe('ambiguous');
    if (outcome.kind === 'ambiguous') {
      expect(outcome.reason).toMatch(/diverge/i);
    }
  });

  it('não inventa match quando a imagem não existe nos candidatos', () => {
    const outcome = evaluatePosterEvidence({
      title: 'Avatar',
      year: 2009,
      posterPath: '/imagem-que-nao-existe.jpg',
      candidates: [
        {
          tmdbId: 19995,
          title: 'Avatar',
          year: '2009',
          posterPath: '/avatar-real.jpg',
        },
      ],
    });
    expect(outcome.kind).toBe('none');
  });

  it('aceita hit no álbum de posters do candidato com título compatível', () => {
    const outcome = evaluatePosterEvidence({
      title: 'Interestelar',
      year: 2014,
      posterPath: path,
      candidates: [
        {
          tmdbId: 157336,
          title: 'Interestelar',
          originalTitle: 'Interstellar',
          year: '2014',
          posterPath: '/capa-alternativa.jpg',
        },
      ],
      posterAlbumHits: [
        {
          tmdbId: 157336,
          title: 'Interestelar',
          originalTitle: 'Interstellar',
          year: '2014',
          posterPath: '/capa-alternativa.jpg',
        },
      ],
    });
    expect(outcome.kind).toBe('match');
    if (outcome.kind === 'match') {
      expect(outcome.candidate.tmdbId).toBe(157336);
    }
  });
});

describe('multi-fonte dedupe keys', () => {
  it('duas URLs diferentes do mesmo filme geram chaves de stream distintas', async () => {
    const { buildCatalogKey } = await import('./m3u-classify.js');
    const logo =
      'https://image.tmdb.org/t/p/w600_and_h900_bestv2/2UMu5YDcrj5Jhu0ZlQcceAR6pOf.jpg';
    const left = buildCatalogKey(
      {
        name: 'Interestelar (2014)',
        streamUrl: 'https://cdn-a.example/movie/1',
        groupTitle: 'Filmes',
        tvgId: null,
        logoUrl: logo,
        duration: null,
        attrs: {},
      },
      'movie',
      null,
      null,
    );
    const right = buildCatalogKey(
      {
        name: 'Interestelar (2014)',
        streamUrl: 'https://cdn-b.example/movie/1',
        groupTitle: 'Filmes',
        tvgId: null,
        logoUrl: logo,
        duration: null,
        attrs: {},
      },
      'movie',
      null,
      null,
    );
    expect(left).not.toBe(right);
  });
});
