// backend/src/services/notificacoes.js
// Destinatários dos relatórios diários pelo Telegram (supervisores por UF e gerentes com o
// consolidado) e log dos envios. Dois blobs em app_config, mesmo padrão de frota.js:
//   - "notificacoes_destinatarios" → { destinatarios: [...] }
//   - "notificacoes_envios"        → { envios: [...] } (mais recentes primeiro, no máximo 300)
import { getSupabaseClient } from "./supabaseClient.js";

const CHAVE_DESTINATARIOS = "notificacoes_destinatarios";
const CHAVE_ENVIOS = "notificacoes_envios";
const PADRAO_DESTINATARIOS = { destinatarios: [] };
const PADRAO_ENVIOS = { envios: [] };

export const PERFIS = ["supervisor", "gerente"];
export const RELATORIOS = ["abertura", "fechamento", "semanal"];
export const LIMITE_ENVIOS = 300;

const ALFABETO_CODIGO = "abcdefghijklmnopqrstuvwxyz0123456789";
const TAMANHO_CODIGO = 8;
const MAX_TENTATIVAS_CODIGO = 1000;

let cacheDestinatarios = null;
let cacheEnvios = null;

export async function inicializar() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("app_config")
    .select("key, payload")
    .in("key", [CHAVE_DESTINATARIOS, CHAVE_ENVIOS]);
  if (error) throw error;

  const porChave = new Map((data ?? []).map((linha) => [linha.key, linha.payload]));
  const destinatarios = porChave.get(CHAVE_DESTINATARIOS);
  const envios = porChave.get(CHAVE_ENVIOS);
  cacheDestinatarios = normalizarPayloadDestinatarios(destinatarios);
  cacheEnvios = Array.isArray(envios?.envios) ? envios : PADRAO_ENVIOS;
  return cacheDestinatarios;
}

function normalizarPayloadDestinatarios(payload) {
  return Array.isArray(payload?.destinatarios) ? payload : PADRAO_DESTINATARIOS;
}

// Relê a lista direto do app_config e atualiza o cache. Necessário porque o cache em memória
// pode estar velho (outra instância do backend, ou edição manual no Supabase): toda escrita
// parte da versão gravada, não da que está em memória. `supabase` só é passado nos testes.
export async function recarregarDestinatarios({ supabase = null } = {}) {
  const cliente = supabase ?? getSupabaseClient();
  const { data, error } = await cliente
    .from("app_config")
    .select("payload")
    .eq("key", CHAVE_DESTINATARIOS)
    .maybeSingle();
  if (error) throw error;
  cacheDestinatarios = normalizarPayloadDestinatarios(data?.payload);
  return cacheDestinatarios.destinatarios;
}

export function lerDestinatarios() {
  return (cacheDestinatarios ?? PADRAO_DESTINATARIOS).destinatarios;
}

export function destinatarioPorId(id) {
  return lerDestinatarios().find((d) => d.id === id) ?? null;
}

async function gravar(chave, payload, cliente = null) {
  const supabase = cliente ?? getSupabaseClient();
  const { error } = await supabase
    .from("app_config")
    .upsert({ key: chave, payload, updated_at: new Date().toISOString() });
  if (error) throw error;
}

async function salvarDestinatarios(destinatarios, cliente = null) {
  const payload = { destinatarios };
  await gravar(CHAVE_DESTINATARIOS, payload, cliente);
  cacheDestinatarios = payload;
  return destinatarios;
}

// Fila de escrita: "ler blob -> alterar -> gravar" não pode intercalar entre requisições
// (rotas da tela e o polling do Telegram mexem na mesma lista).
let fila = Promise.resolve();

export function comTravaNotificacoes(fn) {
  const execucao = fila.then(fn, fn);
  fila = execucao.catch(() => {});
  return execucao;
}

// As três escritas abaixo devem ser chamadas dentro de comTravaNotificacoes. Cada uma relê a
// lista do banco antes de alterar, para não sobrescrever o que foi gravado por fora.
// `supabase` só é passado nos testes.
export async function inserirDestinatario(destinatario, { supabase = null } = {}) {
  const atuais = await recarregarDestinatarios({ supabase });
  await salvarDestinatarios([...atuais, destinatario], supabase);
  return destinatario;
}

export async function substituirDestinatario(novo, { supabase = null } = {}) {
  const atuais = await recarregarDestinatarios({ supabase });
  await salvarDestinatarios(atuais.map((d) => (d.id === novo.id ? novo : d)), supabase);
  return novo;
}

export async function removerDestinatario(id, { supabase = null } = {}) {
  const atuais = await recarregarDestinatarios({ supabase });
  await salvarDestinatarios(atuais.filter((d) => d.id !== id), supabase);
}

// Log de envios: fila própria (não usa comTravaNotificacoes, para poder ser chamado de dentro
// de uma operação que já está com a trava de destinatários sem travar a si mesma).
let filaEnvios = Promise.resolve();

export function registrarEnvios(entradas) {
  const execucao = filaEnvios.then(async () => {
    if (!entradas?.length) return lerEnviosSync(LIMITE_ENVIOS);
    const envios = acumularEnvios(lerEnviosSync(LIMITE_ENVIOS), entradas);
    const payload = { envios };
    await gravar(CHAVE_ENVIOS, payload);
    cacheEnvios = payload;
    return envios;
  });
  filaEnvios = execucao.catch(() => {});
  return execucao;
}

function lerEnviosSync(limite) {
  return (cacheEnvios ?? PADRAO_ENVIOS).envios.slice(0, limite);
}

// Mais recentes primeiro.
export async function lerEnvios(limite = 100) {
  return lerEnviosSync(limite);
}

// ---------------------------------------------------------------------------------------------
// Funções puras (testadas em notificacoes.test.js)
// ---------------------------------------------------------------------------------------------

function normalizarRelatorios(relatorios) {
  const lista = Array.isArray(relatorios) ? relatorios : [];
  return RELATORIOS.filter((r) => lista.includes(r));
}

function normalizarUf(perfil, uf) {
  if (perfil !== "supervisor") return null;
  const texto = String(uf ?? "").trim().toUpperCase();
  return texto || null;
}

export function validarDestinatario(dados) {
  if (!dados || typeof dados !== "object") return ["Corpo da requisição inválido"];
  const erros = [];

  if (!String(dados.nome ?? "").trim()) erros.push("Nome é obrigatório");

  if (!PERFIS.includes(dados.perfil)) erros.push(`Perfil inválido — use ${PERFIS.join(" ou ")}`);
  else if (dados.perfil === "supervisor" && !normalizarUf(dados.perfil, dados.uf)) {
    erros.push("UF é obrigatória para supervisor");
  }

  const relatorios = Array.isArray(dados.relatorios) ? dados.relatorios : [];
  const invalidos = relatorios.filter((r) => !RELATORIOS.includes(r));
  if (invalidos.length) erros.push(`Relatório inválido: ${invalidos.join(", ")} — use ${RELATORIOS.join(" ou ")}`);
  else if (!relatorios.length) erros.push("Escolha pelo menos um relatório");

  return erros;
}

export function montarDestinatario(dados, { id, codigoAtivacao, agoraIso = new Date().toISOString() }) {
  return {
    id,
    nome: String(dados.nome).trim(),
    perfil: dados.perfil,
    uf: normalizarUf(dados.perfil, dados.uf),
    relatorios: normalizarRelatorios(dados.relatorios),
    ativo: dados.ativo !== false,
    codigoAtivacao,
    chatId: null,
    telegramUsuario: null,
    ativadoEm: null,
    criadoEm: agoraIso,
  };
}

// Só os campos editáveis pela tela; código, chat e ativação ficam como estavam.
export function editarDestinatario(atual, dados) {
  return {
    ...atual,
    nome: String(dados.nome).trim(),
    perfil: dados.perfil,
    uf: normalizarUf(dados.perfil, dados.uf),
    relatorios: normalizarRelatorios(dados.relatorios),
    ativo: dados.ativo !== false,
  };
}

export function proximoIdDestinatario(lista) {
  let maior = 0;
  for (const d of lista) {
    const m = /^d(\d+)$/.exec(d.id ?? "");
    if (m && Number(m[1]) > maior) maior = Number(m[1]);
  }
  return `d${maior + 1}`;
}

// `existentes`: lista de destinatários ou de códigos (strings).
export function gerarCodigoAtivacao(existentes, random = Math.random) {
  const usados = new Set((existentes ?? []).map((e) => (typeof e === "string" ? e : e?.codigoAtivacao)).filter(Boolean));
  for (let tentativa = 0; tentativa < MAX_TENTATIVAS_CODIGO; tentativa += 1) {
    let codigo = "";
    for (let i = 0; i < TAMANHO_CODIGO; i += 1) {
      codigo += ALFABETO_CODIGO[Math.floor(random() * ALFABETO_CODIGO.length) % ALFABETO_CODIGO.length];
    }
    if (!usados.has(codigo)) return codigo;
  }
  throw new Error("Não foi possível gerar um código de ativação único");
}

// Liga o chat do Telegram ao destinatário dono do código. Não muta a lista recebida.
// Retorno: { lista, destinatario, motivo, alterado }
//   - sucesso: destinatario vinculado, motivo null, alterado true (gravar a lista nova);
//   - mesmo chat de novo: destinatario atual, motivo null, alterado false (nada a gravar);
//   - código vinculado a OUTRO chat: destinatario null, motivo "ja-ativado" (link repassado
//     a outra pessoa não "rouba" a ativação — é preciso gerar um link novo);
//   - código inexistente: destinatario null, motivo "codigo-desconhecido".
export function vincularChat(lista, codigo, { chatId, usuario = null, agoraIso = new Date().toISOString() } = {}) {
  const alvo = String(codigo ?? "").trim().toLowerCase();
  const atual = alvo ? lista.find((d) => d.codigoAtivacao === alvo) : null;
  if (!atual) return { lista, destinatario: null, motivo: "codigo-desconhecido", alterado: false };

  if (atual.chatId !== null && atual.chatId !== undefined) {
    if (String(atual.chatId) === String(chatId)) return { lista, destinatario: atual, motivo: null, alterado: false };
    return { lista, destinatario: null, motivo: "ja-ativado", alterado: false };
  }

  const destinatario = { ...atual, chatId, telegramUsuario: usuario ?? null, ativadoEm: agoraIso };
  return { lista: lista.map((d) => (d === atual ? destinatario : d)), destinatario, motivo: null, alterado: true };
}

export function destinatariosDoRelatorio(lista, tipo) {
  return lista.filter((d) => d.ativo && d.chatId !== null && d.chatId !== undefined && d.relatorios?.includes(tipo));
}

// Novos entram no topo (o último da lista recebida é o mais recente); corta em LIMITE_ENVIOS.
export function acumularEnvios(atuais, novas, limite = LIMITE_ENVIOS) {
  return [...[...novas].reverse(), ...(atuais ?? [])].slice(0, limite);
}
