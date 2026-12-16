import { CatalogService } from './catalog.service.js';
import { TmdbService } from './tmdb.service.js';

describe('CatalogService', () => {
  it('normaliza filmes populares sem expor a chave', async () => {
    const tmdb = {
      getMoviePopular: vi.fn().mockResolvedValue({
        page: 1,
        total_pages: 1,
        total_results: 1,
        results: [
          {
            id: 42,
            title: 'Farol',
            overview: 'Uma história costeira.',
            release_date: '2021-05-10',
            vote_average: 8.26,
            poster_path: '/poster.jpg',
            backdrop_path: '/back.jpg',
            original_language: 'pt',
            genre_ids: [18],
          },
        ],
      }),
      getConfiguration: vi.fn().mockResolvedValue({
        images: {
          secure_base_url: 'https://image.tmdb.org/t/p/',
          poster_sizes: ['w185', 'w342', 'w500'],
          backdrop_sizes: ['w300', 'w780', 'w1280'],
        },
      }),
    } as unknown as TmdbService;

    const service = new CatalogService(tmdb);
    const list = await service.getPopularMovies(1);
    const serialized = JSON.stringify(list);

    expect(list.items[0]).toMatchObject({
      tmdbId: 42,
      type: 'movie',
      title: 'Farol',
      year: '2021',
      posterUrl: 'https://image.tmdb.org/t/p/w342/poster.jpg',
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/back.jpg',
    });
    expect(serialized).not.toMatch(/api_key/i);
    expect(serialized).not.toContain('TMDB');
  });

  it('filtra filmografia pela função de direção', async () => {
    const tmdb = {
      getPersonMovieCredits: vi.fn().mockResolvedValue({
        crew: [
          {
            id: 1,
            title: 'Oppenheimer',
            job: 'Director',
            department: 'Directing',
            vote_average: 8.1,
            vote_count: 9000,
            popularity: 80,
            release_date: '2023-07-21',
            poster_path: '/a.jpg',
          },
          {
            id: 2,
            title: 'Outro crédito',
            job: 'Producer',
            department: 'Production',
            vote_average: 6,
            vote_count: 10,
            popularity: 5,
            release_date: '2010-01-01',
          },
        ],
        cast: [{ id: 3, title: 'Como ator', release_date: '2001-01-01' }],
      }),
      getConfiguration: vi.fn().mockResolvedValue({
        images: {
          secure_base_url: 'https://image.tmdb.org/t/p/',
          poster_sizes: ['w185', 'w342'],
          backdrop_sizes: ['w300', 'w1280'],
        },
      }),
    } as unknown as TmdbService;

    const service = new CatalogService(tmdb);
    const items = await service.getPersonTitles(525, 'movie', 'Directing');
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('Oppenheimer');
  });

  it('une similares e recomendações sem repetir o filme atual', async () => {
    const tmdb = {
      getMovieSimilar: vi.fn().mockResolvedValue({
        results: [
          {
            id: 10,
            title: 'Atual',
            poster_path: '/now.jpg',
          },
          {
            id: 11,
            title: 'Sem imagem',
          },
          {
            id: 12,
            title: 'Vizinho',
            poster_path: '/v.jpg',
          },
        ],
      }),
      getMovieRecommendations: vi.fn().mockResolvedValue({
        results: [
          {
            id: 12,
            title: 'Vizinho duplicado',
            poster_path: '/v.jpg',
          },
          {
            id: 13,
            title: 'Recomendado',
            poster_path: '/r.jpg',
          },
        ],
      }),
      getConfiguration: vi.fn().mockResolvedValue({
        images: {
          secure_base_url: 'https://image.tmdb.org/t/p/',
          poster_sizes: ['w342'],
          backdrop_sizes: ['w780'],
        },
      }),
    } as unknown as TmdbService;

    const service = new CatalogService(tmdb);
    const list = await service.getSimilarMovies(10);
    expect(list.items.map((item) => item.tmdbId)).toEqual([12, 13, 11]);
    expect(list.items.find((item) => item.tmdbId === 10)).toBeUndefined();
  });
});
