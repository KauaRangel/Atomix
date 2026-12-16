import assert from "node:assert/strict";
import test from "node:test";
import {
  beginAvatarUrlPreview,
  settleAvatarUrlPreview,
  type AvatarUrlPreview,
} from "./avatar-url-preview.ts";

const gifX = "https://example.test/gif-x.gif";
const gifY = "https://example.test/gif-y.gif";
const stillA = "https://example.test/still-a.jpg";
const stillB = "https://example.test/still-b.jpg";

function show(current: AvatarUrlPreview, href: string) {
  const started = beginAvatarUrlPreview(current);
  const settled = settleAvatarUrlPreview(started, {
    request: started.request,
    href,
    ok: true,
  });
  assert.ok(settled);
  return settled;
}

test("alterna GIFs e volta para o endereço anterior", () => {
  let state: AvatarUrlPreview = { request: 0, src: null, error: null };
  state = show(state, gifX);
  assert.equal(state.src, gifX);
  state = show(state, gifY);
  assert.equal(state.src, gifY);
  state = show(state, gifX);
  assert.equal(state.src, gifX);
  assert.equal(state.error, null);
});

test("acompanha várias trocas seguidas", () => {
  let state: AvatarUrlPreview = { request: 0, src: null, error: null };
  for (const href of [gifX, gifY, gifX, gifY, gifX]) {
    state = show(state, href);
    assert.equal(state.src, href);
  }
});

test("uma URL inválida não impede a próxima imagem válida", () => {
  let state: AvatarUrlPreview = { request: 0, src: null, error: null };
  state = show(state, gifX);
  const failed = beginAvatarUrlPreview(state);
  const invalid = settleAvatarUrlPreview(failed, {
    request: failed.request,
    href: "https://example.test/quebrado.gif",
    ok: false,
  });
  assert.ok(invalid);
  assert.equal(invalid.src, null);
  assert.ok(invalid.error);
  state = show(invalid, gifY);
  assert.equal(state.src, gifY);
  assert.equal(state.error, null);
});

test("alterna imagens estáticas e volta para a primeira", () => {
  let state: AvatarUrlPreview = { request: 0, src: null, error: null };
  state = show(state, stillA);
  state = show(state, stillB);
  state = show(state, stillA);
  assert.equal(state.src, stillA);
});

test("um carregamento antigo não substitui a prévia atual", () => {
  const initial: AvatarUrlPreview = { request: 0, src: null, error: null };
  const first = beginAvatarUrlPreview(initial);
  const second = beginAvatarUrlPreview(first);
  const late = settleAvatarUrlPreview(second, {
    request: first.request,
    href: gifX,
    ok: true,
  });
  assert.equal(late, null);
  const current = settleAvatarUrlPreview(second, {
    request: second.request,
    href: gifY,
    ok: true,
  });
  assert.ok(current);
  assert.equal(current.src, gifY);
});
