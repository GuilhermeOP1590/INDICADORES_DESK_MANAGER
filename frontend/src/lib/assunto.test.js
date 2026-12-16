import { test } from "node:test";
import assert from "node:assert/strict";
import { assuntoSemPrefixo } from "./assunto.js";

test("assuntoSemPrefixo tira só o prefixo Manutenção - Equipamentos -", () => {
  assert.equal(assuntoSemPrefixo("Manutenção - Equipamentos - Refrigeração - Balcão"), "Refrigeração - Balcão");
  assert.equal(assuntoSemPrefixo("manutenção-equipamentos-Gerador"), "Gerador");
  assert.equal(assuntoSemPrefixo("Manutenção  -  Equipamentos  -  Empilhadeira"), "Empilhadeira");
});

test("assuntoSemPrefixo não mexe em outros assuntos nem no prefixo fora do início", () => {
  assert.equal(assuntoSemPrefixo("Manutenção - Predial - Telhado"), "Manutenção - Predial - Telhado");
  assert.equal(assuntoSemPrefixo("Compras - Manutenção - Equipamentos - X"), "Compras - Manutenção - Equipamentos - X");
  assert.equal(assuntoSemPrefixo("Manutenção - Equipamentos"), "Manutenção - Equipamentos");
});

test("assuntoSemPrefixo trata vazio e nulo", () => {
  assert.equal(assuntoSemPrefixo(null), "");
  assert.equal(assuntoSemPrefixo(undefined), "");
  assert.equal(assuntoSemPrefixo(""), "");
  assert.equal(assuntoSemPrefixo("Manutenção - Equipamentos - "), "Manutenção - Equipamentos - ");
});
