import assert from "node:assert/strict";
import test from "node:test";
import {
  clampSeek,
  formatClock,
  resolvePlaybackDuration,
  languageChip,
  languageLabel,
  classifyResolution,
  mediaTrackLabel,
  qualityLabel,
} from "./playback-controls.ts";

test("formata o relógio com horas, minutos e segundos", () => {
  assert.equal(formatClock(0), "00:00:00");
  assert.equal(formatClock(65), "00:01:05");
  assert.equal(formatClock(12 * 60 + 35), "00:12:35");
  assert.equal(formatClock(1 * 3600 + 42 * 60 + 18), "01:42:18");
  assert.equal(formatClock(Number.NaN), "00:00:00");
});

test("não troca a duração do arquivo pela duração curta da playlist", () => {
  assert.equal(resolvePlaybackDuration(8, 8157), 8157);
  assert.equal(resolvePlaybackDuration(Number.POSITIVE_INFINITY, 5842), 5842);
  assert.equal(resolvePlaybackDuration(5842, 5842), 5842);
  assert.equal(resolvePlaybackDuration(69, 69), 69);
  assert.equal(resolvePlaybackDuration(0, null), null);
});

test("limita a busca ao início e ao fim do vídeo", () => {
  assert.equal(clampSeek(-4, 100), 0);
  assert.equal(clampSeek(140, 100), 100);
  assert.equal(clampSeek(12, 100), 12);
  assert.equal(clampSeek(8, Number.POSITIVE_INFINITY), 8);
});

test("só chama de Português (Brasil) a faixa identificada como pt-BR", () => {
  assert.equal(languageLabel("pt-BR"), "Português (Brasil)");
  assert.equal(languageChip("pt-BR"), "PT-BR");
  assert.equal(languageLabel("por"), "Português");
  assert.equal(languageChip("por"), "PT");
  assert.equal(languageLabel("eng"), "Inglês");
  assert.equal(languageLabel(null), "Áudio original");
});

test("identifica faixa de áudio pelo idioma e pelo codec", () => {
  assert.equal(mediaTrackLabel("por", "eac3", 6), "Português · E-AC-3 · 6 canais");
  assert.equal(mediaTrackLabel("eng", "aac", 2), "Inglês · AAC · 2 canais");
});

test("classifica a resolução pela largura e pela altura do vídeo", () => {
  assert.equal(classifyResolution(1920, 1080), "1080p");
  assert.equal(classifyResolution(1920, 800), "1080p");
  assert.equal(classifyResolution(1280, 720), "720p");
  assert.equal(classifyResolution(3840, 2160), "2160p");
  assert.equal(classifyResolution(null, null), null);
  assert.equal(qualityLabel(1080), "1080p");
  assert.equal(qualityLabel(null), null);
});
