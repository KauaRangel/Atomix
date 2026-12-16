import assert from "node:assert/strict";
import test from "node:test";
import {
  trickplayBackground,
  trickplayLeft,
  trickplayPreviewAllowed,
  trickplaySlot,
  type TrickplaySheet,
} from "./trickplay.ts";

const sheet: TrickplaySheet = {
  intervalSeconds: 10,
  tileWidth: 320,
  tileHeight: 180,
  columns: 10,
  rows: 10,
  count: 720,
  sprites: Array.from({ length: 8 }, (_, sheetIndex) => ({
    file: `sprite-${String(sheetIndex).padStart(4, "0")}.jpg`,
    startIndex: sheetIndex * 100,
    count: sheetIndex === 7 ? 20 : 100,
  })),
};

test("um filme de duas horas cai na última folha parcial", () => {
  const slot = trickplaySlot(7199, sheet);
  assert.equal(slot?.file, "sprite-0007.jpg");
  assert.equal(slot?.column, 9);
  assert.equal(slot?.row, 1);
  assert.equal(slot?.capturedAt, 7190);
});

test("o início e o primeiro corte de dez segundos usam células vizinhas", () => {
  assert.equal(trickplaySlot(0, sheet)?.column, 0);
  assert.equal(trickplaySlot(9.9, sheet)?.column, 0);
  assert.equal(trickplaySlot(10, sheet)?.column, 1);
  assert.equal(trickplaySlot(100, sheet)?.file, "sprite-0000.jpg");
  assert.equal(trickplaySlot(100, sheet)?.row, 1);
  assert.equal(trickplaySlot(1000, sheet)?.file, "sprite-0001.jpg");
});

test("a ordem da lista não decide a miniatura", () => {
  const reversed = { ...sheet, sprites: [...sheet.sprites].reverse() };
  assert.equal(trickplaySlot(250, reversed)?.file, "sprite-0000.jpg");
  assert.equal(trickplaySlot(250, reversed)?.column, 5);
  assert.equal(trickplaySlot(250, reversed)?.row, 2);
});

test("uma duração curta que não é múltipla de dez usa a miniatura anterior", () => {
  const short: TrickplaySheet = {
    ...sheet,
    count: 3,
    sprites: [{ file: "sprite-0000.jpg", startIndex: 0, count: 3 }],
  };
  assert.equal(trickplaySlot(24, short)?.capturedAt, 20);
  assert.equal(trickplaySlot(24, short)?.column, 2);
});

test("a prévia só aparece quando a opção do player está ligada", () => {
  assert.equal(trickplayPreviewAllowed(null), false);
  assert.equal(trickplayPreviewAllowed(false), false);
  assert.equal(trickplayPreviewAllowed(true), true);
});

test("a prévia fica dentro da barra", () => {
  assert.equal(trickplayLeft(0, 1000, 168), 84);
  assert.equal(trickplayLeft(1, 1000, 168), 916);
  assert.equal(trickplayBackground(sheet, 0, 0).backgroundPosition, "0% 0%");
  assert.equal(trickplayBackground(sheet, 9, 9).backgroundPosition, "100% 100%");
});
