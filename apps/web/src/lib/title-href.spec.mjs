import assert from "node:assert/strict";
import { describe, it } from "node:test";

/**
 * Espelho da regra de titleHref em catalog.ts — cards sempre abrem detalhes.
 * (O pacote web não tem vitest; validamos a regra aqui sem bundler.)
 */
function titleHref(item) {
  if (item.type === "series") {
    return `/series/${item.tmdbId}`;
  }
  return `/filmes/${item.tmdbId}`;
}

describe("titleHref — card abre detalhes", () => {
  it("filme local com TMDB", () => {
    assert.equal(titleHref({ type: "movie", tmdbId: 557 }), "/filmes/557");
  });

  it("filme IPTV identificado", () => {
    assert.equal(
      titleHref({
        type: "movie",
        tmdbId: 1400032,
        origin: "iptv",
        playItemId: "iptv:abc",
      }),
      "/filmes/1400032",
    );
  });

  it("filme IPTV sem TMDB (id sintético) não vai ao player", () => {
    assert.equal(
      titleHref({
        type: "movie",
        tmdbId: -1564188930,
        origin: "iptv",
        playItemId: "iptv:5f3981b2-5f0d-4c25-b61e-627a9d5bd4c2",
      }),
      "/filmes/-1564188930",
    );
  });

  it("série IPTV abre detalhes", () => {
    assert.equal(
      titleHref({
        type: "series",
        tmdbId: -42,
        origin: "iptv",
        playItemId: "iptv:ep1",
      }),
      "/series/-42",
    );
  });
});
