import assert from "node:assert/strict";
import test from "node:test";
import {
  canApplyDirectResume,
  choosePlaybackSeek,
  directResumeTarget,
  playbackPositionsMatch,
} from "./playback-seek.ts";

test("arquivo direto busca no tempo do arquivo", () => {
  assert.deepEqual(
    choosePlaybackSeek({
      mode: "direct",
      absoluteSeconds: 1200,
      startSeconds: 300,
      seekableEnd: 20,
    }),
    { kind: "media", timelineSeconds: 1200 },
  );
});

test("conversão ainda curta reinicia no tempo absoluto pedido", () => {
  assert.deepEqual(
    choosePlaybackSeek({
      mode: "hls",
      absoluteSeconds: 1200,
      startSeconds: 0,
      seekableEnd: 300,
    }),
    { kind: "restart", startSeconds: 1200 },
  );
  assert.deepEqual(
    choosePlaybackSeek({
      mode: "hls",
      absoluteSeconds: 1200,
      startSeconds: 300,
      seekableEnd: 40,
    }),
    { kind: "restart", startSeconds: 1200 },
  );
  // Após reinício, o player trata o HLS local como timeline relativa (t=0);
  // o tempo absoluto fica em plan.startSeconds — não em startPosition do hls.js.
  assert.deepEqual(
    choosePlaybackSeek({
      mode: "hls",
      absoluteSeconds: 1200,
      startSeconds: 1200,
      seekableEnd: 8,
    }),
    { kind: "media", timelineSeconds: 0 },
  );
});

test("busca dentro do trecho já convertido não reinicia a conversão", () => {
  assert.deepEqual(
    choosePlaybackSeek({
      mode: "hls",
      absoluteSeconds: 330,
      startSeconds: 300,
      seekableEnd: 40,
    }),
    { kind: "media", timelineSeconds: 30 },
  );
  assert.deepEqual(
    choosePlaybackSeek({
      mode: "hls",
      absoluteSeconds: 37,
      startSeconds: 0,
      seekableEnd: 40,
    }),
    { kind: "media", timelineSeconds: 37 },
  );
});

test("retroceder para antes do início da sessão HLS reinicia a conversão", () => {
  assert.deepEqual(
    choosePlaybackSeek({
      mode: "hls",
      absoluteSeconds: 1000,
      startSeconds: 2424,
      seekableEnd: 80,
    }),
    { kind: "restart", startSeconds: 1000 },
  );
  assert.deepEqual(
    choosePlaybackSeek({
      mode: "hls",
      absoluteSeconds: 2400,
      startSeconds: 2424,
      seekableEnd: 120,
    }),
    { kind: "restart", startSeconds: 2400 },
  );
  // Ainda dentro da sessão: só volta no trecho já convertido.
  assert.deepEqual(
    choosePlaybackSeek({
      mode: "hls",
      absoluteSeconds: 2450,
      startSeconds: 2424,
      seekableEnd: 120,
    }),
    { kind: "media", timelineSeconds: 26 },
  );
});

test("progresso salvo não retoma enquanto uma busca do usuário está pendente", () => {
  assert.equal(
    canApplyDirectResume({
      mode: "direct",
      currentTime: 0,
      startSeconds: 300,
      tries: 0,
      duration: 1320,
      userSeekPending: true,
    }),
    false,
  );
  assert.equal(
    canApplyDirectResume({
      mode: "direct",
      currentTime: 0,
      startSeconds: 300,
      tries: 0,
      duration: 1320,
      userSeekPending: false,
    }),
    true,
  );
  assert.equal(
    canApplyDirectResume({
      mode: "remote-direct",
      currentTime: 0,
      startSeconds: 2550,
      tries: 0,
      duration: 7200,
      userSeekPending: false,
    }),
    true,
  );
  assert.equal(
    canApplyDirectResume({
      mode: "remote-hls",
      currentTime: 0,
      startSeconds: 2550,
      tries: 0,
      duration: 7200,
      userSeekPending: false,
    }),
    false,
  );
  assert.equal(directResumeTarget(300, 1320), 300);
  assert.equal(playbackPositionsMatch(1200, 1201), true);
  assert.equal(playbackPositionsMatch(300, 1200), false);
});
