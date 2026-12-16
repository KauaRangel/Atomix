import { describe, expect, it } from 'vitest';
import { selectLoginPosters, selectLoginScenes } from './login-wall.js';

describe('pôsteres do login', () => {
  it('deduplica episódios e ignora título sem arte local', () => {
    const posters = selectLoginPosters([
      {
        id: 'lib',
        enabled: true,
        items: [
          {
            id: 'lib:Filmes/Duna.mkv',
            title: 'Duna',
            season: null,
            tmdbId: 438631,
            popularity: 20,
            localArtwork: { poster: 'D:/Midia/Duna/poster.jpg' },
          },
          {
            id: 'lib:Series/Gotham/S01E01.mkv',
            title: 'Gotham',
            season: 1,
            tmdbId: 60708,
            popularity: 40,
            localArtwork: { poster: 'D:/Midia/Gotham/poster.jpg' },
          },
          {
            id: 'lib:Series/Gotham/S01E02.mkv',
            title: 'Gotham',
            season: 1,
            tmdbId: 60708,
            popularity: 10,
            localArtwork: { poster: 'D:/Midia/Gotham/poster.jpg' },
          },
          {
            id: 'lib:Filmes/SemCapa.mkv',
            title: 'Sem capa',
            season: null,
            tmdbId: 1,
            localArtwork: {},
          },
        ],
      },
      {
        id: 'off',
        enabled: false,
        items: [
          {
            id: 'off:oculto.mkv',
            title: 'Oculto',
            season: null,
            tmdbId: 2,
            localArtwork: { poster: 'D:/Midia/oculto.jpg' },
          },
        ],
      },
    ]);

    expect(posters.map((poster) => poster.title)).toEqual(['Gotham', 'Duna']);
    expect(posters[0]?.src.startsWith('/media/artwork?')).toBe(true);
    expect(posters[0]?.src.includes('D:')).toBe(false);
    expect(posters[0]?.src.includes('poster.jpg')).toBe(false);
  });

  it('agrupa episódios sem TMDB pelo título e limita a seleção', () => {
    const episodes = [0, 1, 2].map((index) => ({
      id: `lib:ep-${index}.mkv`,
      title: 'Mesma série',
      season: 1,
      tmdbId: null,
      popularity: index,
      localArtwork: { poster: `cache/${index}.jpg` },
    }));
    const movies = Array.from({ length: 40 }, (_, index) => ({
      id: `lib:filme-${index}.mkv`,
      title: `Filme ${index}`,
      season: null,
      tmdbId: null,
      popularity: index,
      localArtwork: { preferred: { poster: `cache/filme-${index}.jpg` } },
    }));
    const grouped = selectLoginPosters([{ id: 'lib', enabled: true, items: episodes }]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0]?.title).toBe('Mesma série');
    const limited = selectLoginPosters([{ id: 'lib', enabled: true, items: movies }]);
    expect(limited).toHaveLength(36);
    expect(limited[0]?.title).toBe('Filme 39');
  });
});

describe('cenas da tela de perfis', () => {
  it('prefere backdrop local e inclui logo quando existe', () => {
    const scenes = selectLoginScenes([
      {
        id: 'lib',
        enabled: true,
        items: [
          {
            id: 'lib:Filmes/Duna.mkv',
            title: 'Duna',
            season: null,
            tmdbId: 438631,
            popularity: 50,
            localArtwork: {
              poster: 'D:/Midia/Duna/poster.jpg',
              backdrop: 'D:/Midia/Duna/backdrop.jpg',
              logo: 'D:/Midia/Duna/logo.png',
            },
          },
          {
            id: 'lib:Filmes/SoPoster.mkv',
            title: 'Só pôster',
            season: null,
            tmdbId: 2,
            popularity: 10,
            localArtwork: { poster: 'D:/Midia/SoPoster/poster.jpg' },
          },
          {
            id: 'lib:Filmes/SemArte.mkv',
            title: 'Sem arte',
            season: null,
            tmdbId: 3,
            localArtwork: {},
          },
        ],
      },
    ]);
    expect(scenes.map((scene) => scene.title)).toEqual(['Duna', 'Só pôster']);
    expect(scenes[0]?.backdrop.includes('kind=backdrop')).toBe(true);
    expect(scenes[0]?.logo?.includes('kind=logo')).toBe(true);
    expect(scenes[1]?.backdrop.includes('kind=poster')).toBe(true);
    expect(scenes[1]?.logo).toBeNull();
  });
});
