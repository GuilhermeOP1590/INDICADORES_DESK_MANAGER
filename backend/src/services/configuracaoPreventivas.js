import { getSupabaseClient } from "./supabaseClient.js";
import { normalizarEquipamento } from "./configuracaoEquipamentos.js";

const CHAVE = "configuracao-preventivas";

// Periodicidade das preventivas, em meses de calendário. Regra de precedência (ver
// periodicidadeDoEquipamento em planoPreventivas.js): entrada por equipamento (chave
// normalizada) > entrada do grupo do equipamento > sem periodicidade. `null` numa entrada
// por equipamento significa "sem periodicidade" de propósito (ex.: carrinho de compras —
// preventiva avulsa, não entra no plano), mesmo que o grupo tenha uma.
export const PADRAO_PREVENTIVAS = {
  janelaAvisoDias: 15,
  porGrupo: {
    "Climatização": 3,
    "Refrigeração": 1,
  },
  porEquipamento: {
    "empilhadeira": 1,
    "gerador": 6,
    "carrinho de compras": null,
  },
};

let cacheConfig = null;

function periodicidadeValida(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const numero = Number(valor);
  return Number.isInteger(numero) && numero > 0 ? numero : null;
}

// Erros de validação do que veio do front (PUT): periodicidade tem de ser inteiro > 0 ou null
// explícito (sem periodicidade); janela, inteiro >= 0. Lista vazia = válido.
export function validarConfiguracaoPreventivas(config = {}) {
  const erros = [];
  const mesesValido = (v) => v === null || (Number.isInteger(v) && v > 0);
  if (config.janelaAvisoDias !== undefined && !(Number.isInteger(config.janelaAvisoDias) && config.janelaAvisoDias >= 0)) {
    erros.push("Janela de aviso deve ser um número inteiro de dias (0 ou mais).");
  }
  for (const [grupo, meses] of Object.entries(config.porGrupo ?? {})) {
    if (!mesesValido(meses)) erros.push(`Periodicidade do grupo "${grupo}" deve ser um número inteiro de meses maior que zero.`);
  }
  for (const [equipamento, meses] of Object.entries(config.porEquipamento ?? {})) {
    if (!mesesValido(meses)) erros.push(`Periodicidade de "${equipamento}" deve ser um número inteiro de meses maior que zero (ou vazia).`);
  }
  return erros;
}

// Aceita o que vier do front/Supabase e devolve sempre o formato completo, com chaves de
// equipamento normalizadas e periodicidades inteiras positivas (ou null).
export function normalizarConfiguracaoPreventivas(config = {}) {
  const janela = Number(config.janelaAvisoDias);
  const porGrupo = {};
  for (const [grupo, meses] of Object.entries(config.porGrupo ?? PADRAO_PREVENTIVAS.porGrupo)) {
    const valor = periodicidadeValida(meses);
    if (valor !== null) porGrupo[grupo] = valor;
  }
  const porEquipamento = {};
  for (const [equipamento, meses] of Object.entries(config.porEquipamento ?? PADRAO_PREVENTIVAS.porEquipamento)) {
    const chave = normalizarEquipamento(String(equipamento));
    if (chave) porEquipamento[chave] = periodicidadeValida(meses);
  }
  return {
    janelaAvisoDias: Number.isInteger(janela) && janela >= 0 ? janela : PADRAO_PREVENTIVAS.janelaAvisoDias,
    porGrupo,
    porEquipamento,
  };
}

export async function inicializar() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.from("app_config").select("payload").eq("key", CHAVE).maybeSingle();

  if (error) throw error;

  cacheConfig = data?.payload ? normalizarConfiguracaoPreventivas({ ...PADRAO_PREVENTIVAS, ...data.payload }) : PADRAO_PREVENTIVAS;
  return cacheConfig;
}

export function lerConfiguracaoPreventivas() {
  return cacheConfig ?? PADRAO_PREVENTIVAS;
}

export async function salvarConfiguracaoPreventivas(config) {
  const novaConfig = normalizarConfiguracaoPreventivas(config);

  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from("app_config")
    .upsert({ key: CHAVE, payload: novaConfig, updated_at: new Date().toISOString() });

  if (error) throw error;

  cacheConfig = novaConfig;
  return novaConfig;
}
