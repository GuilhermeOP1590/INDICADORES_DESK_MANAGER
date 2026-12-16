import { candidatosDoEquipamento, grupoDoEquipamento, lerConfiguracaoEquipamentos, normalizarEquipamento } from "./configuracaoEquipamentos.js";
import { isFinalizado } from "./indicadores.js";

// Plano de preventivas: para cada par loja (cliente) × equipamento que JÁ teve ao menos um
// chamado de preventiva, calcula a última preventiva concluída, a próxima prevista (última +
// N meses de calendário, N vindo da configuração de preventivas) e a situação. Função pura —
// `hoje` vem de fora ("YYYY-MM-DD") pra dar teste determinístico.

export const SITUACOES = ["vencida", "vence", "sem-execucao", "em-dia", "sem-periodicidade"];
const ORDEM_SITUACAO = new Map(SITUACOES.map((s, i) => [s, i]));

const MS_DIA = 24 * 60 * 60 * 1000;

function dataUtc(iso) {
  const [ano, mes, dia] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(ano, mes - 1, dia);
}

function paraIso(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// Soma meses de calendário; dia que não existe no mês de destino vira o último dia dele
// (31/01 + 1 mês = 28/02 ou 29/02).
export function somarMeses(iso, meses) {
  const [ano, mes, dia] = iso.slice(0, 10).split("-").map(Number);
  const indiceMes = mes - 1 + meses;
  const anoDestino = ano + Math.floor(indiceMes / 12);
  const mesDestino = ((indiceMes % 12) + 12) % 12;
  const ultimoDia = new Date(Date.UTC(anoDestino, mesDestino + 1, 0)).getUTCDate();
  return paraIso(Date.UTC(anoDestino, mesDestino, Math.min(dia, ultimoDia)));
}

export function diasEntre(deIso, ateIso) {
  return Math.round((dataUtc(ateIso) - dataUtc(deIso)) / MS_DIA);
}

// Precedência: entrada por equipamento (nome inteiro, depois prefixos — "Gerador - quinzenal"
// usa a de "gerador") > entrada do grupo > sem periodicidade. `null` explícito por equipamento
// = sem periodicidade.
export function periodicidadeDoEquipamento(chaveEquipamento, grupo, config) {
  const porEquipamento = config.porEquipamento ?? {};
  for (const candidato of candidatosDoEquipamento(chaveEquipamento)) {
    if (Object.prototype.hasOwnProperty.call(porEquipamento, candidato)) return porEquipamento[candidato] ?? null;
  }
  return config.porGrupo?.[grupo] ?? null;
}

function situacaoDaLinha({ periodicidadeMeses, ultima, proxima }, hoje, janelaAvisoDias) {
  if (!periodicidadeMeses) return "sem-periodicidade";
  if (!ultima) return "sem-execucao";
  const dias = diasEntre(hoje, proxima);
  if (dias < 0) return "vencida";
  if (dias <= janelaAvisoDias) return "vence";
  return "em-dia";
}

function compararLinhas(a, b) {
  return (
    ORDEM_SITUACAO.get(a.situacao) - ORDEM_SITUACAO.get(b.situacao) ||
    (a.proxima ?? "9999").localeCompare(b.proxima ?? "9999") ||
    a.equipamento.localeCompare(b.equipamento, "pt-BR")
  );
}

/**
 * @param chamados chamados enriquecidos (já sem cancelados e com os filtros de UF/cliente aplicados)
 * @param config configuração de preventivas ({ janelaAvisoDias, porGrupo, porEquipamento })
 * @param hoje "YYYY-MM-DD"
 * @param configEquipamentos config de grupos de equipamento (default: a carregada no servidor)
 * @returns {{ linhas, totais, ranking }} — linhas já ordenadas: lojas com mais vencidas primeiro
 *   e, dentro da loja, vencida > vence > sem execução > em dia > sem periodicidade, depois a
 *   próxima prevista mais cedo.
 */
export function calcularPlano(chamados, config, hoje, configEquipamentos = lerConfiguracaoEquipamentos()) {
  const janelaAvisoDias = config.janelaAvisoDias ?? 15;
  const pares = new Map();

  for (const c of chamados) {
    if (c.tipo !== "Preventiva" || !c.equipamento || !c.cliente) continue;
    const chaveEquipamento = normalizarEquipamento(c.equipamento);
    const chave = `${c.cliente}|${chaveEquipamento}`;
    let par = pares.get(chave);
    if (!par) {
      par = { cliente: c.cliente, uf: c.uf ?? null, chaveEquipamento, equipamento: c.equipamento, dataLabel: "", ultima: null, abertas: [] };
      pares.set(chave, par);
    }
    if (!par.uf && c.uf) par.uf = c.uf;
    // Rótulo exibido = grafia do chamado mais recente do par.
    const dataCriacao = c.DataCriacao ?? "";
    if (dataCriacao >= par.dataLabel) {
      par.dataLabel = dataCriacao;
      par.equipamento = c.equipamento;
    }

    const resumo = { chave: c.Chave, codChamado: c.CodChamado, dataCriacao: c.DataCriacao ?? null, status: c.NomeStatus ?? null };
    if (isFinalizado(c)) {
      if (!par.ultima || c.DataFinalizacao > par.ultima.data) par.ultima = { ...resumo, data: c.DataFinalizacao };
    } else {
      par.abertas.push(resumo);
    }
  }

  // Preventiva "geral" de um grupo: o equipamento é o próprio nome do grupo (ex.: desde nov/2026
  // a refrigeração é aberta como "Preventiva - Refrigeração" por loja, no lugar de cada balcão/
  // câmara). Ela cobre todos os itens daquele grupo na mesma loja: a última concluída do item
  // passa a ser a mais recente entre a dele e a da geral (com `coberturaPor` dizendo de onde veio).
  // As abertas da geral ficam só na linha dela — não são repetidas nos itens.
  const nomesDeGrupo = new Map((configEquipamentos.grupos ?? []).map((g) => [normalizarEquipamento(g), g]));
  const ultimaGeral = new Map(); // `${cliente}|${grupo}` -> ultima
  for (const par of pares.values()) {
    par.grupo = grupoDoEquipamento(par.equipamento, configEquipamentos);
    const grupoGeral = nomesDeGrupo.get(par.chaveEquipamento);
    if (!grupoGeral) continue;
    par.ehGeral = true;
    const chave = `${par.cliente}|${grupoGeral}`;
    const atual = ultimaGeral.get(chave);
    if (par.ultima && (!atual || par.ultima.data > atual.data)) ultimaGeral.set(chave, par.ultima);
  }

  const linhas = [];
  for (const par of pares.values()) {
    const { grupo } = par;
    let ultima = par.ultima;
    let coberturaPor = null;
    const geral = par.ehGeral ? null : ultimaGeral.get(`${par.cliente}|${grupo}`);
    if (geral && (!ultima || geral.data > ultima.data)) {
      ultima = geral;
      coberturaPor = grupo;
    }
    const periodicidadeMeses = periodicidadeDoEquipamento(par.chaveEquipamento, grupo, config);
    const proxima = periodicidadeMeses && ultima ? somarMeses(ultima.data, periodicidadeMeses) : null;
    const linha = {
      cliente: par.cliente,
      uf: par.uf,
      equipamento: par.equipamento,
      chaveEquipamento: par.chaveEquipamento,
      grupo,
      periodicidadeMeses,
      ultima,
      coberturaPor,
      preventivaGeral: Boolean(par.ehGeral),
      proxima,
      diasParaVencer: proxima ? diasEntre(hoje, proxima) : null,
      abertas: par.abertas.sort((a, b) => (a.dataCriacao ?? "").localeCompare(b.dataCriacao ?? "")),
    };
    linha.situacao = situacaoDaLinha(linha, hoje, janelaAvisoDias);
    linhas.push(linha);
  }

  const ordemLojas = lojasOrdenadas(linhas);
  const posicaoLoja = new Map(ordemLojas.map((l, i) => [l.cliente, i]));
  linhas.sort((a, b) => posicaoLoja.get(a.cliente) - posicaoLoja.get(b.cliente) || compararLinhas(a, b));

  return { linhas, totais: totaisDoPlano(linhas), ranking: ordemLojas.filter((l) => l.vencidas > 0) };
}

export function totaisDoPlano(linhas) {
  const totais = { vencida: 0, vence: 0, "em-dia": 0, "sem-execucao": 0, "sem-periodicidade": 0, abertas: 0, pares: linhas.length };
  for (const linha of linhas) {
    totais[linha.situacao] += 1;
    totais.abertas += linha.abertas.length;
  }
  return totais;
}

// Lojas (com contagem de vencidas / vencem em breve), da mais atrasada para a menos.
function lojasOrdenadas(linhas) {
  const porLoja = new Map();
  for (const linha of linhas) {
    const loja = porLoja.get(linha.cliente) ?? { cliente: linha.cliente, uf: linha.uf, vencidas: 0, vencem: 0, total: 0 };
    loja.total += 1;
    if (linha.situacao === "vencida") loja.vencidas += 1;
    if (linha.situacao === "vence") loja.vencem += 1;
    porLoja.set(linha.cliente, loja);
  }
  return [...porLoja.values()].sort(
    (a, b) => b.vencidas - a.vencidas || b.vencem - a.vencem || a.cliente.localeCompare(b.cliente, "pt-BR")
  );
}

// Ranking lateral: só lojas com ao menos uma preventiva vencida.
export function rankingPorLoja(linhas) {
  return lojasOrdenadas(linhas).filter((l) => l.vencidas > 0);
}
