import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buscarAtualizacoes,
  enviarDocumento,
  enviarMensagem,
  extrairAtivacoes,
  pollingTelegramPermitido,
  proximoOffset,
  respostaAtivacao,
  sincronizarAtivacoes,
} from "./telegram.js";

function fetchFalso(resposta) {
  const chamadas = [];
  const fn = async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    return { status: 200, json: async () => resposta };
  };
  fn.chamadas = chamadas;
  return fn;
}

test("enviarMensagem faz POST /sendMessage com HTML e sem prévia de link", async () => {
  const fetchFn = fetchFalso({ ok: true, result: { message_id: 7 } });
  const r = await enviarMensagem(123, "<b>Oi</b>", { token: "TK", fetchFn });
  assert.deepEqual(r, { message_id: 7 });
  const [{ url, opcoes }] = fetchFn.chamadas;
  assert.equal(url, "https://api.telegram.org/botTK/sendMessage");
  assert.equal(opcoes.method, "POST");
  assert.equal(opcoes.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(opcoes.body), { chat_id: 123, text: "<b>Oi</b>", parse_mode: "HTML", disable_web_page_preview: true });
});

test("enviarMensagem lança o description do Telegram quando ok:false", async () => {
  const fetchFn = fetchFalso({ ok: false, description: "Forbidden: bot was blocked by the user" });
  await assert.rejects(() => enviarMensagem(1, "x", { token: "TK", fetchFn }), /bot was blocked/);
});

test("enviarMensagem sem token falha com mensagem clara e não chama a rede", async () => {
  const fetchFn = fetchFalso({ ok: true });
  await assert.rejects(() => enviarMensagem(1, "x", { token: "", fetchFn }), /TELEGRAM_BOT_TOKEN/);
  assert.equal(fetchFn.chamadas.length, 0);
});

test("buscarAtualizacoes chama getUpdates com offset e timeout=0", async () => {
  const fetchFn = fetchFalso({ ok: true, result: [{ update_id: 10 }] });
  const r = await buscarAtualizacoes(10, { token: "TK", fetchFn });
  assert.deepEqual(r, [{ update_id: 10 }]);
  assert.equal(fetchFn.chamadas[0].url, "https://api.telegram.org/botTK/getUpdates?offset=10&timeout=0");

  const semOffset = fetchFalso({ ok: true, result: [] });
  await buscarAtualizacoes(null, { token: "TK", fetchFn: semOffset });
  assert.equal(semOffset.chamadas[0].url, "https://api.telegram.org/botTK/getUpdates?timeout=0");
});

test("extrairAtivacoes pega só /start <codigo> e ignora o resto", () => {
  const updates = [
    { update_id: 1, message: { text: "/start abc12345", chat: { id: 111, type: "private" }, from: { username: "ana" } } },
    { update_id: 2, message: { text: "/start", chat: { id: 222, type: "private" }, from: { username: "beto" } } },
    { update_id: 3, message: { text: "olá", chat: { id: 333, type: "private" }, from: {} } },
    { update_id: 4, edited_message: { text: "/start abc12345", chat: { id: 444, type: "private" } } },
    { update_id: 5, message: { text: "/start@EcoManutbot XYZ98765 ", chat: { id: 555, type: "private" }, from: { first_name: "Caio" } } },
    { update_id: 6, message: { chat: { id: 666, type: "private" }, photo: [] } },
    { update_id: 7, message: { text: "/start código-inválido!", chat: { id: 777, type: "private" } } },
    { update_id: 8, message: { text: "/start abc12345", chat: { id: -100, type: "group" }, from: { username: "grupo" } } },
    { update_id: 9, message: { text: "/start abc12345", chat: { id: -200, type: "supergroup" } } },
    { update_id: 10, message: { text: "/start abc12345", chat: { id: 1000 } } },
  ];
  assert.deepEqual(extrairAtivacoes(updates), [
    { updateId: 1, chatId: 111, usuario: "ana", codigo: "abc12345" },
    { updateId: 5, chatId: 555, usuario: "Caio", codigo: "xyz98765" },
  ]);
  assert.deepEqual(extrairAtivacoes(null), []);
});

test("proximoOffset = maior update_id + 1, ou o atual se não houver updates", () => {
  assert.equal(proximoOffset([{ update_id: 5 }, { update_id: 9 }, { update_id: 7 }], 3), 10);
  assert.equal(proximoOffset([], 42), 42);
  assert.equal(proximoOffset([{ update_id: 1 }], 42), 42);
  assert.equal(proximoOffset(undefined, null), null);
});

test("chamarApi manda timeout de 15 s (AbortSignal) nas requisições", async () => {
  const fetchFn = fetchFalso({ ok: true, result: [] });
  await buscarAtualizacoes(null, { token: "TK", fetchFn });
  await enviarMensagem(1, "x", { token: "TK", fetchFn });
  for (const { opcoes } of fetchFn.chamadas) assert.ok(opcoes.signal instanceof AbortSignal);
});

test("resposta que não é JSON vira erro 'Telegram <método>: HTTP <status>'", async () => {
  const fetchFn = async () => ({ status: 502, json: async () => { throw new SyntaxError("Unexpected token <"); } });
  await assert.rejects(() => enviarMensagem(1, "x", { token: "TK", fetchFn }), /^Error: Telegram sendMessage: HTTP 502$/);
  await assert.rejects(() => buscarAtualizacoes(0, { token: "TK", fetchFn }), /Telegram getUpdates: HTTP 502/);
});

test("pollingTelegramPermitido: só no Render ou com TELEGRAM_POLLING_ATIVO=true", () => {
  assert.equal(pollingTelegramPermitido({ RENDER: "true" }), true);
  assert.equal(pollingTelegramPermitido({ TELEGRAM_POLLING_ATIVO: "true" }), true);
  assert.equal(pollingTelegramPermitido({}), false);
  assert.equal(pollingTelegramPermitido({ RENDER: "1", TELEGRAM_POLLING_ATIVO: "sim" }), false);
  assert.equal(pollingTelegramPermitido({ TELEGRAM_POLLING_ATIVO: "false" }), false);
});

test("respostaAtivacao: texto do bot para cada resultado", () => {
  assert.match(respostaAtivacao({ destinatario: { nome: "Ana & Cia" }, motivo: null }), /^✅ Pronto, Ana &amp; Cia! Você vai receber os relatórios por aqui\.$/);
  assert.equal(respostaAtivacao({ destinatario: null, motivo: "ja-ativado" }), "Este link já foi usado. Peça um novo link a quem cadastrou você.");
  assert.match(respostaAtivacao({ destinatario: null, motivo: "codigo-desconhecido" }), /Código não reconhecido/);
  assert.equal(respostaAtivacao({ erro: true }), "Não consegui concluir agora; peça um novo link a quem cadastrou você.");
});

// Telegram falso: getUpdates devolve `updates` só na primeira leitura; sendMessage é registrado.
function telegramFalso(updates) {
  const enviados = [];
  let lidas = 0;
  const fn = async (url, opcoes) => {
    if (url.includes("/getUpdates")) {
      lidas += 1;
      return { status: 200, json: async () => ({ ok: true, result: lidas === 1 ? updates : [] }) };
    }
    const corpo = JSON.parse(opcoes.body);
    enviados.push({ chatId: corpo.chat_id, texto: corpo.text });
    return { status: 200, json: async () => ({ ok: true, result: {} }) };
  };
  fn.enviados = enviados;
  fn.leituras = () => lidas;
  return fn;
}

const atualizacao = (id, chatId, codigo) => ({
  update_id: id,
  message: { text: `/start ${codigo}`, chat: { id: chatId, type: "private" }, from: { username: `u${chatId}` } },
});

test("sincronizarAtivacoes fora do Render (sem TELEGRAM_POLLING_ATIVO) fica desativada e não chama a rede", async () => {
  const fetchFn = telegramFalso([atualizacao(1, 10, "abc12345")]);
  const r = await sincronizarAtivacoes({ token: "TK", fetchFn, env: {} });
  assert.deepEqual(r, { ativados: [], naoReconhecidos: 0, desativado: true });
  assert.equal(fetchFn.leituras(), 0);
});

test("sincronizarAtivacoes responde cada ativação e uma falha não interrompe as outras", async () => {
  const fetchFn = telegramFalso([
    atualizacao(101, 10, "okokokok"),
    atualizacao(102, 20, "quebrado"),
    atualizacao(103, 30, "usadooo1"),
    atualizacao(104, 40, "naoexist"),
  ]);
  const vincular = async ({ codigo }) => {
    if (codigo === "okokokok") return { destinatario: { id: "d1", nome: "Ana" }, motivo: null, alterado: true };
    if (codigo === "quebrado") throw new Error("Supabase fora do ar");
    if (codigo === "usadooo1") return { destinatario: null, motivo: "ja-ativado", alterado: false };
    return { destinatario: null, motivo: "codigo-desconhecido", alterado: false };
  };
  const avisos = [];
  const warnOriginal = console.warn;
  console.warn = (...args) => avisos.push(args.join(" "));
  let r;
  try {
    r = await sincronizarAtivacoes({ token: "TK", fetchFn, env: { RENDER: "true" }, vincular });
  } finally {
    console.warn = warnOriginal;
  }

  assert.deepEqual(r.ativados.map((d) => d.id), ["d1"]);
  assert.equal(r.naoReconhecidos, 1);
  assert.equal(r.jaAtivados, 1);
  assert.equal(r.falhas, 1);
  assert.deepEqual(fetchFn.enviados, [
    { chatId: 10, texto: "✅ Pronto, Ana! Você vai receber os relatórios por aqui." },
    { chatId: 20, texto: "Não consegui concluir agora; peça um novo link a quem cadastrou você." },
    { chatId: 30, texto: "Este link já foi usado. Peça um novo link a quem cadastrou você." },
    { chatId: 40, texto: "Código não reconhecido. Peça um novo link a quem cadastrou você nas notificações." },
  ]);
  assert.ok(avisos.some((a) => a.includes("Supabase fora do ar")));
});

test("enviarDocumento faz POST multipart /sendDocument com arquivo, legenda HTML e timeout", async () => {
  const fetchFn = fetchFalso({ ok: true, result: { message_id: 9 } });
  const pdf = Buffer.from("%PDF-1.3 conteúdo");
  const r = await enviarDocumento(123, pdf, "resumo.pdf", "<b>Resumo</b>", { token: "TK", fetchFn });
  assert.deepEqual(r, { message_id: 9 });
  const [{ url, opcoes }] = fetchFn.chamadas;
  assert.equal(url, "https://api.telegram.org/botTK/sendDocument");
  assert.equal(opcoes.method, "POST");
  assert.ok(opcoes.body instanceof FormData);
  assert.equal(opcoes.headers, undefined, "o fetch define o Content-Type multipart com boundary");
  assert.ok(opcoes.signal instanceof AbortSignal);
  assert.equal(opcoes.body.get("chat_id"), "123");
  assert.equal(opcoes.body.get("caption"), "<b>Resumo</b>");
  assert.equal(opcoes.body.get("parse_mode"), "HTML");
  const arquivo = opcoes.body.get("document");
  assert.equal(arquivo.name, "resumo.pdf");
  assert.equal(arquivo.type, "application/pdf");
  assert.equal(Buffer.from(await arquivo.arrayBuffer()).toString(), "%PDF-1.3 conteúdo");
});

test("enviarDocumento: sem legenda não manda caption; corta legenda acima de 1024; propaga erro do Telegram", async () => {
  const semLegenda = fetchFalso({ ok: true, result: {} });
  await enviarDocumento(1, Buffer.from("x"), "a.pdf", null, { token: "TK", fetchFn: semLegenda });
  assert.equal(semLegenda.chamadas[0].opcoes.body.get("caption"), null);
  assert.equal(semLegenda.chamadas[0].opcoes.body.get("parse_mode"), null);

  const longa = fetchFalso({ ok: true, result: {} });
  await enviarDocumento(1, Buffer.from("x"), "a.pdf", "y".repeat(2000), { token: "TK", fetchFn: longa });
  assert.equal(longa.chamadas[0].opcoes.body.get("caption").length, 1024);

  const erro = fetchFalso({ ok: false, description: "Bad Request: file is too big" });
  await assert.rejects(() => enviarDocumento(1, Buffer.from("x"), "a.pdf", "z", { token: "TK", fetchFn: erro }), /sendDocument: Bad Request/);

  const semToken = fetchFalso({ ok: true });
  await assert.rejects(() => enviarDocumento(1, Buffer.from("x"), "a.pdf", "z", { token: "", fetchFn: semToken }), /TELEGRAM_BOT_TOKEN/);
  assert.equal(semToken.chamadas.length, 0);
});
