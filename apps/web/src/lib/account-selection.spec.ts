import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { accountById } from "./account-selection.ts";

const accounts = [
  { id: "first", name: "Primeira" },
  { id: "second", name: "Segunda" },
];

describe("accountById", () => {
  it("abre a conta indicada, e não a primeira da lista", () => {
    assert.equal(accountById(accounts, "second")?.name, "Segunda");
  });

  it("não escolhe outra conta quando o identificador não existe", () => {
    assert.equal(accountById(accounts, "missing"), null);
  });

  it("permanece na listagem quando nenhuma conta foi escolhida", () => {
    assert.equal(accountById(accounts, null), null);
  });
});
