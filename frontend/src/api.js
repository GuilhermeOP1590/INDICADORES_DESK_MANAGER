// Cache em memória por URL (TTL de 60s) + dedupe de requisição em voo: telas e abas que
// pedem o mesmo endpoint com os mesmos filtros (ex: trocar de aba e voltar) reaproveitam o
// resultado em vez de bater no backend de novo. O objeto devolvido é o mesmo para todos os
// chamadores — os componentes só leem o payload (ordenam sempre sobre cópia), então não
// clonamos.
const TTL_CACHE_MS = 60_000;
const cacheRespostas = new Map(); // url -> { data, expiraEm }
const requisicoesEmVoo = new Map(); // url -> Promise
// Incrementada a cada invalidação: uma requisição que estava em voo quando houve uma escrita
// não grava no cache o resultado (possivelmente desatualizado) dela.
let geracaoCache = 0;

// Limpa todo o cache de leituras — chamado após qualquer escrita (PUT/POST/DELETE) bem
// sucedida, já que uma alteração de configuração pode afetar vários endpoints.
export function invalidarCache() {
  geracaoCache += 1;
  cacheRespostas.clear();
  requisicoesEmVoo.clear();
}

async function buscarJson(url, path) {
  const response = await fetch(url);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.erro || `Falha ao carregar ${path}`);
  }

  return data;
}

async function getJson(path, opts = {}) {
  const { forceRefresh, ...rest } = opts;
  const params = new URLSearchParams();

  for (const [chave, valor] of Object.entries(rest)) {
    if (valor !== undefined && valor !== null && valor !== "") {
      params.set(chave, valor);
    }
  }

  // A chave do cache não inclui o "refresh": um forceRefresh atualiza a mesma entrada que as
  // leituras normais consultam.
  const qs = params.toString();
  const chaveCache = `${path}${qs ? `?${qs}` : ""}`;

  if (!forceRefresh) {
    const emCache = cacheRespostas.get(chaveCache);
    if (emCache && emCache.expiraEm > Date.now()) return emCache.data;
    const emVoo = requisicoesEmVoo.get(chaveCache);
    if (emVoo) return emVoo;
  }

  let url = chaveCache;
  if (forceRefresh) {
    const paramsRefresh = new URLSearchParams([["refresh", "true"], ...params]);
    url = `${path}?${paramsRefresh.toString()}`;
  }

  const geracao = geracaoCache;
  const promessa = buscarJson(url, path)
    .then((data) => {
      // Em erro não cacheia (cai no finally sem gravar nada).
      if (geracao === geracaoCache) {
        cacheRespostas.set(chaveCache, { data, expiraEm: Date.now() + TTL_CACHE_MS });
      }
      return data;
    })
    .finally(() => {
      if (requisicoesEmVoo.get(chaveCache) === promessa) requisicoesEmVoo.delete(chaveCache);
    });

  requisicoesEmVoo.set(chaveCache, promessa);
  return promessa;
}

// Envia uma escrita (PUT/POST/DELETE) e invalida o cache de leituras — também quando a escrita
// falha: um erro (ex.: 409 "já está em outra carteira") costuma significar que o que está em
// cache ficou velho, e uma falha no meio do caminho pode ter gravado parte da alteração.
async function enviarJson(url, method, body, mensagemErro) {
  const init = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  try {
    const response = await fetch(url, init);
    const data = await response.json();
    if (!response.ok) {
      const erro = new Error(data.erro || mensagemErro);
      // A tela distingue conflito de versão (409) dos demais erros.
      erro.status = response.status;
      throw erro;
    }
    return data;
  } finally {
    invalidarCache();
  }
}

export function fetchIndicadores(opts) {
  return getJson("/api/indicadores", opts);
}

export function fetchManutencao(opts) {
  return getJson("/api/manutencao", opts);
}

export function fetchManutencaoCausas(opts) {
  return getJson("/api/manutencao/causas", opts);
}

export function fetchEngenharia(opts) {
  return getJson("/api/engenharia", opts);
}

export function fetchEngenhariaCausas(opts) {
  return getJson("/api/engenharia/causas", opts);
}

export function fetchIndicadoresCausas(opts) {
  return getJson("/api/indicadores/causas", opts);
}

export function fetchOrcamento(opts) {
  return getJson("/api/orcamento", opts);
}

export function fetchOrcamentoResumoRapido(opts) {
  return getJson("/api/orcamento/resumo-rapido", opts);
}

export function fetchUfsDisponiveis() {
  return getJson("/api/ufs", {});
}

// Clientes (lojas) com UF — filtro global de Manutenção/Engenharia/Equipamentos.
export function fetchClientesDisponiveis() {
  return getJson("/api/clientes", {});
}

export function fetchPeriodosDisponiveis() {
  return getJson("/api/periodos", {});
}

export function fetchChamadosFiltrados(filtros) {
  return getJson("/api/chamados", filtros);
}

export function fetchDashboardChamados(filtros) {
  return getJson("/api/dashboard/chamados", filtros);
}

export function fetchSlaNivelDetalheDashboard(filtros) {
  return getJson("/api/dashboard/sla/nivel-detalhe", filtros);
}

export function fetchSlaNivelDetalhe(filtros) {
  return getJson("/api/sla/nivel-detalhe", filtros);
}

export function fetchResumoCliente(filtros) {
  return getJson("/api/clientes/resumo", filtros);
}

export function fetchDetalheChamado(chave, codChamado) {
  return getJson(`/api/chamados/${chave}`, { codChamado });
}

export function fetchConfiguracaoStatus() {
  return getJson("/api/configuracao/status", {});
}

export async function salvarConfiguracaoStatus(config) {
  return enviarJson("/api/configuracao/status", "PUT", config, "Falha ao salvar configuração");
}

export function fetchConfiguracaoEquipamentos() {
  return getJson("/api/configuracao/equipamentos", {});
}

export async function salvarConfiguracaoEquipamentos(config) {
  return enviarJson("/api/configuracao/equipamentos", "PUT", config, "Falha ao salvar configuração de equipamentos");
}

export function fetchConfiguracaoPreventivas() {
  return getJson("/api/configuracao/preventivas", {});
}

export async function salvarConfiguracaoPreventivas(config) {
  return enviarJson("/api/configuracao/preventivas", "PUT", config, "Falha ao salvar configuração de preventivas");
}

export function fetchPlanoPreventivas(opts) {
  return getJson("/api/manutencao/plano-preventivas", opts);
}

export function fetchPrioritarios() {
  return getJson("/api/prioritarios", {});
}

export function fetchCondenados(opts) {
  return getJson("/api/condenados", opts ?? {});
}

export function fetchAguardandoPeca(opts) {
  return getJson("/api/aguardando-peca", opts ?? {});
}

export async function adicionarPrioridade(codChamado, nota) {
  return enviarJson("/api/prioritarios", "POST", { codChamado, nota }, "Falha ao adicionar chamado prioritário");
}

export async function removerPrioridade(codChamado) {
  return enviarJson(`/api/prioritarios/${encodeURIComponent(codChamado)}`, "DELETE", undefined, "Falha ao remover chamado prioritário");
}

export function fetchEquipamentosPorIc(opts) {
  return getJson("/api/configuracao/equipamentos/por-ic", opts);
}

export function fetchTendenciaMensalManutencao(opts) {
  return getJson("/api/manutencao/tendencia-mensal", opts);
}

export function fetchTendenciaMensalCausa(opts) {
  return getJson("/api/orcamento/tendencia-mensal-causa", opts);
}

export function fetchPcmPessoas(opts) {
  return getJson("/api/pcm/pessoas", opts ?? {});
}

export async function criarPcmGrupo(nome) {
  return enviarJson("/api/pcm/grupos", "POST", { nome }, "Falha ao criar grupo");
}

export async function removerPcmGrupo(nome) {
  return enviarJson(`/api/pcm/grupos/${encodeURIComponent(nome)}`, "DELETE", undefined, "Falha ao remover grupo");
}

export async function salvarPcmPessoaGrupo(pessoa, grupo) {
  return enviarJson(`/api/pcm/pessoas/${encodeURIComponent(pessoa)}`, "PUT", { grupo }, "Falha ao salvar grupo da pessoa");
}

export function fetchPcmAtribuicoes(opts) {
  return getJson("/api/pcm/atribuicoes", opts ?? {});
}

export async function salvarPcmAtribuicao(codChamado, dados) {
  return enviarJson(`/api/pcm/atribuicoes/${encodeURIComponent(codChamado)}`, "PUT", dados, "Falha ao salvar atribuição");
}

export function fetchPcmIndicadorGrupo(opts) {
  return getJson("/api/pcm/indicador-grupo", opts ?? {});
}

export function fetchPcmIndicadorPessoa(opts) {
  return getJson("/api/pcm/indicador-pessoa", opts ?? {});
}

// Carteira de Trabalho (loja a loja)
export function fetchCarteiraLojas(opts) {
  return getJson("/api/carteiras/lojas", opts ?? {});
}

export function fetchCarteiraChamadosAbertos(loja, opts) {
  return getJson("/api/carteiras/chamados-abertos", { ...(opts ?? {}), loja });
}

export function fetchCarteiraTecnicos() {
  return getJson("/api/carteiras/tecnicos", {});
}

export function fetchCarteiras(opts) {
  return getJson("/api/carteiras", opts ?? {});
}

export function fetchCarteira(id) {
  return getJson(`/api/carteiras/${encodeURIComponent(id)}`, {});
}

export async function criarCarteira(dados) {
  return enviarJson("/api/carteiras", "POST", dados, "Falha ao criar carteira");
}

export async function atualizarSituacaoCarteira(id, situacao) {
  return enviarJson(`/api/carteiras/${encodeURIComponent(id)}/situacao`, "PUT", { situacao }, "Falha ao atualizar situação da carteira");
}

export async function darBaixaCarteira(id, itens) {
  return enviarJson(`/api/carteiras/${encodeURIComponent(id)}/baixa`, "PUT", { itens }, "Falha ao dar baixa na carteira");
}

export async function excluirCarteira(id) {
  return enviarJson(`/api/carteiras/${encodeURIComponent(id)}`, "DELETE", undefined, "Falha ao excluir carteira");
}

export function fetchCarteiraVeiculos(dataVisita) {
  return getJson("/api/carteiras/veiculos", { dataVisita });
}

// Frota (Configurações → Frota)
export function fetchFrota() {
  return getJson("/api/frota", {});
}

export async function criarVeiculo(dados) {
  return enviarJson("/api/frota", "POST", dados, "Falha ao cadastrar veículo");
}

export async function atualizarVeiculo(id, dados) {
  return enviarJson(`/api/frota/${encodeURIComponent(id)}`, "PUT", dados, "Falha ao atualizar veículo");
}

export async function excluirVeiculo(id) {
  return enviarJson(`/api/frota/${encodeURIComponent(id)}`, "DELETE", undefined, "Falha ao excluir veículo");
}

// Fechamento Semanal: chamados FECHADOS por dia (seg→dom) da semana de `semana` (qualquer dia
// dela). Contrato em docs/superpowers/specs/2026-12-18-fechamento-semanal-contrato.md.
export function fetchFechamentoSemanal(opts) {
  return getJson("/api/fechamento-semanal", opts ?? {});
}

// Lista do drill-down (mesmos filtros do resumo + dia/tipo opcionais). O ChamadosList espera
// { chamados }: aceita tanto o array puro do contrato quanto o formato { total, chamados } de
// /dashboard/chamados.
export async function fetchFechamentoSemanalChamados(filtros) {
  const resultado = await getJson("/api/fechamento-semanal/chamados", filtros ?? {});
  return Array.isArray(resultado) ? { total: resultado.length, chamados: resultado } : resultado;
}

// Notificações por Telegram (Configurações → Notificações). As leituras desta tela NÃO usam o
// cache de 60 s: a lista de ativações e o histórico precisam aparecer atualizados a cada visita.
function getJsonSemCache(path, params = {}) {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, valor]) => valor !== undefined && valor !== null && valor !== "")
  ).toString();
  return buscarJson(`${path}${qs ? `?${qs}` : ""}`, path);
}

export function fetchNotificacoesDestinatarios() {
  return getJsonSemCache("/api/notificacoes/destinatarios");
}

export async function criarDestinatarioNotificacao(dados) {
  return enviarJson("/api/notificacoes/destinatarios", "POST", dados, "Falha ao cadastrar destinatário");
}

export async function atualizarDestinatarioNotificacao(id, dados) {
  return enviarJson(`/api/notificacoes/destinatarios/${encodeURIComponent(id)}`, "PUT", dados, "Falha ao atualizar destinatário");
}

export async function excluirDestinatarioNotificacao(id) {
  return enviarJson(`/api/notificacoes/destinatarios/${encodeURIComponent(id)}`, "DELETE", undefined, "Falha ao excluir destinatário");
}

// Gera um código novo e desvincula o celular atual (a pessoa precisa ativar de novo).
export async function gerarNovoLinkNotificacao(id) {
  return enviarJson(`/api/notificacoes/destinatarios/${encodeURIComponent(id)}/novo-codigo`, "POST", undefined, "Falha ao gerar novo link");
}

// "Verificar ativações": { ativados, naoReconhecidos, desativado?, destinatarios }.
export async function sincronizarAtivacoesNotificacao() {
  return enviarJson("/api/notificacoes/sincronizar", "POST", undefined, "Falha ao verificar ativações");
}

export function fetchPreviaNotificacao(id, tipo) {
  return getJsonSemCache("/api/notificacoes/previa", { id, tipo });
}

// URL do PDF do relatório `tipo` (abertura | fechamento | semanal) que o destinatário receberia
// agora (abre em nova aba; a autenticação básica do navegador já cobre).
export function urlPreviaPdfNotificacao(id, tipo = "semanal") {
  return `/api/notificacoes/previa-pdf?${new URLSearchParams({ id, tipo }).toString()}`;
}

export async function enviarTesteNotificacao(id, tipo) {
  return enviarJson("/api/notificacoes/testar", "POST", { id, tipo }, "Falha ao enviar teste");
}

export function fetchEnviosNotificacao() {
  return getJsonSemCache("/api/notificacoes/envios");
}

// Preventiva Climatização (PCM). Regras e montagem do corpo em lib/preventivaClima.js.
export function fetchPreventivaClima(opts) {
  return getJson("/api/pcm/climatizacao", opts ?? {});
}

// { config?, lojas?, registros? } -> só o que foi gravado, com as versões novas. Conflito com outra
// tela chega como erro com `status === 409`.
export async function salvarPreventivaClima(dados) {
  return enviarJson("/api/pcm/climatizacao/salvar", "POST", dados, "Falha ao salvar a preventiva");
}

// Sem cache: a pessoa consulta para saber como o chamado está agora.
export function fetchChamadoPreventivaClima(cod) {
  return getJsonSemCache(`/api/pcm/climatizacao/chamado/${encodeURIComponent(cod)}`);
}
