// backend/src/services/pdfSemanal.js
// PDF do resumo semanal (sexta 14h) enviado pelo Telegram como documento. Ordem de leitura
// gerencial: resumo → críticos → rankings → evolução → detalhes.
//   - Gerente    → consolidado MG + BA (resumo objetivo em bullets, loja líder, painel estilo
//                  Dashboard, espelho por tipo, movimento por UF, ranking com UF, evolução das
//                  últimas semanas com um mini gráfico por tipo); depois uma seção por UF.
//   - Supervisor → só a seção da UF dele.
// Seção da UF:
//   1. resumo: quadro "Resumo da semana", loja que mais abriu, painel estilo Dashboard e o
//      espelho por tipo (Preventiva, Corretiva, Rotina — Segurança/Outros quando houver movimento);
//   2. críticos (SLA 1 e 2) da semana dia a dia, agrupados por tipo, e os em aberto há mais tempo;
//   3. ranking de abertura (com Prev./Corr./Rot.) e "Lojas que mais fecharam" (top 10);
//   4. evolução: dia a dia da semana por tipo (só na seção completa), tabela "Evolução das últimas
//      semanas" (a atual + 5 anteriores, com críticos) e um mini gráfico por tipo das 6 semanas;
//   5. detalhes: lista COMPLETA de "Lojas que fecharam menos do que abriram".
// Desenho compartilhado com o PDF diário em pdfComum.js e pdfControle.js.
import {
  SEMANAS_EVOLUCAO,
  UFS_RELATORIO,
  buildConsolidadoSemanal,
  buildEvolucaoSemanas,
  buildSemanal,
  chamadosDasUfsRelatorio,
  formatarData,
  inicioDaSemana,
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
  diaRotulo,
  garantirEspaco,
  gerarDocumento,
  nomeSecaoUf,
  novaPagina,
  numero,
  percentual,
  periodoTexto,
  rotuloAlvo,
  subtitulo,
  tabela,
  tituloSecao,
} from "./pdfComum.js";
import { buildControle, chamadosDoTipo, contarCriticos } from "./controleRelatorios.js";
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

export { textoPdf } from "./pdfComum.js";

const TOP_MELHORES_PDF = 10;
// Seções de UF do gerente: ranking e críticos em aberto mais curtos.
const TOP_ENXUTO = 5;
const TOP_ALERTA_ENXUTO = 10;

// resumo-semanal-<UF|MG-BA>-<inicio>-a-<fim>.pdf
export function nomeArquivoPdfSemanal({ hoje, destinatario }) {
  return `resumo-semanal-${alvoArquivo(destinatario)}-${inicioDaSemana(hoje)}-a-${hoje}.pdf`;
}

// ---------------------------------------------------------------------------------------------
// Blocos do relatório
// ---------------------------------------------------------------------------------------------

function tabelaConsolidada(ctx, consolidado) {
  garantirEspaco(ctx, alturaTabelaComTitulo(consolidado.porUf.length + 1, { nota: true }));
  subtitulo(ctx, "Movimento por UF", 40, {
    nota: "De segunda até agora. Saldo = fechados - abertos; variação = pendentes agora - pendentes no início da semana.",
  });
  const linhas = [...consolidado.porUf, { uf: "Total", ...consolidado.total, total: true }];
  const w = [0.2, 0.11, 0.11, 0.1, 0.15, 0.18, 0.15].map((f) => LARGURA * f);
  tabela(ctx, {
    colunas: [
      { titulo: "UF", largura: w[0], valor: (l) => (l.total ? "Total" : `${l.uf} — ${NOMES_UF[l.uf] ?? l.uf}`), negrito: () => true },
      { titulo: "Abertos", largura: w[1], alinhamento: "right", valor: (l) => numero(l.abertos) },
      { titulo: "Fechados", largura: w[2], alinhamento: "right", valor: (l) => numero(l.fechados) },
      { titulo: "Saldo", largura: w[3], alinhamento: "right", valor: (l) => comSinal(l.saldo), cor: (l) => corDoSaldo(l.saldo) },
      { titulo: "Pendentes agora", largura: w[4], alinhamento: "right", valor: (l) => numero(l.pendentesAgora) },
      {
        titulo: "Variação na semana",
        largura: w[5],
        alinhamento: "right",
        valor: (l) => comSinal(l.variacaoPendentes),
        // Pendentes subindo é ruim (vermelho); caindo é bom (verde).
        cor: (l) => corDoSaldo(-l.variacaoPendentes),
      },
      {
        titulo: "Lojas em alerta",
        largura: w[6],
        alinhamento: "right",
        valor: (l) => numero(l.lojasAlerta),
        cor: (l) => (l.lojasAlerta > 0 ? COR.alerta : COR.texto),
      },
    ],
    linhas,
    destaque: (l) => l.total,
  });
}

// "Evolução das últimas semanas": tabela (uma linha por semana, da mais antiga para a atual) e
// gráfico abertos × fechados por semana.
// `criticos(semana)` → quantos críticos (SLA 1 e 2) foram abertos na semana.
function evolucaoSemanas(ctx, evolucao, { titulo = "Evolução das últimas semanas", criticos = null } = {}) {
  const linhas = evolucao.semanas.map((s) => ({ ...s, criticos: criticos ? criticos(s) : null }));
  const nota = `A atual + ${linhas.length - 1} anteriores (seg-dom; a atual vai até hoje). Pendentes no fim do domingo; na atual, pendentes agora. Críticos = SLA 1 e 2 abertos.`;
  // Tabela curta: não vale partir em duas páginas.
  garantirEspaco(ctx, alturaTabelaComTitulo(linhas.length, { nota: true }));
  subtitulo(ctx, titulo, 40, { nota });
  const w = [0.19, 0.1, 0.1, 0.09, 0.11, 0.1, 0.16, 0.15].map((f) => LARGURA * f);
  tabela(ctx, {
    colunas: [
      {
        titulo: "Semana",
        largura: w[0],
        valor: (s) => `${formatarData(s.inicio)} a ${formatarData(s.fim)}${s.atual ? " *" : ""}`,
        negrito: (s) => s.atual,
      },
      { titulo: "Abertos", largura: w[1], alinhamento: "right", valor: (s) => numero(s.abertos) },
      { titulo: "Fechados", largura: w[2], alinhamento: "right", valor: (s) => numero(s.fechados) },
      { titulo: "Saldo", largura: w[3], alinhamento: "right", valor: (s) => comSinal(s.saldo), cor: (s) => corDoSaldo(s.saldo) },
      { titulo: "Taxa fech.", largura: w[4], alinhamento: "right", valor: (s) => percentual(s.taxa), cor: (s) => corDaTaxa(s.taxa) },
      {
        titulo: "Críticos",
        largura: w[5],
        alinhamento: "right",
        valor: (s) => (s.criticos === null ? "-" : numero(s.criticos)),
        cor: (s) => (s.criticos > 0 ? "#B91C1C" : COR.suave),
      },
      { titulo: "Pendentes no fim", largura: w[6], alinhamento: "right", valor: (s) => numero(s.pendentesFim) },
      {
        titulo: "Lojas em alerta",
        largura: w[7],
        alinhamento: "right",
        valor: (s) => numero(s.lojasAlerta),
        cor: (s) => (s.lojasAlerta > 0 ? COR.alerta : COR.texto),
      },
    ],
    linhas,
    fundo: (s) => (s.atual ? COR.cabecalhoTabela : null),
  });
}

const SERIES_AF = [
  { rotulo: "Abertos", cor: COR.abertos },
  { rotulo: "Fechados", cor: COR.fechados },
];

// Um mini gráfico por tipo: abertos × fechados por semana (a atual + anteriores).
function semanasPorTipo(ctx, lista, { hoje, uf, semanas, espelho }) {
  multiplosPorTipo(ctx, {
    titulo: "Evolução semanal por tipo: abertos x fechados",
    nota: "Semana identificada pela segunda-feira (dd/mm); a última é a atual (até hoje).",
    series: SERIES_AF,
    porTipo: tiposVisiveis(espelho).map((t) => {
      const ev = buildEvolucaoSemanas(chamadosDoTipo(lista, t.tipo), { hoje, uf, semanas });
      const atual = ev.semanas[ev.semanas.length - 1];
      return {
        tipo: t.tipo,
        resumo: `Semana atual: ${numero(atual.abertos)} abertos · ${numero(atual.fechados)} fechados`,
        grupos: ev.semanas.map((s) => ({ rotulo: formatarData(s.inicio), valores: [s.abertos, s.fechados], destaque: s.atual })),
      };
    }),
  });
}

// Um mini gráfico por tipo: abertos × fechados por dia da semana atual.
function diasPorTipo(ctx, lista, { hoje, uf, espelho }) {
  multiplosPorTipo(ctx, {
    titulo: "Semana dia a dia por tipo: abertos x fechados",
    series: SERIES_AF,
    porTipo: tiposVisiveis(espelho).map((t) => {
      const r = buildSemanal(chamadosDoTipo(lista, t.tipo), { hoje, uf });
      return {
        tipo: t.tipo,
        resumo: `Semana: ${numero(r.abertos)} abertos · ${numero(r.fechados)} fechados`,
        grupos: r.dias.map((d) => ({ rotulo: diaRotulo(d.data), valores: [d.abertos, d.fechados] })),
      };
    }),
  });
}

function tabelaMelhores(ctx, r, { limite = null } = {}) {
  const lojas = limite === null ? r.melhoresLojas : r.melhoresLojas.slice(0, limite);
  // Top 10 é curto: não vale partir em duas páginas (evita 1 linha órfã na página seguinte).
  garantirEspaco(ctx, alturaTabelaComTitulo(lojas.length || 1));
  subtitulo(ctx, "Lojas que mais fecharam", 40);
  if (!lojas.length) {
    caixaAviso(ctx, "Nenhuma loja fechou chamados nesta semana.", { positivo: false });
    return;
  }
  tabela(ctx, {
    colunas: [
      { titulo: "#", largura: LARGURA * 0.07, alinhamento: "right", valor: (_, i) => `${i + 1}`, cor: () => COR.suave },
      { titulo: "Loja", largura: LARGURA * 0.51, valor: (l) => l.loja },
      { titulo: "Fechados", largura: LARGURA * 0.14, alinhamento: "right", valor: (l) => numero(l.fechados), negrito: () => true, cor: () => COR.fechados },
      { titulo: "Abertos", largura: LARGURA * 0.14, alinhamento: "right", valor: (l) => numero(l.abertos) },
      { titulo: "Saldo", largura: LARGURA * 0.14, alinhamento: "right", valor: (l) => comSinal(l.saldo), cor: (l) => corDoSaldo(l.saldo) },
    ],
    linhas: lojas,
  });
}

// `limite` (seções de UF do gerente): só as piores; a lista completa vai no PDF do supervisor.
function tabelaAlerta(ctx, r, { limite = null } = {}) {
  if (!r.lojasAlerta.length) {
    subtitulo(ctx, "Lojas que fecharam menos do que abriram", 40);
    caixaAviso(ctx, "Nenhuma loja fechou menos do que abriu na semana. Bom trabalho!");
    return;
  }
  const lojas = limite === null ? r.lojasAlerta : r.lojasAlerta.slice(0, limite);
  const cortou = lojas.length < r.lojasAlerta.length;
  subtitulo(ctx, `Lojas que fecharam menos do que abriram (${numero(r.lojasAlerta.length)})`, 40, {
    nota: cortou ? `As ${numero(lojas.length)} piores (saldo mais negativo); a lista completa vai no PDF do supervisor da UF.` : null,
  });
  // movimentoPorLoja já ordena por saldo crescente (pior primeiro) e depois por nome.
  tabela(ctx, {
    colunas: [
      { titulo: "#", largura: LARGURA * 0.07, alinhamento: "right", valor: (_, i) => `${i + 1}`, cor: () => COR.suave },
      { titulo: "Loja", largura: LARGURA * 0.51, valor: (l) => l.loja },
      { titulo: "Abertos", largura: LARGURA * 0.14, alinhamento: "right", valor: (l) => numero(l.abertos) },
      { titulo: "Fechados", largura: LARGURA * 0.14, alinhamento: "right", valor: (l) => numero(l.fechados) },
      { titulo: "Saldo", largura: LARGURA * 0.14, alinhamento: "right", valor: (l) => comSinal(l.saldo), negrito: () => true, cor: () => COR.alerta },
    ],
    linhas: lojas,
  });
}

function criticosPorSemana(lista, uf) {
  return (s) => contarCriticos(lista, { inicio: s.inicio, fim: s.fim, uf });
}

// Resumo (bullets + loja líder + painel + espelho por tipo) da semana, comparado com o mesmo trecho
// da semana anterior.
function blocosDeResumo(ctx, controle) {
  const rotulo = `semana (${periodoTexto(controle.periodo.inicio, controle.periodo.fim)})`;
  blocoResumo(ctx, "Resumo da semana", controle.resumo);
  blocoLider(ctx, controle.ranking, { quando: "na semana" });
  blocoPainel(ctx, controle.painel, { rotuloPeriodo: rotulo, comparacao: "mesmo trecho da semana anterior", comparacaoCurta: "sem. ant." });
  tabelaEspelho(ctx, controle.espelho, { quando: rotulo, comparacao: "mesmo trecho da semana anterior" });
}

// `enxuto` (seções de UF do gerente): ranking/críticos em aberto mais curtos e sem o dia a dia
// por tipo (a evolução semanal continua).
function secaoUf(ctx, { lista, hoje, uf, semanas, agora, enxuto = false }) {
  const r = buildSemanal(lista, { hoje, uf, limiteMelhores: TOP_MELHORES_PDF });
  const evolucao = buildEvolucaoSemanas(lista, { hoje, uf, semanas });
  const controle = buildControle(lista, { tipo: "semanal", hoje, uf, agora });
  const limite = enxuto ? TOP_ENXUTO : null;

  tituloSecao(ctx, nomeSecaoUf(r.uf), { subtitulo: `Semana de ${periodoTexto(r.inicio, r.fim)} (segunda até agora)` });
  // 1. Resumo
  blocosDeResumo(ctx, controle);
  // 2. Críticos
  tabelaCriticos(ctx, controle.criticos, { comUf: !uf });
  tabelaCriticosEmAberto(ctx, controle.criticosEmAberto, { comUf: !uf, limite });
  // 3. Rankings
  tabelaRanking(ctx, controle.ranking, { quando: "na semana", comUf: !uf, limite });
  tabelaMelhores(ctx, r, { limite });
  // 4. Evolução
  if (!enxuto) diasPorTipo(ctx, lista, { hoje, uf, espelho: controle.espelho });
  evolucaoSemanas(ctx, evolucao, { criticos: criticosPorSemana(lista, uf) });
  semanasPorTipo(ctx, lista, { hoje, uf, semanas, espelho: controle.espelho });
  // 5. Detalhes
  tabelaAlerta(ctx, r, { limite: enxuto ? TOP_ALERTA_ENXUTO : null });
}

function secaoConsolidada(ctx, { lista, hoje, semanas, agora }) {
  const doRelatorio = chamadosDasUfsRelatorio(lista);
  const controle = buildControle(doRelatorio, { tipo: "semanal", hoje, agora });
  tituloSecao(ctx, `Consolidado ${UFS_RELATORIO.join(" + ")}`, {
    subtitulo: "Resumo das duas UFs; o detalhe de cada uma (incluindo os chamados críticos dia a dia) vem nas páginas seguintes.",
  });
  blocosDeResumo(ctx, controle);
  tabelaConsolidada(ctx, buildConsolidadoSemanal(lista, { hoje }));
  tabelaRanking(ctx, controle.ranking, { quando: "na semana", comUf: true });
  evolucaoSemanas(ctx, buildEvolucaoSemanas(doRelatorio, { hoje, semanas }), {
    titulo: `Evolução das últimas semanas — ${UFS_RELATORIO.join(" + ")}`,
    criticos: criticosPorSemana(doRelatorio, null),
  });
  semanasPorTipo(ctx, doRelatorio, { hoje, uf: null, semanas, espelho: controle.espelho });
}

// ---------------------------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------------------------

// `chamadosSetor` já preparado (prepararChamados: Manutenção + Engenharia, sem cancelados).
// `semanas` = quantas semanas entram na evolução (padrão SEMANAS_EVOLUCAO: a atual + 5).
// Devolve Promise<Buffer> com o PDF completo.
export function gerarPdfSemanal({ hoje, chamadosSetor, destinatario, geradoEm = new Date(), semanas = SEMANAS_EVOLUCAO }) {
  const lista = chamadosSetor ?? [];
  const alvo = rotuloAlvo(destinatario);
  const inicio = inicioDaSemana(hoje);
  const tituloDoc = "Resumo da semana — Manutenção";

  return gerarDocumento({
    titulo: `${tituloDoc} (${alvo})`,
    textoCorrido: `${tituloDoc}  ·  ${periodoTexto(inicio, hoje)}  ·  ${alvo}`,
    geradoEm,
    desenhar: (ctx) => {
      cabecalhoPrincipal(ctx, { titulo: tituloDoc, periodo: periodoTexto(inicio, hoje), alvo, geradoEm, nome: destinatario?.nome ?? null });

      if (destinatario?.perfil === "gerente") {
        secaoConsolidada(ctx, { lista, hoje, semanas, agora: geradoEm });
        // Cada UF começa em página nova.
        for (const uf of UFS_RELATORIO) {
          novaPagina(ctx);
          secaoUf(ctx, { lista, hoje, uf, semanas, agora: geradoEm, enxuto: true });
        }
      } else {
        secaoUf(ctx, { lista, hoje, uf: destinatario?.uf ?? null, semanas, agora: geradoEm });
      }
    },
  });
}
