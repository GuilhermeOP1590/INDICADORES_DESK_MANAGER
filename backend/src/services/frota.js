// backend/src/services/frota.js
// Frota de veículos da área (placa, modelo, área, ativo), cadastrada em Configurações e
// selecionada na Carteira de Trabalho. Um único blob em app_config, mesmo padrão de carteiras.js.
import { getSupabaseClient } from "./supabaseClient.js";

const CHAVE = "frota_veiculos";
const PADRAO = { veiculos: [] };
const PADRAO_PLACA = /^[A-Z]{3}\d[A-Z0-9]\d{2}$/;

export const AREAS_FROTA = ["Manutenção", "Engenharia", "Ambas"];

let cacheConfig = null;

export async function inicializar() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.from("app_config").select("payload").eq("key", CHAVE).maybeSingle();
  if (error) throw error;

  cacheConfig = data?.payload?.veiculos ? data.payload : PADRAO;
  return cacheConfig;
}

export function lerVeiculos() {
  return (cacheConfig ?? PADRAO).veiculos;
}

export function veiculoPorId(id) {
  return lerVeiculos().find((v) => v.id === id) ?? null;
}

async function salvarVeiculos(veiculos) {
  const payload = { veiculos };
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from("app_config")
    .upsert({ key: CHAVE, payload, updated_at: new Date().toISOString() });
  if (error) throw error;

  cacheConfig = payload;
  return veiculos;
}

// Fila de escrita: "ler blob -> alterar -> gravar" não pode intercalar entre requisições.
let fila = Promise.resolve();

export function comTravaFrota(fn) {
  const execucao = fila.then(fn, fn);
  fila = execucao.catch(() => {});
  return execucao;
}

export async function inserirVeiculo(veiculo) {
  await salvarVeiculos([...lerVeiculos(), veiculo]);
  return veiculo;
}

export async function substituirVeiculo(veiculoNovo) {
  await salvarVeiculos(lerVeiculos().map((v) => (v.id === veiculoNovo.id ? veiculoNovo : v)));
  return veiculoNovo;
}

export async function removerVeiculo(id) {
  await salvarVeiculos(lerVeiculos().filter((v) => v.id !== id));
}

// ---------------------------------------------------------------------------------------------
// Funções puras (testadas em frota.test.js)
// ---------------------------------------------------------------------------------------------

export function normalizarPlaca(texto) {
  return String(texto ?? "").toUpperCase().replace(/[\s-]/g, "");
}

export function formatarPlaca(placa) {
  return /^[A-Z]{3}\d{4}$/.test(placa) ? `${placa.slice(0, 3)}-${placa.slice(3)}` : placa;
}

export function proximoIdVeiculo(veiculos) {
  let maior = 0;
  for (const v of veiculos) {
    const m = /^VEI-(\d+)$/.exec(v.id ?? "");
    if (m && Number(m[1]) > maior) maior = Number(m[1]);
  }
  return `VEI-${maior + 1}`;
}

export function validarVeiculo(dados, veiculos, idAtual = null) {
  if (!dados || typeof dados !== "object") return ["Corpo da requisição inválido"];
  const erros = [];

  const placa = normalizarPlaca(dados.placa);
  if (!placa) erros.push("Placa é obrigatória");
  else if (!PADRAO_PLACA.test(placa)) erros.push(`Placa "${dados.placa}" inválida — use ABC-1234 ou ABC1D23`);
  else if (veiculos.some((v) => v.placa === placa && v.id !== idAtual)) erros.push(`Placa ${formatarPlaca(placa)} já cadastrada`);

  if (!String(dados.modelo ?? "").trim()) erros.push("Modelo é obrigatório");
  if (!AREAS_FROTA.includes(dados.area)) erros.push(`Área inválida — use ${AREAS_FROTA.join(", ")}`);

  return erros;
}

export function montarVeiculo(dados, { id, agoraIso = new Date().toISOString() }) {
  return {
    id,
    placa: normalizarPlaca(dados.placa),
    modelo: String(dados.modelo).trim(),
    area: dados.area,
    ativo: dados.ativo !== false,
    criadoEm: agoraIso,
  };
}

export function editarVeiculo(atual, dados) {
  return {
    ...atual,
    placa: normalizarPlaca(dados.placa),
    modelo: String(dados.modelo).trim(),
    area: dados.area,
    ativo: dados.ativo !== false,
  };
}

// Já usado = alguma carteira guarda o snapshot dele. Nesse caso só pode ser desativado.
export function veiculoJaUsado(id, carteiras) {
  return carteiras.some((c) => c.veiculo?.id === id);
}
