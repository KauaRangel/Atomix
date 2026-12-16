import assert from "node:assert/strict";
import test from "node:test";
import { languageFlagFile, languageFlagSrc } from "./language-flags.ts";

test("associa os idiomas principais às bandeiras combinadas", () => {
  assert.equal(languageFlagFile("en"), "gb");
  assert.equal(languageFlagFile("es"), "es");
  assert.equal(languageFlagFile("pt"), "br");
  assert.equal(languageFlagFile("fr"), "fr");
  assert.equal(languageFlagFile("ja"), "jp");
  assert.equal(languageFlagFile("de"), "de");
  assert.equal(languageFlagFile("it"), "it");
  assert.equal(languageFlagFile("ko"), "kr");
  assert.equal(languageFlagFile("zh"), "cn");
  assert.equal(languageFlagFile("ru"), "ru");
});

test("árabe usa a marca do projeto, não a bandeira de um país", () => {
  assert.equal(languageFlagFile("ar"), "atomix-ar");
  assert.equal(languageFlagSrc("AR"), "/flags/atomix-ar.svg");
});

test("normaliza o código sem trocar o sentido das variantes conhecidas", () => {
  assert.equal(languageFlagFile(" PT_BR "), "br");
  assert.equal(languageFlagFile("pt-PT"), "pt");
  assert.equal(languageFlagFile("zh-Hant-TW"), "tw");
  assert.equal(languageFlagFile("en-US"), "gb");
  assert.equal(languageFlagFile("tw"), "gh");
  assert.equal(languageFlagFile("idioma-inexistente"), "xx");
});
