// backend/src/routes/notificacoes.js
// Configurações → Notificações: destinatários dos relatórios do Telegram, prévia, envio de teste,
// histórico. Montado em /api, atrás do basicAuth. A rota pública do agendamento
// (POST /api/notificacoes/disparar) fica fora deste router: é registrada no index.js antes do
// basicAuth, com o handler criado por criarHandlerDisparo.
import crypto from "node:crypto";
import { Router } from "express";
import {
  PERFIS,
  RELATORIOS,
  comTravaNotificacoes,
  editarDestinatario,
  gerarCodigoAtivacao,
  inserirDestinatario,
  lerEnvios,
  montarDestinatario,
  proximoIdDestinatario,
  recarregarDestinatarios,
  removerDestinatario,
  substituirDestinatario,
  validarDestinatario,
} from "../services/notificacoes.js";
import { pollingTelegramPermitido, sincronizarAtivacoes, telegramConfigurado } from "../services/telegram.js";
import {
  dispararRelatorio,
  iniciarDisparo,
  montarMensagens,
  pdfDoDestinatario,
  prepararChamados,
} from "../services/disparoNotificacoes.js";
import { carregarChamadosEnriquecidos } from "../services/enriquecimento.js";
import { dataHojeBrasilia } from "../services/relatoriosDiarios.js";

export const BOT_USUARIO = "EcoManutbot";

export const notificacoesRouter = Router();

const linkAtivacao = (codigo) => `https://t.me/${BOT_USUARIO}?start=${codigo}`;
const comLink = (d) => ({ ...d, linkAtivacao: linkAtivacao(d.codigoAtivacao) });
const ordenar = (lista) => [...lista].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
const listaComLinks = (lista) => ordenar(lista).map(comLink);

function responderErro(res, error) {
  console.error(error);
  res.status(500).json({ erro: error.message });
}

// Executa uma escrita dentro da trava e traduz { status, erro } em resposta HTTP.
async function escrever(res, fn, statusSucesso = 200) {
  try {
    const resultado = await comTravaNotificacoes(fn);
    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.status(statusSucesso).json(resultado.corpo);
  } catch (error) {
    responderErro(res, error);
  }
}

notificacoesRouter.get("/notificacoes/destinatarios", async (req, res) => {
  try {
    const lista = await recarregarDestinatarios();
    res.json({
      destinatarios: listaComLinks(lista),
      botUsuario: BOT_USUARIO,
      telegramConfigurado: telegramConfigurado(),
      pollingAtivo: pollingTelegramPermitido(),
      perfis: PERFIS,
      relatorios: RELATORIOS,
    });
  } catch (error) {
    responderErro(res, error);
  }
});

notificacoesRouter.post("/notificacoes/destinatarios", (req, res) =>
  escrever(
    res,
    async () => {
      const lista = await recarregarDestinatarios();
      const erros = validarDestinatario(req.body);
      if (erros.length > 0) return { status: 400, erro: erros.join("; ") };
      const destinatario = montarDestinatario(req.body, {
        id: proximoIdDestinatario(lista),
        codigoAtivacao: gerarCodigoAtivacao(lista),
      });
      return { corpo: comLink(await inserirDestinatario(destinatario)) };
    },
    201
  )
);

notificacoesRouter.put("/notificacoes/destinatarios/:id", (req, res) =>
  escrever(res, async () => {
    const lista = await recarregarDestinatarios();
    const atual = lista.find((d) => d.id === req.params.id);
    if (!atual) return { status: 404, erro: `Destinatário ${req.params.id} não encontrado` };
    const erros = validarDestinatario(req.body);
    if (erros.length > 0) return { status: 400, erro: erros.join("; ") };
    return { corpo: comLink(await substituirDestinatario(editarDestinatario(atual, req.body))) };
  })
);

notificacoesRouter.delete("/notificacoes/destinatarios/:id", (req, res) =>
  escrever(res, async () => {
    const lista = await recarregarDestinatarios();
    if (!lista.some((d) => d.id === req.params.id)) {
      return { status: 404, erro: `Destinatário ${req.params.id} não encontrado` };
    }
    await removerDestinatario(req.params.id);
    return { corpo: { ok: true } };
  })
);

// "Gerar novo link": código novo e desvincula o chat atual (a pessoa precisa ativar de novo).
notificacoesRouter.post("/notificacoes/destinatarios/:id/novo-codigo", (req, res) =>
  escrever(res, async () => {
    const lista = await recarregarDestinatarios();
    const atual = lista.find((d) => d.id === req.params.id);
    if (!atual) return { status: 404, erro: `Destinatário ${req.params.id} não encontrado` };
    const novo = {
      ...atual,
      codigoAtivacao: gerarCodigoAtivacao(lista),
      chatId: null,
      telegramUsuario: null,
      ativadoEm: null,
    };
    return { corpo: comLink(await substituirDestinatario(novo)) };
  })
);

// "Verificar ativações": lê as atualizações do bot agora. Fora do Render (polling desligado)
// devolve desativado: true sem ler nada.
notificacoesRouter.post("/notificacoes/sincronizar", async (req, res) => {
  try {
    const resultado = await sincronizarAtivacoes();
    const lista = await recarregarDestinatarios();
    res.json({ ...resultado, destinatarios: listaComLinks(lista) });
  } catch (error) {
    responderErro(res, error);
  }
});

function tipoValido(tipo) {
  return RELATORIOS.includes(tipo);
}

// Mensagem que o destinatário receberia agora (cache normal de chamados).
notificacoesRouter.get("/notificacoes/previa", async (req, res) => {
  const { tipo, id } = req.query;
  if (!tipoValido(tipo)) {
    res.status(400).json({ erro: `Tipo inválido — use ${RELATORIOS.join(", ")}` });
    return;
  }
  try {
    const lista = await recarregarDestinatarios();
    const destinatario = lista.find((d) => d.id === id);
    if (!destinatario) {
      res.status(404).json({ erro: `Destinatário ${id ?? ""} não encontrado` });
      return;
    }
    const { chamados } = await carregarChamadosEnriquecidos();
    const [mensagem] = montarMensagens(chamados, [destinatario], {
      tipo,
      hoje: dataHojeBrasilia(),
      appUrl: process.env.APP_URL || null,
    });
    res.json({ texto: mensagem.texto });
  } catch (error) {
    responderErro(res, error);
  }
});

// PDF que o destinatário receberia agora (cache normal de chamados), para abrir no navegador
// (Content-Disposition inline). `tipo` = abertura | fechamento | semanal (padrão semanal, para
// compatibilidade com links antigos). Handler injetável para os testes.
export function criarHandlerPreviaPdf({
  recarregar = recarregarDestinatarios,
  carregarChamados = carregarChamadosEnriquecidos,
  agora = () => new Date(),
} = {}) {
  return async (req, res) => {
    const { id } = req.query;
    const tipo = req.query.tipo || "semanal";
    if (!tipoValido(tipo)) {
      res.status(400).json({ erro: `Tipo inválido — use ${RELATORIOS.join(", ")}` });
      return;
    }
    try {
      const lista = await recarregar();
      const destinatario = lista.find((d) => d.id === id);
      if (!destinatario) {
        res.status(404).json({ erro: `Destinatário ${id ?? ""} não encontrado` });
        return;
      }
      const { chamados } = await carregarChamados();
      const momento = agora();
      const { buffer, nomeArquivo } = await pdfDoDestinatario(prepararChamados(chamados), destinatario, {
        tipo,
        hoje: dataHojeBrasilia(momento),
        geradoEm: momento,
      });
      res.set("Content-Type", "application/pdf");
      res.set("Content-Disposition", `inline; filename="${nomeArquivo}"`);
      res.set("Cache-Control", "no-store");
      res.send(buffer);
    } catch (error) {
      responderErro(res, error);
    }
  };
}

notificacoesRouter.get("/notificacoes/previa-pdf", criarHandlerPreviaPdf());

// "Enviar teste": envia na hora para um destinatário (cache normal), marcado como teste no log.
notificacoesRouter.post("/notificacoes/testar", async (req, res) => {
  const { id, tipo } = req.body ?? {};
  if (!tipoValido(tipo)) {
    res.status(400).json({ erro: `Tipo inválido — use ${RELATORIOS.join(", ")}` });
    return;
  }
  if (!telegramConfigurado()) {
    res.status(503).json({ erro: "TELEGRAM_BOT_TOKEN não configurado no servidor" });
    return;
  }
  try {
    const lista = await recarregarDestinatarios();
    const destinatario = lista.find((d) => d.id === id);
    if (!destinatario) {
      res.status(404).json({ erro: `Destinatário ${id ?? ""} não encontrado` });
      return;
    }
    if (destinatario.chatId === null || destinatario.chatId === undefined) {
      res.status(400).json({ erro: "Destinatário ainda não ativou o Telegram" });
      return;
    }
    const resumo = await dispararRelatorio(tipo, { somenteId: id, teste: true });
    res.json(resumo);
  } catch (error) {
    responderErro(res, error);
  }
});

notificacoesRouter.get("/notificacoes/envios", async (req, res) => {
  try {
    res.json({ envios: await lerEnvios(100) });
  } catch (error) {
    responderErro(res, error);
  }
});

// ---------------------------------------------------------------------------------------------
// Rota pública do agendamento (pg_cron + pg_net)
// ---------------------------------------------------------------------------------------------

// Comparação em tempo constante; vazio nunca confere.
export function segredoConfere(recebido, esperado) {
  if (typeof recebido !== "string" || typeof esperado !== "string" || !recebido || !esperado) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// POST /api/notificacoes/disparar?tipo=abertura|fechamento|semanal
// Responde 202 na hora (o pg_net tem timeout curto e o Render pode estar acordando) e processa
// em segundo plano. Nunca loga o segredo.
export function criarHandlerDisparo({ env = process.env, iniciar = iniciarDisparo, logErro = console.error } = {}) {
  return (req, res) => {
    const esperado = env.NOTIFICACOES_SEGREDO;
    if (!esperado) {
      res.status(503).json({ erro: "NOTIFICACOES_SEGREDO não configurado no servidor" });
      return;
    }
    if (!segredoConfere(req.headers["x-notificacoes-segredo"], esperado)) {
      res.status(401).json({ erro: "Segredo inválido" });
      return;
    }
    const tipo = req.query.tipo;
    if (!tipoValido(tipo)) {
      res.status(400).json({ erro: `Tipo inválido — use ${RELATORIOS.join(", ")}` });
      return;
    }

    const { jaEmAndamento, execucao } = iniciar(tipo);
    if (jaEmAndamento) {
      res.status(202).json({ aceito: true, tipo, jaEmAndamento: true });
      return;
    }
    execucao
      .then((resumo) => console.info(`[notificacoes] Disparo ${tipo} concluído:`, JSON.stringify(resumo)))
      .catch((err) => logErro(`[notificacoes] Erro no disparo ${tipo}:`, err));
    res.status(202).json({ aceito: true, tipo });
  };
}
