// backend/src/services/pdfDiario.js
// PDF dos relatórios diários (abertura 08h e fechamento 18h) enviado pelo Telegram como
// documento. Ordem de leitura gerencial: resumo → críticos → rankings → evolução → detalhes.
//   - Gerente    → consolidado MG + BA (resumo objetivo em bullets, loja líder de abertura, painel
//                  estilo Dashboard, espelho por tipo, movimento por UF, ranking com UF, evolução
//                  da semana com pequenos múltiplos por tipo); depois MG e BA, cada uma em página
//                  nova.
//   - Supervisor → só a seção da UF dele.
// Seção da UF:
//   1. resumo: quadro "Resumo do dia" (bullets de buildResumo), loja que mais abriu, painel estilo
//      Dashboard (cartões e níveis de SLA) e o espelho por tipo (Preventiva, Corretiva, Rotina —
//      Segurança/Outros quando houver movimento — lado a lado);
//   2. críticos (SLA 1 e 2) abertos dia a dia, agrupados por tipo (abertura: o período;
//      fechamento: a semana até hoje), e os críticos em aberto há mais tempo;
//   3. ranking das lojas que mais abriram (com a quebra Prev./Corr./Rot.);
//   4. "Evolução da semana dia a dia" (tabela do total × semana anterior) + um mini gráfico por
//      tipo (abertos, fechados e fechados da semana anterior);
//   5. detalhes: fechamento → movimento loja a loja do dia (gerente: só as lojas em alerta);
//      abertura → lojas com mais pendências (só no PDF do supervisor).
// Período do movimento: abertura = ontem (ou sáb + dom na segunda); fechamento = hoje.
// Desenho compartilhado com o PDF semanal em pdfComum.js e pdfControle.js.
import {
  UFS_RELATORIO,
  buildAbertura,
  buildConsolidado,
  buildEvolucaoDiaria,
  buildFechamento,
  NOMES_DIAS,
  chamadosDasUfsRelatorio,
  diaDaSemana,
  formatarData,
  periodoAbertura,
} from "./relatoriosDiarios.js";
import {
  COR,
  LARGURA,
  NOMES_UF,
  alturaTabelaComTitulo,
  alvoArquivo,
  caixaAviso,
  cabecalhoPrincipal,
  comSinal,
  corDaTaxa,
  corDoSaldo,
  dataCompleta,
  diaRotulo,
  garantirEspaco,
  gerarDocumento,
  nomeSecaoUf,
  novaPagina,
  numero,
  percentual,
  rotuloAlvo,
  subtitulo,
  tabela,
  tituloSecao,
} from "./pdfComum.js";
import { buildControle, chamadosDoTipo } from "./controleRelatorios.js";
import {
  blocoLider,
  blocoPainel,
  blocoResumo,
  multiplosPorTipo,
  tabelaCriticos,
  tabelaCriticosEmAberto,
  tabelaEspelho,
  tabelaRanking,
  tiposVisiveis,
} from "./pdfControle.js";

export const TIPOS_PDF_DIARIO = ["abertura", "fechamento"];
const TOP_PENDENCIAS_PDF = 10;
// Seções de UF do gerente: ranking e críticos em aberto mais curtos (o consolidado já tem o
// ranking completo com UF).
const TOP_ENXUTO = 5;

function validarTipo(tipo) {
  if (!TIPOS_PDF_DIARIO.includes(tipo)) throw new Error(`Tipo de PDF diário inválido: ${tipo}`);
}

// relatorio-<abertura|fechamento>-<UF|MG-BA>-<hoje>.pdf
export function nomeArquivoPdfDiario({ tipo, hoje, destinatario }) {
  validarTipo(tipo);
  return `relatorio-${tipo}-${alvoArquivo(destinatario)}-${hoje}.pdf`;
}

// "ontem (20/12)" / "no fim de semana (sáb-dom)".
function rotuloPeriodo(periodo) {
  return periodo.fimDeSemana ? "no fim de semana (sáb-dom)" : `ontem (${formatarData(periodo.fim)})`;
}

// ---------------------------------------------------------------------------------------------
// Consolidado do gerente
// ---------------------------------------------------------------------------------------------

function tabelaConsolidada(ctx, consolidado) {
  const ehAbertura = consolidado.tipo === "abertura";
  const quando = ehAbertura ? rotuloPeriodo(consolidado.periodo) : "hoje";
  garantirEspaco(ctx, alturaTabelaComTitulo(consolidado.porUf.length + 1, { nota: true }));
  subtitulo(ctx, "Movimento por UF", 40, {
    nota: `Movimento ${quando}. Saldo = fechados - abertos; loja em alerta = fechou menos do que abriu.`,
  });
  const linhas = [...consolidado.porUf, { uf: "Total", ...consolidado.total, total: true }];
  const w = [0.24, 0.14, 0.14, 0.12, 0.18, 0.18].map((f) => LARGURA * f);
  tabela(ctx, {
    colunas: [
      { titulo: "UF", largura: w[0], valor: (l) => (l.total ? "Total" : `${l.uf} — ${NOMES_UF[l.uf] ?? l.uf}`), negrito: () => true },
      { titulo: "Abertos", largura: w[1], alinhamento: "right", valor: (l) => numero(l.abertos) },
      { titulo: "Fechados", largura: w[2], alinhamento: "right", valor: (l) => numero(l.fechados) },
      { titulo: "Saldo", largura: w[3], alinhamento: "right", valor: (l) => comSinal(l.saldo), cor: (l) => corDoSaldo(l.saldo) },
      { titulo: "Pendentes agora", largura: w[4], alinhamento: "right", valor: (l) => numero(l.pendentes) },
      {
        titulo: "Lojas em alerta",
        largura: w[5],
        alinhamento: "right",
        valor: (l) => numero(l.lojasAlerta),
        cor: (l) => (l.lojasAlerta > 0 ? COR.alerta : COR.texto),
      },
    ],
    linhas,
    destaque: (l) => l.total,
  });
}

// ---------------------------------------------------------------------------------------------
// Evolução da semana dia a dia (semana atual × mesmos dias da semana anterior)
// ---------------------------------------------------------------------------------------------

// `porTipo` = [{ tipo, ev }] → um mini gráfico por tipo (abertos, fechados, fechados da semana
// anterior) no lugar do gráfico único.
function evolucaoDiaria(ctx, ev, { titulo = "Evolução da semana dia a dia", porTipo = [] } = {}) {
  const nota = `${diaRotulo(ev.inicio)} a ${diaRotulo(ev.fim)} comparado com os mesmos dias da semana anterior (${formatarData(ev.inicioAnterior)} a ${formatarData(ev.fimAnterior)}). Taxa = fechados / abertos.`;
  const linhas = [...ev.dias, { total: true, ...ev.total, anterior: ev.totalAnterior, diferencaFechados: ev.diferencaFechados }];
  // Tabela curta (até 8 linhas): não vale partir em duas páginas.
  garantirEspaco(ctx, alturaTabelaComTitulo(linhas.length, { nota: true }));
  subtitulo(ctx, titulo, 40, { nota });
  const w = [0.13, 0.09, 0.1, 0.08, 0.16, 0.11, 0.18, 0.15].map((f) => LARGURA * f);
  tabela(ctx, {
    colunas: [
      { titulo: "Dia", largura: w[0], valor: (d) => (d.total ? "Acumulado" : diaRotulo(d.data)), negrito: () => true },
      { titulo: "Abertos", largura: w[1], alinhamento: "right", valor: (d) => numero(d.abertos) },
      { titulo: "Fechados", largura: w[2], alinhamento: "right", valor: (d) => numero(d.fechados), cor: () => COR.fechados },
      { titulo: "Saldo", largura: w[3], alinhamento: "right", valor: (d) => comSinal(d.saldo), cor: (d) => corDoSaldo(d.saldo) },
      { titulo: "Pend. fim dia", largura: w[4], alinhamento: "right", valor: (d) => numero(d.pendentes) },
      { titulo: "Taxa fech.", largura: w[5], alinhamento: "right", valor: (d) => percentual(d.taxa), cor: (d) => corDaTaxa(d.taxa) },
      { titulo: "Fech. sem. anterior", largura: w[6], alinhamento: "right", valor: (d) => numero(d.anterior.fechados), cor: () => COR.suave },
      {
        titulo: "Dif. fechados",
        largura: w[7],
        alinhamento: "right",
        valor: (d) => comSinal(d.diferencaFechados),
        cor: (d) => corDoSaldo(d.diferencaFechados),
        negrito: () => true,
      },
    ],
    linhas,
    destaque: (d) => d.total,
  });

  const dif = ev.diferencaFechados;
  const resumo = `Acumulado: ${numero(ev.total.fechados)} fechados (taxa ${percentual(ev.total.taxa)}) x ${numero(ev.totalAnterior.fechados)} no mesmo trecho da semana anterior (taxa ${percentual(ev.totalAnterior.taxa)}): ${comSinal(dif)}`;
  caixaAviso(ctx, resumo, { positivo: dif >= 0 });
  if (!porTipo.length) return;

  multiplosPorTipo(ctx, {
    titulo: "Dia a dia por tipo: semana atual x anterior",
    nota: ev.dias.length > 4 ? "Com a semana cheia, o número em cima das barras é o de fechados." : null,
    series: [
      { rotulo: "Abertos", cor: COR.abertos },
      { rotulo: "Fechados", cor: COR.fechados, rotuloSempre: true },
      { rotulo: "Fech. sem. ant.", cor: COR.anterior },
    ],
    porTipo: porTipo.map(({ tipo, ev: e }) => ({
      tipo,
      resumo: `Semana: ${numero(e.total.abertos)} abertos · ${numero(e.total.fechados)} fechados (ant.: ${numero(e.totalAnterior.fechados)})`,
      grupos: e.dias.map((d) => ({ rotulo: NOMES_DIAS[diaDaSemana(d.data)], valores: [d.abertos, d.fechados, d.anterior.fechados] })),
    })),
  });
}

// ---------------------------------------------------------------------------------------------
// Seções por UF
// ---------------------------------------------------------------------------------------------

// Fechamento: todas as lojas com movimento hoje; alerta (fechou < abriu) primeiro e em vermelho.
// `soAlerta` (seções de UF do gerente): só as lojas que fecharam menos do que abriram; a lista
// completa vai no PDF do supervisor da UF.
function tabelaLojasDoDia(ctx, r, { soAlerta = false } = {}) {
  const emAlerta = (l) => l.fechados < l.abertos;
  const lojas = soAlerta ? r.lojasAlerta : r.lojas;
  subtitulo(
    ctx,
    soAlerta
      ? `Lojas que fecharam menos do que abriram hoje (${numero(r.lojasAlerta.length)} de ${numero(r.lojas.length)} com movimento)`
      : `Movimento por loja hoje (${numero(r.lojas.length)} lojas, ${numero(r.lojasAlerta.length)} em alerta)`,
    40,
    { nota: soAlerta ? "Pior saldo primeiro. A lista completa de lojas vai no PDF do supervisor da UF." : "Ordenado pelo saldo (pior primeiro). Em vermelho: lojas que fecharam menos do que abriram." },
  );
  if (!r.lojas.length) {
    caixaAviso(ctx, "Nenhuma loja teve chamados abertos ou fechados hoje.");
    return;
  }
  if (!r.lojasAlerta.length) {
    caixaAviso(ctx, "Nenhuma loja fechou menos do que abriu hoje. Bom trabalho!");
    if (soAlerta) return;
  }
  tabela(ctx, {
    colunas: [
      { titulo: "#", largura: LARGURA * 0.07, alinhamento: "right", valor: (_, i) => `${i + 1}`, cor: () => COR.suave },
      { titulo: "Loja", largura: LARGURA * 0.45, valor: (l) => l.loja, negrito: emAlerta },
      { titulo: "Abertos", largura: LARGURA * 0.12, alinhamento: "right", valor: (l) => numero(l.abertos) },
      { titulo: "Fechados", largura: LARGURA * 0.12, alinhamento: "right", valor: (l) => numero(l.fechados) },
      { titulo: "Saldo", largura: LARGURA * 0.1, alinhamento: "right", valor: (l) => comSinal(l.saldo), cor: (l) => corDoSaldo(l.saldo), negrito: () => true },
      {
        titulo: "Situação",
        largura: LARGURA * 0.14,
        alinhamento: "right",
        valor: (l) => (emAlerta(l) ? "Alerta" : "OK"),
        cor: (l) => (emAlerta(l) ? COR.alerta : COR.fechados),
        negrito: emAlerta,
      },
    ],
    linhas: lojas,
    fundo: (l) => (emAlerta(l) ? COR.alertaFundo : null),
  });
}

// Abertura: lojas com mais pendências agora.
function tabelaPendencias(ctx, r) {
  const lojas = r.topLojas;
  garantirEspaco(ctx, alturaTabelaComTitulo(lojas.length || 1));
  subtitulo(ctx, "Lojas com mais pendências", 40);
  if (!lojas.length) {
    caixaAviso(ctx, "Nenhuma loja com pendências.");
    return;
  }
  tabela(ctx, {
    colunas: [
      { titulo: "#", largura: LARGURA * 0.07, alinhamento: "right", valor: (_, i) => `${i + 1}`, cor: () => COR.suave },
      { titulo: "Loja", largura: LARGURA * 0.73, valor: (l) => l.loja },
      { titulo: "Pendentes", largura: LARGURA * 0.2, alinhamento: "right", valor: (l) => numero(l.pendentes), negrito: () => true, cor: () => COR.alerta },
    ],
    linhas: lojas,
  });
}

// Texto curto do período do movimento: "ontem (20/12)", "no fim de semana (sáb-dom)", "hoje".
function quandoDoTipo(tipo, hoje) {
  return tipo === "abertura" ? rotuloPeriodo(periodoAbertura(hoje)) : "hoje";
}

function rotuloPainel(tipo, hoje) {
  if (tipo === "fechamento") return `hoje (${formatarData(hoje)})`;
  const p = periodoAbertura(hoje);
  return p.fimDeSemana ? `fim de semana (${formatarData(p.inicio)} e ${formatarData(p.fim)})` : `ontem (${formatarData(p.fim)})`;
}

function comparacaoDoTipo(tipo, hoje) {
  const fimDeSemana = tipo === "abertura" && periodoAbertura(hoje).fimDeSemana;
  return {
    comparacao: fimDeSemana ? "fim de semana anterior" : "mesmo dia da semana anterior",
    comparacaoCurta: fimDeSemana ? "fds ant." : "sem. ant.",
  };
}

// Evolução dia a dia de cada tipo visível no espelho (P, C, R sempre; S/O com movimento).
function evolucaoPorTipo(lista, { hoje, tipo, uf, espelho }) {
  return tiposVisiveis(espelho).map((t) => ({ tipo: t.tipo, ev: buildEvolucaoDiaria(chamadosDoTipo(lista, t.tipo), { hoje, tipo, uf }) }));
}

// Resumo (bullets + loja líder + painel + espelho por tipo) de uma seção.
function blocosDeResumo(ctx, controle, { tipo, hoje }) {
  const quando = quandoDoTipo(tipo, hoje);
  const comparacao = comparacaoDoTipo(tipo, hoje);
  blocoResumo(ctx, tipo === "abertura" ? "Resumo da abertura" : "Resumo do dia", controle.resumo);
  blocoLider(ctx, controle.ranking, { quando });
  blocoPainel(ctx, controle.painel, { rotuloPeriodo: rotuloPainel(tipo, hoje), ...comparacao });
  tabelaEspelho(ctx, controle.espelho, { quando: rotuloPainel(tipo, hoje), comparacao: comparacao.comparacao });
}

// `enxuto` (seções de UF do gerente): listas de apoio mais curtas para o PDF não crescer demais.
function secaoUf(ctx, { tipo, hoje, lista, uf, agora, enxuto = false }) {
  const ev = buildEvolucaoDiaria(lista, { hoje, tipo, uf });
  const controle = buildControle(lista, { tipo, hoje, uf, agora });
  const limite = enxuto ? TOP_ENXUTO : null;
  const ehFechamento = tipo === "fechamento";
  const r = ehFechamento ? buildFechamento(lista, { hoje, uf }) : buildAbertura(lista, { hoje, uf, limiteLojas: TOP_PENDENCIAS_PDF });
  tituloSecao(ctx, nomeSecaoUf(uf), {
    subtitulo: ehFechamento ? `Fechamento de ${dataCompleta(hoje)}` : `Abertura de ${dataCompleta(hoje)} · movimento ${rotuloPeriodo(r.periodo)}`,
  });
  // 1. Resumo
  blocosDeResumo(ctx, controle, { tipo, hoje });
  // 2. Críticos
  tabelaCriticos(ctx, controle.criticos, { comUf: !uf });
  tabelaCriticosEmAberto(ctx, controle.criticosEmAberto, { comUf: !uf, limite });
  // 3. Ranking
  tabelaRanking(ctx, controle.ranking, { quando: quandoDoTipo(tipo, hoje), comUf: !uf, limite });
  // 4. Evolução
  evolucaoDiaria(ctx, ev, { porTipo: evolucaoPorTipo(lista, { hoje, tipo, uf, espelho: controle.espelho }) });
  // 5. Detalhes
  if (ehFechamento) tabelaLojasDoDia(ctx, r, { soAlerta: enxuto });
  // Abertura do gerente: sem "Lojas com mais pendências" por UF (o ranking já traz "Em aberto" por
  // loja); a lista vai no PDF do supervisor.
  else if (!enxuto) tabelaPendencias(ctx, r);
}

// Consolidado do gerente (MG + BA): resumo, espelho, movimento por UF, ranking com UF e evolução.
// Os críticos (dia a dia e em aberto há mais tempo) ficam nas seções das UFs, sem repetir aqui.
function secaoConsolidada(ctx, { tipo, hoje, lista, agora }) {
  const doRelatorio = chamadosDasUfsRelatorio(lista);
  const controle = buildControle(doRelatorio, { tipo, hoje, agora });
  tituloSecao(ctx, `Consolidado ${UFS_RELATORIO.join(" + ")}`, {
    subtitulo: "Resumo das duas UFs; o detalhe de cada uma (incluindo os chamados críticos dia a dia) vem nas páginas seguintes.",
  });
  blocosDeResumo(ctx, controle, { tipo, hoje });
  tabelaConsolidada(ctx, buildConsolidado(lista, { hoje, tipo }));
  tabelaRanking(ctx, controle.ranking, { quando: quandoDoTipo(tipo, hoje), comUf: true });
  evolucaoDiaria(ctx, buildEvolucaoDiaria(doRelatorio, { hoje, tipo }), {
    titulo: `Evolução da semana dia a dia — ${UFS_RELATORIO.join(" + ")}`,
    porTipo: evolucaoPorTipo(doRelatorio, { hoje, tipo, uf: null, espelho: controle.espelho }),
  });
}

// ---------------------------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------------------------

// `chamadosSetor` já preparado (prepararChamados: Manutenção + Engenharia, sem cancelados).
// Devolve Promise<Buffer> com o PDF completo.
export function gerarPdfDiario({ tipo, hoje, chamadosSetor, destinatario, geradoEm = new Date() }) {
  try {
    validarTipo(tipo);
  } catch (err) {
    return Promise.reject(err);
  }
  const lista = chamadosSetor ?? [];
  const alvo = rotuloAlvo(destinatario);
  const tituloDoc = tipo === "abertura" ? "Abertura do dia — Manutenção" : "Fechamento do dia — Manutenção";
  const periodo =
    tipo === "abertura"
      ? `${dataCompleta(hoje)} (movimento ${rotuloPeriodo(periodoAbertura(hoje))})`
      : dataCompleta(hoje);

  return gerarDocumento({
    titulo: `${tituloDoc} (${alvo})`,
    textoCorrido: `${tituloDoc}  ·  ${dataCompleta(hoje)}  ·  ${alvo}`,
    geradoEm,
    desenhar: (ctx) => {
      cabecalhoPrincipal(ctx, { titulo: tituloDoc, periodo, alvo, geradoEm, nome: destinatario?.nome ?? null });

      if (destinatario?.perfil === "gerente") {
        secaoConsolidada(ctx, { tipo, hoje, lista, agora: geradoEm });
        for (const uf of UFS_RELATORIO) {
          novaPagina(ctx);
          secaoUf(ctx, { tipo, hoje, lista, uf, agora: geradoEm, enxuto: true });
        }
      } else {
        secaoUf(ctx, { tipo, hoje, lista, uf: destinatario?.uf ?? null, agora: geradoEm });
      }
    },
  });
}
