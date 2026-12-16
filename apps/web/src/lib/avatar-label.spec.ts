import assert from "node:assert/strict";
import test from "node:test";
import { avatarFileLabel, avatarFormat } from "./avatar-label.ts";

test("o nome apresentado vem do arquivo, sem a extensão", () => {
  assert.equal(avatarFileLabel("jack-skellington.png"), "Jack-Skellington");
  assert.equal(avatarFileLabel("stitch-profile.webp"), "Stitch-Profile");
  assert.equal(avatarFileLabel("pascal.gif"), "Pascal");
});

test("identifica o formato pelo tipo e pelo arquivo", () => {
  assert.equal(avatarFormat("image/png", "jack.png"), "PNG");
  assert.equal(avatarFormat("image/webp", "stitch.webp"), "WEBP");
  assert.equal(avatarFormat("image/gif", "pascal.gif"), "GIF");
  assert.equal(avatarFormat("image/jpeg", "foto.jpeg"), "JPEG");
  assert.equal(avatarFormat("image/jpeg", "foto.jpg"), "JPG");
});
