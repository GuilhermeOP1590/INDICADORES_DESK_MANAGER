import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LIMITE_MENSAGEM,
  buildAbertura,
  buildEvolucaoDiaria,
  buildEvolucaoSemanas,
  chamadosDasUfsRelatorio,
  formatarLegendaDiaria,
  SEMANAS_EVOLUCAO,
  taxaFechamento,
  buildConsolidado,
  buildConsolidadoSemanal,
  buildFechamento,
  buildSemanal,
  dataHojeBrasilia,
  diaDaSemana,
  diaDaSemanaBrasilia,
  escaparHtml,
  formatarAbertura,
  formatarConsolidado,
  formatarConsolidadoSemanal,
  formatarData,
  formatarFechamento,
  formatarLegendaSemanal,
  formatarSemanal,
  LIMITE_LEGENDA,
  periodoAbertura,
  UFS_RELATORIO,
} from "./relatoriosDiarios.js";

// Chamado mínimo no formato enriquecido (cliente = loja, uf, DataCriacao, DataFinalizacao).
function ch(cliente, uf, criado, finalizado = null) {
  return { cliente, uf, DataCriacao: criado, DataFinalizacao: finalizado ?? "0000-00-00", NomeStatus: finalizado ? "Finalizado" : "Aberto" };
}

const HOJE = "2026-12-21"; // segunda-feira
const ONTEM = "2026-12-20"; // domingo
const TERCA = "2026-12-22";
const SEGUNDA = "2026-12-21";

test("escaparHtml troca & < > e aceita nulo", () => {
  assert.equal(escaparHtml("A & B <b>x</b>"), "A &amp; B &lt;b&gt;x&lt;/b&gt;");
  assert.equal(escaparHtml(null), "");
  assert.equal(escaparHtml(42), "42");
});

test("formatarData exibe dd/mm", () => {
  assert.equal(formatarData("2026-12-01"), "01/12");
  assert.equal(formatarData(""), "");
});

test("buildAbertura (terça): pendentes, movimento de ontem e filtro de UF", () => {
  const chamados = [
    ch("Loja A", "BA", "2026-12-10"), // pendente
    ch("Loja A", "BA", SEGUNDA), // aberto ontem, pendente
    ch("Loja B", "BA", "2026-12-15", SEGUNDA), // fechado ontem
    ch("Loja C", "SE", SEGUNDA), // outra UF
    ch("Loja B", "BA", TERCA), // aberto hoje: não conta como "ontem", mas é pendente
    ch("Loja B", "BA", ONTEM), // domingo: fora do período de terça
  ];
  const r = buildAbertura(chamados, { hoje: TERCA, uf: "BA" });
  assert.equal(r.data, TERCA);
  assert.equal(r.uf, "BA");
  assert.deepEqual(r.periodo, { inicio: SEGUNDA, fim: SEGUNDA, fimDeSemana: false });
  assert.equal(r.pendentes, 4);
  assert.equal(r.abertosPeriodo, 1);
  assert.equal(r.fechadosPeriodo, 1);
  assert.deepEqual(r.topLojas, [
    { loja: "Loja A", pendentes: 2 },
    { loja: "Loja B", pendentes: 2 },
  ]);

  const todas = buildAbertura(chamados, { hoje: TERCA, uf: null });
  assert.equal(todas.uf, null);
  assert.equal(todas.pendentes, 5);
  assert.equal(todas.abertosPeriodo, 2);
});

test("buildAbertura: evolução de 7 dias até ontem conta chamado finalizado depois do dia", () => {
  const chamados = [
    ch("Loja A", "BA", "2026-12-10", "2026-12-16"), // pendente até o fim de 15/12; fechado em 16/12
    ch("Loja A", "BA", "2026-12-18"), // pendente a partir de 18/12
    ch("Loja B", "BA", "2026-12-21"), // criado hoje: fora da evolução
  ];
  const r = buildAbertura(chamados, { hoje: HOJE, uf: null });
  assert.deepEqual(r.evolucao, [
    { data: "2026-12-14", pendentes: 1 },
    { data: "2026-12-15", pendentes: 1 },
    { data: "2026-12-16", pendentes: 0 },
    { data: "2026-12-17", pendentes: 0 },
    { data: "2026-12-18", pendentes: 1 },
    { data: "2026-12-19", pendentes: 1 },
    { data: "2026-12-20", pendentes: 1 },
  ]);
});

test("buildAbertura: topLojas limita a 5, desempata por nome e usa 'Sem loja'", () => {
  const chamados = [];
  for (const [loja, n] of [["F", 1], ["E", 2], ["D", 3], ["C", 3], ["B", 4], ["A", 5], [null, 1]]) {
    for (let i = 0; i < n; i += 1) chamados.push(ch(loja, "BA", "2026-12-01"));
  }
  const r = buildAbertura(chamados, { hoje: HOJE, uf: null });
  assert.deepEqual(r.topLojas.map((l) => l.loja), ["A", "B", "C", "D", "E"]);
  const comSemLoja = buildAbertura([ch(null, "BA", "2026-12-01")], { hoje: HOJE, uf: null });
  assert.deepEqual(comSemLoja.topLojas, [{ loja: "Sem loja", pendentes: 1 }]);
});

test("buildFechamento: loja só entra no alerta quando fechou menos do que abriu", () => {
  const chamados = [
    // Loja A: abriu 3, fechou 1 → alerta
    ch("Loja A", "BA", HOJE), ch("Loja A", "BA", HOJE), ch("Loja A", "BA", HOJE, HOJE),
    ch("Loja A", "BA", "2026-12-01"), // pendente antigo, sem movimento
    // Loja B: abriu 1, fechou 1 → sem alerta (empate)
    ch("Loja B", "BA", HOJE, HOJE),
    // Loja C: abriu 0, fechou 2 → sem alerta
    ch("Loja C", "BA", "2026-12-10", HOJE), ch("Loja C", "BA", "2026-12-11", HOJE),
    // Loja D: sem movimento hoje → fora da lista
    ch("Loja D", "BA", "2026-12-01"),
    // Outra UF
    ch("Loja X", "SE", HOJE),
  ];
  const r = buildFechamento(chamados, { hoje: HOJE, uf: "BA" });
  assert.equal(r.data, HOJE);
  assert.equal(r.abertos, 4);
  assert.equal(r.fechados, 4);
  assert.equal(r.saldo, 0);
  assert.equal(r.pendentes, 4);
  assert.deepEqual(r.lojas, [
    { loja: "Loja A", abertos: 3, fechados: 1, saldo: -2 },
    { loja: "Loja B", abertos: 1, fechados: 1, saldo: 0 },
    { loja: "Loja C", abertos: 0, fechados: 2, saldo: 2 },
  ]);
  assert.deepEqual(r.lojasAlerta, [{ loja: "Loja A", abertos: 3, fechados: 1, saldo: -2 }]);
});

test("buildFechamento: empate de saldo ordena por nome", () => {
  const r = buildFechamento([ch("Zeta", "BA", HOJE), ch("Alfa", "BA", HOJE)], { hoje: HOJE, uf: null });
  assert.deepEqual(r.lojas.map((l) => l.loja), ["Alfa", "Zeta"]);
  assert.equal(r.lojasAlerta.length, 2);
});

test("UFS_RELATORIO são MG e BA", () => {
  assert.deepEqual(UFS_RELATORIO, ["MG", "BA"]);
});

test("buildConsolidado: só MG e BA (ignora SP e Sem UF), ordena por pendentes e totaliza", () => {
  const chamados = [
    ch("A", "BA", HOJE), ch("A", "BA", "2026-12-01"), ch("B", "BA", "2026-12-01", HOJE),
    ch("C", "MG", HOJE, HOJE),
    ch("S", "SP", HOJE), ch("S", "SP", "2026-12-01"),
    ch("D", "", "2026-12-01"), ch("D", null, "2026-12-01"), ch("D", undefined, "2026-12-01"),
  ];
  const r = buildConsolidado(chamados, { hoje: HOJE, tipo: "fechamento" });
  assert.equal(r.data, HOJE);
  assert.equal(r.tipo, "fechamento");
  assert.deepEqual(r.porUf, [
    { uf: "BA", abertos: 1, fechados: 1, saldo: 0, pendentes: 2, lojasAlerta: 1 },
    { uf: "MG", abertos: 1, fechados: 1, saldo: 0, pendentes: 0, lojasAlerta: 0 },
  ]);
  assert.deepEqual(r.total, { abertos: 2, fechados: 2, saldo: 0, pendentes: 2, lojasAlerta: 1 });
});

test("buildConsolidado lista MG e BA mesmo sem chamados", () => {
  const r = buildConsolidado([], { hoje: HOJE, tipo: "fechamento" });
  assert.deepEqual(r.porUf.map((l) => l.uf), ["BA", "MG"]);
  assert.deepEqual(r.total, { abertos: 0, fechados: 0, saldo: 0, pendentes: 0, lojasAlerta: 0 });
});

test("buildConsolidado de abertura (terça) usa o movimento de ontem", () => {
  const chamados = [ch("A", "BA", SEGUNDA), ch("A", "BA", TERCA), ch("B", "BA", "2026-12-01", SEGUNDA), ch("C", "BA", ONTEM, ONTEM)];
  const r = buildConsolidado(chamados, { hoje: TERCA, tipo: "abertura" });
  assert.deepEqual(r.periodo, { inicio: SEGUNDA, fim: SEGUNDA, fimDeSemana: false });
  // Loja A abriu 1 e não fechou nada ontem → 1 loja em alerta; o aberto de hoje não conta.
  assert.deepEqual(r.porUf, [
    { uf: "BA", abertos: 1, fechados: 1, saldo: 0, pendentes: 2, lojasAlerta: 1 },
    { uf: "MG", abertos: 0, fechados: 0, saldo: 0, pendentes: 0, lojasAlerta: 0 },
  ]);
});

test("formatarFechamento: escapa HTML, lista alerta e link do painel", () => {
  const r = buildFechamento([ch("Loja <A> & Cia", "BA", HOJE), ch("Loja <A> & Cia", "BA", HOJE)], { hoje: HOJE, uf: "BA" });
  const texto = formatarFechamento(r, { nome: "Ana <Sup>", appUrl: "https://app.exemplo.com" });
  assert.match(texto, /<b>.*Fechamento.*21\/12.*<\/b>/);
  assert.match(texto, /Ana &lt;Sup&gt;/);
  assert.match(texto, /• Loja &lt;A&gt; &amp; Cia — abriu 2, fechou 0/);
  assert.match(texto, /⚠️/);
  assert.match(texto, /href="https:\/\/app\.exemplo\.com"/);
  assert.doesNotMatch(texto, /<A>/);
});

test("formatarFechamento sem alerta mostra a frase de tudo certo e omite link sem appUrl", () => {
  const r = buildFechamento([ch("Loja A", "BA", HOJE, HOJE)], { hoje: HOJE, uf: "BA" });
  const texto = formatarFechamento(r, { nome: "Ana" });
  assert.match(texto, /✅ Nenhuma loja fechou menos do que abriu hoje\./);
  assert.doesNotMatch(texto, /href=/);
});

test("formatarFechamento corta a lista para caber em 4096 caracteres", () => {
  const chamados = [];
  for (let i = 0; i < 400; i += 1) {
    const loja = `Loja com nome bem comprido para estourar o limite número ${String(i).padStart(3, "0")}`;
    chamados.push(ch(loja, "BA", HOJE));
  }
  const r = buildFechamento(chamados, { hoje: HOJE, uf: "BA" });
  const texto = formatarFechamento(r, { nome: "Ana", appUrl: "https://app.exemplo.com" });
  assert.ok(texto.length <= LIMITE_MENSAGEM, `tamanho ${texto.length}`);
  const m = /… e mais (\d+) lojas/.exec(texto);
  assert.ok(m, "deveria indicar quantas lojas ficaram de fora");
  const listadas = (texto.match(/^• /gm) ?? []).length;
  assert.equal(listadas + Number(m[1]), 400);
});

test("formatarAbertura (terça) traz pendentes, movimento de ontem, evolução e top lojas", () => {
  const chamados = [ch("Loja A", "BA", "2026-12-10"), ch("Loja A", "BA", SEGUNDA), ch("Loja B", "BA", "2026-12-01", SEGUNDA)];
  const texto = formatarAbertura(buildAbertura(chamados, { hoje: TERCA, uf: "BA" }), { nome: "Ana" });
  assert.match(texto, /<b>.*Abertura.*22\/12.*BA.*<\/b>/);
  assert.match(texto, /📋 Pendentes agora: <b>2<\/b>/);
  assert.match(texto, /🆕 Abertos ontem \(21\/12\): 1/);
  assert.match(texto, /✅ Fechados ontem \(21\/12\): 1/);
  assert.match(texto, /📈/);
  assert.match(texto, /21\/12: 2/);
  assert.match(texto, /• Loja A — 2/);
  assert.ok(texto.length <= LIMITE_MENSAGEM);
});

test("formatarConsolidado lista as UFs e o total", () => {
  const chamados = [ch("A", "BA", HOJE), ch("B", "MG", "2026-12-01", HOJE), ch("C", "SP", HOJE)];
  const texto = formatarConsolidado(buildConsolidado(chamados, { hoje: HOJE, tipo: "fechamento" }), { nome: "Gerente & Cia" });
  assert.match(texto, /<b>.*Fechamento.*consolidado.*21\/12.*<\/b>/i);
  assert.match(texto, /Gerente &amp; Cia/);
  assert.match(texto, /<b>BA<\/b>/);
  assert.match(texto, /<b>MG<\/b>/);
  assert.doesNotMatch(texto, /<b>SP<\/b>/);
  assert.match(texto, /Total/);
  assert.match(texto, /⚠️ 1 loja/);
  assert.ok(texto.length <= LIMITE_MENSAGEM);
});

// ---------------------------------------------------------------------------------------------
// Datas em Brasília e regra da segunda-feira
// ---------------------------------------------------------------------------------------------

test("dataHojeBrasilia usa o fuso de São Paulo, não o do servidor", () => {
  assert.equal(dataHojeBrasilia(new Date("2026-12-22T01:30:00Z")), "2026-12-21"); // 22h30 de 21/12 em Brasília
  assert.equal(dataHojeBrasilia(new Date("2026-12-21T11:00:00Z")), "2026-12-21"); // 08h em Brasília
  assert.equal(dataHojeBrasilia(new Date("2026-12-21T02:59:00Z")), "2026-12-20");
  assert.equal(dataHojeBrasilia(new Date("2026-12-21T03:00:00Z")), "2026-12-21");
});

test("diaDaSemana (da string) e diaDaSemanaBrasilia (0 = domingo … 6 = sábado)", () => {
  assert.equal(diaDaSemana("2026-12-20"), 0);
  assert.equal(diaDaSemana("2026-12-21"), 1);
  assert.equal(diaDaSemana("2026-12-26"), 6);
  assert.equal(diaDaSemanaBrasilia(new Date("2026-12-22T01:30:00Z")), 1); // ainda segunda em Brasília
  assert.equal(diaDaSemanaBrasilia(new Date("2026-12-21T02:00:00Z")), 0); // domingo 23h em Brasília
});

test("periodoAbertura: segunda cobre sábado + domingo; demais dias, só ontem", () => {
  assert.deepEqual(periodoAbertura(SEGUNDA), { inicio: "2026-12-19", fim: "2026-12-20", fimDeSemana: true });
  assert.deepEqual(periodoAbertura(TERCA), { inicio: SEGUNDA, fim: SEGUNDA, fimDeSemana: false });
  assert.deepEqual(periodoAbertura("2026-12-25"), { inicio: "2026-12-24", fim: "2026-12-24", fimDeSemana: false });
});

test("buildAbertura de segunda soma o movimento do fim de semana (sáb + dom)", () => {
  const chamados = [
    ch("Loja A", "BA", "2026-12-18"), // sexta: fora
    ch("Loja A", "BA", "2026-12-19"), // sábado
    ch("Loja A", "BA", "2026-12-20"), // domingo
    ch("Loja B", "BA", "2026-12-10", "2026-12-19"), // fechado sábado
    ch("Loja B", "BA", "2026-12-10", "2026-12-20"), // fechado domingo
    ch("Loja B", "BA", "2026-12-10", "2026-12-18"), // fechado sexta: fora
    ch("Loja C", "BA", SEGUNDA), // aberto hoje: fora
  ];
  const r = buildAbertura(chamados, { hoje: SEGUNDA, uf: null });
  assert.deepEqual(r.periodo, { inicio: "2026-12-19", fim: "2026-12-20", fimDeSemana: true });
  assert.equal(r.abertosPeriodo, 2);
  assert.equal(r.fechadosPeriodo, 2);
  assert.equal(r.evolucao.at(-1).data, "2026-12-20", "a evolução continua terminando ontem");

  const texto = formatarAbertura(r, { nome: "Ana" });
  assert.match(texto, /🆕 Abertos no fim de semana \(sáb–dom\): 2/);
  assert.match(texto, /✅ Fechados no fim de semana \(sáb–dom\): 2/);
  assert.doesNotMatch(texto, /ontem/);
});

test("buildConsolidado de abertura na segunda também usa o fim de semana", () => {
  const chamados = [
    ch("A", "BA", "2026-12-19"), // abriu sábado
    ch("A", "BA", "2026-12-10", "2026-12-20"), // fechou domingo → A empata no fim de semana
    ch("B", "BA", "2026-12-20"), // abriu domingo, nada fechado → alerta
    ch("C", "MG", "2026-12-18"), // sexta: fora
  ];
  const r = buildConsolidado(chamados, { hoje: SEGUNDA, tipo: "abertura" });
  assert.deepEqual(r.periodo, { inicio: "2026-12-19", fim: "2026-12-20", fimDeSemana: true });
  assert.deepEqual(r.porUf, [
    { uf: "BA", abertos: 2, fechados: 1, saldo: -1, pendentes: 2, lojasAlerta: 1 },
    { uf: "MG", abertos: 0, fechados: 0, saldo: 0, pendentes: 1, lojasAlerta: 0 },
  ]);
  const texto = formatarConsolidado(r, {});
  assert.match(texto, /no fim de semana \(sáb–dom\)/);
  assert.doesNotMatch(texto, /ontem/);

  // O fechamento de segunda continua olhando só o próprio dia.
  const f = buildConsolidado(chamados, { hoje: SEGUNDA, tipo: "fechamento" });
  assert.deepEqual(f.periodo, { inicio: SEGUNDA, fim: SEGUNDA, fimDeSemana: false });
  assert.equal(f.total.abertos, 0);
});

// ---------------------------------------------------------------------------------------------
// Relatório semanal (sexta 14h)
// ---------------------------------------------------------------------------------------------

const SEXTA = "2026-12-25";

function chamadosDaSemana() {
  return [
    ch("Loja A", "BA", "2026-12-10"), // pendente a semana toda
    ch("Loja A", "BA", "2026-12-15", "2026-12-22"), // pendente no início; fechado terça
    ch("Loja A", "BA", "2026-12-21"), // aberto segunda, pendente
    ch("Loja A", "BA", "2026-12-23"), // aberto quarta, pendente
    ch("Loja B", "BA", "2026-12-21", "2026-12-21"), // aberto e fechado segunda
    ch("Loja B", "BA", "2026-12-01", "2026-12-24"), // pendente no início; fechado quinta
    ch("Loja C", "BA", "2026-12-19", "2026-12-20"), // aberto e fechado no fim de semana anterior: fora
    ch("Loja D", "BA", "2026-12-24", "2026-12-25"), // aberto quinta, fechado sexta
    ch("Loja X", "MG", "2026-12-22"), // outra UF
  ];
}

test("buildSemanal: semana de segunda até hoje, por dia, alerta acumulado e melhores lojas", () => {
  const r = buildSemanal(chamadosDaSemana(), { hoje: SEXTA, uf: "BA" });
  assert.equal(r.uf, "BA");
  assert.equal(r.inicio, "2026-12-21");
  assert.equal(r.fim, SEXTA);
  assert.equal(r.abertos, 4);
  assert.equal(r.fechados, 4);
  assert.equal(r.saldo, 0);
  assert.equal(r.pendentesInicio, 3);
  assert.equal(r.pendentesAgora, 3);
  assert.deepEqual(r.dias, [
    { data: "2026-12-21", abertos: 2, fechados: 1 },
    { data: "2026-12-22", abertos: 0, fechados: 1 },
    { data: "2026-12-23", abertos: 1, fechados: 0 },
    { data: "2026-12-24", abertos: 1, fechados: 1 },
    { data: "2026-12-25", abertos: 0, fechados: 1 },
  ]);
  assert.deepEqual(r.lojasAlerta, [{ loja: "Loja A", abertos: 2, fechados: 1, saldo: -1 }]);
  assert.deepEqual(r.melhoresLojas, [
    { loja: "Loja B", abertos: 1, fechados: 2, saldo: 1 },
    { loja: "Loja A", abertos: 2, fechados: 1, saldo: -1 },
    { loja: "Loja D", abertos: 1, fechados: 1, saldo: 0 },
  ]);

  const todas = buildSemanal(chamadosDaSemana(), { hoje: SEXTA, uf: null });
  assert.equal(todas.uf, null);
  assert.equal(todas.abertos, 5);
  assert.deepEqual(todas.lojasAlerta.map((l) => l.loja), ["Loja A", "Loja X"]);
});

test("buildSemanal: na segunda a semana tem um dia só; melhores lojas ignoram quem não fechou", () => {
  const r = buildSemanal([ch("Loja A", "BA", SEGUNDA), ch("Loja B", "BA", "2026-12-01", SEGUNDA)], { hoje: SEGUNDA, uf: null });
  assert.equal(r.inicio, SEGUNDA);
  assert.equal(r.fim, SEGUNDA);
  assert.deepEqual(r.dias, [{ data: SEGUNDA, abertos: 1, fechados: 1 }]);
  assert.deepEqual(r.melhoresLojas.map((l) => l.loja), ["Loja B"]);
});

test("buildConsolidadoSemanal: por UF com variação de pendentes e total", () => {
  const r = buildConsolidadoSemanal(chamadosDaSemana(), { hoje: SEXTA });
  assert.equal(r.inicio, "2026-12-21");
  assert.equal(r.fim, SEXTA);
  assert.deepEqual(r.porUf, [
    { uf: "BA", abertos: 4, fechados: 4, saldo: 0, pendentesAgora: 3, variacaoPendentes: 0, lojasAlerta: 1 },
    { uf: "MG", abertos: 1, fechados: 0, saldo: -1, pendentesAgora: 1, variacaoPendentes: 1, lojasAlerta: 1 },
  ]);
  assert.deepEqual(r.total, { abertos: 5, fechados: 4, saldo: -1, pendentesAgora: 4, variacaoPendentes: 1, lojasAlerta: 2 });
});

test("formatarSemanal: resumo, dia a dia, melhores lojas, alerta e escape de HTML", () => {
  const chamados = [...chamadosDaSemana(), ch("Loja <Z> & Cia", "BA", "2026-12-22")];
  const texto = formatarSemanal(buildSemanal(chamados, { hoje: SEXTA, uf: "BA" }), { nome: "Ana <Sup>", appUrl: "https://app.exemplo.com" });
  assert.match(texto, /<b>.*Resumo da semana.*21\/12 a 25\/12.*BA.*<\/b>/);
  assert.match(texto, /Ana &lt;Sup&gt;/);
  assert.match(texto, /🆕 Abertos na semana: <b>5<\/b>/);
  assert.match(texto, /✅ Fechados na semana: <b>4<\/b>/);
  assert.match(texto, /📋 Pendentes: 3 no início → <b>4<\/b> agora \(\+1\)/);
  assert.match(texto, /seg 21\/12: 🆕 2 · ✅ 1/);
  assert.match(texto, /sex 25\/12: 🆕 0 · ✅ 1/);
  assert.match(texto, /• Loja B — fechou 2/);
  assert.match(texto, /• Loja &lt;Z&gt; &amp; Cia — abriu 1, fechou 0/);
  assert.match(texto, /href="https:\/\/app\.exemplo\.com"/);
  assert.doesNotMatch(texto, /<Z>/);
  assert.ok(texto.length <= LIMITE_MENSAGEM);
});

test("formatarSemanal sem alerta mostra a frase de tudo certo", () => {
  const texto = formatarSemanal(buildSemanal([ch("Loja A", "BA", SEGUNDA, SEGUNDA)], { hoje: SEXTA, uf: "BA" }), {});
  assert.match(texto, /✅ Nenhuma loja fechou menos do que abriu na semana\./);
});

test("formatarSemanal corta a lista de alerta para caber em 4096 caracteres", () => {
  const chamados = [];
  for (let i = 0; i < 400; i += 1) {
    chamados.push(ch(`Loja com nome bem comprido para estourar o limite número ${String(i).padStart(3, "0")}`, "BA", "2026-12-22"));
  }
  const texto = formatarSemanal(buildSemanal(chamados, { hoje: SEXTA, uf: "BA" }), { nome: "Ana" });
  assert.ok(texto.length <= LIMITE_MENSAGEM, `tamanho ${texto.length}`);
  const m = /… e mais (\d+) lojas/.exec(texto);
  assert.ok(m);
  const listadasAlerta = (texto.match(/^• .* — abriu /gm) ?? []).length;
  assert.equal(listadasAlerta + Number(m[1]), 400);
});

test("formatarConsolidadoSemanal lista as UFs com variação e o total", () => {
  const texto = formatarConsolidadoSemanal(buildConsolidadoSemanal(chamadosDaSemana(), { hoje: SEXTA }), { nome: "Gerente & Cia" });
  assert.match(texto, /<b>.*Resumo da semana.*consolidado.*21\/12 a 25\/12.*<\/b>/);
  assert.match(texto, /Gerente &amp; Cia/);
  assert.match(texto, /<b>Total<\/b>/);
  assert.match(texto, /• <b>BA<\/b> — 📋 3 pendentes \(0 na semana\)/);
  assert.match(texto, /• <b>MG<\/b> — 📋 1 pendente \(\+1 na semana\)/);
  assert.match(texto, /⚠️ 2 lojas fecharam menos do que abriram na semana/);
  assert.ok(texto.length <= LIMITE_MENSAGEM);
});

test("buildConsolidadoSemanal ignora SP e Sem UF (linhas e total)", () => {
  const chamados = [...chamadosDaSemana(), ch("Loja SP", "SP", "2026-12-22"), ch("Loja SP", "SP", "2026-12-23"), ch("Sem", null, "2026-12-22")];
  const r = buildConsolidadoSemanal(chamados, { hoje: SEXTA });
  assert.deepEqual(r.porUf.map((l) => l.uf), ["BA", "MG"]);
  assert.deepEqual(r.total, { abertos: 5, fechados: 4, saldo: -1, pendentesAgora: 4, variacaoPendentes: 1, lojasAlerta: 2 });
});

test("buildSemanal: limiteMelhores amplia a lista de lojas que mais fecharam (padrão 3)", () => {
  const chamados = [];
  for (let i = 0; i < 12; i += 1) chamados.push(ch(`Loja ${String(i).padStart(2, "0")}`, "BA", "2026-12-10", "2026-12-22"));
  assert.equal(buildSemanal(chamados, { hoje: SEXTA, uf: "BA" }).melhoresLojas.length, 3);
  assert.equal(buildSemanal(chamados, { hoje: SEXTA, uf: "BA", limiteMelhores: 10 }).melhoresLojas.length, 10);
});

test("formatarLegendaSemanal: curta, com números e painel; consolidado traz MG + BA", () => {
  const sup = formatarLegendaSemanal(buildSemanal(chamadosDaSemana(), { hoje: SEXTA, uf: "BA" }), {
    nome: "Ana <Sup>",
    appUrl: "https://app.exemplo.com",
  });
  assert.match(sup, /<b>.*Resumo da semana.*21\/12 a 25\/12.*BA.*<\/b>/);
  assert.match(sup, /Ana &lt;Sup&gt;/);
  assert.match(sup, /Abertos: <b>4<\/b> · ✅ Fechados: <b>4<\/b> · 📋 Pendentes agora: <b>3<\/b>/);
  assert.match(sup, /PDF anexo/);
  assert.match(sup, /href="https:\/\/app\.exemplo\.com"/);
  assert.ok(sup.length <= LIMITE_LEGENDA);

  const ger = formatarLegendaSemanal(buildConsolidadoSemanal(chamadosDaSemana(), { hoje: SEXTA }), {});
  assert.match(ger, /MG \+ BA/);
  assert.match(ger, /Pendentes agora: <b>4<\/b>/);

  const enorme = formatarLegendaSemanal(buildSemanal([], { hoje: SEXTA, uf: "BA" }), { nome: "x".repeat(2000) });
  assert.ok(enorme.length <= LIMITE_LEGENDA);
  assert.match(enorme, /PDF anexo/);
});

// ---------------------------------------------------------------------------------------------
// Evolução (PDFs)
// ---------------------------------------------------------------------------------------------

test("buildEvolucaoDiaria (fechamento): seg até hoje, lado a lado com os mesmos dias da semana anterior", () => {
  const quarta = "2026-12-23";
  const lista = [
    // Semana anterior (14–20/12).
    ch("Loja A", "BA", "2026-12-10", "2026-12-14"), // fechado seg anterior
    ch("Loja A", "BA", "2026-12-15", "2026-12-15"), // aberto e fechado ter anterior
    ch("Loja A", "BA", "2026-12-15", "2026-12-22"), // aberto ter anterior, fechado ter atual
    // Semana atual.
    ch("Loja B", "BA", "2026-12-21", "2026-12-21"),
    ch("Loja B", "BA", "2026-12-21"),
    ch("Loja B", "BA", quarta),
    ch("Loja MG", "MG", quarta), // outra UF: fora
  ];
  const ev = buildEvolucaoDiaria(lista, { hoje: quarta, tipo: "fechamento", uf: "BA" });

  assert.equal(ev.inicio, "2026-12-21");
  assert.equal(ev.fim, quarta);
  assert.equal(ev.inicioAnterior, "2026-12-14");
  assert.equal(ev.fimAnterior, "2026-12-16");
  assert.deepEqual(ev.dias.map((d) => d.data), ["2026-12-21", "2026-12-22", quarta]);

  const [seg, ter, qua] = ev.dias;
  assert.deepEqual([seg.abertos, seg.fechados, seg.saldo, seg.taxa], [2, 1, -1, 50]);
  assert.equal(seg.pendentes, 2); // 15/12 (ainda aberto) + o de 21/12
  assert.deepEqual([seg.anterior.data, seg.anterior.fechados], ["2026-12-14", 1]);
  assert.equal(seg.diferencaFechados, 0);
  assert.deepEqual([ter.abertos, ter.fechados, ter.taxa], [0, 1, null]);
  assert.deepEqual([ter.anterior.abertos, ter.anterior.fechados], [2, 1]);
  // Hoje: pendentes = pendentes agora.
  assert.equal(qua.pendentes, 2);
  assert.equal(qua.abertos, 1);

  assert.deepEqual(ev.total, { abertos: 3, fechados: 2, saldo: -1, pendentes: 2, taxa: 67 });
  assert.equal(ev.totalAnterior.fechados, 2);
  assert.equal(ev.totalAnterior.abertos, 2);
  assert.equal(ev.diferencaFechados, 0);
});

test("buildEvolucaoDiaria (abertura): vai até ontem; na segunda, a semana anterior inteira (seg–dom)", () => {
  const lista = [ch("Loja", "MG", "2026-12-19", "2026-12-20"), ch("Loja", "MG", "2026-12-12", "2026-12-13")];
  // Segunda 21/12: período = sáb + dom; semana = 14 a 20/12, comparada com 7 a 13/12.
  const seg = buildEvolucaoDiaria(lista, { hoje: SEGUNDA, tipo: "abertura", uf: "MG" });
  assert.equal(seg.inicio, "2026-12-14");
  assert.equal(seg.fim, "2026-12-20");
  assert.equal(seg.dias.length, 7);
  assert.equal(seg.dias[6].data, "2026-12-20"); // domingo incluído
  assert.equal(seg.dias[6].fechados, 1);
  assert.equal(seg.dias[6].anterior.data, "2026-12-13");
  assert.equal(seg.dias[6].anterior.fechados, 1);
  assert.equal(seg.dias[5].abertos, 1); // sábado
  assert.equal(seg.dias[5].pendentes, 1); // aberto no sábado, fechado no domingo

  // Terça 22/12: só a segunda (dia completo).
  const ter = buildEvolucaoDiaria(lista, { hoje: TERCA, tipo: "abertura", uf: "MG" });
  assert.deepEqual(ter.dias.map((d) => d.data), ["2026-12-21"]);
  assert.equal(ter.fimAnterior, "2026-12-14");
});

test("buildEvolucaoDiaria no domingo (fechamento) inclui sábado e domingo", () => {
  const ev = buildEvolucaoDiaria([], { hoje: "2026-12-27", tipo: "fechamento" });
  assert.equal(ev.dias.length, 7);
  assert.deepEqual(ev.total, { abertos: 0, fechados: 0, saldo: 0, pendentes: 0, taxa: null });
});

test("buildEvolucaoSemanas: atual + 5 anteriores, pendentes no fim de cada semana e lojas em alerta", () => {
  const sexta = "2026-12-25";
  const lista = [
    ch("Loja A", "BA", "2026-11-17"), // aberto na semana 16/11, nunca fechado
    ch("Loja A", "BA", "2026-11-24", "2026-12-02"), // aberto 23/11, fechado na semana 30/11
    ch("Loja B", "BA", "2026-12-22", "2026-12-22"),
    ch("Loja B", "BA", "2026-12-23"),
    ch("Loja MG", "MG", "2026-12-22"),
  ];
  const ev = buildEvolucaoSemanas(lista, { hoje: sexta, uf: "BA" });
  assert.equal(SEMANAS_EVOLUCAO, 6);
  assert.equal(ev.semanas.length, 6);
  assert.deepEqual(
    ev.semanas.map((s) => [s.inicio, s.fim, s.atual]),
    [
      ["2026-11-16", "2026-11-22", false],
      ["2026-11-23", "2026-11-29", false],
      ["2026-11-30", "2026-12-06", false],
      ["2026-12-07", "2026-12-13", false],
      ["2026-12-14", "2026-12-20", false],
      ["2026-12-21", sexta, true],
    ]
  );
  assert.deepEqual(ev.semanas.map((s) => s.pendentesFim), [1, 2, 1, 1, 1, 2]);
  assert.deepEqual(ev.semanas.map((s) => s.abertos), [1, 1, 0, 0, 0, 2]);
  assert.deepEqual(ev.semanas.map((s) => s.fechados), [0, 0, 1, 0, 0, 1]);
  assert.deepEqual(ev.semanas.map((s) => s.lojasAlerta), [1, 1, 0, 0, 0, 1]);
  assert.equal(ev.semanas[5].taxa, 50);
  assert.equal(ev.semanas[0].taxa, 0);
  assert.equal(ev.semanas[2].taxa, null);

  // Configurável.
  assert.equal(buildEvolucaoSemanas(lista, { hoje: sexta, semanas: 8 }).semanas.length, 8);
});

test("chamadosDasUfsRelatorio: só MG e BA (sem SP nem sem UF) no consolidado das evoluções", () => {
  const lista = [ch("a", "MG", "2026-12-22"), ch("b", "BA", "2026-12-22"), ch("c", "SP", "2026-12-22"), ch("d", null, "2026-12-22")];
  assert.deepEqual(chamadosDasUfsRelatorio(lista).map((c) => c.cliente), ["a", "b"]);
  const ev = buildEvolucaoSemanas(chamadosDasUfsRelatorio(lista), { hoje: TERCA });
  assert.equal(ev.semanas[5].abertos, 2);
  const dia = buildEvolucaoDiaria(chamadosDasUfsRelatorio(lista), { hoje: TERCA });
  assert.equal(dia.total.abertos, 2);
});

test("taxaFechamento: inteiro em %, null sem abertura", () => {
  assert.equal(taxaFechamento(3, 2), 67);
  assert.equal(taxaFechamento(0, 5), null);
  assert.equal(taxaFechamento(4, 8), 200);
});

test("formatarLegendaDiaria: abertura/fechamento, supervisor e gerente (MG + BA), ≤ 1024", () => {
  const lista = [ch("Loja BA", "BA", TERCA), ch("Loja BA", "BA", SEGUNDA, TERCA), ch("Loja MG", "MG", "2026-12-20")];
  const fech = formatarLegendaDiaria(buildFechamento(lista, { hoje: TERCA, uf: "BA" }), { nome: "Ana", appUrl: "https://x.com" });
  assert.match(fech, /<b>✅ Fechamento do dia — 22\/12 · BA<\/b>/);
  assert.match(fech, /Olá, Ana!/);
  assert.match(fech, /Abertos hoje: <b>1<\/b> · ✅ Fechados hoje: <b>1<\/b> · saldo <b>0<\/b>/);
  assert.match(fech, /Nenhuma loja fechou menos do que abriu/);
  assert.match(fech, /PDF anexo/);
  assert.match(fech, /href="https:\/\/x\.com"/);

  const abSeg = formatarLegendaDiaria(buildAbertura(lista, { hoje: SEGUNDA, uf: "MG" }), {});
  assert.match(abSeg, /Abertura do dia — 21\/12 · MG/);
  assert.match(abSeg, /Abertos no fim de semana \(sáb–dom\): <b>1<\/b>/);

  const ger = formatarLegendaDiaria(buildConsolidado(lista, { hoje: TERCA, tipo: "abertura" }), {});
  assert.match(ger, /Abertura do dia — 22\/12 · MG \+ BA/);
  assert.match(ger, /Pendentes agora: <b>2<\/b>/);

  const enorme = formatarLegendaDiaria(buildFechamento([], { hoje: TERCA, uf: "BA" }), { nome: "x".repeat(3000) });
  assert.ok(enorme.length <= LIMITE_LEGENDA);
  assert.match(enorme, /PDF anexo/);
});
