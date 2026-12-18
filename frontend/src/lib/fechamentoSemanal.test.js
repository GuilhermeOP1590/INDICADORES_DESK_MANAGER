import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rankingLojas,
  tipoDoCard,
  segundaDaSemana,
  semanaIso,
  rotuloIntervalo,
  variacao,
  baseComparacao,
  acumulado,
  situacaoDia,
  abertosFechados,
  maximoRedondo,
} from "./fechamentoSemanal.js";

test("segundaDaSemana normaliza qualquer dia (inclusive domingo) para a segunda", () => {
  assert.equal(segundaDaSemana("2026-12-18"), "2026-12-14");
  assert.equal(segundaDaSemana("2026-12-20"), "2026-12-14");
  assert.equal(segundaDaSemana("2026-12-14"), "2026-12-14");
});

test("semanaIso segue a ISO-8601, inclusive na virada do ano", () => {
  assert.equal(semanaIso("2026-12-14"), 51);
  assert.equal(semanaIso("2026-12-28"), 53);
  assert.equal(semanaIso("2027-01-04"), 1);
});

test("rotuloIntervalo encurta quando a semana está num mês só", () => {
  assert.equal(rotuloIntervalo("2026-12-14", "2026-12-20"), "14–20/dez");
  assert.equal(rotuloIntervalo("2026-12-28", "2027-01-03"), "28/dez – 3/jan");
});

test("variacao: sem base devolve null; zero contra zero é igual", () => {
  assert.equal(variacao(5, 0), null);
  assert.deepEqual(variacao(0, 0), { pct: 0, direcao: "igual" });
  assert.deepEqual(variacao(12, 10), { pct: 20, direcao: "alta" });
  assert.deepEqual(variacao(8, 10), { pct: -20, direcao: "queda" });
});

test("baseComparacao usa totaisAteMesmoDia só na semana em andamento", () => {
  const ant = { totais: { total: 100 }, totaisAteMesmoDia: { total: 60 } };
  assert.equal(baseComparacao({ semana: { emAndamento: true }, semanaAnterior: ant }, "total"), 60);
  assert.equal(baseComparacao({ semana: { emAndamento: false }, semanaAnterior: { ...ant, totaisAteMesmoDia: null } }, "total"), 100);
  assert.equal(baseComparacao({ semana: {} }, "total"), null);
});

test("acumulado soma em sequência", () => {
  assert.deepEqual(acumulado([1, 2, 3, 0]), [1, 3, 6, 6]);
});

test("situacaoDia compara strings ISO", () => {
  assert.equal(situacaoDia("2026-12-17", "2026-12-18"), "passado");
  assert.equal(situacaoDia("2026-12-18", "2026-12-18"), "hoje");
  assert.equal(situacaoDia("2026-12-19", "2026-12-18"), "futuro");
  assert.equal(situacaoDia("2026-12-19", null), "passado");
});

test("abertosFechados calcula taxa e variação do backlog", () => {
  assert.deepEqual(abertosFechados({ total: 90, abertos: 100 }), { abertos: 100, fechados: 90, taxa: 90, variacaoBacklog: 10 });
  assert.equal(abertosFechados({ total: 5, abertos: 0 }).taxa, null);
});

test("maximoRedondo arredonda para uma escala legível", () => {
  assert.equal(maximoRedondo(0), 10);
  assert.equal(maximoRedondo(37), 50);
  assert.equal(maximoRedondo(120), 200);
});

test("tipoDoCard agrupa Segurança e não classificados em Outros", () => {
  assert.equal(tipoDoCard("Corretiva"), "Corretiva");
  assert.equal(tipoDoCard("Segurança"), "Outros");
  assert.equal(tipoDoCard("Outros/Não classificado"), "Outros");
  assert.equal(tipoDoCard(undefined), "Outros");
});

test("rankingLojas soma por loja, separa por tipo e ordena do maior para o menor", () => {
  const r = rankingLojas([
    { cliente: "LOJA B", uf: "MG", tipo: "Corretiva" },
    { cliente: "LOJA A", uf: "BA", tipo: "Preventiva" },
    { cliente: "LOJA B", uf: "MG", tipo: "Segurança" },
    { cliente: "LOJA C", uf: "BA", tipo: "Rotina" },
    { cliente: null, uf: "", tipo: "Corretiva" },
  ]);
  assert.deepEqual(r.map((l) => [l.cliente, l.total]), [["LOJA B", 2], ["LOJA A", 1], ["LOJA C", 1], ["Sem loja", 1]]);
  assert.equal(r[0].Corretiva, 1);
  assert.equal(r[0].Outros, 1);
  assert.equal(r.reduce((s, l) => s + l.total, 0), 5);
  assert.deepEqual(rankingLojas([]), []);
});
