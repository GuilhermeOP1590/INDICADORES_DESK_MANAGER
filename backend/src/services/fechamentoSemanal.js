import { isFinalizado } from "./indicadores.js";

// Fechamento semanal (contrato: docs/superpowers/specs/2026-12-18-fechamento-semanal-contrato.md).
// Funções puras: recebem os chamados já filtrados pelo pipeline da rota (sem cancelados, UF,
// cliente, busca) e o `hoje` como string "AAAA-MM-DD", pra serem determinísticas nos testes.
// Datas são tratadas SEMPRE como string "AAAA-MM-DD" e, quando é preciso aritmética, em UTC
// (Date.UTC) — nunca new Date("AAAA-MM-DD"), que desloca o dia conforme o fuso.

export const TIPOS = ["Preventiva", "Corretiva", "Rotina", "Outros"];
export const ESPECIALIDADES = ["Manutenção", "Engenharia"];

const REGEX_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad2 = (n) => String(n).padStart(2, "0");

function paraUtc(data) {
  const match = REGEX_DATA.exec(data ?? "");
  if (!match) return null;
  const [, a, m, d] = match.map(Number);
  const utc = new Date(Date.UTC(a, m - 1, d));
  // rejeita datas inexistentes (ex.: 2026-02-30 vira 02/03 no Date.UTC)
  if (utc.getUTCFullYear() !== a || utc.getUTCMonth() !== m - 1 || utc.getUTCDate() !== d) return null;
  return utc;
}

function utcParaString(utc) {
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

export function somarDias(data, dias) {
  const utc = paraUtc(data);
  if (!utc) return null;
  utc.setUTCDate(utc.getUTCDate() + dias);
  return utcParaString(utc);
}

export function dataValida(data) {
  return paraUtc(data) !== null;
}

// Qualquer dia da semana → a segunda-feira daquela semana (segunda a domingo). null se inválida.
export function normalizarSemana(semana) {
  const utc = paraUtc(semana);
  if (!utc) return null;
  const diaDaSemana = utc.getUTCDay(); // 0 = domingo
  const voltar = diaDaSemana === 0 ? 6 : diaDaSemana - 1;
  return somarDias(utcParaString(utc), -voltar);
}

// 7 strings "AAAA-MM-DD", de segunda a domingo.
export function diasDaSemana(segunda) {
  return Array.from({ length: 7 }, (_, i) => somarDias(segunda, i));
}

// "Hoje" no fuso local do servidor como "AAAA-MM-DD" (usado só pela rota).
export function dataLocalHoje(agora = new Date()) {
  return `${agora.getFullYear()}-${pad2(agora.getMonth() + 1)}-${pad2(agora.getDate())}`;
}

export function tipoDoCard(chamado) {
  const tipo = chamado.tipo;
  return tipo === "Preventiva" || tipo === "Corretiva" || tipo === "Rotina" ? tipo : "Outros";
}

function diaFechamento(chamado) {
  return isFinalizado(chamado) ? String(chamado.DataFinalizacao).slice(0, 10) : null;
}

function diaCriacao(chamado) {
  const data = chamado.DataCriacao;
  if (!data || data === "0000-00-00") return null;
  return String(data).slice(0, 10);
}

// "todas" (ou vazio) = setor inteiro (Manutenção + Engenharia); senão isola a especialidade.
export function filtrarPorEspecialidadeSetor(chamados, especialidade) {
  if (!especialidade || especialidade === "todas") {
    return chamados.filter((c) => ESPECIALIDADES.includes(c.especialidade));
  }
  return chamados.filter((c) => c.especialidade === especialidade);
}

export function especialidadeValida(especialidade) {
  return !especialidade || especialidade === "todas" || ESPECIALIDADES.includes(especialidade);
}

// Tempo de resolução em horas, calculado em UTC a partir das strings (data + hora).
function horasDeResolucao(chamado) {
  const inicio = instanteUtc(chamado.DataCriacao, chamado.HoraCriacao);
  const fim = instanteUtc(chamado.DataFinalizacao, chamado.HoraFinalizacao);
  if (inicio === null || fim === null) return null;
  const horas = (fim - inicio) / (1000 * 60 * 60);
  return horas >= 0 ? horas : null;
}

function instanteUtc(data, hora) {
  const utc = paraUtc(String(data ?? "").slice(0, 10));
  if (!utc) return null;
  const partes = String(hora || "00:00:00").split(":").map(Number);
  const [h = 0, m = 0, s = 0] = partes;
  if ([h, m, s].some((n) => !Number.isFinite(n))) return null;
  return utc.getTime() + ((h * 60 + m) * 60 + s) * 1000;
}

function totaisVazios() {
  return { total: 0, Preventiva: 0, Corretiva: 0, Rotina: 0, Outros: 0, abertos: 0, tmrHoras: null };
}

// Índices por dia: fechados[data] = [chamados], abertos[data] = contagem.
function indexarPorDia(chamados) {
  const fechadosPorDia = new Map();
  const abertosPorDia = new Map();
  for (const chamado of chamados) {
    const fechamento = diaFechamento(chamado);
    if (fechamento) {
      const lista = fechadosPorDia.get(fechamento);
      if (lista) lista.push(chamado);
      else fechadosPorDia.set(fechamento, [chamado]);
    }
    const criacao = diaCriacao(chamado);
    if (criacao) abertosPorDia.set(criacao, (abertosPorDia.get(criacao) || 0) + 1);
  }
  return { fechadosPorDia, abertosPorDia };
}

function linhaDoDia(data, indice) {
  const linha = { data, total: 0, Preventiva: 0, Corretiva: 0, Rotina: 0, Outros: 0, abertos: indice.abertosPorDia.get(data) || 0 };
  for (const chamado of indice.fechadosPorDia.get(data) || []) {
    linha.total += 1;
    linha[tipoDoCard(chamado)] += 1;
  }
  return linha;
}

// Soma as linhas dos dias e calcula o TMR médio (horas, 1 casa) dos fechados desses dias.
function totalizar(datas, indice) {
  const totais = totaisVazios();
  let somaHoras = 0;
  let qtdHoras = 0;
  for (const data of datas) {
    const linha = linhaDoDia(data, indice);
    totais.total += linha.total;
    totais.abertos += linha.abertos;
    for (const tipo of TIPOS) totais[tipo] += linha[tipo];
    for (const chamado of indice.fechadosPorDia.get(data) || []) {
      const horas = horasDeResolucao(chamado);
      if (horas !== null) {
        somaHoras += horas;
        qtdHoras += 1;
      }
    }
  }
  totais.tmrHoras = qtdHoras > 0 ? Math.round((somaHoras / qtdHoras) * 10) / 10 : null;
  return totais;
}

// Resumo da semana. `chamados` já passou pelo pipeline (cancelados/UF/cliente/busca/especialidade).
export function buildFechamentoSemanal(chamados, { semana, hoje, atualizadoEm = null }) {
  const inicio = normalizarSemana(semana);
  if (!inicio) throw new Error("Semana inválida");
  const fim = somarDias(inicio, 6);
  const datas = diasDaSemana(inicio);
  const emAndamento = Boolean(hoje) && hoje >= inicio && hoje <= fim;

  const indice = indexarPorDia(chamados);
  const dias = datas.map((data) => linhaDoDia(data, indice));
  const totais = totalizar(datas, indice);

  const inicioAnterior = somarDias(inicio, -7);
  const datasAnterior = diasDaSemana(inicioAnterior);
  let totaisAteMesmoDia = null;
  if (emAndamento) {
    const indiceHoje = datas.indexOf(hoje);
    totaisAteMesmoDia = totalizar(datasAnterior.slice(0, indiceHoje + 1), indice);
  }

  const mediaQuatroSemanas = Array.from({ length: 7 }, (_, i) => {
    let soma = 0;
    for (let semanaAtras = 1; semanaAtras <= 4; semanaAtras += 1) {
      const data = somarDias(datas[i], -7 * semanaAtras);
      soma += (indice.fechadosPorDia.get(data) || []).length;
    }
    return Math.round((soma / 4) * 10) / 10;
  });

  return {
    semana: { inicio, fim, emAndamento, hoje: hoje ?? null },
    atualizadoEm,
    dias,
    totais,
    semanaAnterior: {
      inicio: inicioAnterior,
      fim: somarDias(inicioAnterior, 6),
      totais: totalizar(datasAnterior, indice),
      totaisAteMesmoDia,
    },
    mediaQuatroSemanas,
  };
}

// Adendo 1: fechados da semana por UF. A rota passa os chamados com TODOS os filtros EXCETO
// `uf` (pra comparar estados e clicar num deles). UF vazia/nula = "Sem UF". Total decrescente.
export function buildPorUf(chamados, { semana }) {
  const porUf = new Map();
  for (const chamado of filtrarFechadosDaSemana(chamados, { semana })) {
    const uf = chamado.uf ? String(chamado.uf) : "Sem UF";
    const atual = porUf.get(uf) || { uf, total: 0, Preventiva: 0, Corretiva: 0, Rotina: 0, Outros: 0 };
    atual.total += 1;
    atual[tipoDoCard(chamado)] += 1;
    porUf.set(uf, atual);
  }
  return [...porUf.values()].sort((a, b) => b.total - a.total || a.uf.localeCompare(b.uf, "pt-BR"));
}

// Lista do drill-down: chamados fechados na semana (opcionalmente num dia e/ou tipo do card),
// do fechamento mais recente para o mais antigo.
export function filtrarFechadosDaSemana(chamados, { semana, dia, tipo } = {}) {
  const inicio = normalizarSemana(semana);
  if (!inicio) throw new Error("Semana inválida");
  const fim = somarDias(inicio, 6);

  return chamados
    .filter((chamado) => {
      const fechamento = diaFechamento(chamado);
      if (!fechamento || fechamento < inicio || fechamento > fim) return false;
      if (dia && fechamento !== dia) return false;
      if (tipo && tipoDoCard(chamado) !== tipo) return false;
      return true;
    })
    .sort((a, b) => {
      const chaveA = `${a.DataFinalizacao} ${a.HoraFinalizacao || ""}`;
      const chaveB = `${b.DataFinalizacao} ${b.HoraFinalizacao || ""}`;
      return chaveB.localeCompare(chaveA);
    });
}
