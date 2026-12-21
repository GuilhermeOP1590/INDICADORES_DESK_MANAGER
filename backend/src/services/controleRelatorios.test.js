import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NIVEIS_CRITICOS,
  agoraComoDesk,
  buildControle,
  buildCriticosDiaADia,
  buildCriticosEmAberto,
  buildPainel,
  buildEspelhoTipos,
  buildRankingAbertura,
  buildResumo,
  chamadosDoTipo,
  contarCriticos,
  formatarDuracao,
  formatarHoras,
  janelaCriticos,
  periodoDoRelatorio,
  resumoControle,
  variacaoPercentual,
} from "./controleRelatorios.js";
import { buildBacklog, buildIndicadores } from "./indicadores.js";
import { filtrarPorData } from "./filtros.js";
import { formatarLegendaDiaria, formatarLegendaSemanal, buildFechamento, buildSemanal } from "./relatoriosDiarios.js";

const QUARTA = "2026-12-23";
const SEGUNDA = "2026-12-21";
// 18:00 em Brasília.
const AGORA = new Date("2026-12-23T21:00:00Z");

const NOMES_NIVEL = { 1: "Muito Alta", 2: "Alta", 3: "Moderada", 4: "Baixa", 5: "Planejada" };

let seq = 0;
// Chamado enriquecido mínimo. `fim` = "AAAA-MM-DD HH:MM" quando finalizado.
function ch({ loja = "Loja A", uf = "MG", criado = QUARTA, hora = "09:00:00", fim = null, nivel = 4, tipo = "Corretiva", status = null, assunto = null } = {}) {
  seq += 1;
  const [dataFim, horaFim] = fim ? fim.split(" ") : ["0000-00-00", "00:00"];
  return {
    Chave: String(seq),
    CodChamado: `1226-${String(seq).padStart(6, "0")}`,
    Assunto: assunto ?? `Assunto ${seq}`,
    cliente: loja,
    uf,
    DataCriacao: criado,
    HoraCriacao: hora,
    DataFinalizacao: dataFim,
    HoraFinalizacao: fim ? `${horaFim}:00` : "00:00:00",
    NomeStatus: status ?? (fim ? "Resolvido" : "Em Andamento"),
    NomePrioridade: nivel ? `${nivel} - ${NOMES_NIVEL[nivel]}` : null,
    slaNivel: nivel ?? null,
    slaNivelLabel: nivel ? NOMES_NIVEL[nivel] : null,
    tipo,
  };
}

function cenario() {
  return [
    // Hoje (quarta) em MG
    ch({ loja: "Loja A", nivel: 1, hora: "09:00:00" }), // crítico em aberto há 9 h
    ch({ loja: "Loja A", nivel: 2, hora: "08:00:00", fim: "2026-12-23 10:30" }), // crítico fechado em 2,5 h
    ch({ loja: "Loja A", nivel: 4, tipo: "Rotina", status: "Aguardando Aprovação" }), // não conta em aberto no SLA
    ch({ loja: "Loja B", nivel: 1, hora: "07:00:00", tipo: "Preventiva" }),
    ch({ loja: "Loja B", nivel: 5, tipo: "Outros/Não classificado", fim: "2026-12-23 12:00" }),
    ch({ loja: "Loja C", nivel: 3, tipo: "Segurança" }),
    // Hoje em BA
    ch({ loja: "Loja BA", uf: "BA", nivel: 1 }),
    // Ontem e segunda (semana atual)
    ch({ loja: "Loja C", criado: "2026-12-22", nivel: 2, hora: "10:00:00" }),
    ch({ loja: "Loja C", criado: SEGUNDA, nivel: 1, hora: "14:00:00", fim: "2026-12-22 08:00" }),
    // Mesma quarta da semana anterior (comparação) e backlog antigo
    ch({ loja: "Loja A", criado: "2026-12-16", nivel: 1, fim: "2026-12-16 18:00" }),
    ch({ loja: "Loja A", criado: "2026-12-16", nivel: 4, fim: "2026-12-17 18:00" }),
    ch({ loja: "Loja D", criado: "2026-11-02", nivel: 2, hora: "08:00:00" }), // crítico em aberto mais antigo
    ch({ loja: "Loja D", criado: "2026-12-01", nivel: 4 }), // backlog não crítico
    ch({ loja: "Loja E", criado: "2026-12-10", nivel: null, tipo: null }),
  ];
}

test("periodoDoRelatorio e janelaCriticos: abertura (dia útil e segunda), fechamento e semanal", () => {
  assert.deepEqual(periodoDoRelatorio("abertura", QUARTA), { inicio: "2026-12-22", fim: "2026-12-22", fimDeSemana: false });
  assert.deepEqual(periodoDoRelatorio("abertura", SEGUNDA), { inicio: "2026-12-19", fim: "2026-12-20", fimDeSemana: true });
  assert.deepEqual(periodoDoRelatorio("fechamento", QUARTA), { inicio: QUARTA, fim: QUARTA, fimDeSemana: false });
  assert.deepEqual(periodoDoRelatorio("semanal", "2026-12-25"), { inicio: SEGUNDA, fim: "2026-12-25", fimDeSemana: false });
  assert.deepEqual(janelaCriticos("abertura", SEGUNDA), { inicio: "2026-12-19", fim: "2026-12-20", fimDeSemana: true });
  assert.deepEqual(janelaCriticos("fechamento", QUARTA), { inicio: SEGUNDA, fim: QUARTA, fimDeSemana: false });
});

test("NIVEIS_CRITICOS = níveis 1 e 2 (os de SLA mais baixo / mais críticos)", () => {
  assert.deepEqual(NIVEIS_CRITICOS, [1, 2]);
});

test("buildPainel: cartões, tipos, níveis e críticos do período (com comparação 7 dias antes)", () => {
  const p = buildPainel(cenario(), { inicio: QUARTA, fim: QUARTA, uf: "MG" });
  assert.equal(p.total, 6);
  assert.equal(p.emAberto, 4);
  assert.equal(p.finalizados, 2);
  // (2,5 h + 3 h) / 2
  assert.equal(p.tempoMedioHoras, 2.75);
  // Criados antes de hoje e ainda em aberto em MG: Loja C 22/12, Loja D ×2, Loja E.
  assert.equal(p.backlog, 4);
  assert.deepEqual(
    p.porTipo.map((t) => [t.tipo, t.total]),
    [["Preventiva", 1], ["Corretiva", 2], ["Rotina", 1], ["Segurança", 1], ["Outros/Não classificado", 1]]
  );
  const n = Object.fromEntries(p.porNivel.map((x) => [x.nivel, x]));
  assert.deepEqual([n[1].total, n[1].emAberto, n[1].label, n[1].critico], [2, 2, "Muito Alta", true]);
  assert.deepEqual([n[2].total, n[2].emAberto], [1, 0]);
  // "Aguardando Aprovação" não conta como em aberto no nível (mesma regra do Dashboard).
  assert.deepEqual([n[4].total, n[4].emAberto], [1, 0]);
  assert.deepEqual([n[5].total, n[5].emAberto, n[5].critico], [1, 0, false]);
  assert.deepEqual(p.criticos, { total: 3, emAberto: 2, percentual: 50 });
  assert.deepEqual(p.anterior, { inicio: "2026-12-16", fim: "2026-12-16", total: 2, criticos: 1 });
});

test("buildPainel bate com o Dashboard (buildIndicadores + buildBacklog) no mesmo período", () => {
  const lista = cenario();
  const periodo = { dataInicio: SEGUNDA, dataFim: QUARTA };
  const dash = buildIndicadores(filtrarPorData(lista, periodo));
  const p = buildPainel(lista, { inicio: SEGUNDA, fim: QUARTA });
  assert.equal(p.total, dash.volume.total);
  assert.equal(p.emAberto, dash.volume.abertos);
  assert.equal(p.finalizados, dash.volume.fechados);
  assert.equal(p.tempoMedioHoras, dash.sla.tempoMedioResolucaoHoras);
  assert.equal(p.backlog, buildBacklog(lista, periodo).total);
  for (const t of dash.porTipo) assert.equal(p.porTipo.find((x) => x.tipo === t.label).total, t.total);
  for (const nivel of dash.porNivel) assert.equal(p.porNivel.find((x) => x.nivel === nivel.nivel).emAberto, nivel.abertos);
});

test("buildPainel: sem chamados, tudo zerado e tempo médio null", () => {
  const p = buildPainel([], { inicio: QUARTA, fim: QUARTA });
  assert.equal(p.total, 0);
  assert.equal(p.tempoMedioHoras, null);
  assert.equal(p.criticos.percentual, null);
  assert.equal(p.porNivel.length, 5);
  assert.equal(p.porTipo.length, 5);
});

test("buildPainel: nível vem de NomePrioridade quando o chamado não traz slaNivel", () => {
  const cru = { ...ch({ nivel: 1 }) };
  delete cru.slaNivel;
  delete cru.slaNivelLabel;
  const p = buildPainel([cru], { inicio: QUARTA, fim: QUARTA });
  assert.equal(p.criticos.total, 1);
  assert.equal(p.porNivel[0].emAberto, 1);
});

test("buildRankingAbertura: ordem, líder, percentual, críticos, em aberto, empate e limite", () => {
  const r = buildRankingAbertura(cenario(), { inicio: QUARTA, fim: QUARTA });
  assert.equal(r.total, 7);
  assert.equal(r.totalLojas, 4);
  assert.deepEqual(
    r.lojas.map((l) => [l.loja, l.abertos]),
    [["Loja A", 3], ["Loja B", 2], ["Loja BA", 1], ["Loja C", 1]]
  );
  assert.equal(r.lider.loja, "Loja A");
  assert.equal(r.lider.percentual, 42.9);
  assert.equal(r.lider.criticos, 2);
  assert.equal(r.lider.emAberto, 2);
  assert.equal(r.empatadas, 1);

  const so1 = buildRankingAbertura(cenario(), { inicio: QUARTA, fim: QUARTA, uf: "MG", limite: 1 });
  assert.equal(so1.lojas.length, 1);
  assert.equal(so1.totalLojas, 3);

  const empate = buildRankingAbertura([ch({ loja: "Zeta" }), ch({ loja: "Alfa" })], { inicio: QUARTA, fim: QUARTA });
  assert.equal(empate.lider.loja, "Alfa");
  assert.equal(empate.empatadas, 2);

  const vazio = buildRankingAbertura([], { inicio: QUARTA, fim: QUARTA });
  assert.equal(vazio.lider, null);
  assert.equal(vazio.empatadas, 0);
});

test("buildCriticosDiaADia: só níveis 1 e 2, todos os dias da janela, ordem e idade/tempo até fechar", () => {
  const r = buildCriticosDiaADia(cenario(), { inicio: SEGUNDA, fim: QUARTA, uf: "MG", agora: AGORA });
  assert.deepEqual(
    r.dias.map((d) => [d.data, d.total, d.emAberto]),
    [[SEGUNDA, 1, 0], ["2026-12-22", 1, 1], [QUARTA, 3, 2]]
  );
  assert.equal(r.total, 5);
  assert.equal(r.emAberto, 3);
  assert.equal(r.finalizados, 2);
  const quarta = r.dias[2].chamados;
  // Nível 1 antes do 2; dentro do nível, pela hora.
  assert.deepEqual(quarta.map((c) => [c.nivel, c.hora, c.loja]), [[1, "07:00:00", "Loja B"], [1, "09:00:00", "Loja A"], [2, "08:00:00", "Loja A"]]);
  assert.equal(quarta[1].horas, 9); // aberto 09:00, agora 18:00 (Brasília)
  assert.equal(quarta[2].horas, 2.5); // fechou 10:30
  assert.equal(quarta[2].finalizado, true);
  assert.match(quarta[0].codigo, /^1226-/);
  assert.equal(quarta[0].nivelLabel, "Muito Alta");

  const vazio = buildCriticosDiaADia([], { inicio: SEGUNDA, fim: QUARTA, agora: AGORA });
  assert.equal(vazio.dias.length, 3);
  assert.equal(vazio.total, 0);

  const so1 = buildCriticosDiaADia(cenario(), { inicio: SEGUNDA, fim: QUARTA, uf: "MG", agora: AGORA, niveis: [1] });
  assert.equal(so1.total, 3);
});

test("buildCriticosEmAberto: de qualquer data, do mais antigo, com limite e total", () => {
  const r = buildCriticosEmAberto(cenario(), { agora: AGORA, limite: 2 });
  assert.equal(r.total, 5);
  assert.equal(r.itens.length, 2);
  assert.equal(r.itens[0].loja, "Loja D");
  assert.equal(r.itens[0].data, "2026-11-02");
  assert.equal(r.itens[1].data, "2026-12-22");
  assert.ok(r.itens.every((i) => !i.finalizado));
});

test("buildControle e resumoControle: período do relatório e legenda", () => {
  const c = buildControle(cenario(), { tipo: "fechamento", hoje: QUARTA, uf: "MG", agora: AGORA });
  assert.equal(c.painel.total, 6);
  assert.equal(c.ranking.lider.loja, "Loja A");
  assert.equal(c.criticos.inicio, SEGUNDA);
  assert.equal(c.criticosEmAberto.total, 4);

  const ab = buildControle(cenario(), { tipo: "abertura", hoje: QUARTA, uf: "MG", agora: AGORA });
  assert.equal(ab.painel.inicio, "2026-12-22");
  assert.equal(ab.criticos.total, 1);

  const resumo = resumoControle(cenario(), { tipo: "fechamento", hoje: QUARTA });
  assert.equal(resumo.lider.loja, "Loja A");
  assert.equal(resumo.totalAbertos, 7);
  assert.deepEqual(resumo.criticos, { total: 4, emAberto: 3 });
  assert.deepEqual(resumo.niveis, [1, 2]);
});

test("contarCriticos e variacaoPercentual", () => {
  assert.equal(contarCriticos(cenario(), { inicio: SEGUNDA, fim: QUARTA }), 6);
  assert.equal(contarCriticos(cenario(), { inicio: SEGUNDA, fim: QUARTA, uf: "BA" }), 1);
  assert.equal(variacaoPercentual(12, 10), 20);
  assert.equal(variacaoPercentual(5, 0), null);
});

test("formatarHoras (igual ao Dashboard, vírgula decimal) e formatarDuracao", () => {
  assert.equal(formatarHoras(null), "-");
  assert.equal(formatarHoras(0.5), "30 min");
  assert.equal(formatarHoras(2.75), "2,8 h");
  assert.equal(formatarHoras(36), "1,5 dias");
  assert.equal(formatarDuracao(null), "-");
  assert.equal(formatarDuracao(0.25), "15 min");
  assert.equal(formatarDuracao(9.9), "9 h");
  assert.equal(formatarDuracao(48), "2 d");
  assert.equal(formatarDuracao(52.5), "2 d 4 h");
});

test("agoraComoDesk: converte para o relógio de Brasília (servidor em UTC)", () => {
  const d = agoraComoDesk(AGORA);
  assert.equal(d.getHours(), 18);
  assert.equal(d.getDate(), 23);
  // 01:30 UTC do dia 24 ainda é dia 23 em Brasília.
  assert.equal(agoraComoDesk(new Date("2026-12-24T01:30:00Z")).getDate(), 23);
});

test("legendas: com controle trazem o resumo em bullets (loja líder e críticos); sem controle, ficam como antes", () => {
  const lista = cenario();
  const fech = buildFechamento(lista, { hoje: QUARTA, uf: "MG" });
  const controle = resumoControle(lista, { tipo: "fechamento", hoje: QUARTA, uf: "MG" });
  const comControle = formatarLegendaDiaria(fech, { controle });
  assert.match(comControle, /📊 Hoje: \d+ fechados x \d+ abertos/);
  assert.match(comControle, /📋 Pendentes agora: \d+/);
  assert.match(comControle, /🗂️ Abertos\/fechados por tipo: Preventiva \d+\/\d+ · Corretiva \d+\/\d+ · Rotina \d+\/\d+/);
  assert.match(comControle, /🏪 Loja que mais abriu: Loja A, 3 chamados \(50%\)/);
  assert.match(comControle, /🚨 Críticos \(N1\/N2\) abertos: 3 /);
  assert.match(comControle, /No PDF: espelho por tipo/);
  assert.ok(comControle.length <= 1024);
  assert.doesNotMatch(formatarLegendaDiaria(fech, {}), /Loja que mais abriu|Críticos/);

  // Controle sem resumo (formato antigo) continua aceito.
  const semControle = { lider: null, empatadas: 0, criticos: { total: 0, emAberto: 0 } };
  assert.match(formatarLegendaDiaria(fech, { controle: semControle }), /Nenhum chamado crítico \(SLA 1 e 2\) aberto hoje/);

  const sem = buildSemanal(lista, { hoje: QUARTA, uf: "MG" });
  const legSem = formatarLegendaSemanal(sem, { controle: resumoControle(lista, { tipo: "semanal", hoje: QUARTA, uf: "MG" }) });
  assert.match(legSem, /📊 Na semana: /);
  assert.match(legSem, /🏪 Loja que mais abriu: Loja A/);
  assert.match(legSem, /🚨 Críticos \(N1\/N2\) abertos: 5 /);

  const enorme = formatarLegendaDiaria(fech, {
    controle: { ...controle, resumo: controle.resumo.map((i) => (i.chave === "loja" ? { ...i, texto: "L".repeat(3000) } : i)) },
    nome: "x",
  });
  assert.ok(enorme.length <= 1024);
  assert.match(enorme, /📊 Hoje/);
});

test("chamadosDoTipo: Outros/Não classificado também pega chamados sem tipo", () => {
  const lista = cenario();
  assert.equal(chamadosDoTipo(lista, "Preventiva").length, 1);
  assert.equal(chamadosDoTipo(lista, "Rotina").length, 1);
  const outros = chamadosDoTipo(lista, "Outros/Não classificado");
  assert.deepEqual(outros.map((c) => c.cliente).sort(), ["Loja B", "Loja E"]);
});

test("buildEspelhoTipos: cada tipo separado (abertos, fechados, em aberto, críticos, tempo médio, -7 dias) e total", () => {
  const e = buildEspelhoTipos(cenario(), { inicio: QUARTA, fim: QUARTA, uf: "MG" });
  const porTipo = Object.fromEntries(e.tipos.map((t) => [t.tipo, t]));
  assert.deepEqual(e.tipos.map((t) => t.tipo), ["Preventiva", "Corretiva", "Rotina", "Segurança", "Outros/Não classificado"]);
  const c = porTipo.Corretiva;
  assert.deepEqual(
    [c.abertos, c.fechados, c.saldo, c.emAberto, c.criticosAbertos, c.criticosEmAberto, c.tempoMedioHoras],
    [2, 1, -1, 4, 2, 3, 2.5]
  );
  assert.deepEqual(c.anterior, { abertos: 2, fechados: 1 });
  assert.deepEqual([porTipo.Preventiva.abertos, porTipo.Preventiva.criticosEmAberto], [1, 1]);
  assert.deepEqual([porTipo.Rotina.abertos, porTipo.Rotina.fechados, porTipo.Rotina.emAberto], [1, 0, 1]);
  assert.deepEqual([porTipo["Outros/Não classificado"].abertos, porTipo["Outros/Não classificado"].emAberto], [1, 1]);
  assert.ok(e.tipos.every((t) => t.comMovimento));
  // O total soma os tipos.
  for (const campo of ["abertos", "fechados", "emAberto", "criticosAbertos", "criticosEmAberto"]) {
    assert.equal(e.total[campo], e.tipos.reduce((s, t) => s + t[campo], 0), campo);
  }
  assert.deepEqual([e.total.abertos, e.total.fechados, e.total.emAberto], [6, 2, 8]);

  const vazio = buildEspelhoTipos([], { inicio: QUARTA, fim: QUARTA });
  assert.ok(vazio.tipos.every((t) => !t.comMovimento && t.tempoMedioHoras === null));
});

test("ranking e críticos dia a dia trazem a quebra por tipo", () => {
  const r = buildRankingAbertura(cenario(), { inicio: QUARTA, fim: QUARTA, uf: "MG" });
  assert.equal(r.lider.loja, "Loja A");
  assert.deepEqual(r.lider.porTipo, { Preventiva: 0, Corretiva: 2, Rotina: 1, Segurança: 0, "Outros/Não classificado": 0 });
  const d = buildCriticosDiaADia(cenario(), { inicio: QUARTA, fim: QUARTA, uf: "MG", agora: AGORA });
  assert.equal(d.dias[0].porTipo.Corretiva, 2);
  assert.equal(d.dias[0].porTipo.Preventiva, 1);
  // Dentro do dia, agrupado por tipo (Preventiva antes de Corretiva).
  assert.deepEqual(d.dias[0].chamados.map((c) => c.tipo), ["Preventiva", "Corretiva", "Corretiva"]);
});

test("buildResumo: bullets objetivos do período (movimento, pendentes, tipo principal, tipos, loja, críticos)", () => {
  const itens = buildResumo(cenario(), { tipo: "fechamento", hoje: QUARTA, uf: "MG" });
  assert.deepEqual(itens.map((i) => i.chave), ["movimento", "pendentes", "tipoPrincipal", "tipos", "loja", "criticos"]);
  const texto = Object.fromEntries(itens.map((i) => [i.chave, i.texto]));
  assert.match(texto.movimento, /^Hoje: 2 fechados x 6 abertos \(33%\) — mesmo dia da semana passada: 1 fechados x 2 abertos\.$/);
  assert.match(texto.pendentes, /^Pendentes agora: 8 \(\+\d+ vs fim de ontem\); 4 críticos \(N1\/N2\) em aberto\.$/);
  assert.match(texto.tipoPrincipal, /^Corretiva concentra 2 de 6 abertos \(33%\); 3 críticos do tipo em aberto\.$/);
  assert.match(texto.tipos, /Preventiva 1\/0 · Corretiva 2\/1 · Rotina 1\/0 · Segurança 1\/0 · Outros 1\/1/);
  assert.match(texto.loja, /^Loja que mais abriu: Loja A, 3 chamados \(50%\)\.$/);
  assert.match(texto.criticos, /^Críticos \(N1\/N2\) abertos: 3 \(50% do total\) — mesmo dia da semana passada: 1\.$/);
  assert.equal(itens.find((i) => i.chave === "movimento").tom, "ruim");

  const semanal = buildResumo(cenario(), { tipo: "semanal", hoje: QUARTA, uf: "MG" });
  assert.match(semanal[0].texto, /^Na semana: /);
  assert.match(semanal[1].texto, /vs início da semana/);

  const vazio = buildResumo([], { tipo: "abertura", hoje: QUARTA });
  assert.match(vazio[0].texto, /^Ontem \(22\/12\): 0 fechados x 0 abertos — /);
  assert.equal(vazio.find((i) => i.chave === "tipoPrincipal").texto, "Nenhum chamado aberto no período.");
  assert.ok(!vazio.some((i) => i.chave === "loja"));
});
