import assert from "node:assert/strict";
import test from "node:test";
import type { SeasonEpisode } from "./catalog.ts";
import { mergeSeasonSourcePatches } from "./season-sources.ts";

function episode(partial: Partial<SeasonEpisode> & { episode: number }): SeasonEpisode {
  return {
    title: `Ep ${partial.episode}`,
    overview: "",
    runtimeMinutes: 22,
    stillUrl: null,
    itemId: null,
    progress: 0,
    resumeSeconds: 0,
    ...partial,
  };
}

test("mergeSeasonSourcePatches preenche itemId e sources do addon", () => {
  const base = [
    episode({ episode: 1, title: "Pilot" }),
    episode({ episode: 2, title: "2", itemId: "local:2" }),
  ];
  const merged = mergeSeasonSourcePatches(base, [
    {
      episode: 1,
      itemId: "addon:series:1:1:1:abc",
      sources: [
        {
          itemId: "addon:series:1:1:1:abc",
          origin: "addon",
          label: "Frost",
          libraryName: "Frost",
          qualityLabel: "1080p",
        },
      ],
      progress: 0.2,
    },
  ]);
  assert.equal(merged[0]?.itemId, "addon:series:1:1:1:abc");
  assert.equal(merged[0]?.sources?.[0]?.origin, "addon");
  assert.equal(merged[0]?.progress, 0.2);
  assert.equal(merged[1]?.itemId, "local:2");
});

test("mergeSeasonSourcePatches não apaga fonte local existente", () => {
  const base = [
    episode({
      episode: 1,
      itemId: "local:1",
      sources: [
        {
          itemId: "local:1",
          origin: "local",
          label: "Local",
          libraryName: "Desenhos",
          qualityLabel: null,
        },
      ],
    }),
  ];
  const merged = mergeSeasonSourcePatches(base, [
    {
      episode: 1,
      itemId: "addon:x",
      sources: [
        {
          itemId: "addon:x",
          origin: "addon",
          label: "Frost",
          libraryName: "Frost",
          qualityLabel: null,
        },
      ],
    },
  ]);
  assert.equal(merged[0]?.itemId, "addon:x");
  assert.equal(merged[0]?.sources?.length, 2);
  assert.ok(merged[0]?.sources?.some((source) => source.origin === "local"));
});
