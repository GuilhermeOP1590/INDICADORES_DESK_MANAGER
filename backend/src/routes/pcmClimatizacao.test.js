import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { criarPcmClimatizacaoRouter, registrarCorpoClimatizacao } from "./pcmClimatizacao.js";
import { criarRepositorioMemoria, criarServicoPreventivaClima } from "../services/preventivaClima.js";

const HOJE = "2026-12-29";

// Mesma ordem de montagem do index.js: corpo da climatização → express.json global →
// autenticação → rotas.
async function comServidor(t, { repositorio = criarRepositorioMemoria(), deps = {} } = {}) {
  const servico = criarServicoPreventivaClima({
    repositorio,
    carregarClientes: async () =>
      Array.from({ length: 500 }, (_, i) => ({ id: String(i + 1), nome: `LOJA ${i + 1}`, razaoSocial: "MULTICOM ATACADO", uf: "MG", ativo: true })),
    carregarChamados: async () => ({ chamados: [], fetchedAt: Date.now(), clientePorUsuario: new Map(), codigoClientePorUsuario: new Map() }),
    obterHoje: () => HOJE,
    logErro: () => {},
    ...deps,
  });
  const autenticar = (req, res, next) => (req.headers.authorization === "ok" ? next() : res.status(401).send("não"));
  const app = express();
  registrarCorpoClimatizacao(app, autenticar);
  app.use(express.json());
  app.use(autenticar);
  app.post("/api/outra", (req, res) => res.json({ ok: true }));
  app.use("/api", criarPcmClimatizacaoRouter({ servico, logErro: () => {} }));
  // Sem isto o Express imprime a pilha do 413 esperado no console do teste.
  app.use((erro, req, res, next) => res.status(erro.status ?? 500).end());

  const servidor = app.listen(0, "127.0.0.1");
  await new Promise((r) => servidor.once("listening", r));
  t.after(() => new Promise((r) => { servidor.closeAllConnections(); servidor.close(r); }));
  const base = `http://127.0.0.1:${servidor.address().port}/api`;
  const pedir = async (caminho, corpo, { authorization = "ok" } = {}) => {
    const resposta = await fetch(base + caminho, corpo === undefined ? { headers: { authorization } } : {
      method: "POST",
      headers: { authorization, "Content-Type": "application/json" },
      body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    });
    const texto = await resposta.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { /* resposta sem JSON */ }
    return { status: resposta.status, corpo: json };
  };
  return { pedir, repositorio };
}

const registro = (extra = {}) => ({
  id: randomUUID(), lojaId: "1", tipos: ["A"], data: "2027-01-10", resp: "Ana", tel: "31999990000",
  maq: { A: 1 }, custo: {}, chamado: "", obs: "", status: "programada", ...extra,
});

test("GET devolve o formato do contrato", async (t) => {
  const { pedir } = await comServidor(t);
  const { status, corpo } = await pedir("/pcm/climatizacao");
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(corpo), ["hoje", "config", "lojas", "registros", "chamados"]);
  assert.equal(corpo.hoje, HOJE);
  assert.equal(corpo.lojas.length, 500);
});

test("salvar: 200 com o que gravou, 400 de validação e 409 de conflito", async (t) => {
  const { pedir, repositorio } = await comServidor(t);
  const r = registro();
  const ok = await pedir("/pcm/climatizacao/salvar", { registros: [r] });
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.corpo.config, ok.corpo.lojas, ok.corpo.registros[0].versao], [null, [], 1]);

  const invalido = await pedir("/pcm/climatizacao/salvar", { registros: [registro({ resp: "" })] });
  assert.equal(invalido.status, 400);
  assert.deepEqual(Object.keys(invalido.corpo), ["erro"]);

  const conflito = await pedir("/pcm/climatizacao/salvar", { registros: [r] });
  assert.equal(conflito.status, 409);
  assert.deepEqual(conflito.corpo, { erro: "Esta informação foi alterada em outra tela. Atualize e tente de novo.", conflito: true });
  assert.equal(repositorio.gravacoes.length, 1);
});

test("chamado: consulta e código inválido", async (t) => {
  const { pedir } = await comServidor(t);
  const r = registro({ chamado: "1226-000123" });
  await pedir("/pcm/climatizacao/salvar", { registros: [r] });
  const { status, corpo } = await pedir("/pcm/climatizacao/chamado/1226-000123");
  assert.equal(status, 200);
  assert.deepEqual([corpo.encontrado, corpo.fechadoEm, corpo.usadoEm], [false, null, [r.id]]);
  assert.equal((await pedir("/pcm/climatizacao/chamado/a%20b")).status, 400);
});

test("lote de 500 registros cheios cabe; as outras rotas seguem com 100kb", async (t) => {
  const { pedir, repositorio } = await comServidor(t);
  const registros = Array.from({ length: 500 }, (_, i) =>
    registro({ lojaId: String(i + 1), tipos: ["C", "A"], maq: { C: 1, A: 1 }, obs: "ç".repeat(1000), resp: "é".repeat(120) })
  );
  assert.ok(Buffer.byteLength(JSON.stringify({ registros })) > 1_000_000);
  const { status, corpo } = await pedir("/pcm/climatizacao/salvar", { registros });
  assert.equal(status, 200, corpo?.erro);
  assert.equal(corpo.registros.length, 500);
  assert.equal(repositorio.gravacoes.length, 1);

  assert.equal((await pedir("/outra", { x: "a".repeat(150_000) })).status, 413);
  assert.equal((await pedir("/outra", { x: 1 })).status, 200);
});

test("corpo grande demais ou quebrado responde JSON; sem credencial é 401", async (t) => {
  const { pedir } = await comServidor(t);
  const grande = await pedir("/pcm/climatizacao/salvar", { x: "a".repeat(5_000_000) });
  assert.equal(grande.status, 413);
  assert.ok(grande.corpo.erro);
  const quebrado = await pedir("/pcm/climatizacao/salvar", "{");
  assert.deepEqual([quebrado.status, quebrado.corpo.erro], [400, "Corpo da requisição inválido."]);
  assert.equal((await pedir("/pcm/climatizacao/salvar", { x: "a".repeat(200_000) }, { authorization: "errada" })).status, 401);
});

test("banco fora do ar: 500 com mensagem; Desk fora do ar: GET continua 200", async (t) => {
  const quebrado = { lerTudo: async () => { throw new Error("detalhe interno"); }, gravar: async () => {} };
  const semBanco = await comServidor(t, { repositorio: quebrado });
  const r = await semBanco.pedir("/pcm/climatizacao");
  assert.equal(r.status, 500);
  assert.doesNotMatch(r.corpo.erro, /detalhe interno/);

  const fora = async () => { throw new Error("desk fora"); };
  const semDesk = await comServidor(t, { deps: { carregarClientes: fora, carregarChamados: fora } });
  const tela = await semDesk.pedir("/pcm/climatizacao");
  assert.equal(tela.status, 200);
  assert.ok(tela.corpo.avisoDesk);
});
