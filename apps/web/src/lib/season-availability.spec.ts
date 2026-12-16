import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSeasonChoices,
  defaultSeasonNumber,
  nextSeasonWhen,
  seasonChoiceLabel,
} from "./season-availability.ts";

const today = "2026-10-30";

test("mostra temporadas oficiais já lançadas e distingue a disponibilidade", () => {
  const choices = buildSeasonChoices({
    today,
    local: [
      { season: 1, episodeCount: 8 },
      { season: 3, episodeCount: 5 },
    ],
    official: [
      { season: 0, name: "Especiais", episodeCount: 10, airDate: "2017-12-01" },
      { season: 1, name: "Temporada 1", episodeCount: 8, airDate: "2019-04-21" },
      { season: 2, name: "Temporada 2", episodeCount: 8, airDate: "2021-04-04" },
      { season: 3, name: "Temporada 3", episodeCount: 8, airDate: "2022-12-11" },
      { season: 6, name: "Temporada 6", episodeCount: 6, airDate: "2026-11-15" },
    ],
  });

  assert.deepEqual(
    choices.map((item) => [item.season, item.availability, seasonChoiceLabel(item)]),
    [
      [1, "complete", "8 episódios"],
      [2, "absent", "Ausente"],
      [3, "partial", "Parcial · 5 de 8"],
    ],
  );
});

test("com fonte externa, temporada sem arquivo local não fica Ausente", () => {
  const choices = buildSeasonChoices({
    today,
    hasExternalSource: true,
    local: [],
    official: [
      { season: 1, name: "Temporada 1", episodeCount: 23, airDate: "2008-09-23" },
      { season: 2, name: "Temporada 2", episodeCount: 23, airDate: "2009-09-24" },
    ],
  });
  assert.deepEqual(
    choices.map((item) => [item.season, item.availability, seasonChoiceLabel(item)]),
    [
      [1, "external", "Fonte externa"],
      [2, "external", "Fonte externa"],
    ],
  );
});

test("não inventa temporada ausente quando a contagem oficial não existe", () => {
  const choices = buildSeasonChoices({
    today,
    local: [{ season: 1, episodeCount: 4 }],
    official: [{ season: 1, name: "Temporada 1", episodeCount: 0, airDate: "2020-01-01" }],
  });
  assert.equal(choices.length, 1);
  assert.equal(choices[0]?.availability, "local");
  assert.equal(seasonChoiceLabel(choices[0]!), "4 episódios");
});

test("defaultSeasonNumber espelha selectable → primeira → 1", () => {
  assert.equal(
    defaultSeasonNumber(
      {
        hasExternalSource: false,
        seasonSummaries: [
          { season: 1, name: "T1", episodeCount: 8, airDate: "2019-01-01" },
          { season: 2, name: "T2", episodeCount: 8, airDate: "2020-01-01" },
          { season: 3, name: "T3", episodeCount: 8, airDate: "2021-01-01" },
        ],
        seasons: [
          {
            season: 3,
            episodes: [{ episode: 1, itemId: "local-1" }],
          },
        ],
      },
      today,
    ),
    3,
  );

  assert.equal(
    defaultSeasonNumber(
      {
        hasExternalSource: false,
        seasonSummaries: [
          { season: 1, name: "T1", episodeCount: 8, airDate: "2019-01-01" },
          { season: 2, name: "T2", episodeCount: 8, airDate: "2020-01-01" },
        ],
        seasons: [],
      },
      today,
    ),
    1,
  );

  assert.equal(
    defaultSeasonNumber({
      seasons: [],
    }),
    1,
  );
});

test("descreve data confirmada, previsão e data ausente", () => {
  assert.equal(
    nextSeasonWhen({ airDate: "2026-11-15", confirmed: true }),
    "Estreia prevista: 15 de novembro de 2026",
  );
  assert.match(nextSeasonWhen({ airDate: "2026-12", confirmed: false }), /não confirmada/);
  assert.equal(
    nextSeasonWhen({ airDate: null, confirmed: false }),
    "Data de lançamento ainda não anunciada",
  );
});
