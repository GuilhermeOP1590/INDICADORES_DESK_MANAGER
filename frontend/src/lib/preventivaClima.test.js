import { test } from "node:test";
import assert from "node:assert/strict";
import * as pvc from "./preventivaClima.js";

const HOJE = "2026-12-29"; // terça-feira
const TEL = "(31) 99999-0000";

/* ───────────── montagem ───────────── */

function congelar(valor) {
  if (valor && typeof valor === "object") {
    Object.values(valor).forEach(congelar);
    Object.freeze(valor);
  }
  return valor;
}

const loja = (id, extra = {}) => ({
  id: String(id), nome: `Loja ${id}`, uf: "MG", aceitaC: true, incluida: true, maq: { C: 6, A: 4 },
  pausa: null, pausas: [], versao: 1, ...extra,
});

let sequencia = 0;
function registro(lojaId, tipos, data, status, extra = {}) {
  const lista = [...tipos];
  sequencia += 1;
  return {
    id: `r${sequencia}`, lojaId: String(lojaId), tipos: lista, data, status, resp: "Ana", tel: TEL,
    maq: Object.fromEntries(lista.map((t) => [t, t === "C" ? 6 : 4])), chamado: "",
    custo: Object.fromEntries(lista.map((t) => [t, { mo: null, mat: null }])), obs: "", versao: 1, ...extra,
  };
}
const feita = (lojaId, tipos, data, extra) => registro(lojaId, tipos, data, "realizada", extra);
const aberta = (lojaId, tipos, data, extra) => registro(lojaId, tipos, data, "programada", extra);

// Congelado: qualquer função que mude a entrada estoura (módulos ES são sempre estritos).
const contexto = (lojas, registros = [], extra = {}) =>
  congelar({ hoje: HOJE, config: { ...pvc.CONFIG_PADRAO, versao: 0 }, lojas, registros, chamados: {}, ...extra });

const ids = () => {
  let n = 0;
  return { novoId: () => `novo-${++n}` };
};

function umaAbertaPorTipo(ctx) {
  const vistos = new Set();
  for (const r of ctx.registros.filter((x) => x.status === "programada")) {
    for (const t of r.tipos) {
      assert.ok(!vistos.has(`${r.lojaId}|${t}`), `duas programações abertas: loja ${r.lojaId}, ${t}`);
      vistos.add(`${r.lojaId}|${t}`);
    }
  }
}

// Aplica o corpo como o servidor faria e confere a regra de uma programada por loja+tipo.
function gravar(ctx, resultado) {
  assert.deepEqual(resultado.erros, []);
  const depois = pvc.aplicarSalvos(ctx, resultado.corpo);
  umaAbertaPorTipo(depois);
  return congelar(depois);
}

const campos = (resultado) => {
  assert.equal(resultado.corpo, null);
  return resultado.erros.map((e) => e.campo);
};
const abertas = (ctx, id = "1") => pvc.abertasDaLoja(ctx, id);
const itens = (ctx, situacao, filtros) => pvc.itensCalendario(ctx, filtros).filter((i) => i.situacao === situacao);

/* ───────────── datas, dinheiro, telefone ───────────── */

test("datas: virada de ano, ano bissexto e datas inexistentes", () => {
  assert.equal(pvc.somarDias("2026-12-29", 5), "2027-01-03");
  assert.equal(pvc.somarDias("2028-02-28", 1), "2028-02-29");
  assert.equal(pvc.somarDias("2027-02-28", 1), "2027-03-01");
  assert.equal(pvc.somarMeses("2027-12-31", 2), "2028-02-29");
  assert.equal(pvc.somarMeses("2026-01-15", -1), "2025-12-15");
  assert.equal(pvc.mesMais("2026-12", 1), "2027-01");
  assert.equal(pvc.diasEntre("2028-02-01", "2028-03-01"), 29);
  assert.equal(pvc.dataValida("2028-02-29"), true);
  for (const d of ["2027-02-29", "2026-13-01", "2026-1-1", "", null, "0206-01-01"]) assert.equal(pvc.dataValida(d), false);
});

test("feriados nacionais, inclusive Sexta-feira Santa calculada", () => {
  for (const d of ["2026-04-03", "2027-03-26", "2028-04-14"]) assert.equal(pvc.feriado(d), "Sexta-feira Santa");
  assert.equal(pvc.feriado("2027-01-01"), "Confraternização Universal");
  assert.equal(pvc.feriado("2027-01-04"), "");
  assert.equal(pvc.proximoDiaUtil("2026-12-31"), "2027-01-04"); // pula feriado e fim de semana
});

test("dataSugerida: dia útil anterior ao prazo, ou o próximo dia útil se já passou", () => {
  assert.equal(pvc.dataSugerida("2027-01-20", HOJE), "2027-01-20");
  assert.equal(pvc.dataSugerida("2027-01-03", HOJE), "2026-12-31"); // domingo, sábado e feriado
  assert.equal(pvc.dataSugerida("2026-12-01", HOJE), "2026-12-30");
  assert.equal(pvc.dataSugerida("2027-01-02", "2027-01-02"), "2027-01-04"); // não sugere o passado
});

test("gradeDoMes: semanas de segunda a domingo", () => {
  const grade = pvc.gradeDoMes("2027-02"); // começa na segunda e tem 28 dias
  assert.equal(grade.length, 4);
  assert.equal(grade[0][0], "2027-02-01");
  const fev = pvc.gradeDoMes("2028-02");
  assert.deepEqual(fev[0].slice(0, 2), [null, "2028-02-01"]);
  assert.equal(fev.flat().filter(Boolean).length, 29);
  assert.ok(fev.every((s) => s.length === 7));
});

test("lerReais: formato brasileiro, em branco é null e zero é zero", () => {
  const casos = { "1.250,00": 1250, "R$ 1.250,5": 1250.5, 1250: 1250, "1.250": 1250, "0": 0, "0,00": 0, "": null, "  ": null };
  for (const [entrada, saida] of Object.entries(casos)) assert.equal(pvc.lerReais(entrada), saida, entrada);
  assert.equal(pvc.lerReais(null), null);
  for (const ruim of ["1250.50", "-5", "abc", "1,234", "12.50,00"]) assert.ok(Number.isNaN(pvc.lerReais(ruim)), ruim);
  assert.equal(pvc.textoCampoReais(1250.5), "1.250,50");
  assert.equal(pvc.textoCampoReais(null), "");
  assert.equal(pvc.formatarReais(1250), "R$ 1.250,00");
});

test("custo null (não informado) é diferente de 0 (sem custo)", () => {
  const nada = pvc.somaCusto({ C: { mo: null, mat: null } }, ["C"]);
  assert.equal(pvc.textoCusto(nada), "não informado");
  const zero = pvc.somaCusto({ C: { mo: 0, mat: 0 } }, ["C"]);
  assert.equal(pvc.textoCusto(zero), "R$ 0,00");
  const parcial = pvc.somaCusto({ C: { mo: 0.1, mat: 0.2 }, A: { mo: 5, mat: null } }, ["C", "A"]);
  assert.deepEqual([parcial.total, parcial.mo, parcial.mat, parcial.faltam, parcial.parcial], [5.3, 5.1, 0.2, 1, true]);

  const totais = pvc.totalizarCustos([
    feita(1, "C", "2026-01-01"),
    feita(1, "C", "2026-01-01", { ini: true }), // cadastro não conta como "sem custo"
    feita(1, "C", "2026-01-01", { custo: { C: { mo: 0, mat: 0 } } }),
  ]);
  assert.deepEqual([totais.quantidade, totais.semCusto, totais.comCusto], [3, 1, 1]);
});

test("máscara e validação de telefone", () => {
  assert.equal(pvc.mascararTelefone("31999990000"), "(31) 99999-0000");
  assert.equal(pvc.mascararTelefone("3133330000"), "(31) 3333-0000");
  assert.equal(pvc.mascararTelefone("+55 31 99999-0000"), "(31) 99999-0000");
  assert.equal(pvc.mascararTelefone("31"), "31");
  assert.equal(pvc.mascararTelefone("319"), "(31) 9");
  assert.equal(pvc.telefoneValido("(31) 9999"), false);
  assert.equal(pvc.telefoneValido(TEL), true);
});

/* ───────────── ciclo e estado ───────────── */

test("estado: prazo = última + periodicidade, com alerta por tipo", () => {
  const ctx = contexto(
    [loja(1), loja(2), loja(3), loja(4)],
    [feita(1, "CA", "2026-10-10"), feita(2, "CA", "2026-11-20"), feita(3, "CA", "2026-09-01")]
  );
  const sit = (id) => pvc.estadosDaLoja(ctx, pvc.lojaPorId(ctx, id)).map((e) => e.sit);
  assert.deepEqual([sit("1"), sit("2"), sit("3"), sit("4")], [["vence"], ["em-dia"], ["vencida"], ["sem-execucao"]]);
  assert.equal(pvc.estadosDaLoja(ctx, ctx.lojas[0])[0].limite, "2027-01-08");
  // no dia do prazo ainda não está vencida
  assert.equal(pvc.estadosDaLoja({ ...ctx, hoje: "2027-01-08" }, ctx.lojas[0])[0].sit, "vence");
});

test("parcial em várias visitas: a próxima conta da visita que completou", () => {
  const ctx = contexto([loja(1, { maq: { C: 14, A: 3 } })], [
    feita(1, "C", "2026-08-01", { maq: { C: 14 } }),
    feita(1, "C", "2026-11-01", { maq: { C: 5 }, meta: { C: 14 } }),
    feita(1, "C", "2026-11-10", { maq: { C: 6 }, meta: { C: 14 } }),
  ]);
  const antes = pvc.ciclo(ctx, "1", "C");
  assert.deepEqual([antes.pend.ate, antes.pend.faltam, antes.ultima.data], [11, 3, "2026-08-01"]);
  const completa = feita(1, "C", "2026-12-20", { maq: { C: 3 }, meta: { C: 14 } });
  const depois = pvc.ciclo({ ...ctx, registros: [...ctx.registros, completa] }, "1", "C");
  assert.equal(depois.pend, null);
  assert.equal(depois.ultima.id, completa.id);
  assert.match(pvc.notasDoCiclo({ ...ctx, registros: [...ctx.registros, completa] }, completa)[0], /14 de 14 feitas, completou/);
});

test("C e A viram um estado só com o mesmo prazo ou a mesma programação", () => {
  const datasDiferentes = [feita(1, "C", "2026-10-01"), feita(1, "A", "2026-11-01")];
  const separados = contexto([loja(1)], datasDiferentes);
  assert.equal(pvc.estadosDaLoja(separados, separados.lojas[0]).length, 2);
  const juntos = contexto([loja(1)], [...datasDiferentes, aberta(1, "CA", "2027-01-05")]);
  const [estado, ...resto] = pvc.estadosDaLoja(juntos, juntos.lojas[0]);
  assert.equal(resto.length, 0);
  assert.equal(estado.limite, "2026-12-30"); // o prazo mais apertado
});

/* ───────────── correções numeradas do contrato ───────────── */

test("regra 1: prazo vencido com nova data conta uma vez só, como programada", () => {
  const ctx = contexto([loja(1)], [feita(1, "CA", "2026-09-01"), aberta(1, "CA", "2027-01-05")]);
  const abertos = pvc.itensCalendario(ctx).filter((i) => ["vencida", "programada", "prevista"].includes(i.situacao));
  assert.equal(abertos.length, 1);
  assert.deepEqual([abertos[0].situacao, abertos[0].data, abertos[0].prazoVencido], ["programada", "2027-01-05", "2026-11-30"]);
  assert.equal(pvc.notaDoPrazo(abertos[0], HOJE), "prazo venceu em 30/11");
  const resumo = pvc.resumoGeral(ctx);
  assert.equal(resumo.vencidas.itens, 0);
  assert.deepEqual(resumo.programadas, { itens: 1, comPrazoVencido: 1 });
});

test("regra 1: programação que passou da data é uma vencida, na data programada", () => {
  const ctx = contexto([loja(1)], [feita(1, "CA", "2026-09-01"), aberta(1, "CA", "2026-12-22")]);
  const vencidas = itens(ctx, "vencida");
  assert.deepEqual(vencidas.map((i) => i.data), ["2026-12-22"]);
  assert.deepEqual(pvc.pendentesAnteriores(vencidas, "2027-01").length, 1);
  assert.deepEqual(pvc.pendentesAnteriores(vencidas, "2026-12").length, 0);
});

test("regra 2: loja pausada sai de abertas, vencidas, alertas e projeções", () => {
  const pausa = { motivo: "Reforma", retorno: null, em: "2026-12-01" };
  const ctx = contexto([loja(1, { pausa })], [feita(1, "CA", "2026-09-01"), aberta(1, "CA", "2026-12-20", { chamado: "1226-000001" })], {
    chamados: { "1226-000001": { encontrado: true, fechadoEm: "2026-12-21", cancelado: false } },
  });
  const resumo = pvc.resumoGeral(ctx);
  assert.deepEqual(
    [resumo.abertas.itens, resumo.vencidas.itens, resumo.vencem.itens, resumo.semData.lojas, resumo.conferir, resumo.pausadas.lojas],
    [0, 0, 0, 0, 0, 1]
  );
  assert.deepEqual(pvc.itensCalendario(ctx).map((i) => i.situacao), ["realizada", "pausada"]);
  assert.equal(pvc.listaProgramacoes(ctx).length, 0);
  assert.equal(pvc.listaProgramacoes(ctx, { situacao: "pausada" }).length, 1);
  assert.deepEqual(pvc.lojasPausadas(ctx).map((l) => l.id), ["1"]);
  assert.equal(pvc.contarItens(pvc.itensCalendario(ctx)).aFazer, 0);
  assert.equal(pvc.candidatosLote(ctx).length, 0);
});

test("regra 3: 'sem data' do calendário é o mesmo conjunto do filtro do mapa", () => {
  const ctx = contexto([loja(1), loja(2), loja(3), loja(4)], [
    feita(1, "CA", "2026-11-01"),
    feita(2, "C", "2026-12-01", { maq: { C: 2 }, meta: { C: 6 } }), // parcial sem ciclo anterior: sem prazo
    feita(2, "A", "2026-12-01"),
    aberta(4, "C", "2027-01-05"), // só o A segue sem data
  ]);
  const semData = pvc.lojasSemData(ctx);
  assert.deepEqual(semData.map((x) => [x.loja.id, x.tipos.join("")]), [["2", "C"], ["3", "CA"], ["4", "A"]]);
  assert.deepEqual(pvc.linhasMapa(ctx, { situacao: "sem-data" }).map((l) => l.loja.id).sort(), ["2", "3", "4"]);
  assert.equal(pvc.resumoGeral(ctx).semData.lojas, 3);
  assert.deepEqual(pvc.lojasSemData(ctx, { tipo: "A" }).map((x) => x.loja.id), ["3", "4"]);
});

test("regra 4: projeção de 12 meses, fora de vencidas e de 'a fazer'", () => {
  const ctx = contexto([loja(1)], [feita(1, "CA", "2026-11-01")]); // próxima em 30/01/2027
  assert.deepEqual(itens(ctx, "prevista").map((i) => i.data), ["2027-01-30"]);
  assert.deepEqual(itens(ctx, "projecao").map((i) => i.data), ["2027-04-30", "2027-07-29", "2027-10-27"]);
  const contagem = pvc.contarItens(pvc.itensCalendario(ctx));
  assert.deepEqual([contagem.previstas, contagem.aFazer, contagem.vencidas], [3, 1, 0]);

  // periodicidades diferentes: cada tipo projeta o seu, e o mesmo dia vira um item só
  const outra = contexto([loja(1)], [aberta(1, "CA", "2027-01-05")], {
    config: { C: { per: 90, aviso: 15 }, A: { per: 180, aviso: 15 }, versao: 0 },
  });
  assert.deepEqual(itens(outra, "projecao").map((i) => [i.data, i.tipos.join("")]), [
    ["2027-04-05", "C"], ["2027-07-04", "CA"], ["2027-10-02", "C"], ["2027-12-31", "CA"],
  ].filter(([d]) => d <= "2027-12-29"));

});

test("projeção de vencida sem data futura conta de hoje, não do prazo antigo", () => {
  const deHoje = ["2027-03-29", "2027-06-27", "2027-09-25", "2027-12-24"]; // hoje + 90, + 180...
  const datas = (ctx) => itens(ctx, "projecao").map((i) => i.data);

  // prazo venceu há 87 dias: do prazo antigo, a previsão cairia daqui a 3 dias
  const semProgramacao = contexto([loja(1)], [feita(1, "CA", "2026-07-05")]);
  assert.equal(itens(semProgramacao, "vencida")[0].data, "2026-10-03");
  assert.deepEqual(datas(semProgramacao), deHoje);

  // programação que já passou da data é o mesmo caso
  assert.deepEqual(datas(contexto([loja(1)], [feita(1, "CA", "2026-07-05"), aberta(1, "CA", "2026-12-20")])), deHoje);

  // tipos vencidos em datas diferentes passam a cair no mesmo dia: um item só
  const doisPrazos = contexto([loja(1)], [feita(1, "C", "2026-07-05"), feita(1, "A", "2026-08-10")]);
  assert.deepEqual(itens(doisPrazos, "projecao").map((i) => [i.data, i.tipos.join("")]), deHoje.map((d) => [d, "CA"]));

  // com nova data marcada, conta dela, mesmo com o prazo vencido
  const remarcada = contexto([loja(1)], [feita(1, "CA", "2026-07-05"), aberta(1, "CA", "2027-01-10")]);
  assert.equal(datas(remarcada)[0], "2027-04-10");
});

test("regra 5: só entram lojas incluídas e com máquinas", () => {
  const ctx = contexto([
    loja(1), loja(2, { incluida: false }), loja(3, { maq: { C: null, A: null } }), loja(4, { maq: { C: 0, A: 0 } }),
    loja(5, { aceitaC: false, maq: { C: 3, A: 0 } }),
  ]);
  assert.deepEqual(pvc.linhasMapa(ctx).map((l) => l.loja.id), ["1"]);
  assert.equal(pvc.resumoGeral(ctx).totalLojas, 1);
});

test("regra 6: a janela de meses anda sem limite e desliza até o mês aberto", () => {
  const ctx = contexto([loja(1)]);
  assert.equal(pvc.inicioDaJanela(ctx), "2026-04"); // termina em mar/2027
  assert.equal(pvc.inicioDaJanela(ctx, 24), "2028-04");
  assert.equal(pvc.inicioDaJanela(ctx, 0, "2029-06"), "2028-07");
  assert.equal(pvc.inicioDaJanela(ctx, 0, "2020-01"), "2020-01");
  const faixa = pvc.faixaDeMeses([], "2028-07");
  assert.deepEqual([faixa.length, faixa.at(-1).mes], [12, "2029-06"]);
});

/* ───────────── coerência entre as visões ───────────── */

function redeVariada() {
  // gerador determinístico: 120 lojas cobrindo todas as combinações de situação
  let semente = 7;
  const sorteio = (n) => {
    semente = (semente * 48271) % 2147483647;
    return Math.floor((semente / 2147483647) * n);
  };
  const lojas = [];
  const registros = [];
  const chamados = {};
  for (let i = 1; i <= 120; i += 1) {
    const aceitaC = sorteio(3) > 0;
    lojas.push(loja(i, {
      uf: aceitaC ? "MG" : ["BA", "SP"][sorteio(2)], aceitaC, incluida: sorteio(12) > 0,
      maq: { C: aceitaC ? sorteio(9) : null, A: sorteio(15) ? 1 + sorteio(9) : 0 },
      pausa: sorteio(10) ? null : { motivo: "Reforma", retorno: null, em: "2026-12-01" },
    }));
    const { maq } = lojas.at(-1);
    const resp = () => ["Ana", "Bruno", "Célia"][sorteio(3)];
    for (const t of ["C", "A"].filter((x) => maq[x] > 0)) {
      for (let v = sorteio(4); v > 0; v -= 1) {
        const feitas = 1 + sorteio(maq[t]);
        registros.push(feita(i, t, pvc.somarDias(HOJE, -sorteio(300)), { maq: { [t]: feitas }, meta: { [t]: maq[t] }, resp: resp() }));
      }
    }
    const livres = ["C", "A"].filter((t) => maq[t] > 0 && sorteio(2));
    const datas = livres.map(() => pvc.somarDias(HOJE, sorteio(80) - 20));
    const visitas = livres.length === 2 && sorteio(2) ? [[livres, datas[0]]] : livres.map((t, k) => [[t], datas[k]]);
    for (const [tipos, data] of visitas) {
      const chamado = sorteio(2) ? `1226-${String(registros.length).padStart(6, "0")}` : "";
      if (chamado) chamados[chamado] = { encontrado: true, cancelado: false, fechadoEm: sorteio(2) ? "2026-12-20" : null };
      registros.push(aberta(i, tipos, data, { chamado, resp: resp(), maq: Object.fromEntries(tipos.map((t) => [t, maq[t]])) }));
    }
  }
  return contexto(lojas, registros, { chamados });
}

test("coerência: calendário, faixa, mapa, resumo e lista dão os mesmos números", () => {
  const ctx = redeVariada();
  umaAbertaPorTipo(ctx);
  const combinacoes = [{}, { uf: "MG" }, { uf: "BA" }, { tipo: "C" }, { tipo: "A" }, { resp: "Ana" }, { resp: "Célia", tipo: "A" }, { busca: "Loja 1" }];
  const mapa = (filtros, situacao) => pvc.linhasMapa(ctx, { ...filtros, situacao }).map((l) => l.loja.id).sort();
  const lojasDe = (lista) => [...new Set(lista.map((i) => i.lojaId))].sort();
  let vistos = 0;

  for (const filtros of combinacoes) {
    const nome = JSON.stringify(filtros);
    const todos = pvc.itensCalendario(ctx, filtros);
    const total = pvc.contarItens(todos);
    const resumo = pvc.resumoGeral(ctx, filtros);
    const lista = (situacao) => pvc.listaProgramacoes(ctx, { ...filtros, situacao });
    vistos += total.vencidas * total.programadas * total.pausadas * total.conferir * total.parciais > 0 ? 1 : 0;

    // vencidas, programadas, a conferir
    assert.equal(resumo.vencidas.itens, total.vencidas, nome);
    assert.equal(lista("vencida").length, total.vencidas, nome);
    assert.deepEqual(mapa(filtros, "vencida"), lojasDe(lista("vencida")), nome);
    assert.equal(resumo.vencidas.lojas, mapa(filtros, "vencida").length, nome);
    assert.equal(resumo.programadas.itens, total.programadas, nome);
    assert.equal(lista("programada").length, total.programadas, nome);
    assert.deepEqual(mapa(filtros, "programada"), lojasDe(lista("programada")), nome);
    assert.equal(resumo.conferir, total.conferir, nome);
    assert.equal(lista("conferir").length, total.conferir, nome);
    assert.deepEqual(mapa(filtros, "conferir"), lojasDe(lista("conferir")), nome);

    // pausadas, sem data, vencem em breve
    assert.equal(lista("pausada").length, total.pausadas, nome);
    assert.equal(resumo.pausadas.lojas, pvc.lojasPausadas(ctx, filtros).length, nome);
    assert.deepEqual(pvc.lojasSemData(ctx, filtros).map((x) => x.loja.id).sort(), mapa(filtros, "sem-data"), nome);
    assert.equal(resumo.semData.lojas, mapa(filtros, "sem-data").length, nome);
    assert.equal(resumo.vencem.lojas, mapa(filtros, "vence").length, nome);

    // abertas = tudo que tem registro e não está pausado
    assert.equal(resumo.abertas.itens, lista("abertas").length, nome);
    assert.equal(lista("todas").length, total.aFazer + total.pausadas, nome);

    // somar todos os meses da faixa dá o total
    const meses = pvc.faixaDeMeses(todos, "2025-12", 26);
    for (const chave of Object.keys(total)) {
      assert.equal(meses.reduce((s, m) => s + m[chave], 0), total[chave], `${nome} ${chave}`);
    }
    // cada item aparece uma vez, e nenhum tipo da loja tem dois itens em aberto
    assert.equal(new Set(todos.map((i) => i.chave)).size, todos.length, nome);
    const emAberto = todos.filter((i) => ["vencida", "programada", "prevista"].includes(i.situacao));
    const pares = emAberto.flatMap((i) => i.tipos.map((t) => `${i.lojaId}|${t}`));
    assert.equal(new Set(pares).size, pares.length, nome);
  }
  assert.ok(vistos >= 5, "o conjunto precisa cobrir todas as situações");
  const totais = pvc.totaisHistorico(pvc.filtrarHistorico(ctx, pvc.periodoHistorico("ano", HOJE)));
  assert.equal(pvc.resumoGeral(ctx).custoAno.quantidade, totais.quantidade);
});

test("busca de uma loja ignora o responsável e avisa", () => {
  const ctx = contexto([loja(1), loja(10), loja(2)], [aberta(1, "CA", "2027-01-05"), aberta(2, "CA", "2027-01-05", { resp: "Bruno" })]);
  const unica = pvc.resolverFiltros(ctx, { busca: "loja 2", resp: "Ana" });
  assert.deepEqual([unica.lojaUnica.id, unica.responsavelIgnorado], ["2", true]);
  assert.equal(itens(ctx, "programada", { busca: "loja 2", resp: "Ana" }).length, 1);
  assert.equal(pvc.resolverFiltros(ctx, { busca: "Loja 1" }).lojaUnica.id, "1"); // nome exato vence "Loja 10"
  assert.equal(pvc.resolverFiltros(ctx, { busca: "loja" }).lojaUnica, null);
  assert.equal(itens(ctx, "programada", { resp: "ana" }).length, 1);
});

/* ───────────── operações: programação ───────────── */

const nova = (extra = {}) => ({ lojaId: "1", tipos: ["C", "A"], data: "2027-01-05", resp: "Ana", tel: TEL, ...extra });

test("criar programação: registro completo, com máquinas do cadastro", () => {
  const ctx = contexto([loja(1)]);
  const resultado = pvc.criarProgramacao(ctx, nova({ custo: { C: { mo: "1.000,50", mat: "" } } }), ids());
  const depois = gravar(ctx, resultado);
  const [r] = abertas(depois);
  assert.deepEqual(r, {
    id: "novo-1", versao: 0, data: "2027-01-05", lojaId: "1", tipos: ["C", "A"], maq: { C: 6, A: 4 }, resp: "Ana", tel: TEL,
    chamado: "", custo: { C: { mo: 1000.5, mat: null }, A: { mo: null, mat: null } }, obs: "", status: "programada",
  });
});

test("criar programação: recusas", () => {
  const ctx = contexto([loja(1), loja(2, { aceitaC: false, maq: { C: null, A: 3 } }), loja(3, { pausa: { motivo: "x", retorno: null, em: HOJE } })], [
    aberta(1, "C", "2027-01-10"),
  ]);
  assert.deepEqual(campos(pvc.criarProgramacao(ctx, nova())), ["tipos"]); // já há uma de C
  assert.deepEqual(campos(pvc.criarProgramacao(ctx, nova({ lojaId: "2" }))), ["tipos"]);
  assert.deepEqual(campos(pvc.criarProgramacao(ctx, nova({ lojaId: "3" }))), ["loja"]);
  assert.deepEqual(campos(pvc.criarProgramacao(ctx, nova({ tipos: ["A"], maq: { A: 5 } }))), ["maq-A"]);
  assert.deepEqual(
    campos(pvc.criarProgramacao(ctx, { lojaId: "1", tipos: ["A"], data: "2026-12-28", chamado: "a b", custo: { A: { mo: "x" } } })),
    ["data", "resp", "tel", "chamado", "custo-A-mo"]
  );
  assert.deepEqual(campos(pvc.criarProgramacao(ctx, nova({ tipos: ["A"], obs: "x".repeat(1001), resp: "r".repeat(121) }))), ["resp", "obs"]);
});

test("editar e remarcar guardam o rastro da data; vencida pode ser editada sem mudar a data", () => {
  const vencida = aberta(1, "CA", "2026-12-20");
  const ctx = contexto([loja(1)], [vencida]);
  const editada = gravar(ctx, pvc.editarProgramacao(ctx, vencida.id, { chamado: "1226-000009" }));
  assert.deepEqual([abertas(editada)[0].chamado, abertas(editada)[0].data, abertas(editada)[0].mud], ["1226-000009", "2026-12-20", undefined]);
  const um = gravar(editada, pvc.remarcarProgramacao(editada, vencida.id, { data: "2027-01-05", motivo: "Inventário" }));
  const dois = gravar(um, pvc.remarcarProgramacao(um, vencida.id, { data: "2027-01-12" }));
  assert.deepEqual(abertas(dois)[0].mud, [
    { de: "2026-12-20", para: "2027-01-05", em: HOJE, motivo: "Inventário" },
    { de: "2027-01-05", para: "2027-01-12", em: HOJE, motivo: "" },
  ]);
  assert.deepEqual(campos(pvc.remarcarProgramacao(dois, vencida.id, { data: "2027-01-12" })), ["data"]);
  assert.deepEqual(campos(pvc.editarProgramacao(ctx, "nao-existe", {})), ["registro"]);

  // retirar um tipo na edição
  const soC = gravar(dois, pvc.editarProgramacao(dois, vencida.id, { tipos: ["C"] }));
  assert.deepEqual([abertas(soC)[0].tipos, abertas(soC)[0].maq], [["C"], { C: 6 }]);
});

test("o rastro de datas respeita o teto de 200 e preserva a data original", () => {
  const mud = Array.from({ length: 200 }, (_, i) => ({ de: i ? "2026-02-01" : "2026-01-01", para: "2026-02-01", em: "2026-01-01", motivo: "" }));
  const r = aberta(1, "CA", "2027-01-05", { mud });
  const ctx = contexto([loja(1)], [r]);
  const novo = pvc.remarcarProgramacao(ctx, r.id, { data: "2027-01-06" }).registro.mud;
  assert.deepEqual([novo.length, novo[0].de, novo.at(-1).para], [200, "2026-01-01", "2027-01-06"]);
});

test("cancelar envia só id, versão e situação; o parcial continua pendente", () => {
  const rest = aberta(1, "C", "2027-01-05", { maq: { C: 2 }, rest: { C: 1 } });
  const ctx = contexto([loja(1)], [feita(1, "C", "2026-12-01", { maq: { C: 4 }, meta: { C: 6 } }), rest]);
  const resultado = pvc.cancelarProgramacao(ctx, rest.id);
  assert.deepEqual(resultado.corpo, { registros: [{ id: rest.id, versao: 1, status: "cancelada" }] });
  assert.equal(resultado.pendencia, "4 de 6 feitas, faltam 2");
  assert.equal(abertas(gravar(ctx, resultado)).length, 0);
});

test("vincular chamado e conferir como não feita", () => {
  const r = aberta(1, "CA", "2026-12-20");
  const base = contexto([loja(1), loja(2)], [r], {
    chamados: {
      "1226-000001": { encontrado: true, fechadoEm: "2026-12-22", cancelado: false, lojaId: "2", cliente: "Loja 2" },
      "1226-000002": { encontrado: true, fechadoEm: null, cancelado: true },
    },
  });
  assert.deepEqual(campos(pvc.vincularChamado(base, r.id, "")), ["chamado"]);
  const ctx = gravar(base, pvc.vincularChamado(base, r.id, "1226-000001"));
  assert.equal(pvc.pedeConferencia(ctx, abertas(ctx)[0]), true);
  assert.deepEqual(pvc.avisosChamado(ctx, { chamado: "1226-000001", lojaId: "1", registroId: r.id }).map((a) => a.codigo), ["outra-loja"]);
  assert.deepEqual(pvc.avisosChamado(ctx, { chamado: "1226-000001", lojaId: "2" }).map((a) => a.codigo), ["repetido"]);
  assert.deepEqual(pvc.avisosChamado(ctx, { chamado: "9", lojaId: "1", info: { encontrado: false } }).map((a) => a.codigo), ["inexistente"]);

  const depois = gravar(ctx, pvc.conferirNaoFeita(ctx, r.id, { data: "2027-01-05", motivo: "Equipe faltou" }));
  const [conferida] = abertas(depois);
  assert.deepEqual([conferida.data, conferida.mud.length, conferida.conferido], ["2027-01-05", 1, { chamado: "1226-000001", em: HOJE }]);
  assert.equal(pvc.pedeConferencia(depois, conferida), false);

  // cancelado no Desk não é fechado
  const cancelado = gravar(base, pvc.vincularChamado(base, r.id, "1226-000002"));
  assert.equal(pvc.pedeConferencia(cancelado, abertas(cancelado)[0]), false);
});

/* ───────────── operações: concluir e afins ───────────── */

test("concluir tudo: some a programação e a próxima conta da data feita", () => {
  const r = aberta(1, "CA", "2026-12-28", { custo: { C: { mo: 100, mat: null }, A: { mo: null, mat: null } } });
  const ctx = contexto([loja(1)], [r]);
  const resultado = pvc.concluirProgramacao(ctx, r.id, { data: "2026-12-29", maq: { C: "6", A: 4 }, custo: { C: { mo: "0", mat: "" } } }, ids());
  assert.deepEqual([resultado.completas, resultado.parciais, resultado.restanteId], [["C", "A"], [], null]);
  const depois = gravar(ctx, resultado);
  const [feito] = pvc.realizadasDaLoja(depois, "1");
  assert.deepEqual([feito.meta, feito.per, feito.custo.C, feito.custo.A], [{ C: 6, A: 4 }, { C: 90, A: 90 }, { mo: 0, mat: null }, { mo: null, mat: null }]);
  assert.deepEqual(itens(depois, "prevista").map((i) => i.data), ["2027-03-29"]);
});

test("concluir com um tipo de fora e outro parcial cria a programação do restante", () => {
  const r = aberta(1, "CA", "2026-12-28", {
    chamado: "1226-000001", obs: "Levar escada", criadoEm: "2026-12-01", mud: [{ de: "2026-12-20", para: "2026-12-28", em: "2026-12-19", motivo: "" }],
    custo: { C: { mo: 100, mat: 50 }, A: { mo: 30, mat: 20 } },
  });
  const ctx = contexto([loja(1)], [r], { chamados: { "1226-000001": { encontrado: true, fechadoEm: HOJE, cancelado: false } } });
  const resultado = pvc.concluirProgramacao(ctx, r.id, { data: HOJE, maq: { C: 4, A: 0 }, obs: "" }, ids());
  assert.deepEqual([resultado.completas, resultado.parciais, resultado.naoAtendidas], [[], ["C"], ["A"]]);
  const depois = gravar(ctx, resultado);
  const [resto] = abertas(depois);
  assert.equal(resto.id, resultado.restanteId);
  assert.deepEqual([resto.versao, resto.criadoEm, resto.tipos, resto.maq, resto.rest], [0, undefined, ["C", "A"], { C: 2, A: 4 }, { C: 1 }]);
  // o custo do parcial fica na visita; o do tipo não atendido segue estimado
  assert.deepEqual(resto.custo, { C: { mo: null, mat: null }, A: { mo: 30, mat: 20 } });
  assert.deepEqual([resto.obs, resto.mud.length, resto.conferido], ["Levar escada", 1, { chamado: "1226-000001", em: HOJE }]);
  const [visita] = pvc.realizadasDaLoja(depois, "1");
  assert.deepEqual([visita.tipos, visita.maq, visita.meta, visita.custo], [["C"], { C: 4 }, { C: 6 }, { C: { mo: 100, mat: 50 } }]);

  // segunda visita: só cabe o que falta; ao completar, tudo fecha
  assert.deepEqual(campos(pvc.concluirProgramacao(depois, resto.id, { data: HOJE, maq: { C: 3, A: 4 } })), ["maq-C"]);
  const fim = gravar(depois, pvc.concluirProgramacao(depois, resto.id, { data: HOJE, maq: { C: 2, A: 4 } }, { novoId: () => "outro" }));
  assert.equal(abertas(fim).length, 0);
  assert.equal(pvc.ciclo(fim, "1", "C").pend, null);
});

test("concluir em três visitas parciais seguidas", () => {
  const r = aberta(1, "C", "2026-12-20");
  let ctx = contexto([loja(1)], [r]);
  const { novoId } = ids();
  for (const [data, quantidade, falta] of [["2026-12-20", 1, 5], ["2026-12-22", 2, 3], ["2026-12-24", 3, 0]]) {
    ctx = gravar(ctx, pvc.concluirProgramacao(ctx, abertas(ctx)[0].id, { data, maq: { C: quantidade } }, { novoId }));
    assert.equal(pvc.ciclo(ctx, "1", "C").pend?.faltam ?? 0, falta);
    assert.equal(abertas(ctx)[0]?.maq.C ?? 0, falta);
  }
  assert.equal(pvc.ciclo(ctx, "1", "C").ultima.data, "2026-12-24");
});

test("concluir: recusas", () => {
  const r = aberta(1, "CA", "2026-12-28");
  const ctx = contexto([loja(1)], [r]);
  const tentar = (dados) => campos(pvc.concluirProgramacao(ctx, r.id, dados));
  assert.deepEqual(tentar({ data: "2026-12-30", maq: { C: 1 } }), ["data"]);
  assert.deepEqual(tentar({ data: "", maq: { C: 0, A: 0 } }), ["data", "maqs"]);
  assert.deepEqual(tentar({ data: HOJE, maq: { C: 7, A: "" } }), ["maq-C", "maq-A"]);
  assert.deepEqual(tentar({ data: HOJE, maq: { C: 6, A: 4 }, custo: { C: { mat: "12,345" } } }), ["custo-C-mat"]);
  assert.deepEqual(tentar({ data: HOJE, maq: { C: 6, A: 4 }, custo: { C: { mo: 10_000_001 } } }), ["custo-C-mo"]);
});

test("registrar já feita: completa o restante e tira a programação dele", () => {
  const rest = aberta(1, "CA", "2027-01-05", { maq: { C: 2, A: 4 }, rest: { C: 1 } });
  const ctx = contexto([loja(1)], [feita(1, "C", "2026-12-01", { maq: { C: 4 }, meta: { C: 6 } }), rest]);
  const depois = gravar(ctx, pvc.registrarFeita(ctx, { lojaId: "1", data: "2026-12-10", maq: { C: 2, A: 0 } }, ids()));
  assert.deepEqual([abertas(depois)[0].tipos, abertas(depois)[0].maq, abertas(depois)[0].rest], [["A"], { A: 4 }, undefined]);
  assert.equal(pvc.ciclo(depois, "1", "C").ultima.data, "2026-12-10");
  // quantidade limitada pelo que faltava naquela data
  assert.equal(pvc.limiteMaquinas(ctx, { lojaId: "1", tipo: "C", data: "2026-12-10" }).maximo, 2);
  assert.equal(pvc.limiteMaquinas(ctx, { lojaId: "1", tipo: "C", data: "2026-11-10" }).maximo, 6);
});

test("encerrar o restante exige motivo e a próxima conta da última visita", () => {
  const rest = aberta(1, "C", "2027-01-05", { maq: { C: 2 }, rest: { C: 1 } });
  const visita = feita(1, "C", "2026-12-01", { maq: { C: 4 }, meta: { C: 6 } });
  const ctx = contexto([loja(1)], [visita, rest]);
  assert.deepEqual(campos(pvc.encerrarRestante(ctx, "1", "C", "  ")), ["motivo"]);
  const resultado = pvc.encerrarRestante(ctx, "1", "C", "Máquina condenada");
  assert.equal(resultado.proxima, "2027-03-01");
  assert.deepEqual(resultado.corpo.registros[1], { id: rest.id, versao: 1, status: "cancelada" });
  const depois = gravar(ctx, resultado);
  assert.deepEqual(pvc.realizadasDaLoja(depois, "1")[0].enc, { C: { motivo: "Máquina condenada", em: HOJE, faltaram: 2 } });
  assert.equal(pvc.estadoDoTipo(depois, depois.lojas[0], "C").limite, "2027-03-01");
  assert.match(pvc.notasDoCiclo(depois, pvc.realizadasDaLoja(depois, "1")[0])[0], /4 de 6 feitas\. Restante encerrado/);
  assert.deepEqual(campos(pvc.encerrarRestante(depois, "1", "C", "de novo")), ["motivo"]);

  // corrigir a visita encerrada atualiza (ou desfaz) o encerramento
  const cinco = gravar(depois, pvc.corrigirRealizada(depois, visita.id, { maq: { C: 5 } }));
  assert.equal(pvc.realizadasDaLoja(cinco, "1")[0].enc.C.faltaram, 1);
  const seis = gravar(depois, pvc.corrigirRealizada(depois, visita.id, { maq: { C: 6 } }));
  assert.equal(pvc.realizadasDaLoja(seis, "1")[0].enc, undefined);
});

test("corrigir uma realizada antiga não mexe nos ciclos seguintes", () => {
  const antiga = feita(1, "C", "2026-06-01", { meta: { C: 6 } });
  const recente = feita(1, "C", "2026-12-01", { maq: { C: 5 }, meta: { C: 6 } });
  const ctx = contexto([loja(1)], [antiga, recente]);
  const depois = gravar(ctx, pvc.corrigirRealizada(ctx, antiga.id, { maq: { C: 4 } }));
  const { pend, info } = pvc.ciclo(depois, "1", "C");
  assert.deepEqual([pend.reg.id, pend.ate, pend.faltam], [recente.id, 5, 1]); // continua faltando 1
  assert.deepEqual([info[antiga.id].ate, info[antiga.id].meta], [4, 6]);
});

test("corrigir a última: a programação do próximo ciclo se ajusta e volta ao normal", () => {
  const ultima = feita(1, "C", "2026-12-01", { meta: { C: 6 } });
  const proxima = aberta(1, "C", "2027-03-01");
  const ctx = contexto([loja(1)], [ultima, proxima]);
  const parcial = gravar(ctx, pvc.corrigirRealizada(ctx, ultima.id, { maq: { C: 4 } }));
  assert.equal(abertas(parcial)[0].maq.C, 2);
  const inteira = gravar(parcial, pvc.corrigirRealizada(parcial, ultima.id, { maq: { C: 6 } }));
  assert.equal(abertas(inteira).length, 1, "a programação que já existia não pode sumir");
  assert.equal(abertas(inteira)[0].maq.C, 6);
});

test("corrigir: limite é o do ciclo; com cadastro maior, a meta acompanha", () => {
  const primeira = feita(1, "C", "2026-11-01", { maq: { C: 4 }, meta: { C: 6 } });
  const segunda = feita(1, "C", "2026-12-01", { maq: { C: 2 }, meta: { C: 6 } });
  const ctx = contexto([loja(1)], [primeira, segunda]);
  assert.equal(pvc.limiteMaquinas(ctx, { registroId: primeira.id, tipo: "C" }).maximo, 4);
  assert.deepEqual(campos(pvc.corrigirRealizada(ctx, primeira.id, { maq: { C: 5 } })), ["maq-C"]);

  const maior = contexto([loja(1, { maq: { C: 8, A: 4 } })], [primeira, segunda]);
  const depois = gravar(maior, pvc.corrigirRealizada(maior, primeira.id, { maq: { C: 5 } }));
  assert.deepEqual(pvc.realizadasDaLoja(depois, "1").map((r) => r.meta.C), [8, 8]);
  assert.equal(pvc.ciclo(depois, "1", "C").pend.faltam, 1);
  // corrigir só a observação não altera mais nada
  const soObs = pvc.corrigirRealizada(ctx, segunda.id, { obs: "Ok" });
  assert.equal(soObs.corpo.registros.length, 1);
  assert.equal(soObs.registro.maq.C, 2);
});

test("prévia da conclusão mostra o resultado sem gravar", () => {
  const r = aberta(1, "CA", "2026-12-28");
  const ctx = contexto([loja(1)], [r]);
  const previa = pvc.previaConclusao(ctx, { registroId: r.id, data: HOJE, maq: { C: 6, A: 1 } });
  assert.deepEqual(previa.tipos.map((t) => [t.tipo, t.situacao, t.proxima]), [["C", "completa", "2027-03-29"], ["A", "parcial", null]]);
  assert.deepEqual([previa.tipos[1].pend.faltam, previa.tipos[1].prog.data], [3, "2026-12-28"]);
  assert.deepEqual(pvc.previaConclusao(ctx, { lojaId: "1", data: "", maq: {} }).erros.map((e) => e.campo), ["data", "maqs"]);
});

/* ───────────── operações: lote, cadastro, pausa, dias ───────────── */

test("programar várias: candidatos, avisos e meses", () => {
  const ctx = contexto([loja(1), loja(2), loja(3)], [feita(1, "CA", "2026-10-10"), aberta(3, "CA", "2027-01-08")]);
  const candidatos = pvc.candidatosLote(ctx);
  assert.deepEqual(candidatos.map((c) => [c.chave, c.data]), [["1-CA", "2027-01-08"], ["2-CA", ""]]);
  const lote = candidatos.map((c) => ({ ...c, data: c.data || "2027-02-13" }));
  const avisos = pvc.avisosLote(ctx, { resp: "ana ", itens: lote });
  assert.deepEqual(avisos["1-CA"].map((a) => a.codigo), ["mesmo-dia"]);
  assert.deepEqual(avisos["2-CA"].map((a) => a.curto), ["sábado"]);
  const resultado = pvc.programarVarias(ctx, { resp: "Ana", tel: TEL, itens: lote }, ids());
  assert.deepEqual(resultado.meses, ["2027-01", "2027-02"]);
  gravar(ctx, resultado);

  assert.deepEqual(campos(pvc.programarVarias(ctx, { resp: "", tel: "", itens: [] })), ["resp", "tel", "itens"]);
  const repetido = [lote[0], { ...lote[0], chave: "de-novo" }, { ...lote[1], data: "" }];
  assert.deepEqual(campos(pvc.programarVarias(ctx, { resp: "Ana", tel: TEL, itens: repetido })), ["data-de-novo", "data-2-CA"]);
});

test("avisosData: fim de semana, feriado, prazo e responsável ocupado", () => {
  const ctx = contexto([loja(1), loja(2)], [aberta(2, "CA", "2027-04-21")]);
  const avisos = pvc.avisosData(ctx, { data: "2027-04-21", resp: "Ana", lojaId: "1", limite: "2027-04-11" });
  assert.deepEqual(avisos.map((a) => a.codigo), ["feriado", "passa-prazo", "mesmo-dia"]);
  assert.equal(avisos[1].texto, "Passa 10 dias do prazo.");
  assert.deepEqual(pvc.avisosData(ctx, { data: "" }), []);
});

test("cadastro: última data vira registro inicial e calcula a próxima", () => {
  const ctx = contexto([
    loja(1, { maq: { C: null, A: null }, versao: 0 }),
    loja(2, { maq: { C: null, A: null } }),
    loja(3, { incluida: false, maq: { C: null, A: null } }),
    loja(4),
  ]);
  const linhas = [
    { id: "1", maq: { C: "0", A: "3" }, ultima: "2026-12-01" },
    { id: "2", maq: { C: "", A: "" } }, // fica para depois
    { id: "3", incluida: true, aceitaC: false, maq: { A: 2 } },
    { id: "4", maq: { C: 6, A: 4 } }, // sem mudança
  ];
  const resultado = pvc.salvarCadastro(ctx, linhas, ids());
  assert.deepEqual(resultado.corpo.lojas, [
    { id: "1", versao: 0, maq: { C: 0, A: 3 } },
    { id: "3", versao: 1, incluida: true, aceitaC: false, maq: { C: null, A: 2 } },
  ]);
  const depois = gravar(ctx, resultado);
  const [ini] = pvc.realizadasDaLoja(depois, "1");
  assert.deepEqual([ini.ini, ini.tipos, ini.resp, ini.custo], [true, ["A"], "", { A: { mo: null, mat: null } }]);
  assert.deepEqual(itens(depois, "prevista").map((i) => i.data), ["2027-03-01"]);
  assert.equal(pvc.totaisHistorico(pvc.filtrarHistorico(depois)).semCusto, 0);
  assert.deepEqual(pvc.salvarCadastro(ctx, [linhas[3]]).corpo, {});
});

test("cadastro: recusas", () => {
  const ctx = contexto([loja(1), loja(2)], [aberta(1, "C", "2027-01-05"), feita(2, "CA", "2026-12-01")]);
  const tentar = (linha) => campos(pvc.salvarCadastro(ctx, [linha]));
  assert.deepEqual(tentar({ id: "1", maq: { C: 0, A: 4 } }), ["1-C"]);
  assert.deepEqual(tentar({ id: "1", incluida: false }), ["1-incluida"]);
  assert.deepEqual(tentar({ id: "1", aceitaC: false }), ["1-aceitaC"]);
  assert.deepEqual(tentar({ id: "2", maq: { C: 1.5, A: 0 } }), ["2-C", "2-A"]);
  assert.deepEqual(tentar({ id: "2", maq: { C: "", A: "" } }), ["2-C", "2-A"]);
  assert.deepEqual(tentar({ id: "2", ultima: "2026-11-01" }), ["2-ultima"]);
});

test("pausar mantendo ou cancelando a programação", () => {
  const r = aberta(1, "CA", "2027-01-05");
  const ctx = contexto([loja(1)], [r]);
  assert.deepEqual(campos(pvc.pausarLoja(ctx, "1", { motivo: "" })), ["motivo", "programacoes"]);
  const manter = pvc.pausarLoja(ctx, "1", { motivo: "Reforma", retorno: "2027-03-01", programacoes: "manter" });
  assert.deepEqual(manter.corpo, { lojas: [{ id: "1", versao: 1, pausa: { motivo: "Reforma", retorno: "2027-03-01", em: HOJE } }] });
  const cancelar = pvc.pausarLoja(ctx, "1", { motivo: "Reforma", programacoes: "cancelar" });
  assert.deepEqual(cancelar.corpo.registros, [{ id: r.id, versao: 1, status: "cancelada" }]);
  assert.equal(cancelar.corpo.lojas[0].pausa.retorno, null);
});

test("reativar: sem data, remarcando a vencida ou criando a que falta", () => {
  const pausa = { motivo: "Reforma", retorno: null, em: "2026-10-01" };
  const base = [loja(1, { pausa })];
  const historico = [feita(1, "CA", "2026-08-01", { resp: "Bruno" })];

  const semData = contexto(base, historico);
  const voltou = gravar(semData, pvc.reativarLoja(semData, "1"));
  assert.deepEqual([voltou.lojas[0].pausa, voltou.lojas[0].pausas], [null, [{ ...pausa, fim: HOJE }]]);
  assert.equal(pvc.resumoGeral(voltou).vencidas.itens, 1);

  const criou = gravar(semData, pvc.reativarLoja(semData, "1", { data: "2027-01-05" }, ids()));
  assert.deepEqual([abertas(criou)[0].resp, abertas(criou)[0].tipos], ["Bruno", ["C", "A"]]); // último que atendeu

  const mantida = contexto(base, [...historico, aberta(1, "C", "2026-11-01")]);
  const mista = gravar(mantida, pvc.reativarLoja(mantida, "1", { data: "2027-01-05" }, ids()));
  assert.deepEqual(abertas(mista).map((r) => [r.tipos.join(""), r.data]).sort(), [["A", "2027-01-05"], ["C", "2027-01-05"]]);

  const semNinguem = contexto(base);
  assert.deepEqual(campos(pvc.reativarLoja(semNinguem, "1", { data: "2027-01-05" })), ["resp", "tel"]);
  assert.deepEqual(campos(pvc.reativarLoja(semNinguem, "1", { data: "2026-12-01" })), ["data"]);
});

test("configurar dias: validação e efeito antes de salvar", () => {
  const ctx = contexto([loja(1)], [feita(1, "CA", "2026-11-01")]);
  assert.deepEqual(pvc.salvarDias(ctx, { C: { per: "60", aviso: "10" }, A: { per: 90, aviso: 0 } }).corpo, {
    config: { versao: 0, C: { per: 60, aviso: 10 }, A: { per: 90, aviso: 0 } },
  });
  assert.deepEqual(campos(pvc.salvarDias(ctx, { C: { per: 0, aviso: "" }, A: { per: 10, aviso: 10 } })), ["per-C", "aviso-C", "aviso-A"]);
  assert.deepEqual(pvc.efeitoDias(ctx, { C: { per: 30, aviso: 5 }, A: { per: 90, aviso: 15 } }), {
    antes: { vencidas: 0, vencem: 0 }, depois: { vencidas: 1, vencem: 0 },
  });
});

/* ───────────── histórico, linha do tempo, sugestões ───────────── */

test("histórico: filtros e totais; com tipo, soma só o custo dele", () => {
  const ctx = contexto([loja(1, { nome: "São João" }), loja(2, { uf: "BA" })], [
    feita(1, "CA", "2026-12-05", { custo: { C: { mo: 100, mat: 50 }, A: { mo: 10, mat: null } } }),
    feita(2, "A", "2026-01-10", { resp: "Bruno", custo: { A: { mo: 0, mat: 0 } } }),
    feita(9, "A", "2025-12-31"), // loja que não está mais na lista
    aberta(1, "CA", "2027-01-05"),
  ]);
  const datas = (filtros) => pvc.filtrarHistorico(ctx, filtros).map((l) => l.registro.data);
  assert.deepEqual(datas({}), ["2026-12-05", "2026-01-10", "2025-12-31"]);
  assert.deepEqual(datas({ busca: "sao joao" }), ["2026-12-05"]);
  assert.deepEqual(datas({ resp: "bruno" }), ["2026-01-10"]);
  assert.deepEqual(datas({ uf: "BA" }), ["2026-01-10"]);
  assert.deepEqual(datas(pvc.periodoHistorico("ano", HOJE)), ["2026-12-05", "2026-01-10"]);
  assert.deepEqual(pvc.periodoHistorico("mes", "2028-02-10"), { de: "2028-02-01", ate: "2028-02-29" });
  assert.deepEqual(pvc.anosHistorico(ctx), ["2026", "2025"]);

  const tudo = pvc.totaisHistorico(pvc.filtrarHistorico(ctx));
  assert.deepEqual([tudo.quantidade, tudo.mo, tudo.mat, tudo.total, tudo.semCusto, tudo.custoParcial], [3, 110, 50, 160, 1, 1]);
  assert.equal(pvc.totaisHistorico(pvc.filtrarHistorico(ctx, { tipo: "A" }), "A").total, 10);
});

test("linha do tempo: passado, futuro e remarcações sem repetir as copiadas", () => {
  const mud = [{ de: "2026-12-10", para: "2027-01-05", em: "2026-12-09", motivo: "Chuva" }];
  const ctx = contexto([loja(1)], [
    feita(1, "C", "2026-03-01"), feita(1, "C", "2026-06-01"),
    feita(1, "C", "2026-12-20", { maq: { C: 4 }, meta: { C: 6 }, mud }),
    aberta(1, "C", "2027-01-05", { maq: { C: 2 }, rest: { C: 1 }, mud }),
  ]);
  const linha = pvc.linhaDoTempo(ctx, "1", { maxRealizadas: 2 });
  assert.deepEqual([linha.totalRealizadas, linha.realizadasMostradas], [3, 2]);
  assert.deepEqual(linha.passado.map((e) => [e.classe, e.data]), [["item", "2026-06-01"], ["remarcacao", "2026-12-10"], ["item", "2026-12-20"]]);
  assert.equal(linha.futuro[0].item.situacao, "programada");
  assert.ok(linha.futuro.slice(1).every((e) => e.item.situacao === "projecao"));
});

test("responsável sugerido, telefone conhecido e sugestão de data", () => {
  const ctx = contexto([loja(1)], [
    feita(1, "C", "2026-10-01", { resp: "Bruno", tel: "(31) 98888-0000" }),
    feita(1, "A", "2026-11-01", { resp: "Célia" }),
  ]);
  assert.equal(pvc.responsavelSugerido(ctx, "1", ["C"]).resp, "Bruno");
  assert.equal(pvc.responsavelSugerido(ctx, "1").resp, "Célia");
  assert.equal(pvc.telefoneConhecido(ctx, " celia "), TEL);
  assert.equal(pvc.telefoneConhecido(ctx, ""), "");
  assert.deepEqual(pvc.responsaveis(ctx).map((p) => p.nome), ["Bruno", "Célia"]);
  const sugestao = pvc.sugestaoProgramacao(ctx, "1", ["A", "C"]);
  assert.deepEqual([sugestao.limite, sugestao.data], ["2026-12-30", "2026-12-30"]);
});

test("trocar o responsável nunca leva o telefone da pessoa anterior", () => {
  const registro = aberta(1, "A", "2027-01-05", { resp: "Ana Souza", tel: "(31) 98888-7777" });
  const ctx = contexto([loja(1), loja(2)], [registro, feita(2, "A", "2026-10-01", { resp: "Bruno", tel: "(71) 97777-2222" })]);
  assert.equal(pvc.telefoneParaNome(ctx, "Pessoa Nova", registro), "");
  assert.equal(pvc.telefoneParaNome(ctx, "", registro), "");
  assert.equal(pvc.telefoneParaNome(ctx, "bruno", registro), "(71) 97777-2222");
  assert.equal(pvc.telefoneParaNome(ctx, "ana souza", registro), "(31) 98888-7777");
  assert.equal(pvc.telefoneParaNome(ctx, "Bruno", undefined), "(71) 97777-2222");
});

test("histórico: nome exato não traz LOJA 10 junto com LOJA 1", () => {
  const lojas = [loja(1, { nome: "LOJA 1" }), loja(10, { nome: "LOJA 10" })];
  const nomes = (registros, busca) => pvc.filtrarHistorico(contexto(lojas, registros), { busca }).map((l) => l.loja.nome);
  const duas = [feita(1, "A", "2026-10-01"), feita(10, "A", "2026-10-02")];
  assert.deepEqual(nomes(duas, "loja 1"), ["LOJA 1"]);
  assert.deepEqual(nomes(duas, "loja"), ["LOJA 10", "LOJA 1"]);
  assert.deepEqual(nomes(duas.slice(1), "loja 1"), []);
});

test("id de registro válido também sem randomUUID (http)", () => {
  const cripto = { getRandomValues: (b) => globalThis.crypto.getRandomValues(b) };
  assert.match(pvc.novoUuid(cripto), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

/* ───────────── API: 409 chega à tela ───────────── */

test("salvarPreventivaClima devolve o erro com status 409", async (t) => {
  t.mock.method(globalThis, "fetch", async () => ({ ok: false, status: 409, json: async () => ({ erro: "Alterada em outra tela.", conflito: true }) }));
  const { salvarPreventivaClima } = await import("../api.js");
  await assert.rejects(salvarPreventivaClima({}), (erro) => erro.status === 409 && erro.message === "Alterada em outra tela.");
});

/* ───────────── os corpos passam pelo serviço real do backend (só memória) ───────────── */

test("backend real em memória aceita os corpos de todas as operações", async (t) => {
  let backend;
  try {
    backend = await import("../../../backend/src/services/preventivaClima.js");
  } catch (erro) {
    if (erro.code !== "ERR_MODULE_NOT_FOUND") throw erro;
    t.skip("dependências do backend não instaladas");
    return;
  }
  const cliente = (id, uf) => ({ id, nome: `Loja ${id}`, razaoSocial: "MULTICOM ATACADO", uf, ativo: true });
  const servico = backend.criarServicoPreventivaClima({
    repositorio: backend.criarRepositorioMemoria(),
    carregarClientes: async () => [cliente("1", "MG"), cliente("2", "MG"), cliente("3", "BA")],
    carregarChamados: async () => ({ chamados: [], fetchedAt: Date.now(), clientePorUsuario: new Map(), codigoClientePorUsuario: new Map() }),
    obterHoje: () => HOJE,
    logErro: () => {},
  });

  let ctx = congelar(await servico.obter());
  const executar = async (nome, operacao) => {
    const resultado = operacao(ctx);
    assert.deepEqual(resultado.erros, [], nome);
    const enviado = JSON.parse(JSON.stringify(resultado.corpo));
    const resposta = await servico.salvar(enviado).catch((erro) => assert.fail(`${nome}: ${erro.message}`));
    const previsto = pvc.aplicarSalvos(ctx, resultado.corpo);
    const local = pvc.aplicarSalvos(ctx, resposta);
    ctx = congelar(await servico.obter());
    // aplicar a resposta na tela dá o mesmo que recarregar, e o que a tela previu é o que ficou
    const ordenados = (c) => [...c.registros].sort((a, b) => a.id.localeCompare(b.id));
    const conteudo = (c) => ordenados(c).map(({ versao, criadoEm, atualizadoEm, ...r }) => r);
    assert.deepEqual(ordenados(local), ordenados(ctx), nome);
    assert.deepEqual(local.lojas, ctx.lojas, nome);
    assert.deepEqual(local.config, ctx.config, nome);
    assert.deepEqual(conteudo(JSON.parse(JSON.stringify(previsto))), conteudo(ctx), nome);
    umaAbertaPorTipo(ctx);
    return resultado;
  };
  const da = (id) => abertas(ctx, id)[0].id;
  const ultima = (id) => pvc.realizadasDaLoja(ctx, id)[0].id;

  await executar("dias", (c) => pvc.salvarDias(c, { C: { per: 60, aviso: 10 }, A: { per: 90, aviso: 15 } }));
  await executar("cadastro", (c) => pvc.salvarCadastro(c, [
    { id: "1", maq: { C: "6", A: "4" }, ultima: "2026-10-01" },
    { id: "2", maq: { C: 0, A: 5 } },
    { id: "3", maq: { A: 3 } },
  ]));
  await executar("lote", (c) => pvc.programarVarias(c, {
    resp: "Ana", tel: TEL, itens: pvc.candidatosLote(c).filter((x) => x.lojaId !== "1").map((x) => ({ ...x, data: "2027-01-05" })),
  }));
  await executar("criar", (c) => pvc.criarProgramacao(c, nova({ custo: { C: { mo: "1.250,00", mat: "0" } } })));
  await executar("editar", (c) => pvc.editarProgramacao(c, da("1"), { data: "2027-01-06", motivo: "Inventário", obs: "Doca 3" }));
  await executar("remarcar", (c) => pvc.remarcarProgramacao(c, da("1"), { data: "2027-01-07" }));
  await executar("vincular", (c) => pvc.vincularChamado(c, da("1"), "1226-000001"));
  await executar("não feita", (c) => pvc.conferirNaoFeita(c, da("1"), { chamado: "1226-000002" }));
  const divisao = await executar("concluir com divisão", (c) => pvc.concluirProgramacao(c, da("1"), { data: "2026-12-20", maq: { C: 4, A: 0 } }));
  assert.deepEqual([divisao.parciais, divisao.naoAtendidas], [["C"], ["A"]]);
  await executar("concluir só o A", (c) => pvc.concluirProgramacao(c, da("1"), { data: "2026-12-21", maq: { C: 0, A: 4 } }));
  await executar("registrar já feita", (c) => pvc.registrarFeita(c, { lojaId: "1", data: "2026-12-22", maq: { C: 1 } }));
  await executar("corrigir", (c) => pvc.corrigirRealizada(c, ultima("1"), { custo: { C: { mo: "10", mat: "" } } }));
  await executar("encerrar", (c) => pvc.encerrarRestante(c, "1", "C", "Máquina condenada"));
  assert.equal(abertas(ctx, "1").length, 0);
  await executar("corrigir a encerrada", (c) => pvc.corrigirRealizada(c, ultima("1"), { maq: { C: 2 } }));
  await executar("aumentar o cadastro", (c) => pvc.salvarCadastro(c, [{ id: "1", maq: { C: 8, A: 4 } }]));
  await executar("corrigir acima da meta antiga", (c) => pvc.corrigirRealizada(c, ultima("1"), { maq: { C: 3 } }));
  await executar("pausar mantendo", (c) => pvc.pausarLoja(c, "2", { motivo: "Reforma", retorno: "2027-02-01", programacoes: "manter" }));
  await executar("reativar", (c) => pvc.reativarLoja(c, "2"));
  await executar("pausar cancelando", (c) => pvc.pausarLoja(c, "3", { motivo: "Reforma", programacoes: "cancelar" }));
  await executar("reativar com data", (c) => pvc.reativarLoja(c, "3", { data: "2027-01-11", resp: "Ana", tel: TEL }));
  await executar("cancelar", (c) => pvc.cancelarProgramacao(c, da("2")));

  // desfazer: a loja 1 volta exatamente ao que era antes de cada conclusão
  await executar("fechar o ciclo", (c) => pvc.registrarFeita(c, { lojaId: "1", data: "2026-12-23", maq: { C: 1 } }));
  await executar("programar os dois", (c) => pvc.criarProgramacao(c, nova({ custo: { C: { mo: "100", mat: "" } } })));
  const planejada = abertas(ctx, "1")[0];
  await executar("concluir por engano", (c) => pvc.concluirProgramacao(c, planejada.id, { data: HOJE, maq: { C: 2, A: 0 }, custo: { C: { mo: "900" } } }));
  assert.equal(abertas(ctx, "1").length, 1);
  await executar("corrigir a errada", (c) => pvc.corrigirRealizada(c, planejada.id, { maq: { C: 3 } }));
  await executar("reabrir", (c) => pvc.reabrirRealizada(c, planejada.id));
  assert.equal(abertas(ctx, "1").length, 1);
  const { versao: _v1, atualizadoEm: _a1, ...voltou } = abertas(ctx, "1")[0];
  const { versao: _v2, atualizadoEm: _a2, ...eraAssim } = planejada;
  assert.deepEqual(voltou, eraAssim);
  await executar("concluir de novo", (c) => pvc.concluirProgramacao(c, planejada.id, { data: HOJE, maq: planejada.maq }));
  await executar("excluir", (c) => pvc.excluirRealizada(c, planejada.id));
  assert.equal(abertas(ctx, "1").length, 0);

  // versão velha: 409, como a tela espera
  const velho = pvc.cancelarProgramacao(ctx, da("3")).corpo;
  await servico.salvar(velho);
  await assert.rejects(servico.salvar(velho), (erro) => erro.status === 409);
});

/* ───────────── reabrir e excluir ───────────── */

test("reabrir: a próxima volta a contar da anterior e a data original retorna, mesmo vencida", () => {
  const antiga = feita(1, "C", "2026-10-01");
  const prog = aberta(1, "C", "2026-12-20", { maq: { C: 4 } });
  const ctx = contexto([loja(1, { maq: { C: 6, A: 0 } })], [antiga, prog]);
  const concluida = gravar(ctx, pvc.concluirProgramacao(ctx, prog.id, { data: HOJE, maq: { C: 4 } }, ids()));
  // no banco, o restante já teria versão
  const feitaErrada = congelar({ ...concluida, registros: concluida.registros.map((r) => ({ ...r, versao: r.versao + 1 })) });
  assert.equal(abertas(feitaErrada).length, 1); // restante de 2
  const depois = gravar(feitaErrada, pvc.reabrirRealizada(feitaErrada, prog.id));
  assert.equal(abertas(depois).length, 1);
  assert.deepEqual([abertas(depois)[0].id, abertas(depois)[0].data, abertas(depois)[0].maq], [prog.id, "2026-12-20", { C: 4 }]);
  assert.equal(pvc.ciclo(depois, "1", "C").ultima.id, antiga.id);
  assert.equal(pvc.filtrarHistorico(depois).length, 1);

  const outraData = pvc.reabrirRealizada(feitaErrada, prog.id, { data: "2027-01-05" });
  assert.deepEqual(outraData.registro.mud, [{ de: "2026-12-20", para: "2027-01-05", em: HOJE, motivo: "Reaberta" }]);
  assert.deepEqual(campos(pvc.reabrirRealizada(feitaErrada, prog.id, { data: "2026-12-01" })), ["data"]);
});

test("reabrir registro antigo, sem a data original: exige data, responsável e telefone", () => {
  const antiga = feita(1, "CA", "2026-12-20", { resp: "", tel: "" });
  const ctx = contexto([loja(1)], [antiga]);
  assert.deepEqual(campos(pvc.reabrirRealizada(ctx, antiga.id)), ["data", "resp", "tel"]);
  const depois = gravar(ctx, pvc.reabrirRealizada(ctx, antiga.id, { data: "2027-01-05", resp: "Ana", tel: TEL }));
  assert.equal(abertas(depois)[0].mud, undefined);
});

const gravado = (ctx) => congelar({ ...ctx, registros: ctx.registros.map((r) => ({ ...r, versao: r.versao + 1 })) });

test("reabrir: o que foi trocado na conclusão não impede de juntar, e volta o que estava programado", () => {
  const prog = aberta(1, "CA", "2026-12-20", { obs: "Doca 3" });
  const ctx = contexto([loja(1)], [prog]);
  const errada = gravado(gravar(ctx, pvc.concluirProgramacao(ctx, prog.id, {
    data: HOJE, maq: { C: 4, A: 0 }, resp: "Bia", tel: "(31) 98888-0000", chamado: "1234", obs: "Feito com escada",
  }, ids())));
  const resultado = pvc.reabrirRealizada(errada, prog.id);
  const depois = gravar(errada, resultado);
  assert.equal(abertas(depois).length, 1);
  const { versao, ...voltou } = abertas(depois)[0];
  const { versao: _v, ...era } = prog;
  assert.deepEqual(voltou, { ...era, chamado: "1234" });
  assert.deepEqual(resultado.trocas, ['Observação da conclusão: "Feito com escada"']);
  // trocar a pessoa ao reabrir vale para o conjunto e não é "perda"
  const outra = pvc.reabrirRealizada(errada, prog.id, { resp: "Caio", tel: "(31) 97777-0000" });
  assert.deepEqual([outra.registro.tipos, outra.trocas.length], [["C", "A"], 1]);
});

test("reabrir: o que foi digitado no restante continua ou é avisado", () => {
  const prog = aberta(1, "C", "2027-01-05");
  const ctx = contexto([loja(1)], [prog]);
  const errada = gravado(gravar(ctx, pvc.concluirProgramacao(ctx, prog.id, { data: HOJE, maq: { C: 2 } }, ids())));
  const mexida = gravar(errada, pvc.editarProgramacao(errada, "novo-1", {
    data: "2027-02-10", resp: "Bia", tel: "(31) 98888-0000", chamado: "1226-000009", obs: "Levar escada", custo: { C: { mo: "800", mat: "150" } },
  }));
  const resultado = pvc.reabrirRealizada(mexida, prog.id);
  const { registro: r, trocas } = resultado;
  assert.deepEqual([r.data, r.resp, r.chamado, r.obs, r.custo.C, r.maq], ["2027-01-05", "Ana", "1226-000009", "Levar escada", { mo: 800, mat: 150 }, { C: 6 }]);
  assert.deepEqual(trocas, ["Data 10/02/2027, marcada para o que faltou", "Responsável Bia, (31) 98888-0000, marcado para o que faltou"]);
});

test("reabrir não junta programação que sempre foi separada", () => {
  const c = aberta(1, "C", "2027-01-05");
  const a = aberta(1, "A", "2027-01-05");
  const ctx = contexto([loja(1)], [c, a]);
  const errada = gravar(ctx, pvc.concluirProgramacao(ctx, c.id, { data: HOJE, maq: { C: 6 } }));
  const depois = gravar(errada, pvc.reabrirRealizada(errada, c.id));
  assert.deepEqual(abertas(depois).map((r) => r.tipos).sort(), [["A"], ["C"]]);
});

test("reabrir: programação comum não vira restante, e a quantidade volta inteira se o ciclo mudar", () => {
  const prog = aberta(1, "C", "2027-01-05");
  const inicio = contexto([loja(1)], [prog]);
  const ctx = gravar(inicio, pvc.registrarFeita(inicio, { lojaId: "1", data: "2026-12-20", maq: { C: 3 } }, { novoId: () => "avulsa" }));
  const errada = gravar(ctx, pvc.concluirProgramacao(ctx, prog.id, { data: HOJE, maq: { C: 3 } }));
  const volta = gravar(errada, pvc.reabrirRealizada(errada, prog.id));
  assert.deepEqual([abertas(volta)[0].rest, abertas(volta)[0].maq], [undefined, { C: 3 }]);
  const encerrada = gravar(volta, pvc.encerrarRestante(volta, "1", "C", "Condenadas"));
  assert.deepEqual(abertas(encerrada)[0].maq, { C: 6 });
  const semAvulsa = gravar(gravado(errada), pvc.excluirRealizada(gravado(errada), "avulsa"));
  assert.deepEqual(abertas(gravar(semAvulsa, pvc.reabrirRealizada(semAvulsa, prog.id)))[0].maq, { C: 6 });
});

test("reabrir: tipo que saiu do cadastro impede, e o conflito cita todos os tipos", () => {
  const errada = feita(1, "CA", "2026-12-20");
  const sem = contexto([loja(1, { aceitaC: false, maq: { C: null, A: 4 } })], [errada]);
  assert.match(pvc.impedimentoReabrir(sem, errada.id).texto, /não tem mais climatizador/);
  const soA = feita(1, "A", "2026-12-20");
  const { texto, outros } = pvc.impedimentoReabrir(contexto([loja(1)], [soA, aberta(1, "CA", "2027-03-28")]), soA.id);
  assert.match(texto, /climatizador e ar-condicionado para 28\/03\/2027/);
  assert.deepEqual(outros, ["C"]);
});

test("reabrir com o Desk fora do ar mantém a conferência já feita", () => {
  const conferido = { chamado: "1226-000001", em: "2026-12-01" };
  const errada = feita(1, "C", "2026-12-20", { chamado: "1226-000001", conferido });
  const ctx = contexto([loja(1)], [errada]);
  assert.deepEqual(pvc.reabrirRealizada(ctx, errada.id, { data: "2027-01-05" }).registro.conferido, conferido);
});

test("excluir: a prévia mostra tipo que sai de programação mista, última que não muda e encerramento perdido", () => {
  const previa = (ctx, id) => pvc.efeitoDesfazer(ctx, id, pvc.excluirRealizada(ctx, id)).map((l) => l.texto).join("\n");
  const errada = feita(1, "C", "2026-12-20", { maq: { C: 4 }, meta: { C: 6 } });
  const mista = aberta(1, "CA", "2027-01-05", { maq: { C: 2, A: 4 }, rest: { C: 1 } });
  assert.match(previa(contexto([loja(1)], [errada, mista]), errada.id), /Climatizador sai da programação de 05\/01\/2027; ar-condicionado continua nela/);

  const velha = feita(1, "C", "2026-08-01");
  const nova1 = feita(1, "C", "2026-12-28");
  assert.match(previa(contexto([loja(1)], [velha, nova1]), velha.id), /continua sendo a de 28\/12\/2026/);
  const pausada = contexto([loja(1, { pausa: { motivo: "Obra", retorno: null, em: HOJE } })], [velha, nova1]);
  assert.match(previa(pausada, nova1.id), /pausada, sem próxima data/);

  const enc = { C: { motivo: "Condenadas", em: "2026-12-20", faltaram: 1 } };
  const v1 = feita(1, "C", "2026-12-10", { maq: { C: 2 }, meta: { C: 6 } });
  const v2 = feita(1, "C", "2026-12-12", { maq: { C: 3 }, meta: { C: 6 } });
  const v3 = feita(1, "C", "2026-12-20", { maq: { C: 3 }, meta: { C: 6 }, enc });
  assert.match(previa(contexto([loja(1)], [v1, v2, v3]), v1.id), /encerramento .* deixa de valer.*Condenadas/);
});

test("reabrir é impedido por outra programação, loja pausada ou data do cadastro", () => {
  const errada = feita(1, "C", "2026-12-20");
  const outra = aberta(1, "C", "2027-03-01");
  const ctx = contexto([loja(1)], [errada, outra]);
  assert.equal(pvc.impedimentoReabrir(ctx, errada.id).aberta.id, outra.id);
  assert.deepEqual(campos(pvc.reabrirRealizada(ctx, errada.id, { data: "2027-01-05" })), ["registro"]);
  const pausada = contexto([loja(1, { pausa: { motivo: "Obra", retorno: null, em: HOJE } })], [errada]);
  assert.match(pvc.impedimentoReabrir(pausada, errada.id).texto, /pausada/);
  const doCadastro = feita(1, "C", "2026-10-01", { ini: true });
  assert.match(pvc.impedimentoReabrir(contexto([loja(1)], [doCadastro]), doCadastro.id).texto, /cadastro/);
  // restante de um ciclo mais novo não é desta visita
  const nova1 = feita(1, "C", "2026-12-28", { maq: { C: 4 }, meta: { C: 6 } });
  const resto = aberta(1, "C", "2027-01-05", { maq: { C: 2 }, rest: { C: 1 } });
  assert.equal(pvc.impedimentoReabrir(contexto([loja(1)], [errada, nova1, resto]), errada.id).aberta.id, resto.id);
});

test("reabrir com chamado fechado não pede conferência de novo", () => {
  const errada = feita(1, "C", "2026-12-20", { chamado: "1226-000001" });
  const ctx = contexto([loja(1)], [errada], { chamados: { "1226-000001": { encontrado: true, fechadoEm: "2026-12-20", cancelado: false } } });
  const depois = gravar(ctx, pvc.reabrirRealizada(ctx, errada.id, { data: "2027-01-05" }));
  assert.equal(pvc.pedeConferencia(depois, abertas(depois)[0]), false);
});

test("excluir: sai do histórico, o restante dela sai do calendário e a prévia mostra isso", () => {
  const antiga = feita(1, "C", "2026-10-01");
  const errada = feita(1, "C", "2026-12-20", { maq: { C: 4 }, meta: { C: 6 } });
  const resto = aberta(1, "C", "2027-01-05", { maq: { C: 2 }, rest: { C: 1 } });
  const ctx = contexto([loja(1)], [antiga, errada, resto]);
  const resultado = pvc.excluirRealizada(ctx, errada.id);
  const efeito = pvc.efeitoDesfazer(ctx, errada.id, resultado);
  assert.equal(efeito[0].tipo, "C");
  assert.match(efeito[0].texto, /continua sendo a de 01\/10\/2026; próxima prevista para 30\/12\/2026/);
  assert.match(efeito[1].texto, /05\/01\/2027, criada para o que faltou, sai do calendário/);
  const depois = gravar(ctx, resultado);
  assert.deepEqual(depois.registros.map((r) => r.id), [antiga.id]);
  assert.deepEqual(campos(pvc.excluirRealizada(depois, errada.id)), ["registro"]);
});

/* ───────────── início e fim ───────────── */

const umaLoja = (registros, extra) => contexto([loja(1, extra)], registros);

test("período: programa de vários dias, aparece em todos e conta uma vez só", () => {
  const vazio = umaLoja([]);
  const dados = { lojaId: "1", tipos: ["C", "A"], data: "2027-01-30", resp: "Ana", tel: TEL };
  const criada = pvc.criarProgramacao(vazio, { ...dados, fim: "2027-02-02" }, ids());
  assert.equal(criada.registro.fim, "2027-02-02");
  const ctx = gravar(vazio, criada);
  const todos = pvc.itensCalendario(ctx);
  for (const dia of ["2027-01-30", "2027-01-31", "2027-02-01", "2027-02-02"]) assert.equal(pvc.itensDoDia(todos, dia).length, 1, dia);
  assert.equal(pvc.itensDoDia(todos, "2027-01-29").length + pvc.itensDoDia(todos, "2027-02-03").length, 0);
  assert.deepEqual([pvc.resumoDoMes(todos, "2027-01").programadas, pvc.resumoDoMes(todos, "2027-02").programadas], [1, 0]);
  // os ciclos seguintes contam do fim
  assert.equal(itens(ctx, "projecao")[0].data, pvc.somarDias("2027-02-02", 90));
  // um dia só não grava `fim`
  for (const fim of [undefined, "", "2027-01-30"]) assert.ok(!("fim" in pvc.criarProgramacao(vazio, { ...dados, fim }, ids()).registro));
  for (const fim of ["2027-01-29", "2027-13-01", "2027-04-15"]) assert.deepEqual(campos(pvc.criarProgramacao(vazio, { ...dados, fim })), ["fim"], fim);
});

test("período: em andamento não vence; vence só depois do fim", () => {
  const estado = (data, fim) => {
    const ctx = umaLoja([aberta(1, "CA", data, { fim })]);
    const [e] = pvc.estadosDaLoja(ctx, ctx.lojas[0]);
    const [item] = pvc.listaProgramacoes(ctx);
    return [e.sit, item.situacao, e.falta, pvc.textoQuando(HOJE, e.proxima, e.fim)];
  };
  assert.deepEqual(estado("2026-12-27", "2026-12-30"), ["programada", "programada", 0, "em andamento, até 30/12"]);
  assert.deepEqual(estado("2026-12-27", HOJE), ["programada", "programada", 0, "em andamento, termina hoje"]);
  assert.deepEqual(estado("2026-12-20", "2026-12-28"), ["vencida", "vencida", -1, "venceu há 1 dia"]);
  assert.deepEqual(estado("2027-01-02", "2027-01-04"), ["programada", "programada", 4, "em 4 dias"]);
  const andamento = umaLoja([aberta(1, "CA", "2026-12-27", { fim: "2026-12-30" })]);
  assert.ok(pvc.linhaDoTempo(andamento, "1").futuro.some((e) => e.item?.situacao === "programada"));
  const itensAntigos = pvc.itensCalendario(umaLoja([aberta(1, "CA", "2026-11-28", { fim: "2026-12-02" })]));
  assert.deepEqual([pvc.pendentesAnteriores(itensAntigos, "2026-12").length, pvc.pendentesAnteriores(itensAntigos, "2027-01").length], [0, 1]);
});

test("período: remarcar e editar mantêm a duração, mudam só o fim e deixam rastro", () => {
  const prog = aberta(1, "CA", "2027-01-05", { fim: "2027-01-07" });
  const ctx = umaLoja([prog]);
  const { registro: movida } = pvc.remarcarProgramacao(ctx, prog.id, { data: "2027-01-12", motivo: "Obra" });
  assert.deepEqual([movida.data, movida.fim], ["2027-01-12", "2027-01-14"]);
  assert.deepEqual(movida.mud, [{ de: "2027-01-05", para: "2027-01-12", em: HOJE, motivo: "Obra", deFim: "2027-01-07", paraFim: "2027-01-14" }]);
  assert.equal(pvc.remarcarProgramacao(ctx, prog.id, { data: "2027-01-05", fim: "2027-01-09" }).registro.fim, "2027-01-09");
  assert.ok(!("fim" in pvc.remarcarProgramacao(ctx, prog.id, { data: "2027-01-05", fim: "" }).registro));
  assert.deepEqual(campos(pvc.remarcarProgramacao(ctx, prog.id, { data: "2027-01-05", fim: "2027-01-07" })), ["data"]);

  // em andamento: muda telefone ou estica o fim sem mexer no início, que já passou
  const andando = aberta(1, "CA", "2026-12-27", { fim: "2026-12-30" });
  const agora = umaLoja([andando]);
  assert.deepEqual(pvc.editarProgramacao(agora, andando.id, { obs: "Portão 2" }).erros, []);
  const esticada = pvc.editarProgramacao(agora, andando.id, { fim: "2027-01-03" });
  assert.deepEqual([esticada.registro.data, esticada.registro.fim, esticada.remarcada], ["2026-12-27", "2027-01-03", true]);
  assert.deepEqual(campos(pvc.editarProgramacao(agora, andando.id, { fim: "2026-12-28" })), ["fim"]);
  const soFim = pvc.conferirNaoFeita(agora, andando.id, { data: "", fim: "2027-01-20" }).registro;
  assert.deepEqual([soFim.data, soFim.fim], [andando.data, "2027-01-20"]);
  const conferida = pvc.conferirNaoFeita(agora, andando.id, { data: "2027-01-10" }).registro;
  assert.deepEqual([conferida.data, conferida.fim], ["2027-01-10", "2027-01-13"]);
});

test("período: concluir guarda início e fim reais e a próxima conta do fim; reabrir devolve os programados", () => {
  const prog = aberta(1, "CA", "2026-12-20", { fim: "2026-12-23" });
  const ctx = umaLoja([prog]);
  const feitaEm = (dados) => pvc.concluirProgramacao(ctx, prog.id, { maq: { C: 6, A: 4 }, ...dados }, ids());
  const depois = gravar(ctx, feitaEm({ inicio: "2026-12-21", data: "2026-12-24" }));
  const [r] = depois.registros;
  assert.deepEqual([r.inicio, r.data, "fim" in r, r.plano.data, r.plano.fim], ["2026-12-21", "2026-12-24", false, "2026-12-20", "2026-12-23"]);
  assert.equal(pvc.estadoDoTipo(depois, depois.lojas[0], "C").limite, pvc.somarDias("2026-12-24", 90));
  // sem informar o início, vale o programado; em branco, um dia só
  assert.equal(feitaEm({ data: "2026-12-24" }).corpo.registros[0].inicio, "2026-12-20");
  assert.ok(!("inicio" in feitaEm({ inicio: "", data: "2026-12-24" }).corpo.registros[0]));
  assert.deepEqual(campos(feitaEm({ inicio: "2026-12-25", data: "2026-12-24" })), ["inicio"]);
  assert.deepEqual(campos(feitaEm({ inicio: "2026-08-01", data: "2026-12-24" })), ["inicio"]);
  // corrigir outra coisa não perde o início
  assert.equal(pvc.corrigirRealizada(depois, r.id, { obs: "ok" }).registro.inicio, "2026-12-21");

  const { versao, ...voltou } = abertas(gravar(depois, pvc.reabrirRealizada(depois, r.id)))[0];
  const { versao: _v, ...era } = prog;
  assert.deepEqual(voltou, era);
  const outra = pvc.reabrirRealizada(depois, r.id, { data: "2027-01-05" }).registro;
  assert.deepEqual([outra.data, outra.fim, "inicio" in outra], ["2027-01-05", "2027-01-08", false]);
});

test("período: o que faltou continua com início e fim, e avisos olham o período inteiro", () => {
  const prog = aberta(1, "CA", "2027-01-05", { fim: "2027-01-07" });
  const ctx = contexto([loja(1), loja(2)], [prog]);
  const depois = gravar(ctx, pvc.concluirProgramacao(ctx, prog.id, { data: HOJE, maq: { C: 6, A: 0 } }, ids()));
  assert.deepEqual([abertas(depois)[0].tipos, abertas(depois)[0].data, abertas(depois)[0].fim], [["A"], "2027-01-05", "2027-01-07"]);
  const codigos = (dados) => pvc.avisosData(ctx, { resp: "Ana", lojaId: "2", ...dados }).map((a) => a.codigo);
  assert.deepEqual(codigos({ data: "2027-01-07" }), ["mesmo-dia"]);
  assert.deepEqual(codigos({ data: "2027-01-08" }), []);
  assert.deepEqual(codigos({ data: "2026-12-31", fim: "2027-01-05", limite: "2027-01-04" }), ["fim-de-semana", "feriado", "passa-prazo", "mesmo-dia"]);
  assert.deepEqual(
    [pvc.textoPeriodo("2027-01-05", "2027-01-07"), pvc.textoPeriodo("2026-12-30", "2027-01-02"), pvc.textoPeriodo("2027-01-05", "2027-01-05"), pvc.textoPeriodo("2027-01-05", "2027-01-07", { curto: true })],
    ["05/01 a 07/01/2027", "30/12/2026 a 02/01/2027", "05/01/2027", "05/01 a 07/01"]
  );
});

test("reabrir: programação nova para o que faltou também completa ou avisa, e o encerramento perdido aparece", () => {
  // registro antigo, sem plano, e um restante programado à mão depois
  const errada = feita(1, "C", "2026-12-20", { maq: { C: 4 }, meta: { C: 6 }, obs: "Filtro sujo", custo: { C: { mo: 30, mat: null } } });
  const resto = aberta(1, "C", "2027-01-15", { maq: { C: 2 }, rest: { C: 1 }, chamado: "1226-000009", obs: "Filtro sujo na doca", custo: { C: { mo: 80, mat: 20 } } });
  const ctx = umaLoja([errada, resto]);
  assert.equal(pvc.sugestaoReabrir(ctx, errada.id).obs, "Filtro sujo na doca");
  const { registro: r, trocas } = pvc.reabrirRealizada(ctx, errada.id, { data: "2027-01-05" });
  assert.deepEqual([r.chamado, r.custo.C], ["1226-000009", { mo: 30, mat: 20 }]);
  assert.deepEqual(trocas, ["Custo estimado de R$ 80,00 em climatizador, informado para o que faltou", "Data 15/01/2027, marcada para o que faltou"]);

  const encerrada = feita(1, "C", "2026-12-20", { maq: { C: 4 }, meta: { C: 6 }, enc: { C: { motivo: "Condenadas", em: "2026-12-21", faltaram: 2 } } });
  assert.match(pvc.reabrirRealizada(umaLoja([encerrada]), encerrada.id, { data: "2027-01-05" }).trocas[0], /^Encerramento de climatizador em 21\/12\/2026.*Condenadas/);
});

test("período: completar o fim não conta como remarcação; no dia, quem começa vem antes; faixa mostra o que continua", () => {
  const r = aberta(1, "CA", "2027-01-05");
  const completa = pvc.remarcarProgramacao(umaLoja([r]), r.id, { data: "2027-01-05", fim: "2027-01-07" }).registro;
  assert.deepEqual([completa.data, completa.fim, completa.mud], ["2027-01-05", "2027-01-07", undefined]);
  const comMotivo = pvc.remarcarProgramacao(umaLoja([r]), r.id, { data: "2027-01-05", fim: "2027-01-07", motivo: "Obra" }).registro;
  assert.equal(comMotivo.mud.length, 1);

  const item = (nome, inicio, fim) => ({ loja: { id: nome, nome }, situacao: "programada", inicio, data: inicio, fim });
  const itens = [item("A", "2026-12-30", "2027-01-02"), item("B", "2027-01-02", "2027-01-02")];
  assert.deepEqual(pvc.itensDoDia(itens, "2027-01-02").map((i) => i.loja.nome), ["B", "A"]);
  assert.deepEqual(pvc.faixaDeMeses(itens, "2026-12", 3).map((m) => [m.programadas, m.continuam]), [[1, 0], [1, 1], [0, 0]]);
});
