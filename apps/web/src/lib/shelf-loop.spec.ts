import assert from "node:assert/strict";
import test from "node:test";
import {
  shelfAlignedScrollTarget,
  shelfLoopCenteredScroll,
  shelfLoopNeedsNormalize,
  shelfLoopPhase,
  shelfNearestCardIndex,
  shelfPageCardCount,
} from "./shelf-loop.ts";

test("preserva a fase ao recentrar na cópia do meio", () => {
  const unit = 1000;
  assert.equal(shelfLoopPhase(1000 + 350, unit), 350);
  assert.equal(shelfLoopCenteredScroll(35, unit), 1035);
  assert.equal(shelfLoopCenteredScroll(2000 + 350, unit), 1350);
  assert.equal(shelfLoopCenteredScroll(1000 + 350, unit), 1350);
});

test("não trata a cópia do meio como fora da faixa", () => {
  const unit = 1000;
  assert.equal(shelfLoopNeedsNormalize(1000, unit), false);
  assert.equal(shelfLoopNeedsNormalize(1499, unit), false);
  assert.equal(shelfLoopNeedsNormalize(400, unit), true);
  assert.equal(shelfLoopNeedsNormalize(1500, unit), true);
});

test("cruzar o fim da sequência mantém o offset, sem zerar no A", () => {
  const unit = 1000;
  // Fim da 2ª cópia + 120px → equivalente a 120px dentro da cópia do meio
  assert.equal(shelfLoopCenteredScroll(2 * unit + 120, unit), unit + 120);
  assert.notEqual(shelfLoopPhase(2 * unit + 120, unit), 0);
});

test("escolhe o card cujo início está mais perto da borda esquerda", () => {
  const offsets = [0, 200, 400, 600, 800];
  assert.equal(shelfNearestCardIndex(offsets, 0), 0);
  assert.equal(shelfNearestCardIndex(offsets, 210), 1);
  assert.equal(shelfNearestCardIndex(offsets, 290), 1);
  assert.equal(shelfNearestCardIndex(offsets, 310), 2);
});

test("alvo das setas alinha no início do card, sem cortar o da esquerda", () => {
  const offsets = [0, 200, 400, 600, 800, 1000, 1200];
  // Estava no meio do card 1 (scroll 250) → ancora no 1 e avança 3 cards
  assert.equal(shelfAlignedScrollTarget(offsets, 250, 1, 3), 800);
  // Voltando: ancora no card mais perto e recua
  assert.equal(shelfAlignedScrollTarget(offsets, 820, -1, 3), 200);
  // Já alinhado: só avança a página
  assert.equal(shelfAlignedScrollTarget(offsets, 400, 1, 2), 800);
});

test("página usa floor para sobrar o peek à direita", () => {
  assert.equal(shelfPageCardCount(1000, 200), 5);
  assert.equal(shelfPageCardCount(950, 200), 4);
  assert.equal(shelfPageCardCount(100, 200), 1);
});
