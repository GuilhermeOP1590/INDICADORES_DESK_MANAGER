import "dotenv/config";
import express from "express";
import cors from "cors";
import compression from "compression";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { indicadoresRouter } from "./routes/indicadores.js";
import { pcmRouter } from "./routes/pcm.js";
import { pcmClimatizacaoRouter, registrarCorpoClimatizacao } from "./routes/pcmClimatizacao.js";
import { carteirasRouter } from "./routes/carteiras.js";
import { frotaRouter } from "./routes/frota.js";
import { notificacoesRouter, criarHandlerDisparo } from "./routes/notificacoes.js";
import { basicAuth } from "./middleware/basicAuth.js";
import { inicializar as inicializarPrioridades } from "./services/prioridades.js";
import { inicializar as inicializarConfiguracaoEquipamentos } from "./services/configuracaoEquipamentos.js";
import { inicializar as inicializarConfiguracaoPreventivas } from "./services/configuracaoPreventivas.js";
import { inicializar as inicializarConfiguracaoIndicadores } from "./services/configuracaoIndicadores.js";
import { inicializar as inicializarPcmPessoas } from "./services/pcmPessoas.js";
import { inicializar as inicializarPcmAtribuicoes } from "./services/pcmAtribuicoes.js";
import { inicializar as inicializarCarteiras } from "./services/carteiras.js";
import { inicializar as inicializarFrota } from "./services/frota.js";
import { inicializar as inicializarNotificacoes } from "./services/notificacoes.js";
import { iniciarPollingTelegram } from "./services/telegram.js";
import { inicializarPersistencia as inicializarPersistenciaHistorico } from "./services/historicoChamado.js";
import { carregarChamadosEnriquecidos } from "./services/enriquecimento.js";

const app = express();

app.use(cors());
// Comprime (gzip) as respostas: JSON (listas de chamados de vários MB) e estáticos.
app.use(compression());
// Antes do express.json global: só o salvar da climatização aceita corpo acima de 100kb.
registrarCorpoClimatizacao(app, basicAuth);
app.use(express.json());

// /api/health precisa continuar acessível sem autenticação (health checks do Render não
// enviam credenciais), então é registrada antes do app.use(basicAuth) abaixo.
app.get("/api/health", (req, res) => res.json({ ok: true }));

// Disparo agendado dos relatórios do Telegram (pg_cron + pg_net no Supabase). Também fica antes
// do basicAuth: o pg_net não manda credenciais HTTP Basic — a rota se protege sozinha com o
// header x-notificacoes-segredo (NOTIFICACOES_SEGREDO).
app.post("/api/notificacoes/disparar", criarHandlerDisparo());

app.use(basicAuth);

app.use("/api", indicadoresRouter);
app.use("/api", pcmRouter);
app.use("/api", pcmClimatizacaoRouter);
app.use("/api", carteirasRouter);
app.use("/api", frotaRouter);
app.use("/api", notificacoesRouter);

// Serve o build do frontend (frontend/dist) a partir do mesmo processo Express — um único
// serviço no Render cobre API e estáticos. Se frontend/dist ainda não existir (build não
// rodado), express.static/sendFile apenas respondem 404 nas rotas não-API, sem derrubar o
// processo.
const FRONTEND_DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../frontend/dist");

// Arquivos em /assets/ têm hash no nome (build do Vite), então podem ser cacheados "pra sempre";
// o index.html precisa sempre ser revalidado pra pegar o build novo após deploy.
app.use(
  express.static(FRONTEND_DIST, {
    setHeaders(res, caminhoArquivo) {
      const normalizado = caminhoArquivo.replace(/\\/g, "/");
      if (normalizado.includes("/assets/")) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else if (normalizado.endsWith("/index.html")) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  })
);

// Fallback de SPA: o frontend usa react-router-dom com BrowserRouter, então rotas
// client-side (ex.: /manutencao) precisam servir o mesmo index.html. Como /api já foi
// montado antes, requests para /api/* não chegam aqui.
app.get("*", (req, res) => {
  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(path.join(FRONTEND_DIST, "index.html"));
});

const port = process.env.PORT || 3001;

// Carrega as configs do Supabase pra dentro do cache em memória de cada módulo antes de
// aceitar requisições — se o Supabase estiver fora do ar aqui, é melhor o processo falhar
// alto e visível do que subir servindo config quebrada/vazia por engano.
try {
  await Promise.all([
    inicializarPrioridades(),
    inicializarConfiguracaoEquipamentos(),
    inicializarConfiguracaoPreventivas(),
    inicializarConfiguracaoIndicadores(),
    inicializarPcmPessoas(),
    inicializarPcmAtribuicoes(),
    inicializarCarteiras(),
    inicializarFrota(),
    inicializarNotificacoes(),
  ]);
} catch (error) {
  console.error("Falha ao inicializar configurações a partir do Supabase:", error);
  process.exit(1);
}

// Histórico persistido de chamados finalizados: é só cache, então NÃO entra no Promise.all fatal
// acima nem bloqueia o listen — falhas viram console.warn dentro de inicializarPersistencia().
inicializarPersistenciaHistorico();

app.listen(port, () => {
  console.log(`Backend rodando em http://localhost:${port}`);

  // Warm-up em background: já deixa chamados/usuários/subcategorias/UF em cache, pra primeira
  // tela aberta não pagar a carga inteira do Desk.
  carregarChamadosEnriquecidos().catch((erro) => {
    console.error("Falha no warm-up do cache de chamados:", erro);
  });

  // Ativação dos destinatários do Telegram por polling (getUpdates). Ele mesmo vira no-op sem
  // TELEGRAM_BOT_TOKEN ou fora do Render (sem TELEGRAM_POLLING_ATIVO=true).
  iniciarPollingTelegram();
});
