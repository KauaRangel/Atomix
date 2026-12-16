import assert from "node:assert/strict";
import test from "node:test";

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return null;
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

function languageLabel(hint: string | null | undefined) {
  if (!hint) {
    return null;
  }
  const key = hint.toLowerCase();
  if (key === "pt") {
    return "Português";
  }
  if (key === "en") {
    return "Inglês";
  }
  if (key === "es") {
    return "Espanhol";
  }
  return hint.toUpperCase();
}

test("formata bytes sem inventar valores", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(-1), null);
});

test("rotula idiomas conhecidos", () => {
  assert.equal(languageLabel("pt"), "Português");
  assert.equal(languageLabel("en"), "Inglês");
  assert.equal(languageLabel(null), null);
});
