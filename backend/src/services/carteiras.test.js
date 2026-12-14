import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aplicarBaixa,
  chamadosEmCarteiraAberta,
  contarResultados,
  detectarDuplicidade,
  ehDevolvido,
  mesclarObservacao,
  montarCarteira,
  normalizarCarteira,
  normalizarEntradaEquipe,
  ordenarItensCarteira,
  proximoNumero,
  textoObservacaoItem,
  usoDosVeiculos,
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


test("validarNovaCarteira aponta equipe vazia, data inválida e lista vazia", () => {
  const tecnicos = new Map([["Ana", "Elétrica"]]);
  assert.deepEqual(
    validarNovaCarteira(
      { loja: "Loja 1", equipe: ["Ana"], responsavel: "Ana", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Alta" }] },
      tecnicos
    ),
    []
  );
  const erros = validarNovaCarteira({ loja: "", equipe: [], responsavel: null, dataVisita: "15/12", itens: [] }, tecnicos);
  assert.deepEqual(erros, [
    "Loja é obrigatória",
    "Escolha ao menos um técnico",
    "Data da visita inválida",
    "Selecione ao menos uma atividade",
  ]);
  const errosItem = validarNovaCarteira(
    { loja: "L", equipe: ["Ana"], responsavel: "Ana", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Urgente" }] },
    tecnicos
  );
  assert.match(errosItem[0], /Urgência inválida/);
});

test("validarNovaCarteira valida membros, duplicidade e responsável da equipe", () => {
  const tecnicos = new Map([["Ana", "Elétrica"], ["João", "Civil"]]);
  const base = { loja: "L", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Alta" }] };
  assert.deepEqual(validarNovaCarteira({ ...base, equipe: ["Ana", "João"], responsavel: "João" }, tecnicos), []);
  assert.deepEqual(validarNovaCarteira({ ...base, equipe: ["Ana", "Zé"], responsavel: "Ana" }, tecnicos), [
    'Técnico "Zé" não existe no PCM ou não tem grupo definido',
  ]);
  assert.deepEqual(validarNovaCarteira({ ...base, equipe: ["Ana", "Ana"], responsavel: "Ana" }, tecnicos), [
    "Técnico Ana repetido na equipe",
  ]);
  assert.deepEqual(validarNovaCarteira({ ...base, equipe: ["Ana"], responsavel: "João" }, tecnicos), [
    "O responsável precisa fazer parte da equipe",
  ]);
});

test("validarNovaCarteira valida o veículo (existe e ativo); sem veículo é permitido", () => {
  const tecnicos = new Map([["Ana", "Elétrica"]]);
  const veiculos = [{ id: "VEI-1", ativo: true }, { id: "VEI-2", ativo: false }];
  const base = { loja: "L", equipe: ["Ana"], responsavel: "Ana", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Alta" }] };
  assert.deepEqual(validarNovaCarteira({ ...base, veiculoId: "VEI-1" }, tecnicos, veiculos), []);
  assert.deepEqual(validarNovaCarteira({ ...base, veiculoId: null }, tecnicos, veiculos), []);
  assert.deepEqual(validarNovaCarteira({ ...base, veiculoId: "VEI-2" }, tecnicos, veiculos), ["Veículo VEI-2 está inativo"]);
  assert.deepEqual(validarNovaCarteira({ ...base, veiculoId: "VEI-9" }, tecnicos, veiculos), ["Veículo VEI-9 não encontrado"]);
});

test("normalizarEntradaEquipe aceita o formato antigo (tecnico) e o novo (equipe/responsavel)", () => {
  assert.deepEqual(normalizarEntradaEquipe({ loja: "L", tecnico: "Ana" }), { loja: "L", tecnico: "Ana", equipe: ["Ana"], responsavel: "Ana" });
  assert.deepEqual(normalizarEntradaEquipe({ equipe: ["Ana", "João"], responsavel: "João" }), { equipe: ["Ana", "João"], responsavel: "João" });
  assert.deepEqual(normalizarEntradaEquipe({ equipe: ["Ana"] }), { equipe: ["Ana"], responsavel: "Ana" });
  assert.deepEqual(normalizarEntradaEquipe({}), { equipe: [], responsavel: null });
});

test("montarCarteira usa a data da visita como prazo padrão, grava equipe, responsável e snapshot do veículo", () => {
  const chamadoPorCodigo = new Map([["A", { Chave: 10, Assunto: "Ar-condicionado", especialidade: "Refrigeração", NomeStatus: "Peça Enviada para Loja" }]]);
  const carteira = montarCarteira(
    {
      loja: "Loja 1",
      equipe: ["Ana", "João"],
      responsavel: "Ana",
      dataVisita: "2026-12-15",
      orientacoes: " chegar cedo ",
      itens: [{ codChamado: "A", urgencia: "Alta" }],
    },
    {
      id: "CT-2026-0001",
      grupo: "Elétrica",
      chamadoPorCodigo,
      veiculo: { id: "VEI-1", placa: "ABC1234", modelo: "Strada", area: "Ambas", ativo: true },
      agoraIso: "2026-12-14T00:00:00.000Z",
    }
  );
  assert.equal(carteira.situacao, "Emitida");
  assert.equal(carteira.emCampo, false);
  assert.deepEqual(carteira.equipe, ["Ana", "João"]);
  assert.equal(carteira.responsavel, "Ana");
  assert.equal(carteira.tecnico, "Ana");
  assert.deepEqual(carteira.veiculo, { id: "VEI-1", placa: "ABC1234", modelo: "Strada" });
  assert.equal(carteira.orientacoes, "chegar cedo");
  assert.equal(carteira.itens[0].prazo, "2026-12-15");
  assert.equal(carteira.itens[0].statusNaEmissao, "Peça Enviada para Loja");
  assert.equal(carteira.itens[0].chave, 10);
  assert.equal(carteira.itens[0].resultado, null);
  assert.equal(carteira.itens[0].devolvidoEm, null);
});

test("montarCarteira sem veículo grava null", () => {
  const carteira = montarCarteira(
    { loja: "L", equipe: ["Ana"], responsavel: "Ana", dataVisita: "2026-12-15", itens: [] },
    { id: "CT-2026-0002", grupo: "Elétrica", chamadoPorCodigo: new Map() }
  );
  assert.equal(carteira.veiculo, null);
});

test("normalizarCarteira converte o formato antigo e preserva o novo", () => {
  const antiga = normalizarCarteira({ id: "CT-1", tecnico: "Ana", situacao: "Em campo", itens: [] });
  assert.deepEqual(antiga.equipe, ["Ana"]);
  assert.equal(antiga.responsavel, "Ana");
  assert.equal(antiga.tecnico, "Ana");
  assert.equal(antiga.veiculo, null);
  assert.equal(antiga.emCampo, true);

  const emitida = normalizarCarteira({ id: "CT-2", tecnico: "Bia", situacao: "Emitida", itens: [] });
  assert.equal(emitida.emCampo, false);

  const nova = normalizarCarteira({ id: "CT-3", equipe: ["Ana", "João"], responsavel: "João", veiculo: { id: "VEI-1" }, emCampo: false, itens: [] });
  assert.equal(nova.tecnico, "João");
  assert.deepEqual(nova.veiculo, { id: "VEI-1" });
  assert.equal(nova.emCampo, false);
});

test("ehDevolvido: Pendente e Não executado", () => {
  assert.equal(ehDevolvido({ resultado: "Pendente" }), true);
  assert.equal(ehDevolvido({ resultado: "Não executado" }), true);
  assert.equal(ehDevolvido({ resultado: "Concluído" }), false);
  assert.equal(ehDevolvido({ resultado: null }), false);
});

test("textoObservacaoItem cita a equipe só quando há 2+ técnicos", () => {
  assert.equal(textoObservacaoItem(["Ana"], "levar escada"), "levar escada");
  assert.equal(textoObservacaoItem(["Ana", "João"], ""), "Equipe: Ana, João");
  assert.equal(textoObservacaoItem(["Ana", "João"], " levar escada "), "Equipe: Ana, João · levar escada");
  assert.equal(textoObservacaoItem(["Ana"], undefined), "");
});

test("usoDosVeiculos: mesma data, só carteiras com item ativo ainda aberto no Desk", () => {
  const abertos = new Set(["A", "B", "D"]);
  const carteiras = [
    { id: "CT-1", loja: "Loja 1", dataVisita: "2026-12-15", veiculo: { id: "VEI-1" }, itens: [item("A")] },
    { id: "CT-2", loja: "Loja 2", dataVisita: "2026-12-15", veiculo: { id: "VEI-1" }, itens: [item("B")] },
    { id: "CT-3", loja: "Loja 3", dataVisita: "2026-12-16", veiculo: { id: "VEI-1" }, itens: [item("D")] },
    { id: "CT-4", loja: "Loja 4", dataVisita: "2026-12-15", veiculo: { id: "VEI-2" }, itens: [item("C")] },
    { id: "CT-5", loja: "Loja 5", dataVisita: "2026-12-15", veiculo: { id: "VEI-3" }, itens: [item("D", { resultado: "Pendente" })] },
    { id: "CT-6", loja: "Loja 6", dataVisita: "2026-12-15", veiculo: null, itens: [item("A")] },
  ];
  const uso = usoDosVeiculos(carteiras, "2026-12-15", abertos);
  assert.deepEqual(uso.get("VEI-1"), [{ id: "CT-1", loja: "Loja 1" }, { id: "CT-2", loja: "Loja 2" }]);
  assert.equal(uso.has("VEI-2"), false, "CT-4 já concluída (C não está aberto)");
  assert.equal(uso.has("VEI-3"), false, "CT-5 só tem item devolvido");
});
