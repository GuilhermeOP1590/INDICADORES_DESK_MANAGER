// backend/src/services/pdfControle.js
// Blocos de controle compartilhados pelos PDFs diários e semanal (dados de controleRelatorios.js):
//   - blocoLider:            caixa "Loja que mais abriu chamados" (loja que domina a abertura);
//   - blocoPainel:           cartões estilo Dashboard (Total no período, Em aberto, Finalizados,
//                            Tempo médio de resolução, Backlog) + contagem por tipo + cartões por
//                            nível de SLA, com as cores do Dashboard;
//   - tabelaCriticos:        chamados críticos (SLA 1 e 2) abertos, dia a dia (lista completa);
//   - tabelaCriticosEmAberto: críticos ainda em aberto há mais tempo;
//   - tabelaRanking:         ranking das lojas que mais abriram chamados.
import {
  NIVEIS_CRITICOS,
  NIVEIS_SLA,
  TIPOS_CHAMADO,
  formatarDuracao,
  formatarHoras,
  nomeCurtoTipo,
  variacaoPercentual,
} from "./controleRelatorios.js";
import { formatarData } from "./relatoriosDiarios.js";
import {
  COR,
  COR_NIVEL,
  COR_NIVEL_TEXTO,
  COR_TIPO,
  LARGURA,
  alturaTabelaComTitulo,
  caixaAviso,
  caixaDestaque,
  cartoesKpi,
  comSinal,
  diaRotulo,
  garantirEspaco,
  numero,
  pequenosMultiplos,
  quadroResumo,
  subtitulo,
  tabela,
} from "./pdfComum.js";


export function rotuloCriticos() {
  return `SLA nível ${NIVEIS_CRITICOS.join(" e ")}`;
}

function percentualTexto(p) {
  return p === null || p === undefined ? "-" : `${String(p).replace(".", ",")}%`;
}

// Nível curto na tabela ("N1"); a legenda dos níveis vai na nota da tabela.
function nivelTexto(item) {
  return item.nivel ? `N${item.nivel}` : "-";
}

function legendaNiveis() {
  return NIVEIS_SLA.filter((n) => NIVEIS_CRITICOS.includes(n.nivel))
    .map((n) => `N${n.nivel} = ${n.label}`)
    .join(", ");
}

// ---------------------------------------------------------------------------------------------
// Loja líder de abertura
// ---------------------------------------------------------------------------------------------

// `quando` = "ontem (20/12)", "hoje", "na semana"...
export function blocoLider(ctx, ranking, { quando }) {
  const rotulo = `LOJA QUE MAIS ABRIU CHAMADOS ${quando.toUpperCase()}`;
  if (!ranking.lider) {
    caixaDestaque(ctx, { rotulo, principal: "Nenhum chamado aberto no período" });
    return;
  }
  const l = ranking.lider;
  const empate = ranking.empatadas > 1 ? ` · empatada com mais ${ranking.empatadas - 1} loja(s)` : "";
  caixaDestaque(ctx, {
    rotulo,
    principal: `${l.loja}${l.uf && !ranking.uf ? ` (${l.uf})` : ""}`,
    complemento: `${numero(l.abertos)} chamado(s) · ${percentualTexto(l.percentual)} do total`,
    detalhe: `${numero(ranking.total)} chamados abertos em ${numero(ranking.totalLojas)} loja(s)${empate} · da líder: ${numero(l.criticos)} crítico(s) (${rotuloCriticos()}), ${numero(l.emAberto)} ainda em aberto`,
  });
}

// ---------------------------------------------------------------------------------------------
// Painel estilo Dashboard
// ---------------------------------------------------------------------------------------------

// `rotuloPeriodo` = "ontem (20/12)", "hoje (23/12)", "21/12 a 25/12"...; `comparacao` = texto do
// período anterior para a nota do total ("mesmo dia da semana anterior", "semana anterior").
// `comparacao` = nome do período anterior ("mesmo dia da semana anterior"...); `comparacaoCurta`
// cabe no cartão ("sem. ant.").
export function blocoPainel(ctx, painel, { rotuloPeriodo, comparacao, comparacaoCurta = "sem. ant." }) {
  // Título + 3 faixas + aviso: mantém o bloco inteiro na mesma página.
  garantirEspaco(ctx, 34 + 86 + 66 + 42);
  subtitulo(ctx, `Indicadores do período — ${rotuloPeriodo}`, 0, {
    nota: "Mesmos critérios do Dashboard: chamados criados no período e a situação atual deles; backlog = criados antes, ainda em aberto.",
  });

  const dif = variacaoPercentual(painel.total, painel.anterior.total);
  const notaTotal = `${comparacaoCurta}: ${numero(painel.anterior.total)}${dif === null ? "" : ` (${comSinal(dif)}%)`}`;
  let corNotaTotal = COR.suave;
  if (dif > 0) corNotaTotal = COR.alerta;
  else if (dif < 0) corNotaTotal = COR.fechados;
  const pctAberto = painel.total ? Math.round((painel.emAberto / painel.total) * 100) : null;
  cartoesKpi(ctx, [
    { rotulo: "TOTAL NO PERÍODO", valor: numero(painel.total), cor: COR.abertos, nota: notaTotal, corNota: corNotaTotal },
    { rotulo: "EM ABERTO", valor: numero(painel.emAberto), cor: COR.alerta, nota: pctAberto === null ? "-" : `${pctAberto}% do total` },
    { rotulo: "FINALIZADOS", valor: numero(painel.finalizados), cor: COR.fechados, nota: "já resolvidos" },
    { rotulo: "TEMPO MÉDIO RESOL.", valor: formatarHoras(painel.tempoMedioHoras), cor: COR.marinho, nota: "dos finalizados" },
    {
      rotulo: "BACKLOG",
      valor: numero(painel.backlog),
      cor: painel.backlog > 0 ? "#D97706" : COR.marinho,
      nota: "anteriores, em aberto",
    },
  ]);

  cartoesKpi(
    ctx,
    painel.porNivel.map((n) => ({
      rotulo: `NÍVEL ${n.nivel} · ${n.label.toUpperCase()}`,
      valor: numero(n.emAberto),
      cor: COR_NIVEL[n.nivel],
      corValor: COR_NIVEL_TEXTO[n.nivel],
      nota: `em aberto de ${numero(n.total)}`,
    })),
    { compacto: true }
  );

  const c = painel.criticos;
  const texto = c.total
    ? `Críticos (${rotuloCriticos()}) no período: ${numero(c.total)} (${percentualTexto(c.percentual)} do total), ${numero(c.emAberto)} ainda em aberto · ${comparacao}: ${numero(painel.anterior.criticos)}`
    : `Nenhum chamado crítico (${rotuloCriticos()}) aberto no período · ${comparacao}: ${numero(painel.anterior.criticos)}`;
  caixaAviso(ctx, texto, { positivo: c.emAberto === 0 });
}

// ---------------------------------------------------------------------------------------------
// Críticos
// ---------------------------------------------------------------------------------------------

// Lista de chamados em fonte 7 com o assunto inteiro (quebra em até 2 linhas).
const FONTE_LISTA = 7;

function colunasCritico({ comUf, idadeTitulo = "Idade/fechou" }) {
  const w = (f) => LARGURA * f;
  return [
    { titulo: "Código", largura: w(0.105), valor: (i) => i.codigo ?? "-", negrito: () => true },
    { titulo: comUf ? "Loja (UF)" : "Loja", largura: w(0.15), valor: (i) => (comUf && i.uf ? `${i.loja} (${i.uf})` : i.loja), quebra: true },
    { titulo: "Assunto", largura: w(0.42), valor: (i) => i.assunto, quebra: true },
    {
      titulo: "Tipo",
      largura: w(0.09),
      valor: (i) => nomeCurtoTipo(i.tipo),
      cor: (i) => COR_TIPO[i.tipo] ?? COR.texto,
      negrito: () => true,
    },
    { titulo: "Nível", largura: w(0.05), valor: nivelTexto, cor: (i) => COR_NIVEL_TEXTO[i.nivel] ?? COR.texto, negrito: () => true },
    {
      titulo: "Status",
      largura: w(0.085),
      valor: (i) => (i.finalizado ? "Finalizado" : "Em aberto"),
      cor: (i) => (i.finalizado ? COR.fechados : COR.alerta),
      negrito: (i) => !i.finalizado,
    },
    {
      titulo: idadeTitulo,
      largura: w(0.1),
      alinhamento: "right",
      valor: (i) => formatarDuracao(i.horas),
      cor: (i) => (!i.finalizado && i.horas >= 48 ? COR.alerta : COR.texto),
    },
  ];
}

function resumoTiposDoDia(porTipo) {
  return TIPOS_CHAMADO.filter((t) => porTipo?.[t])
    .map((t) => `${nomeCurtoTipo(t)} ${porTipo[t]}`)
    .join(" · ");
}

// Tabela completa dos críticos abertos na janela, agrupada por dia (faixa por dia com a quebra
// por tipo); dentro do dia, ordenada por tipo (P, C, R, S, O), nível e hora.
export function tabelaCriticos(ctx, criticos, { titulo = null, comUf = false } = {}) {
  const janela = criticos.inicio === criticos.fim ? diaRotulo(criticos.inicio) : `${diaRotulo(criticos.inicio)} a ${diaRotulo(criticos.fim)}`;
  const nota = `Abertos em ${janela} (${legendaNiveis()}), agrupados por dia e tipo. Em aberto: idade até agora; finalizado: quanto levou para fechar.`;
  subtitulo(ctx, titulo ?? `Chamados críticos abertos, dia a dia (${numero(criticos.total)}: ${numero(criticos.emAberto)} em aberto)`, 60, { nota });
  if (!criticos.total) {
    caixaAviso(ctx, `Nenhum chamado crítico (${rotuloCriticos()}) aberto no período.`);
    return;
  }
  const linhas = [];
  for (const d of criticos.dias) {
    const resumo = d.total
      ? `${numero(d.total)} crítico(s), ${numero(d.emAberto)} em aberto  |  ${resumoTiposDoDia(d.porTipo)}`
      : "nenhum chamado crítico";
    linhas.push({ faixa: { texto: `${diaRotulo(d.data)}  —  ${resumo}`, cor: d.emAberto ? "#991B1B" : COR.marinho, fundo: d.emAberto ? "#FDE8E8" : "#E2E8F0" } });
    linhas.push(...d.chamados);
  }
  tabela(ctx, { colunas: colunasCritico({ comUf }), linhas, faixa: (l) => l.faixa ?? null, tamanho: FONTE_LISTA });
}

// Críticos ainda em aberto há mais tempo (de qualquer data).
// `limite` corta a lista (o gerente vê menos linhas por UF para o PDF não crescer demais).
export function tabelaCriticosEmAberto(ctx, emAbertoCompleto, { comUf = false, limite = null } = {}) {
  const emAberto = limite === null ? emAbertoCompleto : { ...emAbertoCompleto, itens: emAbertoCompleto.itens.slice(0, limite) };
  const n = emAberto.itens.length;
  garantirEspaco(ctx, alturaTabelaComTitulo(Math.min(n || 1, 4), { nota: true }));
  subtitulo(ctx, `Críticos ainda em aberto há mais tempo (${numero(emAberto.total)} em aberto no total)`, 40, {
    nota: `Chamados ${rotuloCriticos()} não finalizados, de qualquer data, do mais antigo para o mais novo${emAberto.total > n ? ` (os ${n} mais antigos)` : ""}. ${legendaNiveis()}.`,
  });
  if (!n) {
    caixaAviso(ctx, `Nenhum chamado crítico (${rotuloCriticos()}) em aberto. Bom trabalho!`);
    return;
  }
  // A coluna Status sai (todos estão em aberto); entra "Desde".
  const colunas = colunasCritico({ comUf, idadeTitulo: "Idade" }).filter((c) => c.titulo !== "Status");
  colunas.splice(5, 0, { titulo: "Desde", largura: LARGURA * 0.085, alinhamento: "right", valor: (i) => formatarData(i.data) });
  tabela(ctx, { colunas, linhas: emAberto.itens, tamanho: FONTE_LISTA });
}

// ---------------------------------------------------------------------------------------------
// Resumo, espelho por tipo e pequenos múltiplos
// ---------------------------------------------------------------------------------------------

// No PDF, "loja" e "criticos" já aparecem logo abaixo (bloco da líder e alerta de críticos): o
// quadro fica só com o que não se repete. A legenda do Telegram usa todos os itens.
const ITENS_REPETIDOS_NO_PDF = new Set(["loja", "criticos"]);

export function blocoResumo(ctx, titulo, resumo) {
  const itens = resumo.filter((i) => !ITENS_REPETIDOS_NO_PDF.has(i.chave));
  quadroResumo(ctx, titulo, itens.map((i) => ({ texto: i.texto, tom: i.tom })));
}

// Preventiva, Corretiva e Rotina sempre; Segurança e Outros só com movimento ou pendências.
export function tiposVisiveis(espelho) {
  return espelho.tipos.filter((t) => ["Preventiva", "Corretiva", "Rotina"].includes(t.tipo) || t.comMovimento);
}

// Tabela "espelho": os tipos lado a lado com os mesmos indicadores, e a linha de total.
export function tabelaEspelho(ctx, espelho, { quando, comparacao }) {
  const linhas = [...tiposVisiveis(espelho), { ...espelho.total, total: true }];
  garantirEspaco(ctx, alturaTabelaComTitulo(linhas.length, { nota: true }));
  subtitulo(ctx, `Espelho por tipo — ${quando}`, 40, {
    nota: `Fechados inclui criados antes · Em aberto = pendentes agora · Crít. = N1/N2 · T. médio dos fechados · Ant. = ${comparacao}.`,
  });
  const w = (f) => LARGURA * f;
  tabela(ctx, {
    colunas: [
      { titulo: "Tipo", largura: w(0.13), valor: (l) => (l.total ? "Total" : nomeCurtoTipo(l.tipo)), cor: (l) => COR_TIPO[l.tipo] ?? COR.marinho, negrito: () => true },
      { titulo: "Abertos", largura: w(0.09), alinhamento: "right", valor: (l) => numero(l.abertos) },
      { titulo: "Ant.", largura: w(0.07), alinhamento: "right", valor: (l) => numero(l.anterior.abertos), cor: () => COR.suave },
      { titulo: "Fechados", largura: w(0.1), alinhamento: "right", valor: (l) => numero(l.fechados), cor: () => COR.fechados },
      { titulo: "Ant.", largura: w(0.07), alinhamento: "right", valor: (l) => numero(l.anterior.fechados), cor: () => COR.suave },
      { titulo: "Saldo", largura: w(0.08), alinhamento: "right", valor: (l) => comSinal(l.saldo), cor: (l) => (l.saldo < 0 ? COR.alerta : l.saldo > 0 ? COR.fechados : COR.texto) },
      { titulo: "Em aberto", largura: w(0.1), alinhamento: "right", valor: (l) => numero(l.emAberto), negrito: () => true },
      { titulo: "Crít. novos", largura: w(0.11), alinhamento: "right", valor: (l) => numero(l.criticosAbertos), cor: (l) => (l.criticosAbertos ? COR_NIVEL_TEXTO[1] : COR.suave) },
      { titulo: "Crít. pend.", largura: w(0.12), alinhamento: "right", valor: (l) => numero(l.criticosEmAberto), cor: (l) => (l.criticosEmAberto ? COR_NIVEL_TEXTO[1] : COR.suave), negrito: (l) => l.criticosEmAberto > 0 },
      { titulo: "T. médio", largura: w(0.13), alinhamento: "right", valor: (l) => formatarHoras(l.tempoMedioHoras) },
    ],
    linhas,
    destaque: (l) => l.total,
  });
}

// Pequenos múltiplos por tipo: `porTipo` = [{ tipo, grupos, resumo }].
export function multiplosPorTipo(ctx, { titulo, nota = null, series, porTipo, altura = 122 }) {
  pequenosMultiplos(ctx, {
    titulo,
    nota,
    series,
    altura,
    // Todos os tipos numa linha só (até 5): o bloco não se parte entre páginas.
    colunas: Math.min(Math.max(porTipo.length, 3), 5),
    paineis: porTipo.map((p) => ({ titulo: nomeCurtoTipo(p.tipo), resumo: p.resumo, cor: COR_TIPO[p.tipo], grupos: p.grupos })),
  });
}

// ---------------------------------------------------------------------------------------------
// Ranking de abertura
// ---------------------------------------------------------------------------------------------

export function tabelaRanking(ctx, rankingCompleto, { quando, comUf = false, limite = null }) {
  const ranking = limite === null ? rankingCompleto : { ...rankingCompleto, lojas: rankingCompleto.lojas.slice(0, limite) };
  const n = ranking.lojas.length;
  garantirEspaco(ctx, alturaTabelaComTitulo(n || 1, { nota: true }));
  subtitulo(ctx, `Ranking das lojas que mais abriram chamados ${quando}`, 40, {
    nota: n
      ? `Top ${numero(n)} de ${numero(ranking.totalLojas)} loja(s) · ${numero(ranking.total)} chamados abertos no total. Barra = comparação com a líder.`
      : null,
  });
  if (!n) {
    caixaAviso(ctx, "Nenhum chamado aberto no período.");
    return;
  }
  const maior = ranking.lojas[0].abertos || 1;
  const porTipo = (t) => (l) => numero(l.porTipo?.[t] ?? 0);
  const corTipo = (t) => (l) => (l.porTipo?.[t] ? COR_TIPO[t] : "#CBD5E1");
  tabela(ctx, {
    colunas: [
      { titulo: "#", largura: LARGURA * 0.05, alinhamento: "right", valor: (_, i) => `${i + 1}`, cor: () => COR.suave },
      { titulo: comUf ? "Loja (UF)" : "Loja", largura: LARGURA * 0.39, valor: (l) => (comUf && l.uf ? `${l.loja} (${l.uf})` : l.loja), negrito: (l) => l === ranking.lider, quebra: true },
      {
        titulo: "Abertos",
        largura: LARGURA * 0.11,
        alinhamento: "right",
        valor: (l) => numero(l.abertos),
        negrito: () => true,
        barra: (l) => l.abertos / maior,
      },
      { titulo: "% total", largura: LARGURA * 0.08, alinhamento: "right", valor: (l) => percentualTexto(l.percentual) },
      { titulo: "Prev.", largura: LARGURA * 0.06, alinhamento: "right", valor: porTipo("Preventiva"), cor: corTipo("Preventiva") },
      { titulo: "Corr.", largura: LARGURA * 0.06, alinhamento: "right", valor: porTipo("Corretiva"), cor: corTipo("Corretiva") },
      { titulo: "Rot.", largura: LARGURA * 0.06, alinhamento: "right", valor: porTipo("Rotina"), cor: corTipo("Rotina") },
      {
        titulo: "Crít.",
        largura: LARGURA * 0.08,
        alinhamento: "right",
        valor: (l) => numero(l.criticos),
        cor: (l) => (l.criticos > 0 ? COR_NIVEL_TEXTO[1] : COR.suave),
        negrito: (l) => l.criticos > 0,
      },
      { titulo: "Em aberto", largura: LARGURA * 0.11, alinhamento: "right", valor: (l) => numero(l.emAberto) },
    ],
    linhas: ranking.lojas,
    tamanho: 8,
    fundo: (l) => (l === ranking.lider ? COR.destaqueFundo : null),
  });
}
