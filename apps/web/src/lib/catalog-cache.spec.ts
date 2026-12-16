import assert from "node:assert/strict";
import test from "node:test";
import {
  RAM_LIMIT_PER_PROFILE,
  _catalogCacheTestUtils,
  catalogCacheKey,
  catalogCacheOwnerId,
  clearBrowseCatalogCaches,
  clearPersonalCatalogCaches,
  deleteCatalogCachePath,
  getCatalogCacheEpoch,
  loadCatalogShared,
  readCatalogCache,
  rememberCatalogCache,
  sanitizeCatalogCacheData,
} from "./catalog-cache.ts";

test("sanitize remove URLs/tokens e itemIds de add-on na temporada", () => {
  const sanitized = sanitizeCatalogCacheData({
    season: 1,
    episodes: [
      {
        episode: 1,
        title: "Pilot",
        overview: "x",
        runtimeMinutes: 22,
        stillUrl: "/media/artwork?item=1&kind=still",
        itemId: "addon:series:1:1:1:abc",
        streamUrl: "https://cdn.example/expired.m3u8",
        sources: [
          {
            itemId: "addon:series:1:1:1:abc",
            origin: "addon",
            label: "Frost",
            libraryName: "Frost",
            qualityLabel: "1080p",
            streamUrl: "https://cdn.example/expired.m3u8",
            token: "secret",
          },
          {
            itemId: "lib:local-ep1",
            origin: "local",
            label: "Local",
            libraryName: "Desenhos",
            qualityLabel: "1080p",
          },
        ],
      },
      {
        episode: 2,
        title: "Só add-on",
        overview: "",
        runtimeMinutes: null,
        stillUrl: null,
        itemId: "addon:series:1:1:2:def",
        sources: [
          {
            itemId: "addon:series:1:1:2:def",
            origin: "addon",
            label: "Frost",
            libraryName: "Frost",
            qualityLabel: null,
          },
        ],
      },
    ],
  }) as {
    episodes: Array<{
      itemId: string | null;
      streamUrl?: string;
      sources: Array<Record<string, unknown>>;
    }>;
  };

  const first = sanitized.episodes[0];
  assert.equal(first.itemId, "lib:local-ep1");
  assert.equal(first.streamUrl, undefined);
  assert.equal(
    first.sources.some((source) => source.origin === "addon" && source.itemId),
    false,
  );
  assert.equal(
    first.sources.some((source) => source.origin === "local" && source.itemId === "lib:local-ep1"),
    true,
  );

  const second = sanitized.episodes[1];
  assert.equal(second.itemId, null);
  assert.equal(second.sources.every((source) => source.itemId == null), true);
});

test("LRU por perfil respeita 32 entradas", () => {
  const utils = _catalogCacheTestUtils();
  utils.reset();
  const owner = "profile-a";
  const base = Date.now();
  for (let index = 0; index < RAM_LIMIT_PER_PROFILE + 5; index += 1) {
    const path = `/titles/series/${index}`;
    utils.ramCache.set(`${owner}|${path}`, { at: base + index + 1, data: { ok: index } });
  }
  utils.pruneOwnerRam(owner);
  const owned = [...utils.ramCache.keys()].filter((key) => key.startsWith(`${owner}|`));
  assert.equal(owned.length, RAM_LIMIT_PER_PROFILE);
  assert.equal(readCatalogCache(`/titles/series/0`, owner), null);
  assert.ok(readCatalogCache(`/titles/series/${RAM_LIMIT_PER_PROFILE + 4}`, owner));
});

test("perfis diferentes não compartilham cache", () => {
  const utils = _catalogCacheTestUtils();
  utils.reset();
  rememberCatalogCache("/titles/series/1/season/1", { season: 1, mark: "a" }, "profile-a");
  rememberCatalogCache("/titles/series/1/season/1", { season: 1, mark: "b" }, "profile-b");
  assert.equal(readCatalogCache<{ mark: string }>("/titles/series/1/season/1", "profile-a")?.data.mark, "a");
  assert.equal(readCatalogCache<{ mark: string }>("/titles/series/1/season/1", "profile-b")?.data.mark, "b");
});

test("invalidação por progresso impede gravação de Promise antiga", async () => {
  const utils = _catalogCacheTestUtils();
  utils.reset();
  const owner = "profile-a";
  let release!: (value: unknown) => void;
  const deferred = new Promise((resolve) => {
    release = resolve;
  });

  const pending = loadCatalogShared(
    "/titles/series/9/season/1",
    async () => deferred as Promise<{ season: number; stale: boolean }>,
    undefined,
    owner,
  );

  const epochBefore = getCatalogCacheEpoch();
  clearPersonalCatalogCaches(owner);
  assert.ok(getCatalogCacheEpoch() > epochBefore);

  release({ season: 1, stale: true, itemId: "addon:x" });
  const live = await pending;
  assert.equal(live.stale, true);
  assert.equal(readCatalogCache("/titles/series/9/season/1", owner), null);
});

test("deduplicação usa profileId|path e compartilha uma Promise", async () => {
  const utils = _catalogCacheTestUtils();
  utils.reset();
  const owner = "profile-a";
  let calls = 0;
  const fetchCatalog = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { season: 2, episodes: [] };
  };

  const [left, right] = await Promise.all([
    loadCatalogShared("/titles/series/3/season/2", fetchCatalog, undefined, owner),
    loadCatalogShared("/titles/series/3/season/2", fetchCatalog, undefined, owner),
  ]);
  assert.equal(calls, 1);
  assert.equal(left.season, 2);
  assert.equal(right.season, 2);
  assert.equal(catalogCacheKey("/titles/series/3/season/2", owner), `${owner}|/titles/series/3/season/2`);
});

test("deleteCatalogCachePath e owner anônimo", () => {
  const utils = _catalogCacheTestUtils();
  utils.reset();
  rememberCatalogCache("/titles/movie/1", { tmdbId: 1 }, "anonymous");
  assert.ok(readCatalogCache("/titles/movie/1", "anonymous"));
  deleteCatalogCachePath("/titles/movie/1", "anonymous");
  assert.equal(readCatalogCache("/titles/movie/1", "anonymous"), null);
  assert.equal(catalogCacheOwnerId(null), "anonymous");
  assert.equal(catalogCacheOwnerId(""), "anonymous");
  assert.equal(catalogCacheOwnerId("p1"), "p1");
});

test("clearBrowseCatalogCaches limpa browse e mantém título na sessão", () => {
  const utils = _catalogCacheTestUtils();
  utils.reset();
  const memory = new Map<string, string>();
  const previous = globalThis.sessionStorage;
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, String(value));
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
    },
  });
  try {
    const owner = "profile-addon";
    rememberCatalogCache("/browse/home", { shelves: [{ name: "addon" }] }, owner);
    rememberCatalogCache("/titles/movie/99", { tmdbId: 99 }, owner);
    assert.ok(readCatalogCache("/browse/home", owner));
    clearBrowseCatalogCaches(owner);
    assert.equal(readCatalogCache("/browse/home", owner), null);
    assert.ok(readCatalogCache("/titles/movie/99", owner));
  } finally {
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: previous,
    });
  }
});

test("abort de um waiter não cancela request compartilhada com outro waiter", async () => {
  const utils = _catalogCacheTestUtils();
  utils.reset();
  const owner = "profile-a";
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const fetchCatalog = async (_path: string, signal?: AbortSignal) => {
    calls += 1;
    await gate;
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    return { season: 1, episodes: [{ episode: 1 }] };
  };

  const prefetchSignal = new AbortController();
  const pageSignal = new AbortController();
  const prefetch = loadCatalogShared(
    "/titles/series/42/season/1",
    fetchCatalog,
    prefetchSignal.signal,
    owner,
  );
  const page = loadCatalogShared(
    "/titles/series/42/season/1",
    fetchCatalog,
    pageSignal.signal,
    owner,
  );

  // Cancela só o hover; a ficha continua como waiter → request segue.
  prefetchSignal.abort();
  release();

  const [prefetchData, pageData] = await Promise.all([prefetch, page]);
  assert.equal(calls, 1);
  assert.equal(prefetchData.season, 1);
  assert.equal(pageData.season, 1);
  assert.ok(readCatalogCache("/titles/series/42/season/1", owner));
});
