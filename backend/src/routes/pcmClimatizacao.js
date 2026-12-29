// backend/src/routes/pcmClimatizacao.js
// PCM → Preventiva Climatização. Montado em /api, atrás do basicAuth.
import express, { Router } from "express";
import { ErroPreventiva, criarServicoPreventivaClima } from "../services/preventivaClima.js";

const ROTA = "/pcm/climatizacao";
// 500 registros não cabem no limite padrão de 100kb do express.json global.
const LIMITE_CORPO = "4mb";

// Leitor de corpo com limite maior, só para o POST /salvar. Precisa ser registrado ANTES do
// express.json global (que depois ignora o corpo já lido) e, por isso, recebe a autenticação:
// sem credencial, o corpo grande nem é lido.
export function registrarCorpoClimatizacao(app, autenticar) {
  const lerJson = express.json({ limit: LIMITE_CORPO });
  app.post(`/api${ROTA}/salvar`, autenticar, (req, res, next) => {
    lerJson(req, res, (erro) => {
      if (!erro) return next();
      const grande = erro.type === "entity.too.large";
      const mensagem = grande ? "Muitos dados numa gravação só. Salve em partes menores." : "Corpo da requisição inválido.";
      return res.status(erro.status ?? 400).json({ erro: mensagem });
    });
  });
}

export function criarPcmClimatizacaoRouter({ servico = criarServicoPreventivaClima(), logErro = console.error } = {}) {
  const router = Router();

  const responder = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (erro) {
      if (erro instanceof ErroPreventiva) {
        res.status(erro.status).json({ erro: erro.message, ...(erro.conflito ? { conflito: true } : {}) });
        return;
      }
      logErro(erro);
      res.status(500).json({ erro: "Não foi possível acessar os dados da preventiva agora. Tente de novo em instantes." });
    }
  };

  router.get(ROTA, responder(() => servico.obter()));
  router.get(`${ROTA}/chamado/:cod`, responder((req) => servico.consultarChamado(req.params.cod)));
  router.post(`${ROTA}/salvar`, responder((req) => servico.salvar(req.body)));

  return router;
}

export const pcmClimatizacaoRouter = criarPcmClimatizacaoRouter();
