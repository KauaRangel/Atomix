import assert from "node:assert/strict";
import test from "node:test";
import {
  CATALOG_PREFETCH_MAX_INFLIGHT,
  _catalogPrefetchTestUtils,
} from "./catalog-prefetch.ts";

test("fila de prefetch respeita no máximo 2 inflight", async () => {
  const utils = _catalogPrefetchTestUtils();
  utils.reset();

  let running = 0;
  let peak = 0;
  const started: number[] = [];

  function job(id: number, signal: AbortSignal) {
    return utils.enqueuePrefetch(async () => {
      running += 1;
      peak = Math.max(peak, running);
      started.push(id);
      await new Promise((resolve) => setTimeout(resolve, 40));
      running -= 1;
      if (signal.aborted) {
        return;
      }
    }, signal);
  }

  const a = new AbortController();
  const b = new AbortController();
  const c = new AbortController();
  await Promise.all([job(1, a.signal), job(2, b.signal), job(3, c.signal)]);

  assert.equal(CATALOG_PREFETCH_MAX_INFLIGHT, 2);
  assert.ok(peak <= 2, `peak concurrent was ${peak}`);
  assert.deepEqual(started.sort(), [1, 2, 3]);
  utils.reset();
});

test("abort remove job da fila antes de iniciar", async () => {
  const utils = _catalogPrefetchTestUtils();
  utils.reset();

  const ran: number[] = [];
  const gate = { release: null as null | (() => void) };
  const holdOpen = new Promise<void>((resolve) => {
    gate.release = resolve;
  });

  const a = new AbortController();
  const b = new AbortController();
  const holdA = utils.enqueuePrefetch(async () => {
    await holdOpen;
  }, a.signal);
  const holdB = utils.enqueuePrefetch(async () => {
    await holdOpen;
  }, b.signal);

  const cancelled = new AbortController();
  const pending = utils.enqueuePrefetch(async () => {
    ran.push("cancelled");
  }, cancelled.signal);
  cancelled.abort();

  const third = new AbortController();
  const after = utils.enqueuePrefetch(async () => {
    ran.push("ok");
  }, third.signal);

  gate.release?.();
  await Promise.all([holdA, holdB, pending, after]);
  assert.deepEqual(ran, ["ok"]);
  utils.reset();
});
