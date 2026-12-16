import assert from "node:assert/strict";
import test from "node:test";
import { bestYouTubeQuality, youtubeFrameBox } from "./youtube-quality.ts";

test("escolhe a maior qualidade anunciada pelo YouTube", () => {
  assert.equal(bestYouTubeQuality(["hd720", "hd1080", "large"]), "hd1080");
  assert.equal(bestYouTubeQuality(["medium", "hd2160", "hd1080"]), "hd2160");
  assert.equal(bestYouTubeQuality(["auto"]), null);
});

test("pede um quadro grande o bastante para 1080p sem passar de 4K", () => {
  const desktop = youtubeFrameBox(1280, 720, 1920, 1);
  assert.ok(desktop.width >= 1920);
  assert.ok(desktop.width <= 3840);
  const cinema = youtubeFrameBox(1600, 900, 3840, 2);
  assert.equal(cinema.width, 3840);
});
