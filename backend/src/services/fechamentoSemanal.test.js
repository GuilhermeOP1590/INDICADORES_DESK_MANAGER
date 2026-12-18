import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizarSemana,
  diasDaSemana,
  buildFechamentoSemanal,
  filtrarFechadosDaSemana,
  filtrarPorEspecialidadeSetor,
  tipoDoCard,
  buildPorUf,
} from "./fechamentoSemanal.js";
import { excluirCancelados, filtrarPorUf } from "./filtros.js";

let proximaChave = 1;
function chamado(overrides) {
  return {
    Chave: proximaChave++,
    especialidade: "Manutenção",
    tipo: "Corretiva",
    NomeStatus: "Finalizado",
    DataCriacao: "2026-12-14",
    HoraCriacao: "08:00:00",
    DataFinalizacao: "2026-12-14",
    HoraFinalizacao: "10:00:00",
    ...overrides,
  };
}

const SEMANA = "2026-12-14";
const HOJE = "2026-12-18"; // sexta

function resumo(chamados, opcoes = {}) {
  return buildFechamentoSemanal(chamados, { semana: SEMANA, hoje: HOJE, ...opcoes });
}

test("normalizarSemana: uma quarta é normalizada para a segunda", () => {
  assert.equal(normalizarSemana("2026-12-16"), "2026-12-14");
  assert.equal(normalizarSemana("2026-12-14"), "2026-12-14");
  assert.equal(normalizarSemana("2026-12-20"), "2026-12-14"); // domingo
  assert.equal(normalizarSemana("2026-12-21"), "2026-12-21");
});

test("normalizarSemana: semana inválida devolve null", () => {
  assert.equal(normalizarSemana("abc"), null);
  assert.equal(normalizarSemana("2026-02-30"), null);
  assert.equal(normalizarSemana(undefined), null);
});

test("diasDaSemana tem 7 dias de segunda a domingo, virando o mês/ano sem erro", () => {
  assert.deepEqual(diasDaSemana("2026-12-28"), [
    "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
  ]);
});

test("buildFechamentoSemanal com semana numa quarta normaliza para a segunda", () => {
  const r = buildFechamentoSemanal([], { semana: "2026-12-16", hoje: HOJE });
  assert.equal(r.semana.inicio, "2026-12-14");
  assert.equal(r.semana.fim, "2026-12-20");
  assert.equal(r.dias.length, 7);
  assert.equal(r.dias[0].data, "2026-12-14");
  assert.equal(r.dias[6].data, "2026-12-20");
});

test("buildFechamentoSemanal lança erro para semana inválida", () => {
  assert.throws(() => buildFechamentoSemanal([], { semana: "xx", hoje: HOJE }));
});

test("fechado em 2026-12-14 22:30 conta na segunda, sem deslocamento de fuso", () => {
  const r = resumo([chamado({ DataFinalizacao: "2026-12-14", HoraFinalizacao: "22:30:00" })]);
  assert.equal(r.dias[0].total, 1);
  assert.equal(r.dias[1].total, 0);
});

test("2026-12-20 23:59 entra na semana 14–20; 2026-12-21 00:00 não entra", () => {
  const dentro = chamado({ DataFinalizacao: "2026-12-20", HoraFinalizacao: "23:59:00" });
  const fora = chamado({ DataFinalizacao: "2026-12-21", HoraFinalizacao: "00:00:00" });
  const r = resumo([dentro, fora]);
  assert.equal(r.dias[6].total, 1);
  assert.equal(r.totais.total, 1);
  assert.deepEqual(filtrarFechadosDaSemana([dentro, fora], { semana: SEMANA }).map((c) => c.Chave), [dentro.Chave]);
});

test("criado em 01/11 e fechado em 16/12 conta na quarta", () => {
  const r = resumo([chamado({ DataCriacao: "2026-11-01", DataFinalizacao: "2026-12-16" })]);
  assert.equal(r.dias[2].data, "2026-12-16");
  assert.equal(r.dias[2].total, 1);
  assert.equal(r.totais.total, 1);
});

test("cancelado fica fora (pipeline excluirCancelados)", () => {
  const chamados = excluirCancelados([chamado({}), chamado({ NomeStatus: "Cancelado" })]);
  const r = resumo(chamados);
  assert.equal(r.totais.total, 1);
  assert.equal(r.totais.abertos, 1);
});

test("DataFinalizacao null, vazia ou 0000-00-00 fica fora", () => {
  const r = resumo([
    chamado({ DataFinalizacao: null }),
    chamado({ DataFinalizacao: "" }),
    chamado({ DataFinalizacao: "0000-00-00" }),
  ]);
  assert.equal(r.totais.total, 0);
  assert.equal(r.totais.abertos, 3); // continuam contando como abertos no dia da criação
});

test("Segurança, Outros/Não classificado e tipo nulo caem em Outros", () => {
  assert.equal(tipoDoCard({ tipo: "Segurança" }), "Outros");
  assert.equal(tipoDoCard({ tipo: "Outros/Não classificado" }), "Outros");
  assert.equal(tipoDoCard({ tipo: null }), "Outros");
  const r = resumo([
    chamado({ tipo: "Segurança" }),
    chamado({ tipo: null }),
    chamado({ tipo: "Preventiva" }),
    chamado({ tipo: "Rotina" }),
    chamado({ tipo: "Corretiva" }),
  ]);
  assert.equal(r.totais.Outros, 2);
  assert.equal(r.totais.Preventiva, 1);
  assert.equal(r.totais.Rotina, 1);
  assert.equal(r.totais.Corretiva, 1);
  assert.equal(r.dias[0].Outros, 2);
});

test("especialidade 'todas' soma Manutenção e Engenharia; o filtro de uma isola", () => {
  const chamados = [
    chamado({ especialidade: "Manutenção" }),
    chamado({ especialidade: "Manutenção" }),
    chamado({ especialidade: "Engenharia", tipo: "Corretiva" }),
  ];
  assert.equal(resumo(filtrarPorEspecialidadeSetor(chamados, "todas")).totais.total, 3);
  assert.equal(resumo(filtrarPorEspecialidadeSetor(chamados, undefined)).totais.total, 3);
  assert.equal(resumo(filtrarPorEspecialidadeSetor(chamados, "Manutenção")).totais.total, 2);
  assert.equal(resumo(filtrarPorEspecialidadeSetor(chamados, "Engenharia")).totais.total, 1);
});

test("abertos contados por DataCriacao, independentemente de estar fechado", () => {
  const r = resumo([
    chamado({ DataCriacao: "2026-12-15", DataFinalizacao: null }),
    chamado({ DataCriacao: "2026-12-15", DataFinalizacao: "2026-12-30" }),
    chamado({ DataCriacao: "2026-12-10", DataFinalizacao: "2026-12-15" }),
  ]);
  assert.equal(r.dias[1].abertos, 2);
  assert.equal(r.dias[1].total, 1);
  assert.equal(r.totais.abertos, 2);
});

test("totaisAteMesmoDia: semana anterior só até o mesmo dia da semana de hoje", () => {
  const chamados = [
    chamado({ DataCriacao: "2026-12-01", DataFinalizacao: "2026-12-07" }), // segunda anterior
    chamado({ DataCriacao: "2026-12-01", DataFinalizacao: "2026-12-11" }), // sexta anterior (= hoje, entra)
    chamado({ DataCriacao: "2026-12-01", DataFinalizacao: "2026-12-12" }), // sábado anterior (fora)
  ];
  const r = resumo(chamados);
  assert.equal(r.semana.emAndamento, true);
  assert.equal(r.semanaAnterior.inicio, "2026-12-07");
  assert.equal(r.semanaAnterior.fim, "2026-12-13");
  assert.equal(r.semanaAnterior.totais.total, 3);
  assert.equal(r.semanaAnterior.totaisAteMesmoDia.total, 2);
});

test("totaisAteMesmoDia é null quando a semana não está em andamento", () => {
  const r = buildFechamentoSemanal([], { semana: "2026-12-07", hoje: HOJE });
  assert.equal(r.semana.emAndamento, false);
  assert.equal(r.semanaAnterior.totaisAteMesmoDia, null);
});

test("mediaQuatroSemanas: média por dia da semana nas 4 semanas anteriores, 1 casa", () => {
  const chamados = [
    // segundas anteriores: 07/12 (2), 30/11 (1), 23/11 (0), 16/11 (1) → 4/4 = 1
    chamado({ DataFinalizacao: "2026-12-07" }),
    chamado({ DataFinalizacao: "2026-12-07" }),
    chamado({ DataFinalizacao: "2026-11-30" }),
    chamado({ DataFinalizacao: "2026-11-16" }),
    // 5 semanas atrás não entra
    chamado({ DataFinalizacao: "2026-11-09" }),
    // terça anterior: 1 → 0.25 → 0.3
    chamado({ DataFinalizacao: "2026-12-08" }),
  ];
  const r = resumo(chamados);
  assert.equal(r.mediaQuatroSemanas.length, 7);
  assert.equal(r.mediaQuatroSemanas[0], 1);
  assert.equal(r.mediaQuatroSemanas[1], 0.3);
  assert.equal(r.mediaQuatroSemanas[6], 0);
});

test("tmrHoras: média em horas dos fechados, ignorando inválidos/negativos", () => {
  const r = resumo([
    chamado({ DataCriacao: "2026-12-14", HoraCriacao: "08:00:00", DataFinalizacao: "2026-12-14", HoraFinalizacao: "10:00:00" }), // 2h
    chamado({ DataCriacao: "2026-12-13", HoraCriacao: "10:00:00", DataFinalizacao: "2026-12-14", HoraFinalizacao: "14:00:00" }), // 28h
    chamado({ DataCriacao: "2026-12-15", HoraCriacao: "10:00:00", DataFinalizacao: "2026-12-14", HoraFinalizacao: "10:00:00" }), // negativo
    chamado({ DataCriacao: "0000-00-00", DataFinalizacao: "2026-12-14" }), // inválido
  ]);
  assert.equal(r.totais.total, 4);
  assert.equal(r.totais.tmrHoras, 15);
  assert.equal(resumo([]).totais.tmrHoras, null);
});

test("invariante: soma dos dias = totais.total = tamanho do drill-down sem dia e sem tipo", () => {
  const chamados = [
    chamado({ DataFinalizacao: "2026-12-14", tipo: "Preventiva" }),
    chamado({ DataFinalizacao: "2026-12-16", tipo: "Corretiva" }),
    chamado({ DataFinalizacao: "2026-12-16", tipo: "Rotina", especialidade: "Engenharia" }),
    chamado({ DataFinalizacao: "2026-12-20", tipo: "Segurança" }),
    chamado({ DataFinalizacao: "2026-12-13", tipo: "Corretiva" }), // semana anterior
    chamado({ DataFinalizacao: "2026-12-21", tipo: "Corretiva" }), // semana seguinte
    chamado({ DataFinalizacao: null }),
  ];
  const r = resumo(chamados);
  const somaDias = r.dias.reduce((s, d) => s + d.total, 0);
  const lista = filtrarFechadosDaSemana(chamados, { semana: SEMANA });
  assert.equal(somaDias, 4);
  assert.equal(r.totais.total, 4);
  assert.equal(lista.length, 4);
  // soma dos tipos também bate com o total
  assert.equal(r.totais.Preventiva + r.totais.Corretiva + r.totais.Rotina + r.totais.Outros, r.totais.total);
});

test("filtrarFechadosDaSemana filtra por dia e por tipo do card, mais recente primeiro", () => {
  const a = chamado({ DataFinalizacao: "2026-12-16", HoraFinalizacao: "09:00:00", tipo: "Corretiva" });
  const b = chamado({ DataFinalizacao: "2026-12-16", HoraFinalizacao: "17:00:00", tipo: "Segurança" });
  const c = chamado({ DataFinalizacao: "2026-12-17", tipo: "Corretiva" });
  const chamados = [a, b, c];
  assert.deepEqual(filtrarFechadosDaSemana(chamados, { semana: "2026-12-18", dia: "2026-12-16" }).map((x) => x.Chave), [b.Chave, a.Chave]);
  assert.deepEqual(filtrarFechadosDaSemana(chamados, { semana: SEMANA, tipo: "Outros" }).map((x) => x.Chave), [b.Chave]);
  assert.deepEqual(filtrarFechadosDaSemana(chamados, { semana: SEMANA }).map((x) => x.Chave), [c.Chave, b.Chave, a.Chave]);
});

test("porUf ignora o filtro uf (calculado sobre os chamados sem o filtro de UF)", () => {
  const semUf = [
    chamado({ uf: "SP", tipo: "Preventiva" }),
    chamado({ uf: "SP", tipo: "Corretiva" }),
    chamado({ uf: "RJ", tipo: "Segurança" }),
    chamado({ uf: null }),
    chamado({ uf: "MG", DataFinalizacao: "2026-12-21" }), // fora da semana
  ];
  const comUf = filtrarPorUf(semUf, "RJ");
  assert.equal(resumo(comUf).totais.total, 1);
  const porUf = buildPorUf(semUf, { semana: SEMANA });
  assert.deepEqual(porUf, [
    { uf: "SP", total: 2, Preventiva: 1, Corretiva: 1, Rotina: 0, Outros: 0 },
    { uf: "RJ", total: 1, Preventiva: 0, Corretiva: 0, Rotina: 0, Outros: 1 },
    { uf: "Sem UF", total: 1, Preventiva: 0, Corretiva: 1, Rotina: 0, Outros: 0 },
  ]);
});

test("soma de porUf = total da semana sem o filtro uf", () => {
  const semUf = [
    chamado({ uf: "SP", DataFinalizacao: "2026-12-15" }),
    chamado({ uf: "BA", DataFinalizacao: "2026-12-20" }),
    chamado({ uf: "", DataFinalizacao: "2026-12-17" }),
    chamado({ uf: "SP", DataFinalizacao: "2026-12-13" }), // semana anterior
    chamado({ uf: "SP", DataFinalizacao: null }),
  ];
  const soma = buildPorUf(semUf, { semana: "2026-12-17" }).reduce((s, item) => s + item.total, 0);
  assert.equal(soma, resumo(semUf).totais.total);
  assert.equal(soma, 3);
});
