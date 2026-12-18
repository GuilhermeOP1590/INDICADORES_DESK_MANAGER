// frontend/src/lib/fechamentoSemanal.js
// Regras puras da tela Fechamento Semanal (rótulos, variação contra a semana anterior,
// acumulado, abertos × fechados). Datas em ISO "AAAA-MM-DD", sempre em UTC para não sofrer com
// fuso/horário de verão — nunca `new Date("AAAA-MM-DD")` sem Date.UTC.
import { diasDaSemana } from "./carteiraSemana.js";

export const TIPOS_FECHAMENTO = ["Preventiva", "Corretiva", "Rotina", "Outros"];

export const COR_TIPO_FECHAMENTO = {
  Preventiva: "var(--series-3)",
  Corretiva: "var(--series-2)",
  Rotina: "var(--series-1)",
  Outros: "var(--series-4)",
};

export const DIAS_CURTOS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function partes(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  return { a, m, d };
}

export function segundaDaSemana(iso) {
  return diasDaSemana(iso)[0];
}

// Número da semana ISO-8601 (a semana que contém a quinta-feira).
export function semanaIso(iso) {
  const { a, m, d } = partes(iso);
  const t = new Date(Date.UTC(a, m - 1, d));
  const dia = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dia);
  const inicioAno = Date.UTC(t.getUTCFullYear(), 0, 1);
  return Math.ceil(((t.getTime() - inicioAno) / 86_400_000 + 1) / 7);
}

// "14–20/dez" ou "29/dez – 4/jan".
export function rotuloIntervalo(inicio, fim) {
  const i = partes(inicio);
  const f = partes(fim);
  if (i.m === f.m) return `${i.d}–${f.d}/${MESES[f.m - 1]}`;
  return `${i.d}/${MESES[i.m - 1]} – ${f.d}/${MESES[f.m - 1]}`;
}

export function diaDoMes(iso) {
  return partes(iso).d;
}

// Variação percentual contra a base. `null` quando não há base para comparar.
export function variacao(atual, anterior) {
  const a = Number(atual) || 0;
  const b = Number(anterior) || 0;
  if (b === 0) return a === 0 ? { pct: 0, direcao: "igual" } : null;
  const pct = Math.round(((a - b) / b) * 100);
  return { pct, direcao: pct > 0 ? "alta" : pct < 0 ? "queda" : "igual" };
}

// Base de comparação de um card: na semana em andamento, a semana anterior até o mesmo dia.
export function baseComparacao(payload, chave) {
  const ant = payload?.semanaAnterior;
  if (!ant) return null;
  const totais = payload.semana?.emAndamento && ant.totaisAteMesmoDia ? ant.totaisAteMesmoDia : ant.totais;
  return totais?.[chave] ?? 0;
}

export function valorDoDia(dia, tipo) {
  if (!dia) return 0;
  return tipo ? dia[tipo] ?? 0 : dia.total ?? 0;
}

export function acumulado(valores) {
  let soma = 0;
  return valores.map((v) => (soma += Number(v) || 0));
}

// Situação de cada dia: "passado", "hoje" ou "futuro" (só a semana em andamento tem hoje/futuro).
export function situacaoDia(data, hoje) {
  if (!hoje) return "passado";
  if (data === hoje) return "hoje";
  return data > hoje ? "futuro" : "passado";
}

// Abertos × fechados da semana (todos os tipos): taxa de fechamento e variação do backlog.
// Variação positiva = backlog cresceu (abriu mais do que fechou).
export function abertosFechados(totais) {
  const abertos = totais?.abertos ?? 0;
  const fechados = totais?.total ?? 0;
  return {
    abertos,
    fechados,
    taxa: abertos > 0 ? Math.round((fechados / abertos) * 100) : null,
    variacaoBacklog: abertos - fechados,
  };
}

// Escala "redonda" para o eixo Y (1, 2, 2.5, 5, 10 × 10^n).
export function maximoRedondo(v) {
  if (!(v > 0)) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return m * p;
}

// Rótulo do backend para chamados sem UF cadastrada (não é filtrável como `uf`).
export const SEM_UF = "Sem UF";

// Tipo bruto do chamado (taxonomia) → card da tela: Segurança e não classificados viram "Outros".
export function tipoDoCard(tipo) {
  return TIPOS_FECHAMENTO.includes(tipo) && tipo !== "Outros" ? tipo : "Outros";
}

// Ranking de lojas pelos chamados fechados (lista do drill). Desempate: nome da loja.
export function rankingLojas(chamados) {
  const porLoja = new Map();
  for (const c of chamados ?? []) {
    const nome = c?.cliente || "Sem loja";
    let l = porLoja.get(nome);
    if (!l) {
      l = { cliente: nome, uf: c?.uf || "", total: 0, Preventiva: 0, Corretiva: 0, Rotina: 0, Outros: 0 };
      porLoja.set(nome, l);
    }
    l.total += 1;
    l[tipoDoCard(c?.tipo)] += 1;
  }
  return [...porLoja.values()].sort((a, b) => b.total - a.total || a.cliente.localeCompare(b.cliente, "pt-BR"));
}
