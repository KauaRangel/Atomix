import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveApiBase,
  resolveDownloadBase,
  resolveMediaUrl,
  socketOrigin,
} from "./api-origin.ts";

test("a base ausente aponta para a API local e a vazia fica no mesmo domínio", () => {
  assert.equal(resolveApiBase(undefined), "http://localhost:3001");
  assert.equal(resolveApiBase(""), "");
  assert.equal(resolveApiBase("same-origin"), "");
  assert.equal(resolveApiBase("http://localhost:3001/"), "http://localhost:3001");
});

test("download em localhost vai direto na API; com base explícita mantém a base", () => {
  assert.equal(
    resolveDownloadBase("", { protocol: "http:", hostname: "localhost" }),
    "http://localhost:3001",
  );
  assert.equal(
    resolveDownloadBase("", { protocol: "http:", hostname: "127.0.0.1" }),
    "http://127.0.0.1:3001",
  );
  assert.equal(
    resolveDownloadBase("", { protocol: "https:", hostname: "kauazinlab.online" }),
    "",
  );
  assert.equal(
    resolveDownloadBase("http://localhost:3001", {
      protocol: "http:",
      hostname: "localhost",
    }),
    "http://localhost:3001",
  );
});

test("o socket usa a página quando a API é relativa", () => {
  assert.equal(
    socketOrigin("http://localhost:3001", null),
    "ws://localhost:3001",
  );
  assert.equal(
    socketOrigin("", { protocol: "https:", host: "kauazinlab.online" }),
    "wss://kauazinlab.online",
  );
  assert.equal(
    socketOrigin("", { protocol: "http:", host: "localhost:3000" }),
    "ws://localhost:3000",
  );
});

test("a capa fica estável e o token fica só na prévia protegida", () => {
  assert.equal(
    resolveMediaUrl("/media/artwork?item=1&v=10", "", "abc"),
    "/media/artwork?item=1&v=10",
  );
  assert.equal(
    resolveMediaUrl("/media/artwork?item=1&token=antigo", "", "abc"),
    "/media/artwork?item=1",
  );
  assert.equal(
    resolveMediaUrl("/playback/trickplay/item/sprite.jpg", "", "abc"),
    "/playback/trickplay/item/sprite.jpg?token=abc",
  );
  assert.equal(
    resolveMediaUrl("http://localhost:3001/media/artwork?item=1", "", "abc"),
    "/media/artwork?item=1",
  );
  assert.equal(
    resolveMediaUrl("https://image.tmdb.org/t/p/w500/poster.jpg", "", "abc"),
    "https://image.tmdb.org/t/p/w500/poster.jpg",
  );
  assert.equal(
    resolveMediaUrl("/media/artwork?item=1", "http://localhost:3001", null),
    "http://localhost:3001/media/artwork?item=1",
  );
});
