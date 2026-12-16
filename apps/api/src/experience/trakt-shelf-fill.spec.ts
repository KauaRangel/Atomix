import { describe, expect, it } from 'vitest';
import type { CatalogItem } from '../catalog/catalog.types.js';
import type { TraktListItem } from '../trakt/trakt.types.js';
import {
  planTraktShelfFill,
  traktFillMayHaveMore,
} from './trakt-shelf-fill.js';

function entry(
  type: 'movie' | 'series',
  tmdbId: number,
  rank = tmdbId,
): TraktListItem {
  return {
    type,
    tmdbId,
    traktId: tmdbId,
    title: `${type}-${tmdbId}`,
    year: 2020,
    rank,
  };
}

function stub(item: TraktListItem): CatalogItem {
  return {
    tmdbId: item.tmdbId,
    type: item.type,
    title: item.title || String(item.tmdbId),
    overview: '',
    releaseDate: null,
    year: null,
    rating: null,
    voteCount: null,
    popularity: null,
    posterPath: null,
    backdropPath: null,
    posterUrl: null,
    backdropUrl: null,
    landscapeUrl: null,
    originalLanguage: null,
    genreIds: [],
  };
}

function local(tmdbId: number): CatalogItem {
  return { ...stub(entry('movie', tmdbId)), origin: 'local' };
}

describe('planTraktShelfFill', () => {
  const wanted = Array.from({ length: 40 }, (_, i) => entry('movie', i + 1));

  it('fonte local: só analisa hits até o limit (não a lista inteira)', () => {
    const map = new Map<string, CatalogItem>([
      ['movie:2', local(2)],
      ['movie:5', local(5)],
      ['movie:9', local(9)],
      ['movie:15', local(15)],
      ['movie:20', local(20)],
    ]);
    const plan = planTraktShelfFill(wanted, map, stub, {
      limit: 3,
      usePlayable: false,
    });
    expect(plan.fillLimit).toBe(3);
    expect(plan.candidates.map((item) => item.tmdbId)).toEqual([2, 5, 9]);
    expect(plan.candidates).toHaveLength(3);
    expect(plan.moreBehindCandidates).toBe(true);
  });

  it('fonte playable: enfileira a ordem do Trakt mas fillLimit = cards (não 940)', () => {
    const map = new Map<string, CatalogItem>([['movie:1', local(1)]]);
    const plan = planTraktShelfFill(wanted, map, stub, {
      limit: 10,
      usePlayable: true,
    });
    expect(plan.fillLimit).toBe(10);
    expect(plan.fillLimit).not.toBe(wanted.length);
    expect(plan.candidates).toHaveLength(40);
    expect(plan.candidates[0]?.tmdbId).toBe(1);
    expect(plan.candidates[0]?.origin).toBe('local');
    expect(plan.candidates[1]?.origin).toBeUndefined();
  });

  it('prévia de 10 nunca usa fillLimit = tamanho da lista', () => {
    const huge = Array.from({ length: 940 }, (_, i) => entry('movie', i + 1));
    const plan = planTraktShelfFill(huge, new Map(), stub, {
      limit: 10,
      usePlayable: true,
    });
    expect(plan.fillLimit).toBe(10);
    expect(plan.candidates.length).toBe(940);
  });
});

describe('traktFillMayHaveMore', () => {
  it('indica mais resultados quando encheu o limit com fila maior', () => {
    expect(traktFillMayHaveMore(10, 10, 940, false)).toBe(true);
    expect(traktFillMayHaveMore(3, 10, 940, false)).toBe(false);
    expect(traktFillMayHaveMore(3, 3, 3, true)).toBe(true);
    expect(traktFillMayHaveMore(2, 3, 2, false)).toBe(false);
  });
});
