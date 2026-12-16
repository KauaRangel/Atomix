import { describe, expect, it } from 'vitest';
import { classifyM3uEntry } from './m3u-classify.js';
import {
  parseSeriesMarks,
  seriesCatalogId,
  seriesDisplayTitle,
  seriesGroupKey,
} from './iptv-series-title.js';

describe('parseSeriesMarks', () => {
  it('reconhece S01E01, 1x01 e Temporada/Episódio', () => {
    expect(parseSeriesMarks('Shameless S01E01')).toEqual({ season: 1, episode: 1 });
    expect(parseSeriesMarks('Shameless - 1x02')).toEqual({ season: 1, episode: 2 });
    expect(parseSeriesMarks('Shameless - Temporada 03 - Episódio 04')).toEqual({
      season: 3,
      episode: 4,
    });
  });

  it('reconhece S01.E01 e S01-E01', () => {
    expect(parseSeriesMarks('Shameless S01.E01')).toEqual({ season: 1, episode: 1 });
    expect(parseSeriesMarks('Shameless S01-E02')).toEqual({ season: 1, episode: 2 });
  });

  it('reconhece só temporada', () => {
    expect(parseSeriesMarks('Shameless Temporada 05')).toEqual({
      season: 5,
      episode: null,
    });
  });

  it('reconhece padrões do Mentalista e variantes T/EP/ordinal', () => {
    expect(parseSeriesMarks('O Mentalista S01E02')).toEqual({ season: 1, episode: 2 });
    expect(parseSeriesMarks('O Mentalista S1E2')).toEqual({ season: 1, episode: 2 });
    expect(parseSeriesMarks('O Mentalista S01 E02')).toEqual({ season: 1, episode: 2 });
    expect(parseSeriesMarks('The Mentalist S01E02')).toEqual({ season: 1, episode: 2 });
    expect(parseSeriesMarks('The Mentalist 1x02')).toEqual({ season: 1, episode: 2 });
    expect(parseSeriesMarks('O Mentalista Temporada 1 Episódio 2')).toEqual({
      season: 1,
      episode: 2,
    });
    expect(parseSeriesMarks('O Mentalista T01 EP02')).toEqual({ season: 1, episode: 2 });
    expect(parseSeriesMarks('O Mentalista - 1ª Temporada - Episódio 02')).toEqual({
      season: 1,
      episode: 2,
    });
  });
});

describe('seriesDisplayTitle / seriesGroupKey', () => {
  it('unifica episódios da mesma série sob um título', () => {
    const a = seriesDisplayTitle('Shameless S01E01');
    const b = seriesDisplayTitle('Shameless S11E12');
    const c = seriesDisplayTitle('Shameless - 2x01');
    expect(a).toBe('Shameless');
    expect(b).toBe('Shameless');
    expect(c).toBe('Shameless');
    expect(seriesGroupKey('Shameless S01E01')).toBe(seriesGroupKey('Shameless S11E12'));
    expect(seriesCatalogId('Shameless S01E01')).toBe(seriesCatalogId('Shameless S02E05'));
  });

  it('extrai O Mentalista e agrupa todos os episódios numa única chave', () => {
    const names = [
      'O Mentalista S01E01',
      'O Mentalista S01E02',
      'O Mentalista S02E10',
      'O Mentalista - 1x03',
      'O Mentalista T01 EP04',
      'O Mentalista - 1ª Temporada - Episódio 05',
    ];
    for (const name of names) {
      expect(seriesDisplayTitle(name, 'Séries')).toBe('O Mentalista');
    }
    const keys = new Set(names.map((name) => seriesGroupKey(name, 'Séries')));
    expect(keys.size).toBe(1);
  });

  it('não usa group-title genérico Séries como título oficial', () => {
    expect(seriesDisplayTitle('O Mentalista S01E01', 'Séries')).toBe('O Mentalista');
    expect(seriesDisplayTitle('O Mentalista S01E01', 'Séries')).not.toBe('Séries');
  });

  it('não mistura séries diferentes com nomes parecidos', () => {
    expect(seriesGroupKey('Shameless S01E01')).not.toBe(seriesGroupKey('Shameless UK S01E01'));
  });

  it('usa o group-title quando o nome limpo é só o episódio', () => {
    expect(seriesDisplayTitle('S01E01 - Piloto', 'Breaking Bad')).toBe('Breaking Bad');
    expect(seriesGroupKey('S01E01 - Piloto', 'Breaking Bad')).toBe(
      seriesGroupKey('Breaking Bad S02E01'),
    );
  });

  it('100 episódios geram uma única chave de busca (não 100 pesquisas)', () => {
    const names = Array.from(
      { length: 100 },
      (_, index) => `O Mentalista S01E${String(index + 1).padStart(2, '0')}`,
    );
    const keys = new Set(names.map((name) => seriesGroupKey(name, 'Séries')));
    expect(keys.size).toBe(1);
    expect(seriesDisplayTitle(names[0]!, 'Séries')).toBe('O Mentalista');
  });
});

describe('classifyM3uEntry series marks', () => {
  it('classifica variantes de nomenclatura como série', () => {
    const variants = [
      'Shameless S01E01',
      'Shameless - 1x01',
      'Shameless - Temporada 01 - Episódio 01',
      'Shameless S01.E01',
      'O Mentalista S01E01',
      'O Mentalista T01 EP01',
      'O Mentalista - 1ª Temporada - Episódio 01',
    ];
    for (const name of variants) {
      const entry = classifyM3uEntry({
        name,
        streamUrl: 'https://cdn.example/ep.mkv',
        groupTitle: 'Séries',
        tvgId: null,
        logoUrl: null,
        duration: null,
        attrs: {},
      });
      expect(entry.contentType).toBe('series');
      expect(entry.season).toBe(1);
      expect(entry.episode).toBe(1);
    }
  });
});
