import { describe, expect, it } from 'vitest';
import type { CatalogItem } from '../catalog/catalog.types.js';
import {
  discoverPagesForFill,
  mergeUniqueCatalogItems,
  padCatalogToLimit,
  selectPlayableUntilLimit,
} from './playback-availability.js';

function item(
  type: 'movie' | 'series',
  tmdbId: number,
  title = `Title ${tmdbId}`,
): CatalogItem {
  return {
    tmdbId,
    type,
    title,
    overview: '',
    releaseDate: '2024-01-01',
    posterPath: null,
    backdropPath: null,
    posterUrl: null,
    backdropUrl: null,
    landscapeUrl: null,
    year: '2024',
    rating: 7,
    voteCount: 100,
    popularity: 10,
    genreIds: [],
    originalLanguage: 'en',
  };
}

describe('mergeUniqueCatalogItems', () => {
  it('remove duplicatas do mesmo filme em várias fontes', () => {
    const merged = mergeUniqueCatalogItems([
      item('movie', 1, 'A'),
      item('movie', 1, 'A local'),
      item('movie', 2, 'B'),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0]?.title).toBe('A');
    expect(merged[1]?.tmdbId).toBe(2);
  });
});

describe('selectPlayableUntilLimit', () => {
  it('filme só local / só addon / ambos contam uma vez e preenche o limite', async () => {
    const playable = new Set([1, 2, 3, 5, 8]);
    const candidates = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => item('movie', id));
    const selected = await selectPlayableUntilLimit(candidates, 4, async (entry) =>
      playable.has(entry.tmdbId),
    );
    expect(selected.map((entry) => entry.tmdbId)).toEqual([1, 2, 3, 5]);
  });

  it('descarta sem reprodução e continua até esgotar candidatos', async () => {
    const playable = new Set([10, 20]);
    const candidates = [1, 2, 10, 3, 20, 4].map((id) => item('movie', id));
    const selected = await selectPlayableUntilLimit(candidates, 40, async (entry) =>
      playable.has(entry.tmdbId),
    );
    expect(selected.map((entry) => entry.tmdbId)).toEqual([10, 20]);
  });

  it('primeiros 40 com só 18 playable exige buscar além (simulado na lista)', async () => {
    const playable = new Set(
      Array.from({ length: 18 }, (_, i) => i + 1).concat(
        Array.from({ length: 22 }, (_, i) => i + 100),
      ),
    );
    const firstBatch = Array.from({ length: 40 }, (_, i) => item('movie', i + 1));
    const secondBatch = Array.from({ length: 40 }, (_, i) => item('movie', i + 100));
    const selected = await selectPlayableUntilLimit(
      [...firstBatch, ...secondBatch],
      40,
      async (entry) => playable.has(entry.tmdbId),
    );
    expect(selected).toHaveLength(40);
    expect(selected.filter((entry) => entry.tmdbId <= 40)).toHaveLength(18);
    expect(selected.filter((entry) => entry.tmdbId >= 100)).toHaveLength(22);
  });

  it('respeita maxMs e devolve o que já encontrou', async () => {
    const candidates = [1, 2, 3, 4, 5, 6].map((id) => item('movie', id));
    const started = Date.now();
    const selected = await selectPlayableUntilLimit(
      candidates,
      6,
      async (entry) => {
        await new Promise((resolve) => setTimeout(resolve, 40));
        return entry.tmdbId % 2 === 0;
      },
      { concurrency: 2, maxMs: 70 },
    );
    expect(Date.now() - started).toBeLessThan(250);
    expect(selected.length).toBeGreaterThanOrEqual(1);
    expect(selected.length).toBeLessThan(6);
    expect(selected.every((entry) => entry.tmdbId % 2 === 0)).toBe(true);
  });

  it('perCheckMs libera o lote sem esperar probes lentos', async () => {
    const candidates = [1, 2, 3].map((id) => item('movie', id));
    const started = Date.now();
    const selected = await selectPlayableUntilLimit(
      candidates,
      3,
      async (entry) => {
        if (entry.tmdbId === 2) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          return true;
        }
        return entry.tmdbId === 1;
      },
      { concurrency: 3, perCheckMs: 40, maxMs: 120 },
    );
    expect(Date.now() - started).toBeLessThan(180);
    expect(selected.map((entry) => entry.tmdbId)).toEqual([1]);
  });

  it('add-on com erro / não playable retorna false e não entra', async () => {
    await expect(
      selectPlayableUntilLimit(
        [item('movie', 1), item('movie', 2)],
        10,
        async (entry) => {
          if (entry.tmdbId === 1) {
            throw new Error('addon down');
          }
          return entry.tmdbId === 2;
        },
      ),
    ).rejects.toThrow('addon down');

    const safe = await selectPlayableUntilLimit(
      [item('movie', 1), item('movie', 2)],
      10,
      async (entry) => {
        try {
          if (entry.tmdbId === 1) {
            throw new Error('addon down');
          }
          return true;
        } catch {
          return false;
        }
      },
    );
    expect(safe.map((entry) => entry.tmdbId)).toEqual([2]);
  });
});

describe('discoverPagesForFill', () => {
  it('estima páginas extras quando faltam itens', () => {
    expect(discoverPagesForFill(40, 40)).toBe(0);
    expect(discoverPagesForFill(40, 18)).toBeGreaterThanOrEqual(1);
    expect(discoverPagesForFill(40, 0)).toBeLessThanOrEqual(25);
  });
});

describe('padCatalogToLimit', () => {
  it('completa com candidatos sem repetir os já selecionados', () => {
    const selected = [item('movie', 1), item('movie', 2)];
    const candidates = [
      item('movie', 2),
      item('movie', 3),
      item('movie', 4),
      item('movie', 5),
    ];
    expect(padCatalogToLimit(selected, candidates, 4).map((entry) => entry.tmdbId)).toEqual([
      1, 2, 3, 4,
    ]);
  });

  it('não ultrapassa o limite nem inventa itens', () => {
    expect(padCatalogToLimit([item('movie', 1)], [item('movie', 2)], 1)).toHaveLength(1);
    expect(padCatalogToLimit([], [item('movie', 9)], 0)).toEqual([]);
  });
});
