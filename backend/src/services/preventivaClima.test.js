import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  CHAVE_CONFIG,
  MENSAGEM_CONFLITO,
  PREFIXO_LOJA,
  PREFIXO_REGISTRO,
  aceitaCPadrao,
  criarRepositorioMemoria,
  criarRepositorioSupabase,
  criarServicoPreventivaClima,
  dataValida,
  incluidaPadrao,
  normalizarConfig,
} from "./preventivaClima.js";

const HOJE = "2026-12-29";
const CLIENTES = [
  { id: "10", nome: "LOJA MG", razaoSocial: "MULTICOM ATACADO E VAREJO", uf: "MG", ativo: true },
  { id: "11", nome: "LOJA BA", razaoSocial: "MULTICOM ATACADO E VAREJO", uf: "BA", ativo: true },
  { id: "32", nome: "CD BAHIA", razaoSocial: "MULTICOM DISTRIBUIÇÃO", uf: "BA", ativo: true },
  { id: "50", nome: "FORNECEDOR", razaoSocial: "ACME LTDA", uf: "MG", ativo: true },
];
const USUARIOS = {
  clientePorUsuario: new Map([[1, "LOJA MG"], [2, "LOJA BA"]]),
  codigoClientePorUsuario: new Map([[1, 10], [2, 11]]),
};
const CHAMADOS = [
  { CodChamado: "1226-000001", NomeStatus: "Resolvido", DataCriacao: "2026-12-01", DataFinalizacao: "2026-12-05", ChaveUsuario: 1 },
  { CodChamado: "1226-000002", NomeStatus: "Cancelado", DataCriacao: "2026-12-02", DataFinalizacao: "2026-12-06", ChaveUsuario: 2 },
  { CodChamado: "1226-000003", NomeStatus: "Em andamento", DataCriacao: "2026-12-03", DataFinalizacao: "0000-00-00", ChaveUsuario: 1 },
];

function montar(opcoes = {}) {
  const repositorio = opcoes.repositorio ?? criarRepositorioMemoria(opcoes.linhas);
  const servico = criarServicoPreventivaClima({
    repositorio,
    carregarClientes: async () => CLIENTES,
    carregarChamados: async () => ({ chamados: CHAMADOS, fetchedAt: Date.now(), ...USUARIOS }),
    obterHoje: () => HOJE,
    logErro: () => {},
    ...opcoes.deps,
  });
  return { repositorio, servico };
}

const programada = (extra = {}) => ({
  id: randomUUID(), lojaId: "10", tipos: ["A"], data: "2027-01-10", resp: "Ana", tel: "(31) 99999-0000",
  maq: { A: 2 }, chamado: "", custo: { A: { mo: null, mat: 0 } }, obs: "", status: "programada", versao: 0, ...extra,
});
const realizada = (extra = {}) => programada({ data: "2026-12-20", status: "realizada", meta: { A: 2 }, ...extra });

async function recusa(servico, repositorio, corpo, padrao, status = 400) {
  const antes = repositorio.gravacoes.length;
  await assert.rejects(servico.salvar(corpo), (erro) => {
    assert.equal(erro.status, status, erro.stack);
    if (padrao) assert.match(erro.message, padrao);
    return true;
  });
  assert.equal(repositorio.gravacoes.length, antes, "nada pode ser gravado");
}

test("dataValida recusa datas que não existem", () => {
  assert.equal(dataValida("2028-02-29"), true);
  for (const d of ["2026-02-29", "2026-13-01", "2026-1-1", "29/12/2026", "", null, 20261229, "0206-01-01"]) {
    assert.equal(dataValida(d), false, String(d));
  }
});

test("padrões de loja: aceitaC e incluida", () => {
  assert.equal(aceitaCPadrao({ id: "10", uf: "MG" }), true);
  assert.equal(aceitaCPadrao({ id: "32", uf: "BA" }), true);
  assert.equal(aceitaCPadrao({ id: "11", uf: "BA" }), false);
  assert.equal(incluidaPadrao({ id: "1", razaoSocial: "Multicom Distribuição LTDA" }), true);
  assert.equal(incluidaPadrao({ id: "1", razaoSocial: "MULTICOM ATACADO", ativo: false }), false);
  assert.equal(incluidaPadrao({ id: "6", razaoSocial: "OUTRA" }), true);
  assert.equal(incluidaPadrao({ id: "50", razaoSocial: "ACME" }), false);
});

test("configuração: padrão 90/15, limites e versão", async () => {
  const { servico, repositorio } = montar();
  assert.deepEqual((await servico.obter()).config, { C: { per: 90, aviso: 15 }, A: { per: 90, aviso: 15 }, versao: 0 });
  const config = { C: { per: 60, aviso: 0 }, A: { per: 3650, aviso: 365 } };
  assert.deepEqual((await servico.salvar({ config })).config, { ...config, versao: 1 });
  assert.equal(repositorio.linhas.get(CHAVE_CONFIG).versao, 1);
  for (const A of [{ per: 0, aviso: 1 }, { per: 3651, aviso: 1 }, { per: 90, aviso: 366 }, { per: 1.5, aviso: 1 }, { per: "90", aviso: 1 }, undefined]) {
    assert.throws(() => normalizarConfig({ C: { per: 90, aviso: 15 }, A }), { status: 400 });
  }
});

test("lojas: valores do Desk, parte editável salva e gravação parcial", async () => {
  const { servico } = montar();
  let { lojas } = await servico.obter();
  assert.deepEqual(lojas.find((l) => l.id === "32"), {
    id: "32", nome: "CD BAHIA", uf: "BA", aceitaC: true, incluida: true, maq: { C: null, A: null }, pausa: null, pausas: [], versao: 0,
  });
  assert.equal(lojas.find((l) => l.id === "50").incluida, false);

  const pausa = { motivo: "Reforma", retorno: null, em: HOJE };
  await servico.salvar({ lojas: [{ id: "10", maq: { C: 3, A: 5 }, pausa, invasor: 1 }] });
  await servico.salvar({ lojas: [{ id: "10", incluida: false, versao: 1 }, { id: 50, incluida: true }] });
  ({ lojas } = await servico.obter());
  const loja = lojas.find((l) => l.id === "10");
  assert.deepEqual([loja.maq, loja.pausa, loja.incluida, loja.versao, "invasor" in loja], [{ C: 3, A: 5 }, pausa, false, 2, false]);
  assert.equal(lojas.find((l) => l.id === "50").incluida, true);

  // Reativar: pausa null e a pausa encerrada vai para o histórico.
  const pausas = [{ ...pausa, fim: HOJE }];
  const r = await servico.salvar({ lojas: [{ id: "10", pausa: null, pausas, versao: 2 }] });
  assert.deepEqual([r.lojas[0].pausa, r.lojas[0].pausas], [null, pausas]);
});

test("lojas: validações", async () => {
  const { servico, repositorio } = montar();
  const casos = [
    [{ id: "11", maq: { C: 1 } }, /não aceita climatizador/],
    [{ id: "10", maq: { A: 1000 } }, /número inteiro/],
    [{ id: "10", maq: { A: 1.5 } }, /número inteiro/],
    [{ id: "10", pausa: { motivo: " ", em: HOJE } }, /Motivo/],
    [{ id: "10", pausa: { motivo: "x", em: "2026-02-30" } }, /inválida/],
    [{ id: "999", maq: { A: 1 } }, /não encontrada/],
    [{ id: "abc" }, /Loja inválida/],
  ];
  for (const [loja, padrao] of casos) await recusa(servico, repositorio, { lojas: [loja] }, padrao);
  // Liberar o climatizador na loja e informar a quantidade na mesma gravação.
  const { lojas } = await servico.salvar({ lojas: [{ id: "11", aceitaC: true, maq: { C: 1 } }] });
  assert.deepEqual([lojas[0].aceitaC, lojas[0].maq], [true, { C: 1, A: null }]);
});

test("registros: validações devolvem 400 e não gravam", async () => {
  const { servico, repositorio } = montar();
  const casos = [
    [programada({ id: "1" }), /Identificador/],
    [programada({ status: "outra" }), /Situação/],
    [programada({ versao: -1 }), /Versão/],
    [programada({ lojaId: "999" }), /Loja não encontrada/],
    [programada({ tipos: [] }), /pelo menos um tipo/],
    [programada({ tipos: ["X"] }), /inválido/],
    [programada({ tipos: ["A", "A"] }), /repetido/],
    [programada({ lojaId: "11", tipos: ["C"] }), /climatizador/],
    [programada({ data: "2027-02-30" }), /Data programada/],
    [programada({ resp: "  " }), /Responsável/],
    [programada({ tel: "" }), /Telefone/],
    [programada({ resp: "x".repeat(121) }), /Responsável/],
    [programada({ obs: "x".repeat(1001) }), /Observação/],
    [programada({ obs: 5 }), /Observação/],
    [programada({ maq: { A: -1 } }), /número inteiro/],
    [programada({ custo: { A: { mo: -1 } } }), /Mão de obra/],
    [programada({ custo: { A: { mat: 1.234 } } }), /2 casas/],
    [programada({ custo: { A: { mat: 10_000_000.01 } } }), /limite/],
    [programada({ custo: { A: { mo: "10" } } }), /Mão de obra/],
    [programada({ chamado: "12 34" }), /Chamado/],
    [programada({ mud: [{ de: "2026-01-01", para: "x", em: HOJE }] }), /data nova/],
    [realizada({ data: "2026-12-30" }), /futura/],
    [realizada({ maq: { A: 0 } }), /pelo menos 1/],
    [realizada({ maq: {} }), /pelo menos 1/],
    [realizada({ maq: { A: 3 } }), /acima do total/],
    [realizada({ enc: { A: { motivo: "", em: HOJE, faltaram: 1 } } }), /Motivo/],
    [realizada({ per: { A: 0 } }), /Periodicidade/],
    [programada({ status: "cancelada" }), /não existe/],
  ];
  for (const [registro, padrao] of casos) await recusa(servico, repositorio, { registros: [registro] }, padrao);

  const repetido = programada();
  await recusa(servico, repositorio, { registros: [repetido, repetido] }, /repetidos/);
  await recusa(servico, repositorio, { registros: Array.from({ length: 501 }, () => programada()) }, /no máximo 500/);
  await recusa(servico, repositorio, { registros: {} }, /formato/);
  await recusa(servico, repositorio, {}, /Nada para salvar/);
  await recusa(servico, repositorio, null, /Corpo/);
});

test("registro gravado por lista de campos; realizada aceita responsável e telefone vazios", async () => {
  const { servico, repositorio } = montar();
  const entrada = realizada({
    tipos: ["A", "C"], maq: { A: 1, C: 2, X: 9 }, meta: { A: 2, C: 2 }, custo: { A: { mo: 0.29, mat: 1234.56, x: 1 }, X: {} },
    resp: undefined, tel: undefined, obs: " ok\u0000 ", ini: true, per: { A: 90 }, rest: { C: 0 }, invasor: true, criadoEm: "falso",
    conferido: { chamado: "1226-000001", em: HOJE }, mud: [{ de: "2026-12-01", para: "2026-12-20", em: HOJE }],
  });
  const { registros: [gravado] } = await servico.salvar({ registros: [entrada] });
  const { criadoEm, atualizadoEm, ...resto } = gravado;
  assert.ok(Date.parse(criadoEm) && atualizadoEm === criadoEm);
  assert.deepEqual(resto, {
    id: entrada.id, lojaId: "10", tipos: ["C", "A"], data: "2026-12-20", resp: "", tel: "", maq: { C: 2, A: 1 }, meta: { C: 2, A: 2 },
    chamado: "", custo: { C: { mo: null, mat: null }, A: { mo: 0.29, mat: 1234.56 } }, obs: "ok", status: "realizada",
    conferido: { chamado: "1226-000001", em: HOJE }, mud: [{ de: "2026-12-01", para: "2026-12-20", em: HOJE, motivo: "" }],
    ini: true, per: { A: 90 }, versao: 1,
  });
  assert.deepEqual(repositorio.linhas.get(PREFIXO_REGISTRO + entrada.id), gravado);
  // A identificação da loja fica guardada, ainda como "nova" para o cadastro.
  assert.equal(repositorio.linhas.get(`${PREFIXO_LOJA}10`).nome, "LOJA MG");
  assert.equal((await servico.salvar({ lojas: [{ id: "10", maq: { A: 2 } }] })).lojas[0].versao, 1);
});

test("plano: guardado só na realizada e só dos tipos dela; reaberta volta a programada sem ele", async () => {
  const { servico } = montar();
  const plano = { data: "2026-12-15", maq: { C: 2, A: 3 }, custo: { A: { mo: 10 } }, invasor: 1, resp: "Bia", rest: { A: 1, C: 1 }, junto: "00000000-0000-4000-8000-00000000000A" };
  const entrada = realizada({ tipos: ["A"], maq: { A: 1 }, meta: { A: 3 }, plano });
  const { registros: [feita] } = await servico.salvar({ registros: [entrada] });
  assert.deepEqual(feita.plano, { data: "2026-12-15", maq: { A: 3 }, custo: { A: { mo: 10, mat: null } }, resp: "Bia", tel: "", chamado: "", obs: "",
    rest: { A: 1 }, junto: "00000000-0000-4000-8000-00000000000a" });
  const { registros: [reaberta] } = await servico.salvar({
    registros: [{ ...feita, status: "programada", data: "2026-12-15", resp: "Ana", tel: "(31) 99999-0000" }],
  });
  assert.equal(reaberta.status, "programada");
  assert.equal(reaberta.plano, undefined);
  await assert.rejects(servico.salvar({ registros: [realizada({ plano: { data: "x" } })] }), /original inválida/);
  await assert.rejects(servico.salvar({ registros: [realizada({ plano: { data: "2026-12-15", junto: "x" } })] }), /restante inválido/);
});

test("período: fim só na programada, início só na realizada, mesmo dia não grava e limites", async () => {
  const { servico } = montar();
  const gravar = async (registro) => (await servico.salvar({ registros: [registro] })).registros[0];
  const p = await gravar(programada({
    data: "2027-01-05", fim: "2027-01-07", inicio: "2027-01-01",
    mud: [{ de: "2027-01-01", deFim: "2027-01-02", para: "2027-01-05", paraFim: "2027-01-07", em: "2026-12-29", motivo: "" }],
  }));
  assert.deepEqual([p.data, p.fim, p.inicio, p.mud[0].deFim, p.mud[0].paraFim], ["2027-01-05", "2027-01-07", undefined, "2027-01-02", "2027-01-07"]);
  const invalidos = [
    [programada({ data: "2027-01-05", fim: "2027-01-04" }), /fim não pode ser antes/],
    [programada({ data: "2027-01-05", fim: "x" }), /Data de fim inválida/],
    [programada({ data: "2027-01-05", fim: "2027-03-06" }), /até 60 dias/],
    [realizada({ data: "2026-12-20", inicio: "2026-12-21" }), /fim não pode ser antes/],
    [realizada({ plano: { data: "2026-12-15", fim: "2026-12-14" } }), /fim não pode ser antes/],
  ];
  for (const [registro, mensagem] of invalidos) await assert.rejects(servico.salvar({ registros: [registro] }), mensagem);
  const id = "00000000-0000-4000-8000-0000000000f1";
  const r = await gravar(realizada({ id, data: "2026-12-20", inicio: "2026-12-18", fim: "2026-12-30", plano: { data: "2026-12-15", fim: "2026-12-16" } }));
  assert.deepEqual([r.inicio, r.data, r.fim, r.plano.fim], ["2026-12-18", "2026-12-20", undefined, "2026-12-16"]);
  const umDia = await gravar(realizada({ id, versao: 1, data: "2026-12-20", inicio: "2026-12-20" }));
  assert.ok(!("inicio" in umDia));
});

test("409: versão divergente não grava nada, nem os outros itens do lote", async () => {
  const { servico, repositorio } = montar();
  const r = programada();
  await servico.salvar({ registros: [r] });
  await servico.salvar({ registros: [{ ...r, versao: 1, obs: "outra tela" }] });

  const conflito = (corpo) => recusa(servico, repositorio, corpo, new RegExp(MENSAGEM_CONFLITO), 409);
  await conflito({ registros: [programada({ lojaId: "11" }), { ...r, versao: 1 }] });
  await conflito({ registros: [{ ...r, versao: 0 }] });
  await conflito({ registros: [programada({ versao: 3 })] });
  await conflito({ config: { C: { per: 1, aviso: 0 }, A: { per: 1, aviso: 0 }, versao: 1 }, lojas: [{ id: "10", maq: { A: 1 } }] });
  await conflito({ lojas: [{ id: "10", maq: { A: 1 }, versao: 7 }] });
  assert.equal(repositorio.linhas.get(PREFIXO_REGISTRO + r.id).obs, "outra tela");
});

test("gravações simultâneas da mesma versão: só uma passa", async () => {
  const { servico, repositorio } = montar();
  const lojas = [{ id: "10", maq: { A: 1 } }];
  const r = await Promise.allSettled([servico.salvar({ lojas }), servico.salvar({ lojas }), servico.salvar({ lojas })]);
  assert.deepEqual(r.map((x) => x.status), ["fulfilled", "rejected", "rejected"]);
  assert.equal(r[1].reason.conflito, true);
  assert.equal(repositorio.gravacoes.length, 1);
});

test("tudo vai num gravar só, e um item inválido derruba o lote inteiro", async () => {
  const { servico, repositorio } = montar();
  const config = { C: { per: 30, aviso: 5 }, A: { per: 30, aviso: 5 } };
  const corpo = { config, lojas: [{ id: "10", maq: { A: 2 } }], registros: [programada(), realizada()] };
  await recusa(servico, repositorio, { ...corpo, registros: [...corpo.registros, programada({ lojaId: "11", resp: "" })] }, /LOJA BA: Responsável/);
  assert.equal(repositorio.linhas.size, 0);

  const resposta = await servico.salvar(corpo);
  assert.equal(repositorio.gravacoes.length, 1);
  assert.equal(repositorio.gravacoes[0].length, 4);
  assert.deepEqual([resposta.config.versao, resposta.lojas.length, resposta.registros.length], [1, 1, 2]);
});

test("falha ao gravar propaga e não trava as próximas gravações", async () => {
  const repositorio = criarRepositorioMemoria();
  const gravar = repositorio.gravar;
  repositorio.gravar = async () => { throw new Error("banco fora"); };
  const { servico } = montar({ repositorio });
  await assert.rejects(servico.salvar({ registros: [programada()] }), /banco fora/);
  repositorio.gravar = gravar;
  await servico.salvar({ registros: [programada()] });
  assert.equal(repositorio.gravacoes.length, 1);
});

test("no máximo uma programada aberta por loja + tipo", async () => {
  const { servico, repositorio } = montar();
  const primeira = programada({ tipos: ["C", "A"], maq: { C: 1, A: 1 } });
  // Dentro do mesmo lote.
  await recusa(servico, repositorio, { registros: [primeira, programada()] }, /já existe programação aberta de ar-condicionado/);
  await servico.salvar({ registros: [primeira] });
  // Contra o que já está gravado.
  await recusa(servico, repositorio, { registros: [programada()] }, /10\/01\/2027/);
  // Outra loja e registro realizado não contam.
  await servico.salvar({ registros: [programada({ lojaId: "11" }), realizada()] });
  // O mesmo lote conclui a aberta e abre outra (a nova vem antes na lista).
  const nova = programada({ data: "2027-04-01" });
  await servico.salvar({ registros: [nova, { ...primeira, status: "realizada", data: HOJE, versao: 1 }] });
  // O mesmo lote exclui a aberta e abre outra.
  await servico.salvar({ registros: [programada({ data: "2027-05-01" }), { ...nova, status: "cancelada", versao: 1 }] });
  const abertas = (await servico.obter()).registros.filter((r) => r.lojaId === "10" && r.status === "programada");
  assert.deepEqual(abertas.map((r) => r.data), ["2027-05-01"]);
});

test("cancelada não volta no GET, mas a linha continua com o conteúdo", async () => {
  const { servico, repositorio } = montar();
  const r = programada({ obs: "guardar", chamado: "1226-000001" });
  await servico.salvar({ registros: [r] });
  const resposta = await servico.salvar({ registros: [{ id: r.id, versao: 1, status: "cancelada" }] });
  assert.deepEqual([resposta.registros[0].status, resposta.registros[0].versao], ["cancelada", 2]);
  const tela = await servico.obter();
  assert.deepEqual([tela.registros, tela.chamados], [[], {}]);
  assert.equal(repositorio.linhas.get(PREFIXO_REGISTRO + r.id).obs, "guardar");
});

test("registro antigo com climatizador pode ser corrigido depois que a loja deixou de aceitar", async () => {
  const { servico, repositorio } = montar();
  const r = realizada({ tipos: ["C"], maq: { C: 1 }, meta: { C: 1 } });
  await servico.salvar({ registros: [r] });
  await servico.salvar({ lojas: [{ id: "10", aceitaC: false }] });
  await servico.salvar({ registros: [{ ...r, obs: "corrigido", versao: 1 }] });
  await recusa(servico, repositorio, { registros: [programada({ tipos: ["C"], maq: { C: 1 } })] }, /climatizador/);
});

test("chamados: fechado só quando finalizado de verdade; cancelado e inexistente não são fechados", async () => {
  const { servico } = montar();
  const codigos = ["1226-000001", "1226-000002", "1226-000003", "1226-999999"];
  await servico.salvar({ registros: codigos.map((chamado) => realizada({ chamado })) });
  const { chamados, avisoDesk } = await servico.obter();
  assert.equal(avisoDesk, undefined);
  assert.deepEqual(chamados["1226-000001"], {
    encontrado: true, status: "Resolvido", abertura: "2026-12-01", fechadoEm: "2026-12-05", cancelado: false, cliente: "LOJA MG", lojaId: "10",
  });
  assert.deepEqual([chamados["1226-000002"].cancelado, chamados["1226-000002"].fechadoEm], [true, null]);
  assert.deepEqual([chamados["1226-000003"].cancelado, chamados["1226-000003"].fechadoEm], [false, null]);
  assert.deepEqual([chamados["1226-999999"].encontrado, chamados["1226-999999"].fechadoEm], [false, null]);
  assert.equal(Object.keys(chamados).length, 4);
});

test("consultarChamado: usadoEm sem canceladas e recarga quando o chamado é recente demais para o cache", async () => {
  const pedidos = [];
  const { servico } = montar({
    deps: {
      carregarChamados: async ({ forceRefresh = false } = {}) => {
        pedidos.push(forceRefresh);
        const novo = { ...CHAMADOS[2], CodChamado: "1226-000009" };
        return { chamados: forceRefresh ? [...CHAMADOS, novo] : CHAMADOS, fetchedAt: forceRefresh ? Date.now() : 0, ...USUARIOS };
      },
    },
  });
  const a = programada({ chamado: "1226-000001" });
  const b = programada({ lojaId: "11", chamado: "1226-000001" });
  await servico.salvar({ registros: [a, b] });
  await servico.salvar({ registros: [{ ...b, status: "cancelada", versao: 1 }] });
  assert.deepEqual((await servico.consultarChamado("1226-000001")).usadoEm, [a.id]);
  assert.deepEqual(pedidos, [false]);
  assert.equal((await servico.consultarChamado("1226-000009")).encontrado, true);
  assert.deepEqual(pedidos, [false, false, true]);
  await assert.rejects(servico.consultarChamado("a b"), { status: 400 });
});

test("Desk fora do ar: GET responde com aviso e as lojas salvas; salvar loja já cadastrada funciona", async () => {
  const { servico: antes, repositorio } = montar();
  await antes.salvar({ lojas: [{ id: "32", maq: { C: 4, A: 1 } }], registros: [programada({ lojaId: "32", chamado: "1226-000001" })] });
  const fora = async () => { throw new Error("desk fora"); };
  const { servico } = montar({ repositorio, deps: { carregarClientes: fora, carregarChamados: fora } });

  const tela = await servico.obter();
  assert.equal(tela.registros.length, 1);
  assert.deepEqual(tela.chamados, {});
  assert.match(tela.avisoDesk, /lojas.*chamados/);
  const loja = tela.lojas.find((l) => l.id === "32");
  assert.deepEqual([loja.nome, loja.uf, loja.aceitaC, loja.incluida], ["CD BAHIA", "BA", true, true]);

  await servico.salvar({ lojas: [{ id: "32", maq: { A: 2 }, versao: 1 }] });
  await recusa(servico, repositorio, { lojas: [{ id: "10", maq: { A: 1 } }] }, /Desk/, 503);
  await assert.rejects(servico.consultarChamado("1226-000001"), { status: 502 });
});

test("loja salva que sumiu do Desk continua na lista", async () => {
  const { servico: antes, repositorio } = montar();
  await antes.salvar({ lojas: [{ id: "10", maq: { A: 2 } }] });
  const { servico } = montar({ repositorio, deps: { carregarClientes: async () => CLIENTES.slice(1) } });
  const tela = await servico.obter();
  assert.equal(tela.avisoDesk, undefined);
  const loja = tela.lojas.find((l) => l.id === "10");
  assert.deepEqual([loja.nome, loja.uf, loja.incluida, loja.maq.A], ["LOJA MG", "MG", true, 2]);
});

// ---------------------------------------------------------------------------------------------
// Repositório do Supabase com um cliente falso, que corta a resposta no teto como o PostgREST.
// ---------------------------------------------------------------------------------------------

function supabaseFalso(chaves, { teto = 1000 } = {}) {
  const tabela = new Map(chaves.map((key) => [key, { id: key }]));
  const estado = { consultas: 0, upserts: [], tabela };
  estado.cliente = {
    from(nome) {
      assert.equal(nome, "app_config");
      const filtros = { prefixo: "", depois: null };
      const consulta = {
        select: () => consulta,
        like: (coluna, padrao) => { assert.equal(coluna, "key"); filtros.prefixo = padrao.slice(0, -1); return consulta; },
        gt: (coluna, valor) => { assert.equal(coluna, "key"); filtros.depois = valor; return consulta; },
        order: () => consulta,
        limit: async (n) => {
          estado.consultas += 1;
          const achadas = [...tabela.keys()].sort()
            .filter((k) => k.startsWith(filtros.prefixo) && (filtros.depois === null || k > filtros.depois));
          const data = achadas.slice(0, Math.min(n, teto)).map((key) => ({ key, payload: tabela.get(key) }));
          return { data, count: achadas.length, error: null };
        },
        upsert: async (linhas) => { estado.upserts.push(linhas); return { error: null }; },
      };
      return consulta;
    },
  };
  return estado;
}

test("repositório Supabase: lê todas as linhas acima de 1000, só do prefixo", async () => {
  const chaves = Array.from({ length: 2500 }, () => PREFIXO_REGISTRO + randomUUID());
  for (const [teto, consultas] of [[1000, 3], [400, 7]]) {
    const falso = supabaseFalso([...chaves, "frota_veiculos", "prioridades"], { teto });
    const linhas = await criarRepositorioSupabase({ obterCliente: () => falso.cliente }).lerTudo();
    assert.deepEqual(new Set(linhas.map((l) => l.key)), new Set(chaves));
    assert.equal(linhas.length, 2500);
    assert.equal(falso.consultas, consultas);
  }
  const vazio = supabaseFalso([]);
  assert.deepEqual(await criarRepositorioSupabase({ obterCliente: () => vazio.cliente }).lerTudo(), []);
});

test("repositório Supabase: um upsert só com todas as linhas; erro propaga", async () => {
  const falso = supabaseFalso([]);
  const repositorio = criarRepositorioSupabase({ obterCliente: () => falso.cliente });
  await repositorio.gravar([{ key: "a", payload: { x: 1 } }, { key: "b", payload: {} }]);
  assert.equal(falso.upserts.length, 1);
  assert.deepEqual(falso.upserts[0].map((l) => [l.key, Boolean(l.updated_at)]), [["a", true], ["b", true]]);

  const erro = new Error("falhou");
  const quebrado = criarRepositorioSupabase({ obterCliente: () => ({ from: () => ({ upsert: async () => ({ error: erro }) }) }) });
  await assert.rejects(quebrado.gravar([]), erro);
});

test("GET com mais de 1000 registros devolve todos", async () => {
  const linhas = Array.from({ length: 1500 }, () => realizada({ versao: 1 })).map((r) => ({ key: PREFIXO_REGISTRO + r.id, payload: r }));
  const falso = supabaseFalso([]);
  for (const { key, payload } of linhas) falso.tabela.set(key, payload);
  const { servico } = montar({ repositorio: criarRepositorioSupabase({ obterCliente: () => falso.cliente }) });
  assert.equal((await servico.obter()).registros.length, 1500);
});
