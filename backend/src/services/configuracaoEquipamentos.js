import { getSupabaseClient } from "./supabaseClient.js";

const CHAVE = "configuracao-equipamentos";

// Semente construída em 2026-08-12 revisando a distribuição real dos 89 valores de
// `equipamento` observados no período completo (ver
// docs/superpowers/specs/2026-08-12-classificacao-equipamentos-design.md pro racional de
// cada grupo). Chaves já normalizadas (trim + minúsculo + espaços colapsados) — ver
// normalizarEquipamento abaixo.
const PADRAO = {
  grupos: ["Movimentação", "Refrigeração", "Energia", "Climatização", "Portas", "Limpeza e Operação", "Estruturas"],
  atribuicoes: {
    // Movimentação
    "empilhadeira": "Movimentação",
    "carrinho de compras": "Movimentação",
    "agua de bateria de empilhadeira": "Movimentação",
    "funcionamento de carregador de baterias": "Movimentação",
    "berço de bateria e carrinho de troca": "Movimentação",
    "paleteira": "Movimentação",
    "transpaleteira": "Movimentação",
    "suporte de bateria": "Movimentação",
    "rampas das docas": "Movimentação",
    // Estruturas
    "porta pallets": "Estruturas",
    "bases dos porta palets": "Estruturas",
    // Refrigeração
    "funcionamento portas de camara de congelado": "Refrigeração",
    "funcionamento portas de camara de resfriado": "Refrigeração",
    "funcionamento balcoes de acougue": "Refrigeração",
    "funcionamento ilhas de congelados": "Refrigeração",
    "iluminação de balcao de resfriado vertical": "Refrigeração",
    "iluminação de ilha de congelado": "Refrigeração",
    "iluminação do balcao de acougue": "Refrigeração",
    "balcao de acougue": "Refrigeração",
    "balcao de refrigeraçao": "Refrigeração",
    "camara de congelado": "Refrigeração",
    "camara de resfriado": "Refrigeração",
    "açougue/deposito açougue": "Refrigeração",
    "balcão de açougue": "Refrigeração",
    "ilhas de congelado e resfriado": "Refrigeração",
    "ilhas de congelados - reparos": "Refrigeração",
    "freezer horizontal": "Refrigeração",
    "funcionamento casa de maquinas": "Refrigeração",
    "casa de maquinas": "Refrigeração",
    "casa de máquinas": "Refrigeração",
    "bebedouro": "Refrigeração",
    "porta de anti-camara": "Refrigeração",
    "porta de resfriado - vedação ruim": "Refrigeração",
    "porta de resfriado - suporte danificado": "Refrigeração",
    "porta de resfriado - não fecha": "Refrigeração",
    "porta de resfriado - correia danificada": "Refrigeração",
    "porta de congelados - suporte danificado": "Refrigeração",
    "porta de congelados - não fecha": "Refrigeração",
    "porta de congelados - guia danificada": "Refrigeração",
    "porta de congelados - vedação ruim": "Refrigeração",
    // Acrescentados na revisão de 2026-12 (mesmo grupo das variantes "porta de ... - ..." acima).
    "portas de congelados": "Refrigeração",
    "portas de resfriado": "Refrigeração",
    "rack de refrigeração": "Refrigeração",
    // Energia
    "funcionamento gerador": "Energia",
    "tensão de bateria gerador": "Energia",
    "banco de capacitores (substação)": "Energia",
    "gerador": "Energia",
    "gerador - quinzenal": "Energia",
    // Climatização
    "ar condicionado central": "Climatização",
    "climatizadores": "Climatização",
    "ar condicionado de salas": "Climatização",
    "climatizador": "Climatização",
    "climatizador - vazamento de água": "Climatização",
    "ventilador": "Climatização",
    "exaustor": "Climatização",
    "ar condicionado sala do cftv": "Climatização",
    "ar condicionado sala do cpd": "Climatização",
    "ar condicionado transportadora barcelona": "Climatização",
    "ar condicionado cozinha do predio": "Climatização",
    "ar condicionado recepção": "Climatização",
    "ar condicionado sala do transporte rm": "Climatização",
    "ar condicionado sala da logistica (gerencia de projetos)": "Climatização",
    "ar condicionado sala da logistica": "Climatização",
    "ar condicionado sala do transporte": "Climatização",
    "ar condicionado sala da fiscalização": "Climatização",
    "ar condicionado sala de reunião bahia": "Climatização",
    "ar condicionado sala de descanço dos motoristas": "Climatização",
    "ar condicionado portaria (externa)": "Climatização",
    "ar condicionado sala do televendas": "Climatização",
    "ar condicionado sala do ti": "Climatização",
    "ar condicionado rh e sesmt": "Climatização",
    "ar condicionado guarita dos seguranças (externo)": "Climatização",
    "ar condicionado salas": "Climatização",
    "ar condicionado - pmoc": "Climatização",
    // Portas
    "portas rm": "Portas",
    "portões de entrada - quebrado": "Portas",
    "portões de entrada - não funciona": "Portas",
    "portas de vidro das lojas": "Portas",
    // Limpeza e Operação
    "funcionamento lavadora de piso": "Limpeza e Operação",
    "lavadora de piso": "Limpeza e Operação",
    "prensa de papelão": "Limpeza e Operação",
    // Sem entrada aqui: chamados administrativos/genéricos (Outros, Demandas -
    // Administrativas, Lojas, Armário de Colaboradores, Administrativas, Geral, Sesmt -
    // Adequação de NR's, Loja Nova, Fiscal - Atividade, Sesmt - Notificação) caem no
    // fallback "Não classificado" de propósito — não são falha de equipamento físico.
  },
};

// Cache em memória populado por inicializar() na subida do servidor. Leitura fica síncrona
// (usada inclusive como valor default de parâmetro em outros módulos), então não pode
// depender de round-trip de rede a cada chamada — ver contexto da task no PR.
let cacheConfig = null;

export async function inicializar() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.from("app_config").select("payload").eq("key", CHAVE).maybeSingle();

  if (error) throw error;

  cacheConfig = data?.payload ? { ...PADRAO, ...data.payload } : PADRAO;
  return cacheConfig;
}

export function lerConfiguracaoEquipamentos() {
  return cacheConfig ?? PADRAO;
}

export async function salvarConfiguracaoEquipamentos(config) {
  const novaConfig = {
    grupos: config.grupos ?? PADRAO.grupos,
    atribuicoes: config.atribuicoes ?? PADRAO.atribuicoes,
  };

  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from("app_config")
    .upsert({ key: CHAVE, payload: novaConfig, updated_at: new Date().toISOString() });

  if (error) throw error;

  cacheConfig = novaConfig;
  return novaConfig;
}

export function normalizarEquipamento(texto) {
  return texto.trim().toLowerCase().replace(/\s+/g, " ");
}

function prefixoAntesDoHifen(texto) {
  return texto.split(" - ")[0].trim();
}

const PREFIXO_FUNCIONAMENTO = /^funcionamento (de |do |da |dos |das )?/;

// Índices derivados da config (calculados uma vez por objeto de config):
// - grupoPorNome: nome do grupo normalizado -> grupo (ex.: item literalmente "Refrigeração");
// - grupoPorPrefixo: prefixo (antes do 1º " - ") das chaves atribuídas -> grupo, só quando
//   todas as chaves com aquele prefixo estão no MESMO grupo (ex.: "porta de resfriado - ...").
const indicesPorConfig = new WeakMap();
function indicesDaConfig(config) {
  let indices = indicesPorConfig.get(config);
  if (indices) return indices;
  const grupoPorNome = new Map((config.grupos ?? []).map((g) => [normalizarEquipamento(g), g]));
  const gruposPorPrefixo = new Map();
  for (const [chave, grupo] of Object.entries(config.atribuicoes ?? {})) {
    const prefixo = prefixoAntesDoHifen(chave);
    if (!gruposPorPrefixo.has(prefixo)) gruposPorPrefixo.set(prefixo, new Set());
    gruposPorPrefixo.get(prefixo).add(grupo);
  }
  const grupoPorPrefixo = new Map();
  for (const [prefixo, grupos] of gruposPorPrefixo) {
    if (grupos.size === 1) grupoPorPrefixo.set(prefixo, [...grupos][0]);
  }
  indices = { grupoPorNome, grupoPorPrefixo };
  indicesPorConfig.set(config, indices);
  return indices;
}

// Nomes a tentar, do mais específico ao mais genérico: o nome inteiro, o prefixo antes do
// 1º " - " ("Casa de máquinas - Insumos - MG" -> "casa de máquinas"), esse prefixo antes de
// "/" ("Climatizador /Ar condicionado" -> "climatizador") e, para cada um, sem o
// "Funcionamento (de)" do começo ("Funcionamento Empilhadeira" -> "empilhadeira").
export function candidatosDoEquipamento(chave) {
  const prefixo = prefixoAntesDoHifen(chave);
  const base = [chave, prefixo, prefixo.split("/")[0].trim()];
  const todos = [];
  for (const nome of base) {
    todos.push(nome, nome.replace(PREFIXO_FUNCIONAMENTO, "").trim());
  }
  return [...new Set(todos.filter(Boolean))];
}

export function grupoDoEquipamento(equipamento, config = lerConfiguracaoEquipamentos()) {
  if (!equipamento) return null;
  const chave = normalizarEquipamento(equipamento);
  // Atribuição exata (o que está em Configurações) sempre manda.
  const exato = config.atribuicoes[chave];
  if (exato) return exato;

  const { grupoPorNome, grupoPorPrefixo } = indicesDaConfig(config);
  for (const candidato of candidatosDoEquipamento(chave)) {
    const grupo = config.atribuicoes[candidato] ?? grupoPorNome.get(candidato) ?? grupoPorPrefixo.get(candidato);
    if (grupo) return grupo;
  }
  return "Não classificado";
}
