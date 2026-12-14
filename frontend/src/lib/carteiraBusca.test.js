import { test } from "node:test";
import assert from "node:assert/strict";
import { chamadoCombinaBusca, normalizarTexto } from "./carteiraBusca.js";

const chamado = {
  codChamado: "1126-001490",
  assunto: "Manutenção - Equipamentos - Suporte de Bateria",
  descricaoAbertura: "Empilhadeira com VAZAMENTO hidráulico no setor B",
  solicitante: "José Araújo",
  ics: ["EMP-0042", "Bateria 48V"],
};

test("normalizarTexto tira acentos, caixa e aceita nulo", () => {
  assert.equal(normalizarTexto("Manutenção ÁGUA"), "manutencao agua");
  assert.equal(normalizarTexto(null), "");
});

test("busca vazia combina com tudo", () => {
  assert.equal(chamadoCombinaBusca(chamado, ""), true);
  assert.equal(chamadoCombinaBusca(chamado, "   "), true);
});

test("busca por código, assunto, descrição, solicitante e IC, sem acento", () => {
  assert.equal(chamadoCombinaBusca(chamado, "001490"), true);
  assert.equal(chamadoCombinaBusca(chamado, "manutencao"), true);
  assert.equal(chamadoCombinaBusca(chamado, "vazamento"), true);
  assert.equal(chamadoCombinaBusca(chamado, "araujo"), true);
  assert.equal(chamadoCombinaBusca(chamado, "emp-0042"), true);
});

test("várias palavras: todas precisam aparecer (em qualquer campo)", () => {
  assert.equal(chamadoCombinaBusca(chamado, "bateria vazamento"), true);
  assert.equal(chamadoCombinaBusca(chamado, "bateria gerador"), false);
});

test("campos ausentes não quebram", () => {
  assert.equal(chamadoCombinaBusca({ codChamado: "X1" }, "x1"), true);
  assert.equal(chamadoCombinaBusca({ codChamado: "X1" }, "outro"), false);
});
