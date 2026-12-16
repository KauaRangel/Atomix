import assert from "node:assert/strict";
import test from "node:test";
import { certificationTone, formatCertificationLabel } from "./certification.ts";

test("reconhece as classificações brasileiras", () => {
  assert.equal(certificationTone("L"), "livre");
  assert.equal(certificationTone("Livre"), "livre");
  assert.equal(certificationTone("10"), "10");
  assert.equal(certificationTone("12 anos"), "12");
  assert.equal(certificationTone("14"), "14");
  assert.equal(certificationTone("16"), "16");
  assert.equal(certificationTone("18"), "18");
});

test("não inventa cor para um valor desconhecido", () => {
  assert.equal(certificationTone(null), null);
  assert.equal(certificationTone(""), null);
  assert.equal(certificationTone("PG-13"), null);
});

test("formata o rótulo no estilo A16", () => {
  assert.equal(formatCertificationLabel("L"), "L");
  assert.equal(formatCertificationLabel("16"), "A16");
  assert.equal(formatCertificationLabel("12 anos"), "A12");
  assert.equal(formatCertificationLabel("PG-13"), "PG-13");
});
