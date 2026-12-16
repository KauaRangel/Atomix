import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSafeExternalManifestUrl,
  configToPreview,
  parseOptionsFromPath,
  type ExternalVisualConfig,
} from "./external-visual-config.ts";

const REF_PATH =
  "/backdropTags=false|backdropLogos=false|backdropRanked=false|backdropLanguage=null|backdropTextlessArtwork=false|posterTags=true|posterLogos=false|posterRanked=true|posterLanguage=en|textlessArtwork=false|posterShape=landscape|digitalOnly=true|listLang=en/manifest.json";

test("lê os parâmetros visuais do caminho do Top Today", () => {
  const options = parseOptionsFromPath(REF_PATH);
  const map = Object.fromEntries(options.map((item) => [item.key, item.value]));
  assert.equal(map.backdropTags, false);
  assert.equal(map.backdropLanguage, null);
  assert.equal(map.posterTags, true);
  assert.equal(map.posterRanked, true);
  assert.equal(map.posterLanguage, "en");
  assert.equal(map.posterShape, "landscape");
  assert.equal(map.digitalOnly, true);
  assert.equal(map.listLang, "en");
  assert.equal(options.length, 13);
});

test("converte landscape para prévia horizontal sem ranking de backdrop", () => {
  const config: ExternalVisualConfig = {
    sourceUrl: "https://example.com/manifest.json",
    manifestName: "TMDB Top Today",
    manifestDescription: null,
    options: parseOptionsFromPath(REF_PATH).map((entry) => ({
      ...entry,
      group: "poster",
      label: entry.key,
      support: "preview",
      note: "",
    })),
  };
  const preview = configToPreview(config);
  assert.equal(preview.orientation, "horizontal");
  assert.equal(preview.showTags, false);
  assert.equal(preview.showLogos, false);
  assert.equal(preview.showRank, false);
  assert.equal(preview.posterLanguage, "en");
  assert.equal(preview.digitalOnly, true);
  assert.equal(preview.listLang, "en");
});

test("bloqueia URLs internas e HTTP", () => {
  assert.throws(() => assertSafeExternalManifestUrl("http://example.com/manifest.json"));
  assert.throws(() => assertSafeExternalManifestUrl("https://127.0.0.1/manifest.json"));
  assert.throws(() => assertSafeExternalManifestUrl("https://192.168.0.10/manifest.json"));
  const ok = assertSafeExternalManifestUrl(
    "https://toptoday.llamayu.com/posterShape=landscape/manifest.json",
  );
  assert.equal(ok.protocol, "https:");
});
