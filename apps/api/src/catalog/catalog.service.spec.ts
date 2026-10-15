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
});
