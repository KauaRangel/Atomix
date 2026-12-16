import assert from "node:assert/strict";
import test from "node:test";
import {
  HERO_OPTIONS_FRESH_MS,
  HERO_OPTIONS_TTL_MS,
  _heroOptionsCacheTestUtils,
  deleteHeroOptionsCache,
  heroOptionsIsFresh,
  isHeroOptionsPath,
  readHeroOptionsCache,
  writeHeroOptionsCache,
} from "./hero-options-cache.ts";

test("identifica path de hero options", () => {
  assert.equal(isHeroOptionsPath("/hero/options"), true);
  assert.equal(isHeroOptionsPath("/hero/options?x=1"), true);
  assert.equal(isHeroOptionsPath("/hero/playlist"), false);
  assert.equal(isHeroOptionsPath("/titles/series/1"), false);
});

test("cache RAM isola por perfil, fresh 30s e TTL 5min", () => {
  const utils = _heroOptionsCacheTestUtils();
  utils.reset();

  writeHeroOptionsCache({ playbackMode: "trailer" }, "profile-a");
  writeHeroOptionsCache({ playbackMode: "clip" }, "profile-b");

  assert.equal(readHeroOptionsCache<{ playbackMode: string }>("profile-a")?.data.playbackMode, "trailer");
  assert.equal(readHeroOptionsCache<{ playbackMode: string }>("profile-b")?.data.playbackMode, "clip");

  const a = readHeroOptionsCache("profile-a");
  assert.ok(a);
  assert.equal(heroOptionsIsFresh(a.at), true);
  assert.equal(heroOptionsIsFresh(a.at - HERO_OPTIONS_FRESH_MS - 1), false);

  const stale = { at: Date.now() - HERO_OPTIONS_TTL_MS - 1, data: { playbackMode: "trailer" } };
  utils.map.set("profile-a", stale);
  assert.equal(readHeroOptionsCache("profile-a"), null);

  deleteHeroOptionsCache("profile-b");
  assert.equal(readHeroOptionsCache("profile-b"), null);
  assert.ok(readHeroOptionsCache("profile-a") == null);

  utils.reset();
});

test("não usa sessionStorage", () => {
  const utils = _heroOptionsCacheTestUtils();
  utils.reset();
  writeHeroOptionsCache({ volume: 40 }, "owner-x");
  assert.equal("sessionStorage" in globalThis, false);
  assert.equal(utils.map.size, 1);
  utils.reset();
});
