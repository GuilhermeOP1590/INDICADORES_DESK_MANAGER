import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aplicarBaixa,
  chamadosEmCarteiraAberta,
  contarResultados,
  derivarSituacao,
  detectarDuplicidade,
  ehDevolvido,
  itensDeOutraLoja,
  mesclarObservacao,
  montarCarteira,
  normalizarCarteira,
  itensReativadosEmConflito,
  itensRecemDevolvidos,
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

test("chamadosEmCarteiraAberta: só itens ativos (não devolvidos) com chamado aberto", () => {
  const abertos = new Set(["X", "Y", "Z", "W"]);
  const carteiras = [
    normalizarCarteira({ id: "CT-2026-0001", tecnico: "Ana", itens: [item("X")] }),
    normalizarCarteira({ id: "CT-2026-0002", tecnico: "Bia", itens: [item("Y", { resultado: "Pendente" })] }),
    normalizarCarteira({ id: "CT-2026-0003", tecnico: "Caio", itens: [item("Z", { resultado: "Concluído" })] }),
    normalizarCarteira({ id: "CT-2026-0004", tecnico: "Davi", itens: [item("F")] }),
  ];
  const mapa = chamadosEmCarteiraAberta(carteiras, abertos);
  assert.deepEqual(mapa.get("X"), { id: "CT-2026-0001", tecnico: "Ana" });
  assert.equal(mapa.has("Y"), false, "devolvido fica livre");
  assert.deepEqual(mapa.get("Z"), { id: "CT-2026-0003", tecnico: "Caio" }, "baixa Concluído sem fechar no Desk ainda prende");
  assert.equal(mapa.has("F"), false, "chamado já fechado no Desk");
});

test("detectarDuplicidade lista só os códigos presos em outra carteira", () => {
  const abertos = new Set(["X", "W"]);
  const carteiras = [normalizarCarteira({ id: "CT-2026-0001", tecnico: "Ana", itens: [item("X")] })];
  assert.deepEqual(detectarDuplicidade(carteiras, ["X", "W"], abertos), [{ codChamado: "X", id: "CT-2026-0001", tecnico: "Ana" }]);
  assert.deepEqual(detectarDuplicidade(carteiras, ["W"], abertos), []);
});

test("mesclarObservacao preserva a existente, acrescenta a marcação e não duplica", () => {
  assert.equal(mesclarObservacao("", "CT-2026-0001", "levar escada"), "[CT-2026-0001] levar escada");
  assert.equal(mesclarObservacao("cliente cobrando", "CT-2026-0001", "levar escada"), "cliente cobrando | [CT-2026-0001] levar escada");
  const ja = "cliente cobrando | [CT-2026-0001] levar escada";
  assert.equal(mesclarObservacao(ja, "CT-2026-0001", "levar escada"), ja);
  assert.equal(mesclarObservacao("cliente cobrando", "CT-2026-0001", "   "), "cliente cobrando");
  assert.equal(mesclarObservacao(null, "CT-2026-0001", ""), "");
});

test("aplicarBaixa grava resultado/motivo, marca devolvidoEm e não mexe na situação", () => {
  const carteira = { id: "CT-2026-0001", situacao: "Emitida", emCampo: true, itens: [item("A"), item("B")] };

  const depois = aplicarBaixa(
    carteira,
    [
      { codChamado: "A", resultado: "Concluído", motivo: "ignorado" },
      { codChamado: "B", resultado: "Pendente", motivo: " Sem peça " },
    ],
    "2026-12-14T11:00:00.000Z"
  );
  assert.equal(depois.situacao, "Emitida");
  assert.equal(depois.emCampo, true);
  assert.equal(depois.itens[0].resultado, "Concluído");
  assert.equal(depois.itens[0].motivo, "", "concluído não guarda motivo");
  assert.equal(depois.itens[0].devolvidoEm, null);
  assert.equal(depois.itens[1].motivo, "Sem peça");
  assert.equal(depois.itens[1].devolvidoEm, "2026-12-14T11:00:00.000Z");
  assert.equal(carteira.itens[1].resultado, null, "não muta a carteira original");

  const denovo = aplicarBaixa(depois, [{ codChamado: "B", resultado: "Não executado", motivo: "Outro" }], "2026-12-15T00:00:00.000Z");
  assert.equal(denovo.itens[1].devolvidoEm, "2026-12-14T11:00:00.000Z", "continua devolvido: mantém a data original");

  const reativado = aplicarBaixa(denovo, [{ codChamado: "B", resultado: "Concluído" }]);
  assert.equal(reativado.itens[1].devolvidoEm, null);
});

test("aplicarBaixa descarta resultado inválido", () => {
  const carteira = { id: "X", itens: [item("A")] };
  const depois = aplicarBaixa(carteira, [{ codChamado: "A", resultado: "Talvez" }]);
  assert.equal(depois.itens[0].resultado, null);
  assert.equal(depois.itens[0].devolvidoEm, null);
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
  assert.equal("situacao" in carteira, false);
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

test("derivarSituacao: Pendente → Em andamento → Concluída", () => {
  const base = { id: "CT-1", emCampo: false, itens: [item("A"), item("B")] };
  const todosAbertos = new Set(["A", "B"]);

  assert.deepEqual(derivarSituacao(base, todosAbertos), {
    situacao: "Pendente",
    progresso: { total: 2, ativos: 2, resolvidos: 0, devolvidos: 0 },
  });
  assert.equal(derivarSituacao({ ...base, emCampo: true }, todosAbertos).situacao, "Em andamento");
  assert.equal(derivarSituacao(base, new Set(["B"])).situacao, "Em andamento", "um resolvido no Desk");
  assert.equal(
    derivarSituacao({ ...base, itens: [item("A", { resultado: "Concluído" }), item("B")] }, todosAbertos).situacao,
    "Em andamento",
    "baixa registrada, ainda aberto no Desk"
  );
  assert.deepEqual(derivarSituacao(base, new Set()), {
    situacao: "Concluída",
    progresso: { total: 2, ativos: 2, resolvidos: 2, devolvidos: 0 },
  });
});

test("derivarSituacao: devolvidos não seguram a conclusão; todos devolvidos = Concluída", () => {
  const umDevolvido = { id: "CT-1", emCampo: false, itens: [item("A"), item("B", { resultado: "Pendente" })] };
  assert.deepEqual(derivarSituacao(umDevolvido, new Set(["B"])), {
    situacao: "Concluída",
    progresso: { total: 2, ativos: 1, resolvidos: 1, devolvidos: 1 },
  });
  assert.equal(derivarSituacao(umDevolvido, new Set(["A", "B"])).situacao, "Em andamento");

  const todosDevolvidos = { id: "CT-2", emCampo: true, itens: [item("A", { resultado: "Pendente" }), item("B", { resultado: "Não executado" })] };
  assert.deepEqual(derivarSituacao(todosDevolvidos, new Set(["A", "B"])), {
    situacao: "Concluída",
    progresso: { total: 2, ativos: 0, resolvidos: 0, devolvidos: 2 },
  });
});

test("derivarSituacao: carteira sem itens fica Pendente", () => {
  assert.equal(derivarSituacao({ id: "CT-1", emCampo: false, itens: [] }, new Set()).situacao, "Pendente");
});

test("itensRecemDevolvidos: só os que passaram a devolvido nesta baixa", () => {
  const antes = { itens: [item("A"), item("B", { resultado: "Pendente" }), item("C")] };
  const depois = {
    itens: [item("A", { resultado: "Não executado" }), item("B", { resultado: "Pendente" }), item("C", { resultado: "Concluído" })],
  };
  assert.deepEqual(itensRecemDevolvidos(antes, depois).map((i) => i.codChamado), ["A"]);
});

test("itensReativadosEmConflito: devolvido → Concluído recusado se o chamado já está em outra carteira", () => {
  const abertos = new Set(["A", "B"]);
  const carteira = normalizarCarteira({ id: "CT-1", tecnico: "Ana", itens: [item("A", { resultado: "Pendente" }), item("B", { resultado: "Pendente" })] });
  const outras = [normalizarCarteira({ id: "CT-2", tecnico: "Bia", itens: [item("A")] })];

  assert.deepEqual(
    itensReativadosEmConflito(carteira, [{ codChamado: "A", resultado: "Concluído" }, { codChamado: "B", resultado: "Concluído" }], outras, abertos),
    [{ codChamado: "A", id: "CT-2", tecnico: "Bia" }]
  );
  assert.deepEqual(
    itensReativadosEmConflito(carteira, [{ codChamado: "A", resultado: "Não executado" }], outras, abertos),
    [],
    "continuar devolvido não é reativação"
  );
});

test("carteira legada Baixada: itens Pendente/Não executado contam como devolvidos e ficam livres", () => {
  const abertos = new Set(["A", "B", "C"]);
  const legada = normalizarCarteira({
    id: "CT-2025-0009",
    tecnico: "Ana",
    situacao: "Baixada",
    baixadaEm: "2025-12-01T00:00:00.000Z",
    itens: [item("A", { resultado: "Pendente" }), item("B", { resultado: "Não executado" }), item("C", { resultado: "Concluído" })],
  });
  assert.equal(legada.emCampo, false);
  const mapa = chamadosEmCarteiraAberta([legada], abertos);
  assert.equal(mapa.has("A"), false);
  assert.equal(mapa.has("B"), false);
  assert.deepEqual(mapa.get("C"), { id: "CT-2025-0009", tecnico: "Ana" });
  assert.deepEqual(derivarSituacao(legada, abertos), {
    situacao: "Em andamento",
    progresso: { total: 3, ativos: 1, resolvidos: 0, devolvidos: 2 },
  });
  assert.equal(derivarSituacao(legada, new Set(["A", "B"])).situacao, "Concluída");
});

test("itensDeOutraLoja aponta só os itens cujo chamado é de outra loja", () => {
  const porCodigo = new Map([
    ["A", { CodChamado: "A", cliente: "Loja 1" }],
    ["B", { CodChamado: "B", cliente: "Loja 2" }],
    ["C", { CodChamado: "C", cliente: null }],
  ]);
  const itens = [{ codChamado: "A" }, { codChamado: "B" }, { codChamado: "C" }, { codChamado: "X" }];
  assert.deepEqual(itensDeOutraLoja(itens, porCodigo, "Loja 1"), ["B", "C"]);
  assert.deepEqual(itensDeOutraLoja([{ codChamado: "A" }], porCodigo, "Loja 1"), []);
});
