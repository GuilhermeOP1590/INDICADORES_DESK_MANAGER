import { test } from "node:test";
import assert from "node:assert/strict";
import { criarHandlerDisparo, criarHandlerPreviaPdf, segredoConfere } from "./notificacoes.js";

function resFalso() {
  return {
    statusCode: 200,
    corpo: null,
    cabecalhos: {},
    set(nome, valor) {
      this.cabecalhos[nome] = valor;
      return this;
    },
    send(corpo) {
      this.corpo = corpo;
      return this;
    },
    status(codigo) {
      this.statusCode = codigo;
      return this;
    },
    json(corpo) {
      this.corpo = corpo;
      return this;
    },
  };
}

function req({ segredo = undefined, tipo = "fechamento" } = {}) {
  const headers = {};
  if (segredo !== undefined) headers["x-notificacoes-segredo"] = segredo;
  return { headers, query: { tipo } };
}

test("segredoConfere compara com segurança e rejeita vazio/tamanho diferente", () => {
  assert.equal(segredoConfere("abc123", "abc123"), true);
  assert.equal(segredoConfere("abc124", "abc123"), false);
  assert.equal(segredoConfere("abc", "abc123"), false);
  assert.equal(segredoConfere(undefined, "abc123"), false);
  assert.equal(segredoConfere("", ""), false);
});

test("disparo: 503 sem NOTIFICACOES_SEGREDO no ambiente", () => {
  let chamou = false;
  const handler = criarHandlerDisparo({ env: {}, iniciar: () => (chamou = true) });
  const res = resFalso();
  handler(req({ segredo: "x" }), res);
  assert.equal(res.statusCode, 503);
  assert.equal(chamou, false);
});

test("disparo: 401 sem header ou com segredo errado", () => {
  let chamou = false;
  const handler = criarHandlerDisparo({ env: { NOTIFICACOES_SEGREDO: "certo" }, iniciar: () => (chamou = true) });
  const semHeader = resFalso();
  handler(req(), semHeader);
  assert.equal(semHeader.statusCode, 401);
  const errado = resFalso();
  handler(req({ segredo: "errado" }), errado);
  assert.equal(errado.statusCode, 401);
  assert.equal(chamou, false);
});

test("disparo: 400 com tipo inválido", () => {
  const handler = criarHandlerDisparo({ env: { NOTIFICACOES_SEGREDO: "certo" }, iniciar: () => assert.fail() });
  const res = resFalso();
  handler(req({ segredo: "certo", tipo: "mensal" }), res);
  assert.equal(res.statusCode, 400);
});

test("disparo: 202 e processa em segundo plano; segundo do mesmo tipo responde jaEmAndamento", async () => {
  const tipos = [];
  let andamento = false;
  const iniciar = (tipo) => {
    tipos.push(tipo);
    if (andamento) return { jaEmAndamento: true, execucao: Promise.resolve() };
    andamento = true;
    return { jaEmAndamento: false, execucao: Promise.reject(new Error("falha em background")) };
  };
  const erros = [];
  const handler = criarHandlerDisparo({
    env: { NOTIFICACOES_SEGREDO: "certo" },
    iniciar,
    logErro: (...args) => erros.push(args),
  });

  const primeiro = resFalso();
  handler(req({ segredo: "certo", tipo: "fechamento" }), primeiro);
  assert.equal(primeiro.statusCode, 202);
  assert.deepEqual(primeiro.corpo, { aceito: true, tipo: "fechamento" });

  const segundo = resFalso();
  handler(req({ segredo: "certo", tipo: "fechamento" }), segundo);
  assert.equal(segundo.statusCode, 202);
  assert.deepEqual(segundo.corpo, { aceito: true, tipo: "fechamento", jaEmAndamento: true });

  assert.deepEqual(tipos, ["fechamento", "fechamento"]);
  // A rejeição em background é capturada (não vira unhandledRejection).
  await new Promise((r) => setImmediate(r));
  assert.equal(erros.length, 1);
});

// ---------------------------------------------------------------------------------------------
// GET /notificacoes/previa-pdf
// ---------------------------------------------------------------------------------------------

const DESTINATARIOS = [
  { id: "d1", nome: "Ana", perfil: "supervisor", uf: "BA" },
  { id: "d2", nome: "Gerente", perfil: "gerente", uf: null },
];
const CHAMADOS = [
  { cliente: "Loja BA", uf: "BA", especialidade: "Manutenção", DataCriacao: "2026-12-22", DataFinalizacao: "0000-00-00", NomeStatus: "Aberto" },
  { cliente: "Loja MG", uf: "MG", especialidade: "Manutenção", DataCriacao: "2026-12-21", DataFinalizacao: "2026-12-22", NomeStatus: "Finalizado" },
];

function handlerPrevia() {
  return criarHandlerPreviaPdf({
    recarregar: async () => DESTINATARIOS,
    carregarChamados: async () => ({ chamados: CHAMADOS }),
    agora: () => new Date("2026-12-25T17:00:00Z"), // sexta, 14h de Brasília
  });
}

test("previa-pdf: responde application/pdf inline com o nome do arquivo", async () => {
  for (const [id, alvo] of [["d1", "BA"], ["d2", "MG-BA"]]) {
    const res = resFalso();
    await handlerPrevia()({ query: { id } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.cabecalhos["Content-Type"], "application/pdf");
    assert.equal(res.cabecalhos["Content-Disposition"], `inline; filename="resumo-semanal-${alvo}-2026-12-21-a-2026-12-25.pdf"`);
    assert.ok(Buffer.isBuffer(res.corpo));
    assert.equal(res.corpo.subarray(0, 4).toString(), "%PDF");
  }
});

test("previa-pdf: aceita tipo abertura/fechamento (nome do arquivo diário) e rejeita tipo inválido", async () => {
  for (const tipo of ["abertura", "fechamento"]) {
    for (const [id, alvo] of [["d1", "BA"], ["d2", "MG-BA"]]) {
      const res = resFalso();
      await handlerPrevia()({ query: { id, tipo } }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.cabecalhos["Content-Type"], "application/pdf");
      assert.equal(res.cabecalhos["Content-Disposition"], `inline; filename="relatorio-${tipo}-${alvo}-2026-12-25.pdf"`);
      assert.equal(res.corpo.subarray(0, 4).toString(), "%PDF");
    }
  }
  const semanal = resFalso();
  await handlerPrevia()({ query: { id: "d1", tipo: "semanal" } }, semanal);
  assert.equal(semanal.cabecalhos["Content-Disposition"], 'inline; filename="resumo-semanal-BA-2026-12-21-a-2026-12-25.pdf"');

  const invalido = resFalso();
  await handlerPrevia()({ query: { id: "d1", tipo: "mensal" } }, invalido);
  assert.equal(invalido.statusCode, 400);
  assert.match(invalido.corpo.erro, /Tipo inválido/);
});

test("previa-pdf: 404 para destinatário desconhecido", async () => {
  const res = resFalso();
  await handlerPrevia()({ query: { id: "d9" } }, res);
  assert.equal(res.statusCode, 404);
  assert.match(res.corpo.erro, /d9/);
});

test("previa-pdf: 500 quando a carga de chamados falha", async () => {
  const handler = criarHandlerPreviaPdf({
    recarregar: async () => DESTINATARIOS,
    carregarChamados: async () => {
      throw new Error("Desk fora");
    },
  });
  const res = resFalso();
  const erroOriginal = console.error;
  console.error = () => {};
  try {
    await handler({ query: { id: "d1" } }, res);
  } finally {
    console.error = erroOriginal;
  }
  assert.equal(res.statusCode, 500);
  assert.match(res.corpo.erro, /Desk fora/);
});
