import { describe, expect, it } from 'vitest';
import { mergeSeasonEpisodes } from './season-episodes.js';

describe('mergeSeasonEpisodes', () => {
  it('liga o arquivo local ao episódio certo e ignora outra temporada', () => {
    const episodes = mergeSeasonEpisodes(
      1,
      [
        {
          episode: 1,
          title: 'Piloto',
          overview: 'O começo.',
          runtimeMinutes: 58,
          stillUrl: 'https://image/still.jpg',
        },
        {
          episode: 2,
          title: 'O gato',
          overview: 'A continuação.',
          runtimeMinutes: 48,
          stillUrl: null,
        },
      ],
      [
        {
          season: 1,
          episode: 2,
          itemId: 'local-2',
          title: 'Arquivo 2',
          stillUrl: 'http://local/still.jpg',
        },
        {
          season: 2,
          episode: 1,
          itemId: 'local-s2',
          title: 'Outra temporada',
        },
        {
          season: 1,
          episode: 3,
          itemId: 'local-3',
          title: 'Só no disco',
        },
      ],
    );

    expect(episodes.map((item) => item.episode)).toEqual([1, 2, 3]);
    expect(episodes[0]?.itemId).toBeNull();
    expect(episodes[0]?.sources).toEqual([]);
    expect(episodes[0]?.title).toBe('Piloto');
    expect(episodes[1]?.itemId).toBe('local-2');
    expect(episodes[1]?.sources.map((source) => source.itemId)).toEqual(['local-2']);
    expect(episodes[1]?.title).toBe('O gato');
    expect(episodes[1]?.stillUrl).toBe('http://local/still.jpg');
    expect(episodes[2]?.itemId).toBe('local-3');
    expect(episodes[2]?.title).toBe('Só no disco');
    expect(episodes[2]?.stillUrl).toBeNull();
    expect(episodes.some((item) => item.itemId === 'local-s2')).toBe(false);
  });

  it('mantém várias fontes no mesmo episódio e prioriza a local', () => {
    const episodes = mergeSeasonEpisodes(
      1,
      [{ episode: 1, title: 'Piloto', overview: '', runtimeMinutes: 40, stillUrl: null }],
      [
        {
          season: 1,
          episode: 1,
          itemId: 'iptv:1',
          title: 'Externo',
          origin: 'iptv',
          label: 'Fonte A — 4K',
          libraryName: 'A',
          qualityLabel: '4K',
        },
        {
          season: 1,
          episode: 1,
          itemId: 'local-1',
          title: 'Local',
          origin: 'local',
          label: 'Biblioteca — 1080p',
          libraryName: 'Filmes',
          qualityLabel: '1080p',
        },
      ],
    );
    expect(episodes[0]?.itemId).toBe('local-1');
    expect(episodes[0]?.sources.map((source) => source.itemId)).toEqual([
      'local-1',
      'iptv:1',
    ]);
  });
});