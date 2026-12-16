// backend/src/services/carteiras.js
// Carteiras de Trabalho: lista de atividades (chamados abertos de UMA loja) entregue a um técnico
// para uma visita, impressa em A4 e baixada no retorno. Persistida como um único blob em
// app_config (mesmo padrão de prioridades.js) com cache em memória populado por inicializar().
import { getSupabaseClient } from "./supabaseClient.js";

const CHAVE = "carteiras_trabalho";
const PADRAO = { carteiras: [] };

export const URGENCIAS_CARTEIRA = ["Crítica", "Alta", "Média", "Baixa"];
export const SITUACOES_CARTEIRA = ["Pendente", "Em andamento", "Concluída"];
export const RESULTADOS_ITEM = ["Concluído", "Pendente", "Não executado"];
export const STATUS_PECA_NA_LOJA = "Peça Enviada para Loja";

let cacheConfig = null;

export async function inicializar() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.from("app_config").select("payload").eq("key", CHAVE).maybeSingle();
  if (error) throw error;

  cacheConfig = data?.payload?.carteiras ? data.payload : PADRAO;
  return cacheConfig;
}

export function lerCarteiras() {
  return (cacheConfig ?? PADRAO).carteiras.map(normalizarCarteira);
}

export function carteiraPorId(id) {
  return lerCarteiras().find((c) => c.id === id) ?? null;
}

async function salvarCarteiras(carteiras) {
  const payload = { carteiras };
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from("app_config")
    .upsert({ key: CHAVE, payload, updated_at: new Date().toISOString() });
  if (error) throw error;

  cacheConfig = payload;
  return carteiras;
}

// Fila simples: as escritas são "ler blob -> alterar -> gravar blob inteiro", então duas
// requisições simultâneas poderiam sobrescrever uma à outra (ou gerar o mesmo número). Cada
// operação de escrita roda só depois que a anterior terminou.
let fila = Promise.resolve();

export function comTrava(fn) {
  const execucao = fila.then(fn, fn);
  fila = execucao.catch(() => {});
  return execucao;
}

export async function inserirCarteira(carteira) {
  await salvarCarteiras([...lerCarteiras(), carteira]);
  return carteira;
}

export async function substituirCarteira(carteiraNova) {
  await salvarCarteiras(lerCarteiras().map((c) => (c.id === carteiraNova.id ? carteiraNova : c)));
  return carteiraNova;
}

export async function removerCarteira(id) {
  await salvarCarteiras(lerCarteiras().filter((c) => c.id !== id));
}

// ---------------------------------------------------------------------------------------------
// Funções puras (testadas em carteiras.test.js)
// ---------------------------------------------------------------------------------------------

// Carteiras antigas tinham um só `tecnico` e `situacao` gravada ("Emitida"/"Em campo"/"Baixada").
// Na leitura, todas viram o formato novo: equipe + responsável + veículo + emCampo. `tecnico`
// continua existindo (= responsável) para quem ainda lê esse campo.
export function normalizarCarteira(c) {
  const equipe = Array.isArray(c.equipe) && c.equipe.length > 0 ? c.equipe : c.tecnico ? [c.tecnico] : [];
  const responsavel = c.responsavel ?? c.tecnico ?? equipe[0] ?? null;
  return {
    ...c,
    equipe,
    responsavel,
    tecnico: responsavel,
    veiculo: c.veiculo ?? null,
    emCampo: typeof c.emCampo === "boolean" ? c.emCampo : c.situacao === "Em campo",
  };
}

// Corpo do POST: aceita o formato novo ({ equipe, responsavel }) e o antigo ({ tecnico }).
export function normalizarEntradaEquipe(dados) {
  const equipe = Array.isArray(dados?.equipe) ? dados.equipe : dados?.tecnico ? [dados.tecnico] : [];
  const responsavel = dados?.responsavel ?? dados?.tecnico ?? equipe[0] ?? null;
  return { ...dados, equipe, responsavel };
}

// Item "devolvido": a baixa registrou que não foi feito — o chamado fica livre para outra carteira.
export function ehDevolvido(item) {
  return item.resultado === "Pendente" || item.resultado === "Não executado";
}

// Texto que vai para a observação do PCM (com a marcação [CT-xxxx] aplicada por mesclarObservacao).
export function textoObservacaoItem(equipe, observacao) {
  const partes = [];
  if (equipe.length > 1) partes.push(`Equipe: ${equipe.join(", ")}`);
  const obs = (observacao ?? "").trim();
  if (obs) partes.push(obs);
  return partes.join(" · ");
}

// veiculoId -> [{ id, loja }] das carteiras na data com algum item ativo (não devolvido) cujo
// chamado ainda está aberto no Desk — ou seja, carteiras ainda não concluídas.
export function usoDosVeiculos(carteiras, dataVisita, abertos) {
  const uso = new Map();
  for (const c of carteiras) {
    if (!c.veiculo?.id || c.dataVisita !== dataVisita) continue;
    const ativa = c.itens.some((i) => !ehDevolvido(i) && abertos.has(i.codChamado));
    if (!ativa) continue;
    const lista = uso.get(c.veiculo.id) ?? [];
    lista.push({ id: c.id, loja: c.loja });
    uso.set(c.veiculo.id, lista);
  }
  return uso;
}

// "CT-<ano>-<0001>" — sequência reinicia a cada ano; usa o maior número já emitido no ano (não
// a quantidade), pra não repetir número depois que uma carteira Pendente é excluída.
export function proximoNumero(carteiras, ano) {
  const prefixo = `CT-${ano}-`;
  let maior = 0;
  for (const c of carteiras) {
    if (typeof c.id !== "string" || !c.id.startsWith(prefixo)) continue;
    const n = Number(c.id.slice(prefixo.length));
    if (Number.isFinite(n) && n > maior) maior = n;
  }
  return `${prefixo}${String(maior + 1).padStart(4, "0")}`;
}

function pesoUrgencia(urgencia) {
  const i = URGENCIAS_CARTEIRA.indexOf(urgencia);
  return i === -1 ? URGENCIAS_CARTEIRA.length : i;
}

// Ordem da folha: urgência (Crítica > Alta > Média > Baixa), depois "Peça Enviada para Loja"
// primeiro (a peça já está lá, é só instalar), depois o mais antigo primeiro. Não muta a entrada.
export function ordenarItensCarteira(itens) {
  return [...itens].sort((a, b) => {
    const porUrgencia = pesoUrgencia(a.urgencia) - pesoUrgencia(b.urgencia);
    if (porUrgencia !== 0) return porUrgencia;

    const pecaA = a.statusNaEmissao === STATUS_PECA_NA_LOJA ? 0 : 1;
    const pecaB = b.statusNaEmissao === STATUS_PECA_NA_LOJA ? 0 : 1;
    if (pecaA !== pecaB) return pecaA - pecaB;

    return (b.diasEmAberto ?? 0) - (a.diasEmAberto ?? 0);
  });
}

// codChamado -> { id, tecnico } para todo chamado preso em carteira: item ativo (não devolvido)
// cujo chamado ainda está aberto no Desk. `abertos` = Set de CodChamado abertos.
export function chamadosEmCarteiraAberta(carteiras, abertos) {
  const mapa = new Map();
  for (const carteira of carteiras) {
    for (const item of carteira.itens) {
      if (ehDevolvido(item) || !abertos.has(item.codChamado)) continue;
      if (!mapa.has(item.codChamado)) mapa.set(item.codChamado, { id: carteira.id, tecnico: carteira.tecnico });
    }
  }
  return mapa;
}

// Quais dos códigos pedidos já estão presos em outra carteira — [{ codChamado, id, tecnico }].
export function detectarDuplicidade(carteiras, codigos, abertos) {
  const presos = chamadosEmCarteiraAberta(carteiras, abertos);
  return codigos.filter((cod) => presos.has(cod)).map((cod) => ({ codChamado: cod, ...presos.get(cod) }));
}

// Códigos dos itens cujo chamado é de outra loja (cliente diferente de `loja`) — uma carteira é
// sempre de UMA loja. `chamadoPorCodigo` = Map CodChamado -> chamado enriquecido; itens sem
// chamado no mapa não entram aqui (são tratados como "não encontrados").
export function itensDeOutraLoja(itens, chamadoPorCodigo, loja) {
  return itens
    .filter((i) => {
      const chamado = chamadoPorCodigo.get(i.codChamado);
      return chamado && chamado.cliente !== loja;
    })
    .map((i) => i.codChamado);
}

// Acrescenta "[CT-xxxx] <obs>" à observação existente do PCM, sem apagar o que já havia e sem
// duplicar se a mesma marcação já estiver lá (ex.: reenvio da mesma carteira).
export function mesclarObservacao(existente, idCarteira, nova) {
  const base = (existente ?? "").trim();
  const texto = (nova ?? "").trim();
  if (!texto) return base;

  const marcacao = `[${idCarteira}] ${texto}`;
  if (base.includes(marcacao)) return base;
  return base ? `${base} | ${marcacao}` : marcacao;
}

// Registra os resultados informados (itens não citados ficam como estão). Item que passa a
// devolvido (Pendente/Não executado) ganha devolvidoEm; se voltar a "Concluído", perde. A
// situação da carteira não é mais gravada — é derivada do Desk (derivarSituacao).
export function aplicarBaixa(carteira, resultados, agoraIso = new Date().toISOString()) {
  const porCodigo = new Map(resultados.map((r) => [r.codChamado, r]));

  const itens = carteira.itens.map((item) => {
    const r = porCodigo.get(item.codChamado);
    if (!r) return item;
    const resultado = RESULTADOS_ITEM.includes(r.resultado) ? r.resultado : null;
    const atualizado = { ...item, resultado, motivo: resultado && resultado !== "Concluído" ? (r.motivo ?? "").trim() : "" };
    atualizado.devolvidoEm = ehDevolvido(atualizado) ? item.devolvidoEm ?? agoraIso : null;
    return atualizado;
  });

  return { ...carteira, itens };
}

// Situação a partir do Desk. Itens ativos = não devolvidos. Concluída quando nenhum item ativo
// continua aberto (inclui o caso de todos devolvidos). `abertos` = Set de CodChamado abertos.
export function derivarSituacao(carteira, abertos) {
  const total = carteira.itens.length;
  const ativos = carteira.itens.filter((i) => !ehDevolvido(i));
  const resolvidos = ativos.filter((i) => !abertos.has(i.codChamado)).length;
  const progresso = { total, ativos: ativos.length, resolvidos, devolvidos: total - ativos.length };

  if (total > 0 && resolvidos === ativos.length) return { situacao: "Concluída", progresso };
  const comBaixa = carteira.itens.some((i) => i.resultado);
  if (carteira.emCampo || resolvidos > 0 || comBaixa) return { situacao: "Em andamento", progresso };
  return { situacao: "Pendente", progresso };
}

// Itens que viraram devolvidos nesta baixa (para registrar no PCM).
export function itensRecemDevolvidos(antes, depois) {
  const eraDevolvido = new Map(antes.itens.map((i) => [i.codChamado, ehDevolvido(i)]));
  return depois.itens.filter((i) => ehDevolvido(i) && !eraDevolvido.get(i.codChamado));
}

// Proteção: um item devolvido não pode voltar a "Concluído" se o chamado já entrou em outra
// carteira (senão ficaria em duas). Devolve os conflitos [{ codChamado, id, tecnico }].
export function itensReativadosEmConflito(carteira, resultados, outrasCarteiras, abertos) {
  const presos = chamadosEmCarteiraAberta(outrasCarteiras, abertos);
  const devolvidos = new Set(carteira.itens.filter(ehDevolvido).map((i) => i.codChamado));
  return resultados
    .filter((r) => devolvidos.has(r.codChamado) && r.resultado === "Concluído" && presos.has(r.codChamado))
    .map((r) => ({ codChamado: r.codChamado, ...presos.get(r.codChamado) }));
}

// Contagem por resultado — usada na listagem resumida.
export function contarResultados(itens) {
  const contagem = { total: itens.length, concluidos: 0, pendentes: 0, naoExecutados: 0, semResultado: 0 };
  for (const item of itens) {
    if (item.resultado === "Concluído") contagem.concluidos += 1;
    else if (item.resultado === "Pendente") contagem.pendentes += 1;
    else if (item.resultado === "Não executado") contagem.naoExecutados += 1;
    else contagem.semResultado += 1;
  }
  return contagem;
}

// Valida o corpo do POST (já passado por normalizarEntradaEquipe). `tecnicos` = Map<pessoa, grupo>
// do PCM; `veiculos` = frota cadastrada. Devolve lista de erros (vazia = ok).
export function validarNovaCarteira(dados, tecnicos, veiculos = []) {
  const erros = [];
  if (!dados || typeof dados !== "object") return ["Corpo da requisição inválido"];

  if (!dados.loja || !String(dados.loja).trim()) erros.push("Loja é obrigatória");

  const equipe = Array.isArray(dados.equipe) ? dados.equipe : [];
  if (equipe.length === 0) erros.push("Escolha ao menos um técnico");
  const vistosEquipe = new Set();
  for (const pessoa of equipe) {
    if (vistosEquipe.has(pessoa)) erros.push(`Técnico ${pessoa} repetido na equipe`);
    vistosEquipe.add(pessoa);
    if (!tecnicos.get(pessoa)) erros.push(`Técnico "${pessoa}" não existe no PCM ou não tem grupo definido`);
  }
  if (equipe.length > 0 && !equipe.includes(dados.responsavel)) erros.push("O responsável precisa fazer parte da equipe");

  if (dados.veiculoId) {
    const veiculo = veiculos.find((v) => v.id === dados.veiculoId);
    if (!veiculo) erros.push(`Veículo ${dados.veiculoId} não encontrado`);
    else if (!veiculo.ativo) erros.push(`Veículo ${dados.veiculoId} está inativo`);
  }

  if (!dados.dataVisita || !/^\d{4}-\d{2}-\d{2}$/.test(dados.dataVisita)) erros.push("Data da visita inválida");

  const itens = Array.isArray(dados.itens) ? dados.itens : [];
  if (itens.length === 0) erros.push("Selecione ao menos uma atividade");

  const vistos = new Set();
  for (const item of itens) {
    if (!item?.codChamado) {
      erros.push("Item sem código de chamado");
      continue;
    }
    if (vistos.has(item.codChamado)) erros.push(`Chamado ${item.codChamado} repetido na carteira`);
    vistos.add(item.codChamado);
    if (!URGENCIAS_CARTEIRA.includes(item.urgencia)) erros.push(`Urgência inválida no chamado ${item.codChamado}`);
    if (item.prazo && !/^\d{4}-\d{2}-\d{2}$/.test(item.prazo)) erros.push(`Prazo inválido no chamado ${item.codChamado}`);
  }

  return erros;
}

// Monta o objeto da carteira (sem I/O). `chamadoPorCodigo` = Map<codChamado, chamado enriquecido>;
// `veiculo` = registro da frota (guardamos só o snapshot id/placa/modelo).
export function montarCarteira(dados, { id, grupo, chamadoPorCodigo, veiculo = null, agoraIso = new Date().toISOString() }) {
  return {
    id,
    loja: dados.loja,
    uf: dados.uf ?? null,
    equipe: [...dados.equipe],
    responsavel: dados.responsavel,
    tecnico: dados.responsavel,
    grupo,
    veiculo: veiculo ? { id: veiculo.id, placa: veiculo.placa, modelo: veiculo.modelo } : null,
    dataVisita: dados.dataVisita,
    orientacoes: (dados.orientacoes ?? "").trim(),
    emCampo: false,
    criadaEm: agoraIso,
    itens: dados.itens.map((item) => {
      const chamado = chamadoPorCodigo.get(item.codChamado);
      return {
        codChamado: item.codChamado,
        chave: chamado?.Chave ?? null,
        assunto: chamado?.Assunto ?? "",
        especialidade: chamado?.especialidade ?? null,
        statusNaEmissao: chamado?.NomeStatus ?? null,
        urgencia: item.urgencia,
        prazo: item.prazo || dados.dataVisita,
        observacao: (item.observacao ?? "").trim(),
        resultado: null,
        motivo: "",
        devolvidoEm: null,
      };
    }),
  };
}
