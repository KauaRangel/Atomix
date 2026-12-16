/**
 * Garante a regra de consolidação: o mesmo tmdbId em várias fontes
 * conta uma vez no total de conteúdos únicos.
 */
function uniqueContentKeys(
  rows: Array<{
    tmdbId: number | null;
    contentType: string;
    name: string;
    groupTitle: string | null;
    year: number | null;
  }>,
) {
  const keys = new Set<string>();
  for (const row of rows) {
    if (row.tmdbId != null) {
      keys.add(`${row.contentType}:tmdb:${row.tmdbId}`);
    } else if (row.contentType === 'series') {
      keys.add(`series:name:${row.name}|${row.groupTitle ?? ''}`);
    } else {
      keys.add(`movie:name:${row.name.toLowerCase()}|${row.year ?? ''}`);
    }
  }
  return keys;
}

describe('relatório consolidado multi-fonte', () => {
  it('não conta Interestelar duas vezes quando há duas fontes de reprodução', () => {
    const rows = [
      { tmdbId: 157336, contentType: 'movie', name: 'Interestelar', groupTitle: 'A', year: 2014 },
      { tmdbId: 157336, contentType: 'movie', name: 'Interestelar', groupTitle: 'B', year: 2014 },
      { tmdbId: 872585, contentType: 'movie', name: 'Oppenheimer', groupTitle: 'B', year: 2023 },
    ];
    const keys = uniqueContentKeys(rows);
    expect(keys.size).toBe(2);
    expect(rows.length - keys.size).toBe(1);
  });

  it('mantém filmes diferentes como conteúdos separados', () => {
    const rows = [
      { tmdbId: 157336, contentType: 'movie', name: 'Interestelar', groupTitle: null, year: 2014 },
      { tmdbId: 19995, contentType: 'movie', name: 'Avatar', groupTitle: null, year: 2009 },
    ];
    expect(uniqueContentKeys(rows).size).toBe(2);
  });

  it('agrupa não identificados pelo nome+ano sem inventar TMDB', () => {
    const rows = [
      { tmdbId: null, contentType: 'movie', name: 'Filme X', groupTitle: null, year: 2020 },
      { tmdbId: null, contentType: 'movie', name: 'Filme X', groupTitle: 'HD', year: 2020 },
      { tmdbId: null, contentType: 'movie', name: 'Filme Y', groupTitle: null, year: 2021 },
    ];
    expect(uniqueContentKeys(rows).size).toBe(2);
  });
});
