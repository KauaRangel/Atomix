import { buildSearchQueries, pickConfidentMatch, titleSimilarity } from './identify.js';

describe('identify', () => {
  it('consulta o arquivo com ano antes da pasta e do IMDb', () => {
    const queries = buildSearchQueries(
      'Filmes/Matrix (1999)/The.Matrix.1999.1080p.BluRay.x264.DUAL.mkv',
    );
    expect(queries.map((query) => query.source)).toEqual(['file', 'file', 'folder', 'folder']);
    expect(queries[0]).toMatchObject({ title: 'The Matrix', year: 1999 });
    expect(queries[1]).toMatchObject({ title: 'The Matrix', year: null });
  });

  it('reconhece um identificador IMDb no nome antes da busca por texto', () => {
    const queries = buildSearchQueries('Filmes/The.Matrix.1999.tt0133093.mkv');
    expect(queries[0]).toMatchObject({ source: 'imdb', imdbId: 'tt0133093' });
  });

  it('prioriza o TMDB indicado na pasta', () => {
    const queries = buildSearchQueries(
      'Filmes/Interestelar (2014) [tmdbid-157336]/Interestelar (2014).mkv',
    );
    expect(queries[0]).toMatchObject({ source: 'tmdb', tmdbId: 157336, title: 'Interestelar', year: 2014 });
  });

  it('aceita o filme certo quando o arquivo erra o ano em um', () => {
    const decision = pickConfidentMatch(
      { title: 'Harry Potter e as Relíquias da Morte Parte 2', year: 2010 },
      [
        { tmdbId: 12444, title: 'Harry Potter e as Relíquias da Morte - Parte 1', year: '2010' },
        { tmdbId: 12445, title: 'Harry Potter e as Relíquias da Morte - Parte 2', year: '2011' },
      ],
    );
    expect(decision.match?.tmdbId).toBe(12445);
  });

  it('aceita um título local que é o começo do título oficial quando o ano confere', () => {
    const decision = pickConfidentMatch(
      { title: 'Meu Nome e Eneas', year: 2026 },
      [
        {
          tmdbId: 1755506,
          title: 'Meu Nome é Enéas: Muito Além dos 15 Segundos',
          year: '2026',
        },
      ],
    );
    expect(decision.match?.tmdbId).toBe(1755506);
  });

  it('não promove um título curto demais só porque ele aparece dentro de outro', () => {
    const decision = pickConfidentMatch(
      { title: 'Duna', year: 2021 },
      [{ tmdbId: 1, title: 'Duna: Parte Dois', year: '2024' }],
    );
    expect(decision.match).toBeNull();
  });

  it('não escolhe o primeiro resultado quando o título diverge', () => {
    const decision = pickConfidentMatch(
      { title: 'Duna', year: 2021 },
      [
        { tmdbId: 1, title: 'Duna: Parte Dois', year: '2024' },
        { tmdbId: 2, title: 'Duna', year: '2021' },
      ],
    );
    expect(decision.match?.tmdbId).toBe(2);
    expect(decision.reason).toBe('título e ano conferem');
  });

  it('deixa a dúvida em aberto quando dois títulos ficam empatados', () => {
    const decision = pickConfidentMatch(
      { title: 'Batman', year: null },
      [
        { tmdbId: 1, title: 'Batman', year: '1989' },
        { tmdbId: 2, title: 'Batman', year: '2022' },
      ],
    );
    expect(decision.match).toBeNull();
    expect(decision.reason).toBe('candidatos parecidos demais');
  });

  it('rejeita um ano distante mesmo com título parecido', () => {
    expect(titleSimilarity('Duna', 'Duna Parte Dois')).toBeLessThan(0.8);
    const decision = pickConfidentMatch(
      { title: 'The Matrix', year: 1999 },
      [{ tmdbId: 1, title: 'The Matrix Reloaded', year: '2003' }],
    );
    expect(decision.match).toBeNull();
  });
});
