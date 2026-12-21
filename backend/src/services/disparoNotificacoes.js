// backend/src/services/disparoNotificacoes.js
// Monta e envia os relatórios do Telegram (abertura, fechamento, semanal).
//   - Supervisor → relatório da UF dele (buildAbertura/buildFechamento/buildSemanal).
//   - Gerente    → consolidado por UF (buildConsolidado/buildConsolidadoSemanal).
// O disparo agendado (pg_cron → POST /api/notificacoes/disparar) força a recarga dos chamados;
// se ela falhar, grava UMA falha global no log e não envia nada (melhor nada do que números
// velhos). Prévia e "Enviar teste" usam o cache normal.
// Os três vão como PDF (pdfDiario.js para abertura/fechamento, pdfSemanal.js para o semanal)
// com uma legenda curta; se o PDF falhar, cai para o texto de sempre e o log registra o motivo.
import { excluirCancelados } from "./filtros.js";
import { filtrarPorEspecialidadeSetor } from "./fechamentoSemanal.js";
import { carregarChamadosEnriquecidos } from "./enriquecimento.js";
import {
  RELATORIOS,
  destinatariosDoRelatorio,
  recarregarDestinatarios,
  registrarEnvios,
} from "./notificacoes.js";
import { enviarDocumento, enviarMensagem, sincronizarAtivacoes } from "./telegram.js";
import { gerarPdfSemanal, nomeArquivoPdfSemanal } from "./pdfSemanal.js";
import { gerarPdfDiario, nomeArquivoPdfDiario } from "./pdfDiario.js";
import { resumoControle } from "./controleRelatorios.js";
import {
  buildAbertura,
  buildConsolidado,
  buildConsolidadoSemanal,
  buildFechamento,
  buildSemanal,
  chamadosDasUfsRelatorio,
  dataHojeBrasilia,
  formatarAbertura,
  formatarConsolidado,
  formatarConsolidadoSemanal,
  formatarFechamento,
  formatarLegendaDiaria,
  formatarLegendaSemanal,
  formatarSemanal,
} from "./relatoriosDiarios.js";

// ---------------------------------------------------------------------------------------------
// Funções puras
// ---------------------------------------------------------------------------------------------

// Setor = Manutenção + Engenharia, sem cancelados.
export function prepararChamados(chamados) {
  return filtrarPorEspecialidadeSetor(excluirCancelados(chamados ?? []), "todas");
}

function validarTipo(tipo) {
  if (!RELATORIOS.includes(tipo)) throw new Error(`Tipo de relatório inválido: ${tipo}`);
}

// `chamadosSetor` já preparado (prepararChamados). `cache` evita recalcular o mesmo relatório
// para vários destinatários da mesma UF (ou vários gerentes).
export function textoDoDestinatario(chamadosSetor, destinatario, { tipo, hoje, appUrl = null }, cache = new Map()) {
  validarTipo(tipo);
  const opcoesTexto = { nome: destinatario.nome, appUrl };

  if (destinatario.perfil === "gerente") {
    const chave = "gerente";
    if (!cache.has(chave)) {
      cache.set(
        chave,
        tipo === "semanal" ? buildConsolidadoSemanal(chamadosSetor, { hoje }) : buildConsolidado(chamadosSetor, { hoje, tipo })
      );
    }
    const r = cache.get(chave);
    return tipo === "semanal" ? formatarConsolidadoSemanal(r, opcoesTexto) : formatarConsolidado(r, opcoesTexto);
  }

  const uf = destinatario.uf ?? null;
  const chave = `uf:${uf}`;
  if (!cache.has(chave)) {
    const build = { abertura: buildAbertura, fechamento: buildFechamento, semanal: buildSemanal }[tipo];
    cache.set(chave, build(chamadosSetor, { hoje, uf }));
  }
  const formatar = { abertura: formatarAbertura, fechamento: formatarFechamento, semanal: formatarSemanal }[tipo];
  return formatar(cache.get(chave), opcoesTexto);
}

// Chave de cache do relatório de um destinatário: todos os gerentes veem o mesmo consolidado;
// supervisores da mesma UF, o mesmo relatório.
function chaveRelatorio(destinatario) {
  return destinatario.perfil === "gerente" ? "gerente" : `uf:${destinatario.uf ?? null}`;
}

function mensagensDoSetor(chamadosSetor, destinatarios, { tipo, hoje, appUrl = null }) {
  const cache = new Map();
  return (destinatarios ?? []).map((destinatario) => ({
    destinatario,
    texto: textoDoDestinatario(chamadosSetor, destinatario, { tipo, hoje, appUrl }, cache),
  }));
}

// chamados enriquecidos (sem filtro) + destinatários → [{ destinatario, texto }], na mesma ordem.
export function montarMensagens(chamados, destinatarios, { tipo, hoje, appUrl = null }) {
  validarTipo(tipo);
  return mensagensDoSetor(prepararChamados(chamados), destinatarios, { tipo, hoje, appUrl });
}

// Loja líder de abertura e críticos do período do relatório, para a legenda. Gerente: só MG + BA.
function controleDaLegenda(chamadosSetor, destinatario, { tipo, hoje }) {
  if (destinatario.perfil === "gerente") return resumoControle(chamadosDasUfsRelatorio(chamadosSetor), { tipo, hoje });
  return resumoControle(chamadosSetor, { tipo, hoje, uf: destinatario.uf ?? null });
}

// Legenda curta do PDF semanal (o detalhe vai no PDF).
export function legendaSemanalDoDestinatario(chamadosSetor, destinatario, { hoje, appUrl = null }) {
  const r =
    destinatario.perfil === "gerente"
      ? buildConsolidadoSemanal(chamadosSetor, { hoje })
      : buildSemanal(chamadosSetor, { hoje, uf: destinatario.uf ?? null });
  const controle = controleDaLegenda(chamadosSetor, destinatario, { tipo: "semanal", hoje });
  return formatarLegendaSemanal(r, { nome: destinatario.nome, appUrl, controle });
}

// Legenda curta do PDF de qualquer tipo. Gerente: consolidado só de MG + BA.
export function legendaDoDestinatario(chamadosSetor, destinatario, { tipo, hoje, appUrl = null }) {
  validarTipo(tipo);
  if (tipo === "semanal") return legendaSemanalDoDestinatario(chamadosSetor, destinatario, { hoje, appUrl });
  let r;
  if (destinatario.perfil === "gerente") r = buildConsolidado(chamadosDasUfsRelatorio(chamadosSetor), { hoje, tipo });
  else if (tipo === "abertura") r = buildAbertura(chamadosSetor, { hoje, uf: destinatario.uf ?? null });
  else r = buildFechamento(chamadosSetor, { hoje, uf: destinatario.uf ?? null });
  const controle = controleDaLegenda(chamadosSetor, destinatario, { tipo, hoje });
  return formatarLegendaDiaria(r, { nome: destinatario.nome, appUrl, controle });
}

// Gerador padrão por tipo (semanal → pdfSemanal; abertura/fechamento → pdfDiario).
export function gerarPdfRelatorio(opcoes) {
  return opcoes.tipo === "semanal" ? gerarPdfSemanal(opcoes) : gerarPdfDiario(opcoes);
}

function nomeArquivoPdf({ tipo, hoje, destinatario }) {
  return tipo === "semanal" ? nomeArquivoPdfSemanal({ hoje, destinatario }) : nomeArquivoPdfDiario({ tipo, hoje, destinatario });
}

// PDF de um destinatário → { buffer, nomeArquivo }. `cache` (chave → Promise) gera um PDF só
// por UF / um só para os gerentes; o nome do destinatário fica de fora do PDF para que ele possa
// ser compartilhado entre quem tem a mesma chave.
export function pdfDoDestinatario(chamadosSetor, destinatario, { tipo, hoje, geradoEm, gerarPdf = gerarPdfRelatorio }, cache = new Map()) {
  validarTipo(tipo);
  const chave = `${tipo}:${chaveRelatorio(destinatario)}`;
  if (!cache.has(chave)) {
    const alvo = destinatario.perfil === "gerente" ? { perfil: "gerente" } : { perfil: destinatario.perfil, uf: destinatario.uf ?? null };
    cache.set(
      chave,
      Promise.resolve()
        .then(() => gerarPdf({ tipo, hoje, chamadosSetor, destinatario: alvo, geradoEm }))
        .then((buffer) => ({ buffer, nomeArquivo: nomeArquivoPdf({ tipo, hoje, destinatario: alvo }) }))
    );
  }
  return cache.get(chave);
}

// Compatibilidade: PDF semanal de um destinatário.
export function pdfSemanalDoDestinatario(chamadosSetor, destinatario, { hoje, geradoEm, gerarPdf = gerarPdfRelatorio }, cache = new Map()) {
  return pdfDoDestinatario(chamadosSetor, destinatario, { tipo: "semanal", hoje, geradoEm, gerarPdf }, cache);
}

// ---------------------------------------------------------------------------------------------
// Disparo (rede + persistência). `deps` só é passado nos testes.
// ---------------------------------------------------------------------------------------------

const DEPS_PADRAO = {
  sincronizar: () => sincronizarAtivacoes(),
  recarregar: () => recarregarDestinatarios(),
  carregarChamados: (opcoes) => carregarChamadosEnriquecidos(opcoes),
  enviar: (chatId, texto) => enviarMensagem(chatId, texto),
  enviarDocumento: (chatId, buffer, nomeArquivo, legenda) => enviarDocumento(chatId, buffer, nomeArquivo, legenda),
  gerarPdf: (opcoes) => gerarPdfRelatorio(opcoes),
  registrar: (entradas) => registrarEnvios(entradas),
  agora: () => new Date(),
  appUrl: () => process.env.APP_URL || null,
};

async function registrarSemFalhar(registrar, entradas) {
  try {
    await registrar(entradas);
  } catch (err) {
    console.error("[notificacoes] Falha ao gravar o log de envios:", err.message);
  }
}

// Envia o relatório `tipo`. Com `somenteId`, envia só para esse destinatário (botão "Enviar
// teste": não exige que ele assine o tipo nem que esteja ativo, só que tenha chat vinculado).
// Retorna { tipo, data, enviados, falhas, erro? }.
export async function dispararRelatorio(tipo, { somenteId = null, teste = false, forceRefresh = false, deps = {} } = {}) {
  validarTipo(tipo);
  const d = { ...DEPS_PADRAO, ...deps };
  const agora = d.agora();
  const hoje = dataHojeBrasilia(agora);
  const em = agora.toISOString();
  const falhaGlobal = async (erro) => {
    await registrarSemFalhar(d.registrar, [{ em, tipo, destinatarioId: null, nome: null, ok: false, erro, teste }]);
    return { tipo, data: hoje, enviados: 0, falhas: 1, erro };
  };

  // Ativações pendentes primeiro (quem acabou de tocar em "Iniciar" já recebe). Não fatal.
  try {
    await d.sincronizar();
  } catch (err) {
    console.warn("[notificacoes] Falha ao sincronizar ativações antes do disparo:", err.message);
  }

  let destinatarios;
  try {
    const lista = await d.recarregar();
    destinatarios = somenteId
      ? lista.filter((x) => x.id === somenteId && x.chatId !== null && x.chatId !== undefined)
      : destinatariosDoRelatorio(lista, tipo);
  } catch (err) {
    console.error(`[notificacoes] Falha ao ler destinatários (${tipo}):`, err.message);
    return falhaGlobal(`Falha ao ler destinatários: ${err.message}`);
  }
  if (!destinatarios.length) return { tipo, data: hoje, enviados: 0, falhas: 0 };

  const appUrl = d.appUrl();
  let chamadosSetor;
  let mensagens;
  try {
    const { chamados } = await d.carregarChamados({ forceRefresh });
    chamadosSetor = prepararChamados(chamados);
    mensagens = mensagensDoSetor(chamadosSetor, destinatarios, { tipo, hoje, appUrl });
  } catch (err) {
    console.error(`[notificacoes] Falha ao carregar chamados (${tipo}):`, err.message);
    return falhaGlobal(`Falha ao carregar chamados: ${err.message}`);
  }

  // PDF + legenda curta (todos os tipos). Se o PDF não sair, manda o texto e anota no log.
  const cachePdf = new Map();
  const enviarUm = async (destinatario, texto) => {
    let documento;
    let legenda;
    try {
      documento = await pdfDoDestinatario(chamadosSetor, destinatario, { tipo, hoje, geradoEm: agora, gerarPdf: d.gerarPdf }, cachePdf);
      legenda = legendaDoDestinatario(chamadosSetor, destinatario, { tipo, hoje, appUrl });
    } catch (err) {
      console.warn(`[notificacoes] Falha ao gerar o PDF (${tipo}) para ${destinatario.id}; enviando em texto:`, err.message);
      await d.enviar(destinatario.chatId, texto);
      return `PDF indisponível (${err.message}); enviado em texto`;
    }
    await d.enviarDocumento(destinatario.chatId, documento.buffer, documento.nomeArquivo, legenda);
    return null;
  };

  // Um a um: o erro de um destinatário (bloqueou o bot, chat apagado…) não para os outros.
  const entradas = [];
  for (const { destinatario, texto } of mensagens) {
    const base = { em, tipo, destinatarioId: destinatario.id, nome: destinatario.nome, teste };
    try {
      const observacao = await enviarUm(destinatario, texto);
      entradas.push({ ...base, ok: true, erro: observacao });
    } catch (err) {
      console.warn(`[notificacoes] Falha ao enviar ${tipo} para ${destinatario.id}:`, err.message);
      entradas.push({ ...base, ok: false, erro: err.message });
    }
  }
  await registrarSemFalhar(d.registrar, entradas);

  const enviados = entradas.filter((e) => e.ok).length;
  return { tipo, data: hoje, enviados, falhas: entradas.length - enviados };
}

// Trava em memória por tipo: se o pg_cron (ou um retry) chamar de novo enquanto o mesmo tipo
// ainda está rodando, não envia duas vezes.
const emAndamento = new Map();

export function iniciarDisparo(tipo, { deps = {} } = {}) {
  if (emAndamento.has(tipo)) return { jaEmAndamento: true, execucao: emAndamento.get(tipo) };
  const execucao = dispararRelatorio(tipo, { forceRefresh: true, deps }).finally(() => {
    emAndamento.delete(tipo);
  });
  emAndamento.set(tipo, execucao);
  return { jaEmAndamento: false, execucao };
}
