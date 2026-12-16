import { compareByLibraryAddition, compareShelfItems, combineShelfSources, itemMatchesShelf, shelfMediaTypes, shelfVisibleOnPage, tmdbDiscoverParams } from './browse-params.js';
import { defaultAppState } from './default-state.js';
import { defaultShelfCriteria } from './experience.types.js';

describe('tmdbDiscoverParams', () => {
  it('separa gênero de ordenação e combina gêneros', () => {
    const shelf = {
      ...defaultAppState.shelves[0],
      sort: 'rating' as const,
      matchAll: false,
      criteria: {
        ...defaultAppState.shelves[0].criteria,
        genreIds: [27, 35],
        yearFrom: 2020,
        minRating: 7,
        originalLanguage: 'en',
      },
    };
    const params = tmdbDiscoverParams('movie', shelf, [27, 35]);
    expect(params.with_genres).toBe('27|35');
    expect(params.sort_by).toBe('vote_average.desc');
    expect(params['primary_release_date.gte']).toBe('2020-01-01');
    expect(params['vote_average.gte']).toBe('7');
    expect(params.with_original_language).toBe('en');
  });

  it('exige todos os gêneros no modo simultâneo e filtra estúdios pelo identificador', () => {
    const shelf = {
      ...defaultAppState.shelves[0],
      matchAll: true,
      criteria: {
        ...defaultAppState.shelves[0].criteria,
        genreIds: [28, 35],
        companyIds: [420, 3],
      },
    };
    const params = tmdbDiscoverParams('movie', shelf, [28, 35]);
    expect(params.with_genres).toBe('28,35');
    expect(params.with_companies).toBe('420|3');
    const both = { type: 'movie', year: '2024', rating: 7, genreIds: [28, 35] };
    const onlyAction = { type: 'movie', year: '2024', rating: 7, genreIds: [28] };
    expect(itemMatchesShelf(both, shelf, null)).toBe(true);
    expect(itemMatchesShelf(onlyAction, shelf, null)).toBe(false);
  });

  it('usa data de estreia para séries', () => {
    const shelf = {
      ...defaultAppState.shelves[0],
      sort: 'release-asc' as const,
      criteria: {
        ...defaultAppState.shelves[0].criteria,
        yearTo: 2010,
      },
    };
    const params = tmdbDiscoverParams('series', shelf, []);
    expect(params.sort_by).toBe('first_air_date.asc');
    expect(params['first_air_date.lte']).toBe('2010-12-31');
  });

  it('aplica votos máximos, plataformas e classificação brasileira', () => {
    const shelf = {
      ...defaultAppState.shelves[0],
      sort: 'votes' as const,
      criteria: {
        ...defaultAppState.shelves[0].criteria,
        maxVotes: 10000,
        minVotes: 100,
        watchProviderIds: [8, 119],
        watchRegion: 'BR',
        certifications: ['14', '16'],
        personIds: [525],
        personDepartment: 'Directing',
      },
    };
    const params = tmdbDiscoverParams('movie', shelf, []);
    expect(params['vote_count.gte']).toBe('100');
    expect(params['vote_count.lte']).toBe('10000');
    expect(params.with_watch_providers).toBe('8|119');
    expect(params.watch_region).toBe('BR');
    expect(params.certification_country).toBe('BR');
    expect(params.certification).toBe('14|16');
    expect(params.with_crew).toBe('525');
  });

  it('inclui terror e filmes de mais de um gênero, e exclui os demais', () => {
    const shelf = {
      matchAll: false,
      criteria: defaultShelfCriteria({ genreIds: [27] }),
    };
    const horror = { type: 'movie', year: '2024', rating: 6, genreIds: [27] };
    const mixed = { type: 'movie', year: '2024', rating: 7, genreIds: [27, 53] };
    const comedy = { type: 'movie', year: '2024', rating: 8, genreIds: [35] };
    const unknown = { type: 'movie', year: '2024', rating: null, genreIds: [] };
    expect(itemMatchesShelf(horror, shelf, null)).toBe(true);
    expect(itemMatchesShelf(mixed, shelf, null)).toBe(true);
    expect(itemMatchesShelf(comedy, shelf, null)).toBe(false);
    expect(itemMatchesShelf(unknown, shelf, null)).toBe(false);
  });

  it('mantém a biblioteca local separada do catálogo externo', () => {
    const local = [{ tmdbId: 10, title: 'Na biblioteca' }];
    const remote = [{ tmdbId: 99, title: 'Só no catálogo' }];
    expect(combineShelfSources('local', local, remote)).toEqual(local);
    expect(combineShelfSources('tmdb', local, remote)).toEqual(remote);
    expect(combineShelfSources('both', local, remote)).toEqual([...local, ...remote]);
  });

  it('usa os mesmos identificadores de gênero da página de detalhes', () => {
    const detailGenres = [
      { id: 27, name: 'Terror' },
      { id: 18, name: 'Drama' },
    ];
    const shelf = {
      matchAll: false,
      criteria: defaultShelfCriteria({ genreIds: [27], minRating: 6 }),
    };
    expect(
      itemMatchesShelf(
        {
          type: 'movie',
          year: '2024',
          rating: 7,
          genreIds: detailGenres.map((genre) => genre.id),
        },
        shelf,
        null,
      ),
    ).toBe(true);
  });

  it('ordena por número de votos na lista local', () => {
    const left = { title: 'A', year: '2020', rating: 8, voteCount: 10 };
    const right = { title: 'B', year: '2021', rating: 7, voteCount: 90 };
    expect(compareShelfItems(left, right, 'votes')).toBeGreaterThan(0);
    expect(compareShelfItems(left, right, 'votes-asc')).toBeLessThan(0);
  });

  it('exclui gênero, aceita nota ausente e separa data da biblioteca do lançamento', () => {
    const base = {
      type: 'movie',
      year: '2020',
      rating: 8,
      genreIds: [28, 35],
      genreIdsKnown: true,
      addedAt: '2024-03-01T00:00:00.000Z',
    };
    const excluded = defaultShelfCriteria({ genreIds: [28], excludeGenreIds: [35] });
    expect(itemMatchesShelf(base, { matchAll: false, criteria: excluded }, null)).toBe(false);
    const excludedCert = defaultShelfCriteria({
      certifications: ['L', '10'],
      excludeCertifications: ['18'],
    });
    expect(
      itemMatchesShelf(
        { ...base, certificationKnown: true, certification: '10' },
        { matchAll: false, criteria: excludedCert },
        null,
      ),
    ).toBe(true);
    expect(
      itemMatchesShelf(
        { ...base, certificationKnown: true, certification: '18' },
        { matchAll: false, criteria: excludedCert },
        null,
      ),
    ).toBe(false);
    const unrated = defaultShelfCriteria({ minRating: 7, includeUnrated: true });
    expect(
      itemMatchesShelf({ ...base, rating: null }, { matchAll: false, criteria: unrated }, null),
    ).toBe(true);
    expect(
      itemMatchesShelf({ ...base, rating: null }, { matchAll: false, criteria: defaultShelfCriteria({ minRating: 7 }) }, null),
    ).toBe(false);
    const added = defaultShelfCriteria({ addedFrom: '2024-01-01', addedTo: '2024-12-31' });
    expect(itemMatchesShelf(base, { matchAll: false, criteria: added }, null)).toBe(true);
    expect(
      itemMatchesShelf({ ...base, addedAt: '2023-01-01' }, { matchAll: false, criteria: added }, null),
    ).toBe(false);
    // Situação de lançamento foi removida: valores antigos são ignorados.
    const legacyRelease = defaultShelfCriteria({ releaseWindow: 'upcoming' });
    expect(
      itemMatchesShelf(
        { ...base, year: '2099', releaseDate: null },
        { matchAll: false, criteria: legacyRelease },
        null,
      ),
    ).toBe(true);
    expect(itemMatchesShelf(base, { matchAll: false, criteria: legacyRelease }, null)).toBe(true);
  });

  it('no pool local, exige fato conhecido de plataforma (Discover confia no TMDB)', () => {
    const shelf = {
      matchAll: false,
      criteria: defaultShelfCriteria({ watchProviderIds: [8, 119] }),
    };
    const netflix = {
      type: 'movie',
      year: '2024',
      rating: 7,
      genreIds: [],
      watchProvidersKnown: true,
      watchProviderIds: [8],
    };
    const other = { ...netflix, watchProviderIds: [337] };
    const unknown = { ...netflix, watchProvidersKnown: false, watchProviderIds: [] };
    expect(itemMatchesShelf(netflix, shelf, null)).toBe(true);
    expect(itemMatchesShelf(other, shelf, null)).toBe(false);
    // Sem watchProvidersKnown o match local rejeita; o Discover não refiltra.
    expect(itemMatchesShelf(unknown, shelf, null)).toBe(false);
  });

  it('filtra premiação só com fato confirmado e separa vencedor de indicado', () => {
    const winner = {
      type: 'movie',
      year: '2003',
      rating: 8,
      genreIds: [],
      awardsKnown: true,
      awards: [{ id: 'oscar', won: true }],
    };
    const nominee = { ...winner, awards: [{ id: 'oscar', won: false }] };
    const unknown = { ...winner, awardsKnown: false, awards: [] };
    const won = defaultShelfCriteria({ awardIds: ['oscar'], awardMatch: 'won' });
    const nominated = defaultShelfCriteria({ awardIds: ['oscar'], awardMatch: 'nominated' });
    expect(itemMatchesShelf(winner, { matchAll: false, criteria: won }, null)).toBe(true);
    expect(itemMatchesShelf(nominee, { matchAll: false, criteria: won }, null)).toBe(false);
    expect(itemMatchesShelf(nominee, { matchAll: false, criteria: nominated }, null)).toBe(true);
    expect(itemMatchesShelf(winner, { matchAll: false, criteria: nominated }, null)).toBe(false);
    expect(itemMatchesShelf(unknown, { matchAll: false, criteria: won }, null)).toBe(false);
  });

  it('mantém filmes e séries juntos quando a prateleira pede os dois', () => {
    expect(shelfMediaTypes('movies', ['movie', 'series'])).toEqual(['movie', 'series']);
    expect(shelfMediaTypes('movies', ['movie'])).toEqual(['movie']);
    expect(shelfMediaTypes('series', ['series'])).toEqual(['series']);
    expect(shelfMediaTypes('series', ['movie'])).toEqual(['movie']);
  });

  it('ordena pela data de entrada na biblioteca e deixa sem data por último', () => {
    const older = { title: 'Antigo', addedAt: '2024-01-01T00:00:00.000Z' };
    const newer = { title: 'Novo', addedAt: '2026-05-01T00:00:00.000Z' };
    const missing = { title: 'Sem data', addedAt: null };
    expect(compareByLibraryAddition(newer, older)).toBeLessThan(0);
    expect(compareByLibraryAddition(older, newer)).toBeGreaterThan(0);
    expect(compareByLibraryAddition(missing, newer)).toBeGreaterThan(0);
  });

  it('usa as páginas salvas e preserva prateleira antiga que só tem áreas', () => {
    const legacy = { hidden: false, pageIds: [], areas: ['home', 'movies'], disabledAreas: [] };
    expect(shelfVisibleOnPage(legacy, 'movies')).toBe(true);
    expect(shelfVisibleOnPage(legacy, 'series')).toBe(false);
    const placed = { hidden: false, pageIds: ['library:desenhos', 'series'], areas: ['series'], disabledAreas: [] };
    expect(shelfVisibleOnPage(placed, 'library:desenhos')).toBe(true);
    expect(shelfVisibleOnPage(placed, 'series')).toBe(true);
    expect(shelfVisibleOnPage(placed, 'home')).toBe(false);
    expect(shelfVisibleOnPage({ ...placed, hidden: true }, 'series')).toBe(false);
  });
});
