import { test } from "node:test";
import assert from "node:assert/strict";
import { clienteForaDaUf, clientesDaUf } from "./clientesFiltro.js";

const CLIENTES = [
  { cliente: "Loja A", uf: "MG" },
  { cliente: "Loja B", uf: "BA" },
  { cliente: "Loja C", uf: null },
];

test("clientesDaUf filtra pela UF e mantém o selecionado", () => {
  assert.deepEqual(clientesDaUf(CLIENTES, "", "").map((c) => c.cliente), ["Loja A", "Loja B", "Loja C"]);
  assert.deepEqual(clientesDaUf(CLIENTES, "MG", "").map((c) => c.cliente), ["Loja A"]);
  assert.deepEqual(clientesDaUf(CLIENTES, "MG", "Loja B").map((c) => c.cliente), ["Loja B", "Loja A"]);
});

test("clienteForaDaUf acusa cliente de outra UF ou sem UF quando há UF escolhida", () => {
  assert.equal(clienteForaDaUf(CLIENTES, "MG", "Loja B"), true);
  assert.equal(clienteForaDaUf(CLIENTES, "MG", "Loja A"), false);
  assert.equal(clienteForaDaUf(CLIENTES, "MG", "Loja C"), true);
  assert.equal(clienteForaDaUf(CLIENTES, "MG", "Loja Desconhecida"), false);
  assert.equal(clienteForaDaUf([], "MG", "Loja B"), false);
  assert.equal(clienteForaDaUf(CLIENTES, "", "Loja B"), false);
  assert.equal(clienteForaDaUf(CLIENTES, "MG", ""), false);
});
