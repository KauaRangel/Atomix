import assert from "node:assert/strict";
import test from "node:test";
import { isApiPath, isLiveSocket } from "./api-routes.mjs";

test("encaminha só os prefixos da API", () => {
  assert.equal(isApiPath("/browse/home"), true);
  assert.equal(isApiPath("/addons"), true);
  assert.equal(isApiPath("/addons/preview"), true);
  assert.equal(isApiPath("/playback/hls/sessao/index.m3u8"), true);
  assert.equal(isApiPath("/playback/addon/cache-id"), true);
  assert.equal(isApiPath("/libraries/events"), true);
  assert.equal(isApiPath("/media/artwork"), true);
  assert.equal(isApiPath("/watch-party/live"), true);
  assert.equal(isApiPath("/filmes/671"), false);
  assert.equal(isApiPath("/assistir/abc"), false);
  assert.equal(isApiPath("/configuracoes"), false);
  assert.equal(isApiPath("/_next/static/chunk.js"), false);
  assert.equal(isApiPath("/docs"), false);
});

test("reconhece os dois sockets ao vivo e ignora o HMR", () => {
  assert.equal(isLiveSocket("/watch-party/live"), true);
  assert.equal(isLiveSocket("/server/live"), true);
  assert.equal(isLiveSocket("/server/live/extra"), false);
  assert.equal(isLiveSocket("/_next/hmr"), false);
  assert.equal(isApiPath("/server/live"), false);
});
