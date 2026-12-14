// backend/src/services/carteiras.js
// Carteiras de Trabalho: lista de atividades (chamados abertos de UMA loja) entregue a um técnico
// para uma visita, impressa em A4 e baixada no retorno. Persistida como um único blob em
// app_config (mesmo padrão de prioridades.js) com cache em memória populado por inicializar().
import { getSupabaseClient } from "./supabaseClient.js";

const CHAVE = "carteiras_trabalho";
const PADRAO = { carteiras: [] };

export const URGENCIAS_CARTEIRA = ["Crítica", "Alta", "Média", "Baixa"];
export const SITUACOES_CARTEIRA = ["Emitida", "Em campo", "Baixada"];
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
  return (cacheConfig ?? PADRAO).carteiras;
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

// "CT-<ano>-<0001>" — sequência reinicia a cada ano; usa o maior número já emitido no ano (não
// a quantidade), pra não repetir número depois que uma carteira "Emitida" é excluída.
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

// codChamado -> { id, tecnico } para todo chamado que está numa carteira ainda não baixada.
export function chamadosEmCarteiraAberta(carteiras) {
  const mapa = new Map();
  for (const carteira of carteiras) {
    if (carteira.situacao === "Baixada") continue;
    for (const item of carteira.itens) {
      if (!mapa.has(item.codChamado)) mapa.set(item.codChamado, { id: carteira.id, tecnico: carteira.tecnico });
    }
  }
  return mapa;
}

// Quais dos códigos pedidos já estão em outra carteira não baixada — [{ codChamado, id, tecnico }].
export function detectarDuplicidade(carteiras, codigos) {
  const emAberto = chamadosEmCarteiraAberta(carteiras);
  return codigos.filter((cod) => emAberto.has(cod)).map((cod) => ({ codChamado: cod, ...emAberto.get(cod) }));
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

// Registra os resultados informados (itens não citados ficam como estão). A carteira vira
// "Baixada" quando todos os itens têm resultado; baixadaEm marca esse momento.
export function aplicarBaixa(carteira, resultados, agoraIso = new Date().toISOString()) {
  const porCodigo = new Map(resultados.map((r) => [r.codChamado, r]));

  const itens = carteira.itens.map((item) => {
    const r = porCodigo.get(item.codChamado);
    if (!r) return item;
    const resultado = RESULTADOS_ITEM.includes(r.resultado) ? r.resultado : null;
    return { ...item, resultado, motivo: resultado && resultado !== "Concluído" ? (r.motivo ?? "").trim() : "" };
  });

  const todosComResultado = itens.length > 0 && itens.every((i) => i.resultado);
  return {
    ...carteira,
    itens,
    situacao: todosComResultado ? "Baixada" : carteira.situacao,
    baixadaEm: todosComResultado ? carteira.baixadaEm ?? agoraIso : null,
  };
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

// Valida o corpo do POST. `tecnicos` = Map<pessoa, grupo> do PCM. Devolve lista de erros (vazia = ok).
export function validarNovaCarteira(dados, tecnicos) {
  const erros = [];
  if (!dados || typeof dados !== "object") return ["Corpo da requisição inválido"];

  if (!dados.loja || !String(dados.loja).trim()) erros.push("Loja é obrigatória");
  if (!dados.tecnico) erros.push("Técnico é obrigatório");
  else if (!tecnicos.get(dados.tecnico)) erros.push(`Técnico "${dados.tecnico}" não existe no PCM ou não tem grupo definido`);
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

// Monta o objeto da carteira (sem I/O). `chamadoPorCodigo` = Map<codChamado, chamado enriquecido>.
export function montarCarteira(dados, { id, grupo, chamadoPorCodigo, agoraIso = new Date().toISOString() }) {
  return {
    id,
    loja: dados.loja,
    uf: dados.uf ?? null,
    tecnico: dados.tecnico,
    grupo,
    dataVisita: dados.dataVisita,
    orientacoes: (dados.orientacoes ?? "").trim(),
    situacao: "Emitida",
    criadaEm: agoraIso,
    baixadaEm: null,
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
      };
    }),
  };
}
