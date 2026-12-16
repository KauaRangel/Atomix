import assert from "node:assert/strict";
import test from "node:test";
import { reusableCatalogPath } from "./catalog-reuse.ts";

test("reaproveita catálogo, hero, ficha e temporada; bloqueia similar", () => {
  assert.equal(reusableCatalogPath("/browse/series"), true);
  assert.equal(reusableCatalogPath("/browse/home?genreId=1"), true);
  assert.equal(reusableCatalogPath("/hero/playlist?area=home"), true);
  assert.equal(reusableCatalogPath("/titles/series/60708"), true);
  assert.equal(reusableCatalogPath("/titles/series/60708/season/1"), true);
  assert.equal(reusableCatalogPath("/titles/movie/671/similar"), false);
  assert.equal(reusableCatalogPath("/libraries/nav"), false);
});
