import { describe, expect, it } from 'vitest';
import { pickConfidentMatch } from '../library/identify.js';
import { seriesTitleFromEntry } from './iptv-identify.service.js';
import { parseSeriesMarks, seriesDisplayTitle, seriesGroupKey } from './iptv-series-title.js';

/**
 * Contrato da identificação automática de séries M3U:
 * mesmo critério de confiança da busca manual (pickConfidentMatch + searchSeries),
 * título extraído do nome do episódio, uma chave por série.
 */
describe('identificação automática de séries M3U', () => {
  it('extrai título e S/E de O Mentalista S01E01', () => {
    const name = 'O Mentalista S01E01';
    expect(seriesDisplayTitle(name, 'Séries')).toBe('O Mentalista');
    expect(parseSeriesMarks(name)).toEqual({ season: 1, episode: 1 });
    expect(seriesTitleFromEntry({ name, groupTitle: 'Séries' })).toBe('O Mentalista');
  });

  it('aceita correspondência confiável pelo nome traduzido (pt-BR)', () => {
    const { match, reason } = pickConfidentMatch(
      { title: 'O Mentalista', year: null },
      [
        {
          tmdbId: 1411,
          title: 'O Mentalista',
          originalTitle: 'The Mentalist',
          year: '2008',
        },
        {
          tmdbId: 9999,
          title: 'Mental',
          originalTitle: 'Mental',
          year: '2009',
        },
      ],
    );
    expect(match?.tmdbId).toBe(1411);
    expect(reason).toMatch(/parecido|conferem/i);
  });

  it('não associa automaticamente quando há dois candidatos igualmente plausíveis', () => {
    const { match, reason } = pickConfidentMatch(
      { title: 'House', year: null },
      [
        { tmdbId: 1408, title: 'House', originalTitle: 'House M.D.', year: '2004' },
        { tmdbId: 1409, title: 'House', originalTitle: 'House', year: '2020' },
      ],
    );
    expect(match).toBeNull();
    expect(reason).toMatch(/parecidos demais|semelhança/i);
  });

  it('reutiliza a mesma chave de grupo em atualizações posteriores', () => {
    const first = seriesGroupKey('O Mentalista S01E01', 'Séries');
    const later = seriesGroupKey('O Mentalista S03E12', 'Séries');
    expect(first).toBe(later);
  });

  it('prefers tvg-name quando o display name é só o episódio', () => {
    expect(
      seriesTitleFromEntry({
        name: 'S01E01 - Piloto',
        groupTitle: 'Séries',
        rawAttrs: { 'tvg-name': 'O Mentalista S01E01' },
      }),
    ).toBe('O Mentalista');
  });
});
