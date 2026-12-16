import assert from "node:assert/strict";
import test from "node:test";
import { mediaImageWidth, withMediaImageWidth } from "./media-image.ts";

test("mapeia tamanhos nomeados para buckets de largura", () => {
  assert.equal(mediaImageWidth("thumb"), 185);
  assert.equal(mediaImageWidth("card"), 342);
  assert.equal(mediaImageWidth("shelf"), 500);
  assert.equal(mediaImageWidth("detail"), 780);
  assert.equal(mediaImageWidth("hero"), 1280);
  assert.equal(mediaImageWidth(400), 400);
});

test("só adiciona w em caminhos /media de imagem que respeitam o parâmetro", () => {
  assert.equal(
    withMediaImageWidth("/media/artwork?item=1&v=10", "card"),
    "/media/artwork?item=1&v=10&w=342",
  );
  assert.equal(
    withMediaImageWidth("/media/artwork?item=1&v=10", "shelf"),
    "/media/artwork?item=1&v=10&w=500",
  );
  assert.equal(
    withMediaImageWidth("https://image.tmdb.org/t/p/w342/x.jpg", "card"),
    "https://image.tmdb.org/t/p/w342/x.jpg",
  );
  assert.equal(
    withMediaImageWidth("/media/cache/hero/clip.mp4", "hero"),
    "/media/cache/hero/clip.mp4",
  );
  assert.equal(
    withMediaImageWidth("/media/pictorium/series/1/poster", "shelf"),
    "/media/pictorium/series/1/poster",
  );
});
