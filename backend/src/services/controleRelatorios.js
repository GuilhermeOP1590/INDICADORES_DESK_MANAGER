// backend/src/services/controleRelatorios.js
// Indicadores de controle dos PDFs do Telegram (abertura, fechamento e semanal), com os MESMOS
// critérios do Dashboard do sistema:
//   - "painel" do período = cartões do Dashboard (Total no período, Em aberto, Finalizados, Tempo
//     médio de resolução, Backlog), contagem por tipo (Preventiva/Corretiva/Rotina/Segurança/
//     Outros) e cartões por nível de SLA — reaproveita buildSla, buildBacklog, buildPorNivel e
//     TIPOS_MANUTENCAO de indicadores.js/slaNivel.js (as mesmas funções da rota /indicadores);
//   - ranking das lojas que mais ABRIRAM chamados no período, com a loja líder ("loja que domina
//     a abertura");
//   - chamados críticos (SLA nível 1 e 2 — NIVEIS_CRITICOS) abertos, dia a dia, e os críticos
//     ainda em aberto há mais tempo.
// Funções puras sobre chamados JÁ enriquecidos e filtrados pelo chamador (sem cancelados, só o
// setor Manutenção + Engenharia). Datas como string "AAAA-MM-DD" (mesma convenção de
// relatoriosDiarios.js).
import { TIPOS_MANUTENCAO, buildBacklog, buildSla, isFinalizado, parseDateTime } from "./indicadores.js";
import { buildPorNivel, parseSlaNivel } from "./slaNivel.js";
import { somarDias } from "./fechamentoSemanal.js";
import { formatarData, inicioDaSemana, pendenteNoFimDe, periodoAbertura } from "./relatoriosDiarios.js";

// "Nível de SLA mais baixo" = os mais críticos (1 = Muito Alta, 2 = Alta). Troque aqui para
// mudar o recorte da tabela de críticos, do ranking e da legenda.
export const NIVEIS_CRITICOS = [1, 2];

// Rótulos do Desk ("N - Nome") — usados quando o nível não aparece em nenhum chamado.
export const NIVEIS_SLA = [
  { nivel: 1, label: "Muito Alta" },
  { nivel: 2, label: "Alta" },
  { nivel: 3, label: "Moderada" },
  { nivel: 4, label: "Baixa" },
  { nivel: 5, label: "Planejada" },
];

// Mesmas abas do Dashboard (indicadores.js#TIPOS_MANUTENCAO).
export const TIPOS_CHAMADO = TIPOS_MANUTENCAO;

export const TOP_RANKING = 10;
export const TOP_CRITICOS_EM_ABERTO = 10;

const SEM_LOJA = "Sem loja";
const FUSO_BRASILIA = "America/Sao_Paulo";

// ---------------------------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------------------------

function diaCriacao(c) {
  const data = c.DataCriacao;
  if (!data || data === "0000-00-00") return null;
  return String(data).slice(0, 10);
}

function noPeriodo(data, inicio, fim) {
  return data !== null && data >= inicio && data <= fim;
}

function diasEntre(inicio, fim) {
  const dias = [];
  for (let d = inicio; d <= fim; d = somarDias(d, 1)) dias.push(d);
  return dias;
}

function filtrarUf(chamados, uf) {
  return uf ? chamados.filter((c) => c.uf === uf) : chamados;
}

// Garante slaNivel/slaNivelLabel (os enriquecidos já trazem; dados crus só têm NomePrioridade).
function comNivel(chamados) {
  return chamados.map((c) => (c.slaNivel === undefined ? { ...c, ...parseSlaNivel(c.NomePrioridade) } : c));
}

export function ehCritico(chamado, niveis = NIVEIS_CRITICOS) {
  return chamado.slaNivel !== null && chamado.slaNivel !== undefined && niveis.includes(chamado.slaNivel);
}

function rotuloNivel(nivel) {
  return NIVEIS_SLA.find((n) => n.nivel === nivel)?.label ?? null;
}

const formatadorAgora = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO_BRASILIA,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

// "Agora" no relógio de Brasília, interpretado do mesmo jeito que parseDateTime interpreta as
// datas/horas do Desk (que já vêm no horário de Brasília) — assim a idade fica certa mesmo com o
// servidor em UTC.
export function agoraComoDesk(agora = new Date()) {
  const p = Object.fromEntries(formatadorAgora.formatToParts(agora).map((x) => [x.type, x.value]));
  const hora = p.hour === "24" ? "00" : p.hour;
  return parseDateTime(`${p.year}-${p.month}-${p.day}`, `${hora}:${p.minute}:${p.second}`);
}

function horasEntre(inicio, fim) {
  if (!inicio || !fim) return null;
  const horas = (fim.getTime() - inicio.getTime()) / 3_600_000;
  return horas >= 0 ? horas : null;
}

// Mesmo formato do Dashboard (frontend/src/lib/datas.js#formatHoras), com vírgula decimal.
export function formatarHoras(horas) {
  if (horas === null || horas === undefined) return "-";
  if (horas < 1) return `${Math.round(horas * 60)} min`;
  if (horas < 24) return `${horas.toFixed(1).replace(".", ",")} h`;
  return `${(horas / 24).toFixed(1).replace(".", ",")} dias`;
}

// Idade/duração curta para tabela: "45 min", "7 h", "3 d 4 h".
export function formatarDuracao(horas) {
  if (horas === null || horas === undefined) return "-";
  if (horas < 1) return `${Math.max(0, Math.round(horas * 60))} min`;
  if (horas < 24) return `${Math.floor(horas)} h`;
  const dias = Math.floor(horas / 24);
  const resto = Math.floor(horas - dias * 24);
  return resto ? `${dias} d ${resto} h` : `${dias} d`;
}

// ---------------------------------------------------------------------------------------------
// Períodos
// ---------------------------------------------------------------------------------------------

// Período do "movimento" de cada relatório: abertura = desde o último relatório (ontem, ou
// sáb + dom na segunda); fechamento = hoje; semanal = segunda até hoje.
export function periodoDoRelatorio(tipo, hoje) {
  if (tipo === "abertura") return periodoAbertura(hoje);
  if (tipo === "semanal") return { inicio: inicioDaSemana(hoje), fim: hoje, fimDeSemana: false };
  return { inicio: hoje, fim: hoje, fimDeSemana: false };
}

// Janela da tabela de críticos dia a dia: abertura = o período da abertura; fechamento e
// semanal = a semana atual (segunda até hoje).
export function janelaCriticos(tipo, hoje) {
  if (tipo === "abertura") return periodoAbertura(hoje);
  return { inicio: inicioDaSemana(hoje), fim: hoje, fimDeSemana: false };
}

// ---------------------------------------------------------------------------------------------
// Builds
// ---------------------------------------------------------------------------------------------

// Bloco "estilo Dashboard" do período [inicio, fim] (por data de criação, igual ao filtro de
// período do Dashboard). `anterior` = o mesmo período 7 dias antes (para comparação).
export function buildPainel(chamados, { inicio, fim, uf = null }) {
  const lista = comNivel(filtrarUf(chamados, uf));
  const doPeriodo = (i, f) => lista.filter((c) => noPeriodo(diaCriacao(c), i, f));
  const periodo = doPeriodo(inicio, fim);
  const emAberto = periodo.filter((c) => !isFinalizado(c)).length;

  const contagemTipo = new Map(TIPOS_CHAMADO.map((t) => [t, 0]));
  for (const c of periodo) if (contagemTipo.has(c.tipo)) contagemTipo.set(c.tipo, contagemTipo.get(c.tipo) + 1);

  const porNivelDash = new Map(buildPorNivel(periodo).map((n) => [n.nivel, n]));
  const porNivel = NIVEIS_SLA.map(({ nivel, label }) => {
    const n = porNivelDash.get(nivel);
    return { nivel, label: n?.label ?? label, total: n?.total ?? 0, emAberto: n?.abertos ?? 0, critico: NIVEIS_CRITICOS.includes(nivel) };
  });

  const criticos = periodo.filter((c) => ehCritico(c));
  const anteriores = doPeriodo(somarDias(inicio, -7), somarDias(fim, -7));
  const criticosAnteriores = anteriores.filter((c) => ehCritico(c)).length;

  return {
    uf: uf || null,
    inicio,
    fim,
    total: periodo.length,
    emAberto,
    finalizados: periodo.length - emAberto,
    tempoMedioHoras: buildSla(periodo).tempoMedioResolucaoHoras,
    backlog: buildBacklog(lista, { dataInicio: inicio }).total,
    porTipo: TIPOS_CHAMADO.map((tipo) => ({ tipo, total: contagemTipo.get(tipo) })),
    porNivel,
    criticos: {
      total: criticos.length,
      emAberto: criticos.filter((c) => !isFinalizado(c)).length,
      percentual: periodo.length ? Math.round((criticos.length / periodo.length) * 100) : null,
    },
    anterior: { inicio: somarDias(inicio, -7), fim: somarDias(fim, -7), total: anteriores.length, criticos: criticosAnteriores },
  };
}

// Ranking das lojas que mais ABRIRAM chamados no período (desc; empate pelo nome). `lider` é a
// "loja que domina a abertura" (null sem chamados); `empatadas` = quantas lojas dividem o topo.
export function buildRankingAbertura(chamados, { inicio, fim, uf = null, limite = TOP_RANKING }) {
  const lista = comNivel(filtrarUf(chamados, uf)).filter((c) => noPeriodo(diaCriacao(c), inicio, fim));
  const porLoja = new Map();
  for (const c of lista) {
    const loja = c.cliente || SEM_LOJA;
    if (!porLoja.has(loja)) {
      porLoja.set(loja, { loja, uf: c.uf ?? null, abertos: 0, criticos: 0, emAberto: 0, porTipo: Object.fromEntries(TIPOS_CHAMADO.map((t) => [t, 0])) });
    }
    const l = porLoja.get(loja);
    l.abertos += 1;
    l.porTipo[TIPOS_CHAMADO.includes(c.tipo) ? c.tipo : "Outros/Não classificado"] += 1;
    if (ehCritico(c)) l.criticos += 1;
    if (!isFinalizado(c)) l.emAberto += 1;
  }
  const total = lista.length;
  const todas = [...porLoja.values()]
    .map((l) => ({ ...l, percentual: total ? Math.round((l.abertos / total) * 1000) / 10 : 0 }))
    .sort((a, b) => b.abertos - a.abertos || a.loja.localeCompare(b.loja, "pt-BR"));
  const lider = todas[0] ?? null;
  return {
    uf: uf || null,
    inicio,
    fim,
    total,
    totalLojas: todas.length,
    lider,
    empatadas: lider ? todas.filter((l) => l.abertos === lider.abertos).length : 0,
    lojas: todas.slice(0, Math.max(0, limite)),
  };
}

function itemCritico(c, agoraDesk) {
  const criado = parseDateTime(diaCriacao(c), c.HoraCriacao);
  const finalizado = isFinalizado(c);
  const fim = finalizado ? parseDateTime(String(c.DataFinalizacao).slice(0, 10), c.HoraFinalizacao) : agoraDesk;
  return {
    codigo: c.CodChamado ?? c.Chave ?? null,
    loja: c.cliente || SEM_LOJA,
    uf: c.uf ?? null,
    assunto: c.Assunto || "(sem assunto)",
    tipo: c.tipo || "Outros/Não classificado",
    nivel: c.slaNivel,
    nivelLabel: c.slaNivelLabel || rotuloNivel(c.slaNivel),
    data: diaCriacao(c),
    hora: c.HoraCriacao ?? null,
    finalizado,
    status: c.NomeStatus ?? null,
    // Em aberto: idade até agora; finalizado: quanto levou para fechar.
    horas: horasEntre(criado, fim),
  };
}

function ordemTipo(tipo) {
  const i = TIPOS_CHAMADO.indexOf(tipo);
  return i === -1 ? TIPOS_CHAMADO.length : i;
}

// Dia → tipo (Preventiva, Corretiva, Rotina, Segurança, Outros) → nível → hora.
function ordemCritico(a, b) {
  return (
    (a.data ?? "").localeCompare(b.data ?? "") ||
    ordemTipo(a.tipo) - ordemTipo(b.tipo) ||
    a.nivel - b.nivel ||
    String(a.hora ?? "").localeCompare(String(b.hora ?? ""))
  );
}

function contagemPorTipo(itens, campo = "tipo") {
  const contagem = Object.fromEntries(TIPOS_CHAMADO.map((t) => [t, 0]));
  for (const i of itens) {
    const t = TIPOS_CHAMADO.includes(i[campo]) ? i[campo] : "Outros/Não classificado";
    contagem[t] += 1;
  }
  return contagem;
}

// Chamados críticos (NIVEIS_CRITICOS) ABERTOS em [inicio, fim], agrupados por dia (todos os dias
// da janela, mesmo sem chamado). Dentro do dia: nível (1 antes de 2) e hora de abertura.
export function buildCriticosDiaADia(chamados, { inicio, fim, uf = null, agora = new Date(), niveis = NIVEIS_CRITICOS }) {
  const agoraDesk = agoraComoDesk(agora);
  const itens = comNivel(filtrarUf(chamados, uf))
    .filter((c) => ehCritico(c, niveis) && noPeriodo(diaCriacao(c), inicio, fim))
    .map((c) => itemCritico(c, agoraDesk))
    .sort(ordemCritico);
  const dias = diasEntre(inicio, fim).map((data) => {
    const doDia = itens.filter((i) => i.data === data);
    return {
      data,
      chamados: doDia,
      total: doDia.length,
      emAberto: doDia.filter((i) => !i.finalizado).length,
      porTipo: contagemPorTipo(doDia),
    };
  });
  const emAberto = itens.filter((i) => !i.finalizado).length;
  return { uf: uf || null, inicio, fim, niveis, dias, total: itens.length, emAberto, finalizados: itens.length - emAberto };
}

// Críticos ainda em aberto (de qualquer data), do mais antigo para o mais novo.
export function buildCriticosEmAberto(chamados, { uf = null, agora = new Date(), limite = TOP_CRITICOS_EM_ABERTO, niveis = NIVEIS_CRITICOS }) {
  const agoraDesk = agoraComoDesk(agora);
  const itens = comNivel(filtrarUf(chamados, uf))
    .filter((c) => ehCritico(c, niveis) && !isFinalizado(c) && diaCriacao(c))
    .map((c) => itemCritico(c, agoraDesk))
    .sort((a, b) => (b.horas ?? -1) - (a.horas ?? -1) || ordemCritico(a, b));
  return { uf: uf || null, total: itens.length, itens: itens.slice(0, Math.max(0, limite)) };
}

// Tudo o que os PDFs usam para uma seção (UF ou consolidado: uf null com a lista já recortada).
export function buildControle(chamados, { tipo, hoje, uf = null, agora = new Date(), limiteRanking = TOP_RANKING }) {
  const periodo = periodoDoRelatorio(tipo, hoje);
  const janela = janelaCriticos(tipo, hoje);
  return {
    tipo,
    periodo,
    painel: buildPainel(chamados, { inicio: periodo.inicio, fim: periodo.fim, uf }),
    ranking: buildRankingAbertura(chamados, { inicio: periodo.inicio, fim: periodo.fim, uf, limite: limiteRanking }),
    criticos: buildCriticosDiaADia(chamados, { inicio: janela.inicio, fim: janela.fim, uf, agora }),
    criticosEmAberto: buildCriticosEmAberto(chamados, { uf, agora }),
    espelho: buildEspelhoTipos(chamados, { inicio: periodo.inicio, fim: periodo.fim, uf }),
    resumo: buildResumo(chamados, { tipo, hoje, uf }),
  };
}

// Resumo para a legenda do Telegram: loja líder de abertura e críticos abertos no período.
export function resumoControle(chamados, { tipo, hoje, uf = null }) {
  const periodo = periodoDoRelatorio(tipo, hoje);
  const ranking = buildRankingAbertura(chamados, { inicio: periodo.inicio, fim: periodo.fim, uf, limite: 1 });
  const criticos = comNivel(filtrarUf(chamados, uf)).filter((c) => ehCritico(c) && noPeriodo(diaCriacao(c), periodo.inicio, periodo.fim));
  return {
    resumo: buildResumo(chamados, { tipo, hoje, uf }),
    niveis: NIVEIS_CRITICOS,
    lider: ranking.lider,
    empatadas: ranking.empatadas,
    totalAbertos: ranking.total,
    criticos: { total: criticos.length, emAberto: criticos.filter((c) => !isFinalizado(c)).length },
  };
}

// Quantos críticos foram ABERTOS em [inicio, fim] (coluna "Críticos" da evolução semanal).
export function contarCriticos(chamados, { inicio, fim, uf = null, niveis = NIVEIS_CRITICOS }) {
  return comNivel(filtrarUf(chamados, uf)).filter((c) => ehCritico(c, niveis) && noPeriodo(diaCriacao(c), inicio, fim)).length;
}

// ---------------------------------------------------------------------------------------------
// Espelho por tipo (Preventiva, Corretiva, Rotina, Segurança, Outros)
// ---------------------------------------------------------------------------------------------

function diaFechamento(c) {
  return isFinalizado(c) ? String(c.DataFinalizacao).slice(0, 10) : null;
}

// Só os chamados de um tipo ("Outros/Não classificado" também recebe os sem tipo).
export function chamadosDoTipo(chamados, tipo) {
  if (tipo === "Outros/Não classificado") return chamados.filter((c) => !TIPOS_CHAMADO.slice(0, -1).includes(c.tipo));
  return chamados.filter((c) => c.tipo === tipo);
}

function linhaEspelho(lista, { inicio, fim }) {
  const abertosLista = lista.filter((c) => noPeriodo(diaCriacao(c), inicio, fim));
  const fechadosLista = lista.filter((c) => noPeriodo(diaFechamento(c), inicio, fim));
  const pendentes = lista.filter((c) => !isFinalizado(c) && diaCriacao(c));
  const ini7 = somarDias(inicio, -7);
  const fim7 = somarDias(fim, -7);
  const abertos = abertosLista.length;
  const fechados = fechadosLista.length;
  return {
    abertos,
    fechados,
    saldo: fechados - abertos,
    emAberto: pendentes.length,
    criticosAbertos: abertosLista.filter((c) => ehCritico(c)).length,
    criticosEmAberto: pendentes.filter((c) => ehCritico(c)).length,
    // Tempo médio de resolução dos chamados FECHADOS no período (mesma conta do Dashboard).
    tempoMedioHoras: buildSla(fechadosLista).tempoMedioResolucaoHoras,
    anterior: {
      abertos: lista.filter((c) => noPeriodo(diaCriacao(c), ini7, fim7)).length,
      fechados: lista.filter((c) => noPeriodo(diaFechamento(c), ini7, fim7)).length,
    },
  };
}

// Uma linha por tipo + total: abertos e fechados no período, saldo, em aberto agora, críticos
// (abertos no período e em aberto agora), tempo médio de resolução e o mesmo período −7 dias.
// `comMovimento` diz se o tipo teve algo no período ou tem pendências (para esconder vazios).
export function buildEspelhoTipos(chamados, { inicio, fim, uf = null }) {
  const lista = comNivel(filtrarUf(chamados, uf));
  const tipos = TIPOS_CHAMADO.map((tipo) => {
    const l = linhaEspelho(chamadosDoTipo(lista, tipo), { inicio, fim });
    return { tipo, ...l, comMovimento: l.abertos + l.fechados + l.emAberto + l.anterior.abertos + l.anterior.fechados > 0 };
  });
  return { uf: uf || null, inicio, fim, tipos, total: { tipo: "Total", ...linhaEspelho(lista, { inicio, fim }) } };
}

// ---------------------------------------------------------------------------------------------
// Resumo objetivo (bullets do PDF e da legenda do Telegram)
// ---------------------------------------------------------------------------------------------

const NOME_CURTO_TIPO = { "Outros/Não classificado": "Outros" };
export function nomeCurtoTipo(tipo) {
  return NOME_CURTO_TIPO[tipo] ?? tipo;
}

function pct(parte, total) {
  return total ? Math.round((parte / total) * 100) : null;
}

// Pendentes subindo é ruim; caindo é bom.
function tomVariacao(n) {
  if (n > 0) return "ruim";
  if (n < 0) return "bom";
  return "neutro";
}

function sinal(n) {
  if (n > 0) return `+${n}`;
  if (n < 0) return `-${Math.abs(n)}`;
  return "0";
}

// Até 6 frases curtas e objetivas, geradas dos dados: [{ chave, texto, tom: bom|ruim|neutro }].
// chaves: movimento, pendentes, tipoPrincipal, tipos, loja, criticos.
export function buildResumo(chamados, { tipo, hoje, uf = null }) {
  const lista = comNivel(filtrarUf(chamados, uf));
  const periodo = periodoDoRelatorio(tipo, hoje);
  const espelho = buildEspelhoTipos(lista, periodo);
  const t = espelho.total;
  const itens = [];

  let quando;
  let quandoAnterior;
  if (tipo === "semanal") {
    quando = "Na semana";
    quandoAnterior = "mesmo trecho da semana passada";
  } else if (tipo === "abertura") {
    quando = periodo.fimDeSemana ? "No fim de semana" : `Ontem (${formatarData(periodo.fim)})`;
    quandoAnterior = periodo.fimDeSemana ? "fim de semana anterior" : "mesmo dia da semana passada";
  } else {
    quando = "Hoje";
    quandoAnterior = "mesmo dia da semana passada";
  }
  const taxa = pct(t.fechados, t.abertos);
  itens.push({
    chave: "movimento",
    texto: `${quando}: ${t.fechados} fechados x ${t.abertos} abertos${taxa === null ? "" : ` (${taxa}%)`} — ${quandoAnterior}: ${t.anterior.fechados} fechados x ${t.anterior.abertos} abertos.`,
    tom: t.fechados >= t.abertos ? "bom" : "ruim",
  });

  // Pendentes agora × fim do dia de referência (ontem; véspera do período; domingo passado).
  const referencia = somarDias(periodo.inicio, -1);
  const pendentesAntes = lista.filter((c) => pendenteNoFimDe(c, referencia)).length;
  const variacao = t.emAberto - pendentesAntes;
  let rotuloRef = "fim de ontem";
  if (tipo === "semanal") rotuloRef = "início da semana";
  else if (tipo === "abertura") rotuloRef = `fim de ${formatarData(referencia)}`;
  itens.push({
    chave: "pendentes",
    texto: `Pendentes agora: ${t.emAberto} (${sinal(variacao)} vs ${rotuloRef}); ${t.criticosEmAberto} críticos (N1/N2) em aberto.`,
    tom: tomVariacao(variacao),
  });

  const principal = [...espelho.tipos].sort((a, b) => b.abertos - a.abertos || ordemTipo(a.tipo) - ordemTipo(b.tipo))[0];
  if (principal && principal.abertos > 0) {
    itens.push({
      chave: "tipoPrincipal",
      texto: `${nomeCurtoTipo(principal.tipo)} concentra ${principal.abertos} de ${t.abertos} abertos (${pct(principal.abertos, t.abertos)}%); ${principal.criticosEmAberto} críticos do tipo em aberto.`,
      tom: "neutro",
    });
  } else {
    itens.push({ chave: "tipoPrincipal", texto: "Nenhum chamado aberto no período.", tom: "bom" });
  }

  const tiposLinha = espelho.tipos
    .filter((x) => ["Preventiva", "Corretiva", "Rotina"].includes(x.tipo) || x.abertos + x.fechados > 0)
    .map((x) => `${nomeCurtoTipo(x.tipo)} ${x.abertos}/${x.fechados}`)
    .join(" · ");
  itens.push({ chave: "tipos", texto: `Abertos/fechados por tipo: ${tiposLinha}.`, tom: "neutro" });

  const ranking = buildRankingAbertura(lista, { inicio: periodo.inicio, fim: periodo.fim, limite: 1 });
  if (ranking.lider) {
    const l = ranking.lider;
    const empate = ranking.empatadas > 1 ? `, empatada com mais ${ranking.empatadas - 1}` : "";
    itens.push({
      chave: "loja",
      texto: `Loja que mais abriu: ${l.loja}${!uf && l.uf ? ` (${l.uf})` : ""}, ${l.abertos} ${l.abertos === 1 ? "chamado" : "chamados"} (${String(l.percentual).replace(".", ",")}%${empate}).`,
      tom: "neutro",
    });
  }

  const critAnt = lista.filter((c) => ehCritico(c) && noPeriodo(diaCriacao(c), somarDias(periodo.inicio, -7), somarDias(periodo.fim, -7))).length;
  itens.push({
    chave: "criticos",
    texto: t.criticosAbertos
      ? `Críticos (N1/N2) abertos: ${t.criticosAbertos} (${pct(t.criticosAbertos, t.abertos)}% do total) — ${quandoAnterior}: ${critAnt}.`
      : `Nenhum crítico (N1/N2) aberto — ${quandoAnterior}: ${critAnt}.`,
    tom: t.criticosAbertos > critAnt ? "ruim" : "bom",
  });
  return itens;
}

// Variação percentual inteira (null sem base) — usada nas notas "vs semana anterior".
export function variacaoPercentual(atual, anterior) {
  if (!anterior) return null;
  return Math.round(((atual - anterior) / anterior) * 100);
}

