import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aplicarBaixa,
  chamadosEmCarteiraAberta,
  contarResultados,
  detectarDuplicidade,
  mesclarObservacao,
  montarCarteira,
  ordenarItensCarteira,
  proximoNumero,
  validarNovaCarteira,
} from "./carteiras.js";

function item(codChamado, extra = {}) {
  return { codChamado, urgencia: "Média", statusNaEmissao: "Em atendimento", resultado: null, motivo: "", ...extra };
}

test("proximoNumero começa em 0001 no ano sem carteiras", () => {
  assert.equal(proximoNumero([], 2026), "CT-2026-0001");
});

test("proximoNumero usa o maior número do ano (não a quantidade) e ignora outros anos", () => {
  const carteiras = [{ id: "CT-2026-0001" }, { id: "CT-2026-0007" }, { id: "CT-2025-0042" }];
  assert.equal(proximoNumero(carteiras, 2026), "CT-2026-0008");
  assert.equal(proximoNumero(carteiras, 2027), "CT-2027-0001");
});

test("ordenarItensCarteira: urgência, depois peça na loja, depois dias em aberto desc", () => {
  const itens = [
    item("A", { urgencia: "Baixa", diasEmAberto: 90 }),
    item("B", { urgencia: "Alta", diasEmAberto: 5 }),
    item("C", { urgencia: "Alta", diasEmAberto: 30 }),
    item("D", { urgencia: "Alta", diasEmAberto: 1, statusNaEmissao: "Peça Enviada para Loja" }),
    item("E", { urgencia: "Crítica", diasEmAberto: 2 }),
  ];
  const ordenados = ordenarItensCarteira(itens);
  assert.deepEqual(ordenados.map((i) => i.codChamado), ["E", "D", "C", "B", "A"]);
  assert.equal(itens[0].codChamado, "A", "não muta o array de entrada");
});

test("chamadosEmCarteiraAberta ignora carteiras baixadas", () => {
  const carteiras = [
    { id: "CT-2026-0001", tecnico: "Ana", situacao: "Emitida", itens: [item("X")] },
    { id: "CT-2026-0002", tecnico: "Bia", situacao: "Baixada", itens: [item("Y")] },
    { id: "CT-2026-0003", tecnico: "Caio", situacao: "Em campo", itens: [item("Z")] },
  ];
  const mapa = chamadosEmCarteiraAberta(carteiras);
  assert.deepEqual(mapa.get("X"), { id: "CT-2026-0001", tecnico: "Ana" });
  assert.equal(mapa.has("Y"), false);
  assert.deepEqual(mapa.get("Z"), { id: "CT-2026-0003", tecnico: "Caio" });
});

test("detectarDuplicidade lista só os códigos que já estão em carteira não baixada", () => {
  const carteiras = [{ id: "CT-2026-0001", tecnico: "Ana", situacao: "Em campo", itens: [item("X")] }];
  assert.deepEqual(detectarDuplicidade(carteiras, ["X", "W"]), [{ codChamado: "X", id: "CT-2026-0001", tecnico: "Ana" }]);
  assert.deepEqual(detectarDuplicidade(carteiras, ["W"]), []);
});

test("mesclarObservacao preserva a existente, acrescenta a marcação e não duplica", () => {
  assert.equal(mesclarObservacao("", "CT-2026-0001", "levar escada"), "[CT-2026-0001] levar escada");
  assert.equal(mesclarObservacao("cliente cobrando", "CT-2026-0001", "levar escada"), "cliente cobrando | [CT-2026-0001] levar escada");
  const ja = "cliente cobrando | [CT-2026-0001] levar escada";
  assert.equal(mesclarObservacao(ja, "CT-2026-0001", "levar escada"), ja);
  assert.equal(mesclarObservacao("cliente cobrando", "CT-2026-0001", "   "), "cliente cobrando");
  assert.equal(mesclarObservacao(null, "CT-2026-0001", ""), "");
});

test("aplicarBaixa parcial mantém a situação; completa vira Baixada com baixadaEm", () => {
  const carteira = { id: "CT-2026-0001", situacao: "Em campo", baixadaEm: null, itens: [item("A"), item("B")] };

  const parcial = aplicarBaixa(carteira, [{ codChamado: "A", resultado: "Concluído", motivo: "ignorado" }], "2026-12-14T10:00:00.000Z");
  assert.equal(parcial.situacao, "Em campo");
  assert.equal(parcial.baixadaEm, null);
  assert.equal(parcial.itens[0].resultado, "Concluído");
  assert.equal(parcial.itens[0].motivo, "", "concluído não guarda motivo");
  assert.equal(carteira.itens[0].resultado, null, "não muta a carteira original");

  const completa = aplicarBaixa(
    parcial,
    [{ codChamado: "B", resultado: "Pendente", motivo: " Sem peça " }],
    "2026-12-14T11:00:00.000Z"
  );
  assert.equal(completa.situacao, "Baixada");
  assert.equal(completa.baixadaEm, "2026-12-14T11:00:00.000Z");
  assert.equal(completa.itens[1].motivo, "Sem peça");
});

test("aplicarBaixa descarta resultado inválido", () => {
  const carteira = { id: "X", situacao: "Emitida", baixadaEm: null, itens: [item("A")] };
  const depois = aplicarBaixa(carteira, [{ codChamado: "A", resultado: "Talvez" }]);
  assert.equal(depois.itens[0].resultado, null);
  assert.equal(depois.situacao, "Emitida");
});

test("contarResultados", () => {
  const c = contarResultados([
    item("A", { resultado: "Concluído" }),
    item("B", { resultado: "Pendente" }),
    item("C", { resultado: "Não executado" }),
    item("D"),
  ]);
  assert.deepEqual(c, { total: 4, concluidos: 1, pendentes: 1, naoExecutados: 1, semResultado: 1 });
});

test("validarNovaCarteira aponta técnico sem grupo, urgência inválida e lista vazia", () => {
  const tecnicos = new Map([["Ana", "Elétrica"]]);
  assert.deepEqual(
    validarNovaCarteira({ loja: "Loja 1", tecnico: "Ana", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Alta" }] }, tecnicos),
    []
  );
  const erros = validarNovaCarteira({ loja: "", tecnico: "Zé", dataVisita: "15/12", itens: [] }, tecnicos);
  assert.equal(erros.length, 4);
  const errosItem = validarNovaCarteira(
    { loja: "L", tecnico: "Ana", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Urgente" }] },
    tecnicos
  );
  assert.match(errosItem[0], /Urgência inválida/);
});

test("montarCarteira usa a data da visita como prazo padrão e copia dados do chamado", () => {
  const chamadoPorCodigo = new Map([["A", { Chave: 10, Assunto: "Ar-condicionado", especialidade: "Refrigeração", NomeStatus: "Peça Enviada para Loja" }]]);
  const carteira = montarCarteira(
    { loja: "Loja 1", tecnico: "Ana", dataVisita: "2026-12-15", orientacoes: " chegar cedo ", itens: [{ codChamado: "A", urgencia: "Alta" }] },
    { id: "CT-2026-0001", grupo: "Elétrica", chamadoPorCodigo, agoraIso: "2026-12-14T00:00:00.000Z" }
  );
  assert.equal(carteira.situacao, "Emitida");
  assert.equal(carteira.orientacoes, "chegar cedo");
  assert.equal(carteira.itens[0].prazo, "2026-12-15");
  assert.equal(carteira.itens[0].statusNaEmissao, "Peça Enviada para Loja");
  assert.equal(carteira.itens[0].chave, 10);
  assert.equal(carteira.itens[0].resultado, null);
});
