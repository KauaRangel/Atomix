import { describe, expect, it } from 'vitest';
import {
  describeSeriesProduction,
  mainCharacter,
  principalCredits,
  seasonSummariesFrom,
  type OfficialSeason,
} from './series-production.js';

const today = '2026-10-30';

function season(
  number: number,
  airDate: string | null,
  episodeCount = 8,
): OfficialSeason {
  return {
    season: number,
    name: `Temporada ${number}`,
    episodeCount,
    airDate,
  };
}

describe('situação da série', () => {
  const chosen = [
    season(0, '2017-12-01', 331),
    season(1, '2019-04-21'),
    season(2, '2021-04-04'),
    season(3, '2022-12-11'),
    season(4, '2024-06-02'),
    season(5, '2025-06-15'),
    season(6, '2026-11-15', 6),
  ];

  it('anuncia a próxima temporada sem tratar as já exibidas como futuras', () => {
    const result = describeSeriesProduction({
      status: 'Returning Series',
      seasons: chosen.filter((item) => item.season > 0),
      today,
    });
    expect(result.label).toBe('6ª temporada anunciada');
    expect(result.nextSeason).toEqual({
      season: 6,
      name: 'Temporada 6',
      airDate: '2026-11-15',
      confirmed: true,
    });
  });

  it('não marca a série como finalizada só porque falta uma data nova', () => {
    expect(
      describeSeriesProduction({
        status: 'Returning Series',
        seasons: [season(1, '2020-01-01')],
        today,
      }).label,
    ).toBe('Em andamento');
  });

  it('separa série finalizada de série cancelada', () => {
    expect(
      describeSeriesProduction({
        status: 'Ended',
        seasons: [season(1, '2014-01-01'), season(5, '2019-01-01')],
        today,
      }).label,
    ).toBe('Finalizada');
    expect(
      describeSeriesProduction({
        status: 'Canceled',
        seasons: [season(1, '2018-01-01')],
        today,
      }).label,
    ).toBe('Cancelada');
  });

  it('não confirma uma previsão que só tem mês', () => {
    const result = describeSeriesProduction({
      status: 'In Production',
      seasons: [season(1, '2024-01-01'), season(2, '2026-12', 0)],
      today,
    });
    expect(result.label).toBe('2ª temporada anunciada');
    expect(result.nextSeason?.confirmed).toBe(false);
    expect(result.nextSeason?.airDate).toBe('2026-12');
  });

  it('diz quando a temporada existe sem data', () => {
    const result = describeSeriesProduction({
      status: 'Returning Series',
      seasons: [season(1, '2024-01-01'), season(2, null, 0)],
      today,
    });
    expect(result.nextSeason).toMatchObject({
      season: 2,
      airDate: null,
      confirmed: false,
    });
  });

  it('não inventa situação quando o provedor não informa', () => {
    expect(
      describeSeriesProduction({ status: null, seasons: [], today }).label,
    ).toBe('Aguardando informações');
  });
});

describe('temporadas oficiais', () => {
  it('ignora especiais e preserva a data sem inventar episódios', () => {
    expect(
      seasonSummariesFrom([
        { season_number: 0, name: 'Especiais', episode_count: 4, air_date: '2017-12-01' },
        { season_number: 1, name: 'Temporada 1', episode_count: 8, air_date: '2019-04-21' },
        { season_number: 2, episode_count: 0, air_date: null },
      ]),
    ).toEqual([
      { season: 1, name: 'Temporada 1', episodeCount: 8, airDate: '2019-04-21' },
      { season: 2, name: 'Temporada 2', episodeCount: 0, airDate: null },
    ]);
  });
});

describe('elenco principal', () => {
  it('mantém a ordem de relevância e o personagem mais recorrente', () => {
    expect(mainCharacter([
      { character: 'Convidado', episode_count: 1 },
      { character: 'Maria Madalena', episode_count: 20 },
    ])).toBe('Maria Madalena');

    const people = principalCredits([
      { id: 2, name: 'Jonathan', character: 'Jesus', order: 1, profilePath: '/a.jpg' },
      { id: 2, name: 'Jonathan', character: 'Outro', order: 40, profilePath: null },
      { id: 9, name: 'Convidado', character: 'Figura', order: 80 },
      { id: 1, name: 'Elizabeth', character: 'Maria Madalena', order: 3 },
    ]);
    expect(people.map((person) => person.id)).toEqual([2, 1]);
    expect(people[0]?.character).toBe('Jesus');
  });
});
