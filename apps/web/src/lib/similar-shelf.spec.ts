import assert from "node:assert/strict";
import test from "node:test";

/** Espelho leve de mergeSimilarItems para validar a regra sem resolver aliases do Next. */
function mergeSimilarItems(
  current: Array<{ tmdbId: number; type: string; title: string }>,
  incoming: Array<{ tmdbId: number; type: string; title: string }>,
  options: { type: "movie" | "series"; currentId: number; limit?: number },
) {
  const limit = options.limit ?? 12;
  const out: Array<{ tmdbId: number; type: string; title: string }> = [];
  const seen = new Set<number>([options.currentId]);
  for (const item of [...current, ...incoming]) {
    if (!item || item.type !== options.type || !(item.tmdbId > 0)) {
      continue;
    }
    if (seen.has(item.tmdbId)) {
      continue;
    }
    seen.add(item.tmdbId);
    out.push(item);
    if (out.length >= limit) {
      break;
    }
  }
  return out;
}

test("mergeSimilarItems preserva ordem e remove duplicatas", () => {
  const current = [
    { tmdbId: 10, type: "movie", title: "Filme 10" },
    { tmdbId: 20, type: "movie", title: "Filme 20" },
  ];
  const incoming = [
    { tmdbId: 20, type: "movie", title: "dup" },
    { tmdbId: 30, type: "movie", title: "Filme 30" },
    { tmdbId: 10, type: "movie", title: "dup2" },
  ];
  const merged = mergeSimilarItems(current, incoming, {
    type: "movie",
    currentId: 1,
    limit: 12,
  });
  assert.deepEqual(
    merged.map((entry) => entry.tmdbId),
    [10, 20, 30],
  );
  assert.equal(merged[0]?.title, "Filme 10");
});

test("mergeSimilarItems ignora o filme atual e respeita o limite", () => {
  const merged = mergeSimilarItems(
    [],
    [
      { tmdbId: 5, type: "movie", title: "A" },
      { tmdbId: 6, type: "movie", title: "B" },
      { tmdbId: 7, type: "movie", title: "C" },
      { tmdbId: 8, type: "movie", title: "D" },
    ],
    { type: "movie", currentId: 6, limit: 2 },
  );
  assert.deepEqual(
    merged.map((entry) => entry.tmdbId),
    [5, 7],
  );
});
