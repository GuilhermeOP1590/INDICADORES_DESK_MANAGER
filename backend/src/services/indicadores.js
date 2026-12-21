import { classificarStatus, lerConfiguracao } from "./configuracaoIndicadores.js";
import { buildPorNivel } from "./slaNivel.js";

export function isFinalizado(chamado) {
  return Boolean(chamado.DataFinalizacao) && chamado.DataFinalizacao !== "0000-00-00";
}

export function parseDateTime(data, hora) {
  if (!data || data === "0000-00-00") return null;
  const parsed = new Date(`${data}T${hora || "00:00:00"}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function groupCount(chamados, keyFn) {
  const counts = new Map();
  for (const chamado of chamados) {
    const key = keyFn(chamado) || "Não informado";
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, total]) => ({ label, total }))
    .sort((a, b) => b.total - a.total);
}

// Cada ponto do dia mostra a composição do que foi criado naquele dia: quantos já foram
// resolvidos até agora (fechados) e quantos ainda seguem pendentes (abertos) — soma sempre
// bate com o total criado, então dá pra empilhar as duas séries num só gráfico.
function buildVolumePorDia(chamados) {
  const porDia = new Map();
  for (const c of chamados) {
    const key = c.DataCriacao || "Não informado";
    const atual = porDia.get(key) || { label: key, total: 0, fechados: 0, abertos: 0 };
    atual.total += 1;
    if (isFinalizado(c)) atual.fechados += 1;
    else atual.abertos += 1;
    porDia.set(key, atual);
  }
  return [...porDia.values()].sort((a, b) => a.label.localeCompare(b.label));
}

function buildVolume(chamados) {
  const abertos = chamados.filter((c) => !isFinalizado(c)).length;
  const fechados = chamados.length - abertos;

  return {
    total: chamados.length,
    abertos,
    fechados,
    porDia: buildVolumePorDia(chamados),
    porStatus: groupCount(chamados, (c) => c.NomeStatus),
  };
}

export function buildSla(chamados) {
  const finalizados = chamados.filter(isFinalizado);

  const temposResolucaoHoras = finalizados
    .map((c) => {
      const inicio = parseDateTime(c.DataCriacao, c.HoraCriacao);
      const fim = parseDateTime(c.DataFinalizacao, c.HoraFinalizacao);
      if (!inicio || !fim) return null;
      return (fim.getTime() - inicio.getTime()) / (1000 * 60 * 60);
    })
    .filter((horas) => horas !== null && horas >= 0);

  const tempoMedioResolucaoHoras = temposResolucaoHoras.length
    ? temposResolucaoHoras.reduce((sum, h) => sum + h, 0) / temposResolucaoHoras.length
    : null;

  const comSla1 = chamados.filter((c) => c.Sla1Expirado === "N" || c.Sla1Expirado === "S");
  const comSla2 = chamados.filter((c) => c.Sla2Expirado === "N" || c.Sla2Expirado === "S");

  const sla1CumpridoPct = comSla1.length
    ? (comSla1.filter((c) => c.Sla1Expirado === "N").length / comSla1.length) * 100
    : null;

  const sla2CumpridoPct = comSla2.length
    ? (comSla2.filter((c) => c.Sla2Expirado === "N").length / comSla2.length) * 100
    : null;

  return {
    tempoMedioResolucaoHoras,
    sla1CumpridoPct,
    sla2CumpridoPct,
    amostraTempoResolucao: temposResolucaoHoras.length,
  };
}

function buildOperadores(chamados) {
  const config = lerConfiguracao();
  const porOperador = new Map();

  for (const c of chamados) {
    const nome = [c.NomeOperador, c.SobrenomeOperador].filter(Boolean).join(" ") || "Sem operador";
    const atual = porOperador.get(nome) || {
      operador: nome,
      total: 0,
      abertos: 0,
      fechados: 0,
      concluidos: 0,
      aguardandoAprovacao: 0,
    };
    atual.total += 1;

    const classe = classificarStatus(c.NomeStatus, config);
    if (classe === "concluido") {
      atual.concluidos += 1;
      atual.fechados += 1;
    } else if (classe === "aguardandoAprovacao") {
      atual.aguardandoAprovacao += 1;
    } else if (classe === "aberto") {
      atual.abertos += 1;
    }
    // classe "outro" (ex: status marcado como "Ignorar" em Configurações > Status) só soma no
    // total, não em abertos/concluidos — não pode nem ajudar nem prejudicar percentualResolucao.

    porOperador.set(nome, atual);
  }

  return [...porOperador.values()]
    .map((op) => {
      const avaliados = op.concluidos + op.abertos;
      return { ...op, percentualResolucao: avaliados ? Math.round((op.concluidos / avaliados) * 1000) / 10 : null };
    })
    .sort((a, b) => b.total - a.total);
}

function buildPorUf(chamados) {
  const config = lerConfiguracao();
  const porUf = new Map();

  for (const c of chamados) {
    const uf = c.uf || "Não informado";
    const atual = porUf.get(uf) || { uf, total: 0, abertos: 0, fechados: 0, concluidos: 0 };
    atual.total += 1;

    const classe = classificarStatus(c.NomeStatus, config);
    if (classe === "concluido") {
      atual.concluidos += 1;
      atual.fechados += 1;
    } else if (classe === "aberto") {
      atual.abertos += 1;
    }
    // classe "outro" (status marcado como "Ignorar") só soma no total, não em abertos/concluidos.

    porUf.set(uf, atual);
  }

  return [...porUf.values()]
    .map((u) => {
      const avaliados = u.concluidos + u.abertos;
      return { ...u, percentualResolucao: avaliados ? Math.round((u.concluidos / avaliados) * 1000) / 10 : null };
    })
    .sort((a, b) => b.total - a.total);
}

const MS_POR_DIA = 24 * 60 * 60 * 1000;

// Aging: há quantos dias um chamado está aberto (contando da criação até "hoje"). Usada tanto
// aqui (pra achar o mais antigo por loja) quanto nas rotas de listagem (pra mostrar por
// chamado individual, ex: na lista de backlog) — exportada pra não duplicar o cálculo.
export function diasEmAberto(dataCriacao, hoje) {
  const criacao = parseDateTime(dataCriacao, "00:00:00");
  if (!criacao) return null;
  return Math.max(0, Math.floor((hoje.getTime() - criacao.getTime()) / MS_POR_DIA));
}

export function buildPorCliente(chamados, { hoje = new Date() } = {}) {
  const config = lerConfiguracao();
  const porCliente = new Map();

  for (const c of chamados) {
    const cliente = c.cliente || "Não informado";
    const atual = porCliente.get(cliente) || {
      cliente,
      total: 0,
      abertos: 0,
      fechados: 0,
      concluidos: 0,
      diasMaisAntigoAberto: null,
    };
    atual.total += 1;

    const classe = classificarStatus(c.NomeStatus, config);
    if (classe === "concluido") {
      atual.concluidos += 1;
      atual.fechados += 1;
    } else if (classe === "aberto") {
      atual.abertos += 1;
    }
    // classe "outro" (status marcado como "Ignorar") só soma no total, não em abertos/concluidos.

    // Aging olha "não finalizado" (e não a classe "aberto"): um chamado em "Aguardando
    // Aprovação" fica fora do % de resolução, mas continua parado na loja e precisa aparecer.
    if (!isFinalizado(c)) {
      const dias = diasEmAberto(c.DataCriacao, hoje);
      if (dias !== null && (atual.diasMaisAntigoAberto === null || dias > atual.diasMaisAntigoAberto)) {
        atual.diasMaisAntigoAberto = dias;
      }
    }

    porCliente.set(cliente, atual);
  }

  return [...porCliente.values()]
    .map((c) => {
      const avaliados = c.concluidos + c.abertos;
      return { ...c, percentualResolucao: avaliados ? Math.round((c.concluidos / avaliados) * 1000) / 10 : null };
    })
    .sort((a, b) => b.total - a.total);
}

function buildCategorias(chamados) {
  return {
    porGrupo: groupCount(chamados, (c) => c.NomeGrupo),
    porPrioridade: groupCount(chamados, (c) => c.NomePrioridade),
    porTipo: groupCount(chamados, (c) => c.NomeTipo),
  };
}

// Espera o campo "area" já anexado (ver enriquecimento.js#anexarArea) — usa a mesma
// classificação de taxonomia de Manutenção/Engenharia, só que sem descartar quem fica de
// fora do escopo (esses viram "Outras áreas" em vez de sumir).
function buildAreas(chamados) {
  const porArea = new Map();
  for (const c of chamados) {
    const area = c.area || "Outras áreas";
    const atual = porArea.get(area) || { area, total: 0, fechados: 0, abertos: 0 };
    atual.total += 1;
    if (isFinalizado(c)) atual.fechados += 1;
    else atual.abertos += 1;
    porArea.set(area, atual);
  }
  return [...porArea.values()].sort((a, b) => b.total - a.total);
}

// Backlog: chamados criados ANTES do início do período selecionado que ainda seguem em
// aberto — o que "sobrou" de ciclos anteriores e não aparece nos indicadores do período
// atual (esses já filtram por DataCriacao dentro do período). Recebe a lista já sem
// cancelados/filtros de uf/busca, mas SEM o corte por período (esse corte é feito aqui).
export function buildBacklog(chamados, periodo) {
  if (!periodo?.dataInicio) return { total: 0, porArea: [], porCliente: [] };

  const pendentes = chamados.filter(
    (c) => c.DataCriacao && c.DataCriacao !== "0000-00-00" && c.DataCriacao < periodo.dataInicio && !isFinalizado(c)
  );

  return {
    total: pendentes.length,
    porArea: groupCount(pendentes, (c) => c.area),
    porCliente: groupCount(pendentes, (c) => c.cliente).slice(0, 10),
  };
}

function buildIndicadoresCore(chamados) {
  return {
    volume: buildVolume(chamados),
    sla: buildSla(chamados),
    operadores: buildOperadores(chamados),
    categorias: buildCategorias(chamados),
    porUf: buildPorUf(chamados),
    porCliente: buildPorCliente(chamados),
    porNivel: buildPorNivel(chamados),
    areas: buildAreas(chamados),
  };
}

// "tipo" só existe pra chamados de Manutenção, com uma exceção: Engenharia sempre cai em
// "Corretiva" (ver taxonomia.js) — as abas abaixo então misturam Engenharia dentro de
// "Corretiva", e "Outras áreas" nunca aparece em nenhuma (tipo fica null lá). Mesmo racional
// já usado no filtro de tipo do painel de clientes, só que agora pra tela inteira — igual ao
// que a página de Manutenção já faz com o próprio porTipoDetalhe.
export const TIPOS_MANUTENCAO = ["Preventiva", "Corretiva", "Rotina", "Segurança", "Outros/Não classificado"];

export function buildIndicadores(chamados) {
  const porTipoDetalhe = {};
  for (const tipo of TIPOS_MANUTENCAO) {
    porTipoDetalhe[tipo] = buildIndicadoresCore(chamados.filter((c) => c.tipo === tipo));
  }

  return {
    ...buildIndicadoresCore(chamados),
    porTipo: groupCount(
      chamados.filter((c) => c.tipo),
      (c) => c.tipo
    ),
    porTipoDetalhe,
  };
}
