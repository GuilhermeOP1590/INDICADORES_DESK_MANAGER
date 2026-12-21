// backend/src/services/telegram.js
// Cliente mínimo da Telegram Bot API (via fetch) + ativação dos destinatários por polling.
// Ativação: o link https://t.me/<bot>?start=<codigo> faz o Telegram mandar "/start <codigo>"
// ao bot; aqui lemos as atualizações (getUpdates, sem webhook), ligamos o chat ao destinatário
// dono do código e respondemos confirmando. Sem TELEGRAM_BOT_TOKEN o polling vira no-op.
// O polling só roda no Render (RENDER=true) ou com TELEGRAM_POLLING_ATIVO=true: um backend
// local lendo as mesmas atualizações "roubaria" as ativações do Render.
import {
  comTravaNotificacoes,
  recarregarDestinatarios,
  substituirDestinatario,
  vincularChat,
} from "./notificacoes.js";
import { escaparHtml } from "./relatoriosDiarios.js";

const API = "https://api.telegram.org";
const TIMEOUT_MS = 15000;
// Upload de documento (PDF semanal) leva mais tempo que uma mensagem de texto.
const TIMEOUT_UPLOAD_MS = 30000;
const LIMITE_LEGENDA = 1024;

export function telegramConfigurado(token = process.env.TELEGRAM_BOT_TOKEN) {
  return Boolean(token);
}

// O Render define RENDER=true nos serviços dele; fora dele, só com opt-in explícito.
export function pollingTelegramPermitido(env = process.env) {
  return env?.RENDER === "true" || env?.TELEGRAM_POLLING_ATIVO === "true";
}

// `corpo` → POST JSON; `formulario` (FormData) → POST multipart (o fetch define o boundary);
// nenhum dos dois → GET.
async function chamarApi(metodo, { token, fetchFn, query = null, corpo = null, formulario = null, timeoutMs = TIMEOUT_MS }) {
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN não configurado");
  const qs = query ? `?${query}` : "";
  const url = `${API}/bot${token}/${metodo}${qs}`;
  let opcoes = { method: "GET" };
  if (formulario) opcoes = { method: "POST", body: formulario };
  else if (corpo) opcoes = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) };
  opcoes.signal = AbortSignal.timeout(timeoutMs);

  const resposta = await fetchFn(url, opcoes);
  // Proxy/gateway pode devolver HTML (502, 504…): sem JSON, reporta só o status HTTP.
  const json = await resposta.json().catch(() => null);
  if (!json) throw new Error(`Telegram ${metodo}: HTTP ${resposta.status}`);
  if (!json.ok) {
    throw new Error(`Telegram ${metodo}: ${json?.description ?? "erro desconhecido"}`);
  }
  return json.result;
}

export async function enviarMensagem(chatId, texto, { token = process.env.TELEGRAM_BOT_TOKEN, fetchFn = fetch } = {}) {
  return chamarApi("sendMessage", {
    token,
    fetchFn,
    corpo: { chat_id: chatId, text: texto, parse_mode: "HTML", disable_web_page_preview: true },
  });
}

// Envia um arquivo (ex.: o PDF semanal) com legenda em HTML. A legenda do Telegram tem limite
// de 1024 caracteres: o chamador deve mandar algo curto; aqui só garantimos o corte.
export async function enviarDocumento(
  chatId,
  buffer,
  nomeArquivo,
  legenda = null,
  { token = process.env.TELEGRAM_BOT_TOKEN, fetchFn = fetch, tipoConteudo = "application/pdf" } = {}
) {
  const formulario = new FormData();
  formulario.append("chat_id", String(chatId));
  formulario.append("document", new Blob([buffer], { type: tipoConteudo }), nomeArquivo);
  if (legenda) {
    formulario.append("caption", String(legenda).slice(0, LIMITE_LEGENDA));
    formulario.append("parse_mode", "HTML");
  }
  return chamarApi("sendDocument", { token, fetchFn, formulario, timeoutMs: TIMEOUT_UPLOAD_MS });
}

export async function buscarAtualizacoes(offset, { token = process.env.TELEGRAM_BOT_TOKEN, fetchFn = fetch, limite = null } = {}) {
  const params = new URLSearchParams();
  if (offset !== null && offset !== undefined) params.set("offset", String(offset));
  if (limite) params.set("limit", String(limite));
  params.set("timeout", "0");
  return chamarApi("getUpdates", { token, fetchFn, query: params.toString() });
}

// ---------------------------------------------------------------------------------------------
// Funções puras (testadas em telegram.test.js)
// ---------------------------------------------------------------------------------------------

const REGEX_START = /^\/start(?:@\w+)?\s+([a-z0-9]+)\s*$/i;

export function extrairAtivacoes(updates) {
  const ativacoes = [];
  for (const u of updates ?? []) {
    const msg = u?.message;
    // Só conversa individual com o bot: /start num grupo ligaria o grupo inteiro ao destinatário.
    if (msg?.chat?.type !== "private") continue;
    const m = REGEX_START.exec(msg?.text ?? "");
    if (!m || msg?.chat?.id === undefined) continue;
    ativacoes.push({
      updateId: u.update_id,
      chatId: msg.chat.id,
      usuario: msg.from?.username ?? msg.from?.first_name ?? null,
      codigo: m[1].toLowerCase(),
    });
  }
  return ativacoes;
}

export function proximoOffset(updates, atual) {
  let maior = null;
  for (const u of updates ?? []) {
    if (typeof u?.update_id === "number" && (maior === null || u.update_id > maior)) maior = u.update_id;
  }
  if (maior === null) return atual;
  const proximo = maior + 1;
  return atual !== null && atual !== undefined && atual > proximo ? atual : proximo;
}

const RESPOSTA_FALHA = "Não consegui concluir agora; peça um novo link a quem cadastrou você.";

// Texto que o bot responde para cada resultado de ativação (`{ destinatario, motivo }` de
// vincularChat, ou `{ erro: true }` quando a gravação falhou).
export function respostaAtivacao(resultado) {
  if (resultado?.erro) return RESPOSTA_FALHA;
  if (resultado?.destinatario) {
    return `✅ Pronto, ${escaparHtml(resultado.destinatario.nome)}! Você vai receber os relatórios por aqui.`;
  }
  if (resultado?.motivo === "ja-ativado") return "Este link já foi usado. Peça um novo link a quem cadastrou você.";
  return "Código não reconhecido. Peça um novo link a quem cadastrou você nas notificações.";
}

// ---------------------------------------------------------------------------------------------
// Orquestração (rede + persistência)
// ---------------------------------------------------------------------------------------------

let offsetAtual = null;
let sincronizacaoEmAndamento = null;
let avisouSemToken = false;

function avisarSemToken() {
  if (avisouSemToken) return;
  avisouSemToken = true;
  console.warn("[telegram] TELEGRAM_BOT_TOKEN não definido — notificações por Telegram desativadas.");
}

// Vincula o chat e grava, relendo a lista do banco antes (dentro da trava). Injetável nos testes.
function vincularEPersistir(ativacao) {
  return comTravaNotificacoes(async () => {
    const lista = await recarregarDestinatarios();
    const resultado = vincularChat(lista, ativacao.codigo, {
      chatId: ativacao.chatId,
      usuario: ativacao.usuario,
      agoraIso: new Date().toISOString(),
    });
    if (resultado.alterado) await substituirDestinatario(resultado.destinatario);
    return resultado;
  });
}

async function processarAtualizacoes({ token, fetchFn, vincular }) {
  const updates = await buscarAtualizacoes(offsetAtual, { token, fetchFn });
  if (!updates.length) return { ativados: [], naoReconhecidos: 0, jaAtivados: 0, falhas: 0 };

  offsetAtual = proximoOffset(updates, offsetAtual);
  // Confirma já as atualizações lidas: se o processo reiniciar, elas não voltam (evita
  // responder "Pronto" duas vezes). limit=1 para não puxar novas que ficariam sem tratamento.
  await buscarAtualizacoes(offsetAtual, { token, fetchFn, limite: 1 }).catch((err) =>
    console.warn("[telegram] Falha ao confirmar atualizações:", err.message)
  );

  const ativados = [];
  let naoReconhecidos = 0;
  let jaAtivados = 0;
  let falhas = 0;
  for (const ativacao of extrairAtivacoes(updates)) {
    // Uma ativação com erro (ex.: Supabase fora) não pode impedir as outras nem ficar sem resposta.
    let resultado;
    try {
      resultado = await vincular(ativacao);
    } catch (err) {
      console.warn(`[telegram] Falha ao ativar o chat ${ativacao.chatId}:`, err.message);
      resultado = { erro: true };
    }

    if (resultado.erro) falhas += 1;
    else if (resultado.destinatario) ativados.push(resultado.destinatario);
    else if (resultado.motivo === "ja-ativado") jaAtivados += 1;
    else naoReconhecidos += 1;

    await enviarMensagem(ativacao.chatId, respostaAtivacao(resultado), { token, fetchFn }).catch((err) =>
      console.warn(`[telegram] Falha ao responder o chat ${ativacao.chatId}:`, err.message)
    );
  }
  return { ativados, naoReconhecidos, jaAtivados, falhas };
}

// Lê as atualizações pendentes e vincula os chats. Chamadas concorrentes (polling + tela)
// reaproveitam a mesma execução em andamento. Fora do Render (sem TELEGRAM_POLLING_ATIVO)
// não lê nada e devolve `desativado: true`. `vincular` só é passado nos testes.
export function sincronizarAtivacoes({
  token = process.env.TELEGRAM_BOT_TOKEN,
  fetchFn = fetch,
  env = process.env,
  vincular = vincularEPersistir,
} = {}) {
  if (!token) {
    avisarSemToken();
    return Promise.resolve({ ativados: [], naoReconhecidos: 0 });
  }
  if (!pollingTelegramPermitido(env)) {
    return Promise.resolve({ ativados: [], naoReconhecidos: 0, desativado: true });
  }
  if (!sincronizacaoEmAndamento) {
    sincronizacaoEmAndamento = processarAtualizacoes({ token, fetchFn, vincular }).finally(() => {
      sincronizacaoEmAndamento = null;
    });
  }
  return sincronizacaoEmAndamento;
}

export function iniciarPollingTelegram(intervaloMs = 60000) {
  if (!telegramConfigurado()) {
    avisarSemToken();
    return null;
  }
  if (!pollingTelegramPermitido()) {
    console.info(
      "[telegram] Polling de ativações desligado fora do Render (defina TELEGRAM_POLLING_ATIVO=true para ligar localmente)."
    );
    return null;
  }
  const rodar = () =>
    sincronizarAtivacoes().catch((err) => console.error("[telegram] Erro ao sincronizar ativações:", err.message));
  rodar();
  const timer = setInterval(rodar, intervaloMs);
  timer.unref?.();
  return timer;
}
