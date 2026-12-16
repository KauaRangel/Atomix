import assert from "node:assert/strict";
import test from "node:test";
import { skipPresentation } from "./skip-segment.ts";

test("introdução manual mostra o botão e a contagem só no modo correspondente", () => {
  assert.equal(skipPresentation("intro", "manual", false).visible, true);
  assert.equal(skipPresentation("intro", "manual", false).countdown, false);
  assert.equal(skipPresentation("intro", "manual", false).label, "Pular intro");
  assert.equal(skipPresentation("intro", "immediate", true).visible, false);
  assert.equal(skipPresentation("intro", "countdown", false).countdown, true);
});

test("créditos pedem o próximo episódio e só aparecem quando ele existe", () => {
  const ready = skipPresentation("credits", "countdown", true);
  assert.equal(ready.label, "Próximo episódio");
  assert.equal(ready.visible, true);
  assert.equal(ready.countdown, true);
  assert.equal(ready.action, "next");
  assert.equal(skipPresentation("credits", "manual", false).visible, false);
  assert.equal(skipPresentation("credits", "immediate", true).visible, false);
});
