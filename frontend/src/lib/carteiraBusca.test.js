import { test } from "node:test";
import assert from "node:assert/strict";
import { chamadoCombinaBusca, chamadoNoPeriodo, urgenciaCombina, nivelSlaCombina, normalizarTexto } from "./carteiraBusca.js";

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

test("chamadoNoPeriodo filtra pela data de abertura, com de/até opcionais e inclusivos", () => {
  const c = { dataCriacao: "2026-10-15" };
  assert.equal(chamadoNoPeriodo(c, "", ""), true);
  assert.equal(chamadoNoPeriodo(c, "2026-10-15", "2026-10-15"), true);
  assert.equal(chamadoNoPeriodo(c, "2026-10-16", ""), false);
  assert.equal(chamadoNoPeriodo(c, "", "2026-10-14"), false);
  assert.equal(chamadoNoPeriodo({ dataCriacao: "2026-10-15T08:30:00" }, "2026-10-01", "2026-10-31"), true);
  // sem data de abertura: só aparece quando não há período
  assert.equal(chamadoNoPeriodo({ dataCriacao: null }, "2026-10-01", ""), false);
  assert.equal(chamadoNoPeriodo({ dataCriacao: null }, "", ""), true);
});

test("urgenciaCombina: todas, sem urgência ou uma urgência específica", () => {
  assert.equal(urgenciaCombina("Alta", ""), true);
  assert.equal(urgenciaCombina("", "sem"), true);
  assert.equal(urgenciaCombina(null, "sem"), true);
  assert.equal(urgenciaCombina("Média", "sem"), false);
  assert.equal(urgenciaCombina("Crítica", "Crítica"), true);
  assert.equal(urgenciaCombina("Alta", "Crítica"), false);
  // "Críticas e Altas" juntas
  assert.equal(urgenciaCombina("Crítica", "urgentes"), true);
  assert.equal(urgenciaCombina("Alta", "urgentes"), true);
  assert.equal(urgenciaCombina("Média", "urgentes"), false);
});

test("nivelSlaCombina: vazio = todos; senão só os níveis marcados (e 'sem' para sem nível)", () => {
  assert.equal(nivelSlaCombina(3, new Set()), true);
  assert.equal(nivelSlaCombina(null, new Set()), true);
  assert.equal(nivelSlaCombina(1, new Set([1, 2])), true);
  assert.equal(nivelSlaCombina(3, new Set([1, 2])), false);
  assert.equal(nivelSlaCombina(null, new Set([1])), false);
  assert.equal(nivelSlaCombina(null, new Set(["sem"])), true);
});
