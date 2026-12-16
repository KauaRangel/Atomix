import { collectFacetValues, projectLibraryFacets, titlesNeedingLabels, type FacetLabels } from './library-facets.js';

const labels = (): FacetLabels => ({
  genres: { '28': 'Ação' },
  languages: { pt: 'Português' },
  companies: { '4': 'Paramount' },
  companyLogos: { '4': 'https://image.example/paramount.png', '9': '' },
  providers: { '8': 'Netflix' },
  providerLogos: { '8': 'https://image.example/netflix.png' },
  people: { '525': 'Christopher Nolan' },
  peoplePhotos: { '525': '/media/people/525' },
  collections: { '10': 'Batman' },
  collectionPosters: { '10': 'https://image.example/batman.jpg' },
  resolved: {},
});

describe('opções de filtro da biblioteca local', () => {
  const libraries = [
    {
      kind: 'movie' as const,
      items: [
        {
          season: null,
          tmdbId: 1,
          genreIds: [28],
          originalLanguage: 'pt',
          companyIds: [4, 9],
          watchProviderIds: [8],
          personIds: [525],
          collectionId: 10,
          certification: '14',
          year: 2008,
          rating: 8.2,
          voteCount: 100,
        },
        {
          season: null,
          tmdbId: 2,
          genreIds: [28],
          originalLanguage: 'en',
          companyIds: [4],
          watchProviderIds: [],
          personIds: [],
          collectionId: null,
          certification: 'L',
          year: 1999,
          rating: null,
          voteCount: null,
        },
      ],
    },
    {
      kind: 'series' as const,
      items: [
        {
          season: 1,
          tmdbId: 3,
          genreIds: [37],
          originalLanguage: 'ja',
          companyIds: [99],
          personIds: [7],
          collectionId: null,
          certification: '16',
          year: 2020,
          rating: 7,
          voteCount: 20,
        },
      ],
    },
  ];

  it('lista só gêneros, idiomas e classificações dos títulos do tipo pedido', () => {
    const collected = collectFacetValues(libraries, ['movie']);
    const facets = projectLibraryFacets(collected, labels(), false);

    expect(facets.genres.map((item) => item.name)).toEqual(['Ação']);
    expect(facets.languages.map((item) => item.id).sort()).toEqual(['en', 'pt']);
    expect(facets.certifications).toEqual(['L', '14']);
    expect(facets.companies.map((item) => item.id)).toEqual([4]);
    expect(facets.companies.find((item) => item.id === 4)?.logoUrl).toBe('https://image.example/paramount.png');
    expect(facets.providers).toEqual([{ id: 8, name: 'Netflix', logoUrl: 'https://image.example/netflix.png' }]);
    expect(facets.people).toEqual([
      { id: 525, name: 'Christopher Nolan', logoUrl: '/media/people/525' },
    ]);
    expect(facets.collections).toEqual([
      { id: 10, name: 'Batman', logoUrl: 'https://image.example/batman.jpg' },
    ]);
    expect(facets.ranges).toMatchObject({ yearMin: 1999, yearMax: 2008, ratingMin: 8.2, ratingMax: 8.2 });
  });

  it('não oferece estúdio ou pessoa sem nome associado a um título local', () => {
    const collected = collectFacetValues(libraries, ['series']);
    const facets = projectLibraryFacets(collected, labels(), false);

    expect(facets.genres.map((item) => item.id)).toEqual([37]);
    expect(facets.genres[0]?.name).toBe('Gênero 37');
    expect(facets.companies).toEqual([]);
    expect(facets.people).toEqual([]);
  });

  it('pede nomes apenas enquanto o título local ainda não foi resolvido', () => {
    const collected = collectFacetValues(libraries, ['movie']);
    expect(titlesNeedingLabels(collected, labels()).map((item) => item.tmdbId)).toEqual([1]);
    const resolved = labels();
    resolved.resolved['movie:1'] = true;
    resolved.resolved['movie:2'] = true;
    expect(titlesNeedingLabels(collected, resolved)).toEqual([]);
  });

  it('busca de novo um título resolvido quando o logotipo do estúdio ainda não foi conferido', () => {
    const collected = collectFacetValues(libraries, ['movie']);
    const resolved = labels();
    resolved.resolved['movie:1'] = true;
    resolved.resolved['movie:2'] = true;
    delete resolved.companyLogos['4'];
    expect(titlesNeedingLabels(collected, resolved).map((item) => item.tmdbId)).toEqual([1, 2]);
  });

  it('busca de novo um título resolvido quando a foto da pessoa ou o pôster da coleção ainda não foi conferido', () => {
    const collected = collectFacetValues(libraries, ['movie']);
    const resolved = labels();
    resolved.resolved['movie:1'] = true;
    resolved.resolved['movie:2'] = true;
    delete resolved.peoplePhotos['525'];
    expect(titlesNeedingLabels(collected, resolved).map((item) => item.tmdbId)).toEqual([1]);
    resolved.peoplePhotos['525'] = '/media/people/525';
    delete resolved.collectionPosters['10'];
    expect(titlesNeedingLabels(collected, resolved).map((item) => item.tmdbId)).toEqual([1]);
  });
});
