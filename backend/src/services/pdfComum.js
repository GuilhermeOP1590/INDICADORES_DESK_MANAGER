// backend/src/services/pdfComum.js
// Peças de desenho compartilhadas pelos PDFs enviados no Telegram (pdfSemanal.js e
// pdfDiario.js): texto seguro para a fonte padrão, cabeçalho, cartões de KPI, gráfico de barras
// agrupadas, tabelas com quebra de página, caixas de aviso, cabeçalho corrido e rodapé
// "Página X de Y".
// Fontes padrão do PDF (Helvetica, codificação WinAnsi): nada de emoji nem "−" (U+2212) — todo
// texto passa por textoPdf(), que troca/remove o que a fonte não sabe desenhar.
import PDFDocument from "pdfkit";
import { NOMES_DIAS, UFS_RELATORIO, diaDaSemana, formatarData } from "./relatoriosDiarios.js";

export const NOMES_UF = { MG: "Minas Gerais", BA: "Bahia", SP: "São Paulo", SE: "Sergipe" };

// Layout (pontos; A4 = 595,28 × 841,89).
export const MARGEM_X = 40;
export const TOPO = 56; // início do conteúdo nas páginas de continuação (abaixo do cabeçalho corrido)
export const BASE = 841.89 - 56; // limite inferior do conteúdo (acima do rodapé)
export const LARGURA = 595.28 - 2 * MARGEM_X;

export const COR = {
  marinho: "#1E293B",
  texto: "#334155",
  suave: "#64748B",
  borda: "#E2E8F0",
  fundo: "#F8FAFC",
  cabecalhoTabela: "#F1F5F9",
  abertos: "#3B82F6",
  fechados: "#16A34A",
  anterior: "#A3B1C2", // série "semana anterior" nos gráficos
  alerta: "#DC2626",
  alertaFundo: "#FEF2F2",
  okFundo: "#F0FDF4",
  branco: "#FFFFFF",
  destaqueFundo: "#EFF6FF", // caixa da loja líder de abertura
  destaqueBorda: "#2563EB",
};

// Cores dos níveis de SLA — as mesmas do Dashboard (frontend/src/styles.css, --sla-nivel-N):
// vermelho, laranja, amarelo, verde, verde-claro.
export const COR_NIVEL = { 1: "#D03B3B", 2: "#E6743A", 3: "#E6A700", 4: "#8BC34A", 5: "#A8D98A" };
// Texto legível sobre fundo claro para os níveis de cor clara.
// Uma cor por tipo de chamado (espelho por tipo e pequenos múltiplos).
export const COR_TIPO = {
  Preventiva: "#0EA5E9",
  Corretiva: "#DC2626",
  Rotina: "#7C3AED",
  Segurança: "#D97706",
  "Outros/Não classificado": "#64748B",
};
export const COR_NIVEL_TEXTO = { 1: "#B91C1C", 2: "#C2410C", 3: "#A16207", 4: "#4D7C0F", 5: "#4D7C0F" };

// ---------------------------------------------------------------------------------------------
// Texto e números
// ---------------------------------------------------------------------------------------------

// Caracteres de 0x80–0x9F que a WinAnsi (CP1252) tem além do Latin-1.
const EXTRAS_WINANSI = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

export function textoPdf(texto) {
  return [...String(texto ?? "").normalize("NFC").replace(/\u2212/g, "-").replace(/[\u2192\u2794\u27A1]/g, "->")]
    .filter((c) => {
      const cp = c.codePointAt(0);
      return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || EXTRAS_WINANSI.has(c);
    })
    .join("");
}

export function numero(n) {
  return Number(n ?? 0).toLocaleString("pt-BR");
}

export function comSinal(n) {
  if (n > 0) return `+${numero(n)}`;
  if (n < 0) return `-${numero(Math.abs(n))}`;
  return "0";
}

// Taxa de fechamento (inteiro em % ou null) → "85%" / "-".
export function percentual(taxa) {
  return taxa === null || taxa === undefined ? "-" : `${numero(taxa)}%`;
}

export function corDoSaldo(n) {
  if (n > 0) return COR.fechados;
  if (n < 0) return COR.alerta;
  return COR.texto;
}

// Taxa de fechamento: 100% ou mais é bom (verde); abaixo de 100%, a fila cresceu (vermelho).
export function corDaTaxa(taxa) {
  if (taxa === null || taxa === undefined) return COR.suave;
  return taxa >= 100 ? COR.fechados : COR.alerta;
}

// "AAAA-MM-DD" → "dd/mm/aaaa".
export function dataCompleta(data) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(data ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

// "AAAA-MM-DD" → "seg 21/12".
export function diaRotulo(data) {
  return `${NOMES_DIAS[diaDaSemana(data)]} ${formatarData(data)}`;
}

export function periodoTexto(inicio, fim) {
  return inicio === fim ? dataCompleta(fim) : `${formatarData(inicio)} a ${dataCompleta(fim)}`;
}

const formatadorGeradoEm = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function geradoEmTexto(geradoEm) {
  const p = Object.fromEntries(formatadorGeradoEm.formatToParts(geradoEm).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

export function rotuloAlvo(destinatario) {
  if (destinatario?.perfil === "gerente") return UFS_RELATORIO.join(" + ");
  return destinatario?.uf || "Todas as UFs";
}

// Trecho do nome do arquivo: "MG-BA" (gerente), a UF do supervisor ou "todas".
export function alvoArquivo(destinatario) {
  const alvo = destinatario?.perfil === "gerente" ? UFS_RELATORIO.join("-") : destinatario?.uf || "todas";
  return String(alvo).replace(/[^A-Za-z0-9-]/g, "");
}

export function nomeSecaoUf(uf) {
  return uf ? `${uf} — ${NOMES_UF[uf] ?? uf}` : "Todas as UFs";
}

// ---------------------------------------------------------------------------------------------
// Primitivas de desenho
// ---------------------------------------------------------------------------------------------

// Corta o texto para caber em `largura` (com "...") na fonte/tamanho atuais.
function caber(doc, texto, largura) {
  const t = textoPdf(texto);
  if (doc.widthOfString(t) <= largura) return t;
  let fim = t.length;
  while (fim > 0 && doc.widthOfString(`${t.slice(0, fim)}...`) > largura) fim -= 1;
  return `${t.slice(0, fim).trimEnd()}...`;
}

export function escrever(doc, texto, x, y, { fonte = "Helvetica", tamanho = 10, cor = COR.texto, largura = null, alinhamento = "left" } = {}) {
  doc.font(fonte).fontSize(tamanho).fillColor(cor);
  const opcoes = { lineBreak: false };
  if (largura !== null) {
    opcoes.width = largura;
    opcoes.align = alinhamento;
    doc.text(caber(doc, texto, largura), x, y, opcoes);
  } else {
    doc.text(textoPdf(texto), x, y, opcoes);
  }
}

// Contexto de paginação: `y` é o cursor vertical da página atual.
function criarContexto(doc) {
  return { doc, y: TOPO };
}

export function novaPagina(ctx) {
  ctx.doc.addPage();
  ctx.y = TOPO;
}

export function garantirEspaco(ctx, altura) {
  if (ctx.y + altura > BASE) {
    novaPagina(ctx);
    return true;
  }
  return false;
}

export function tituloSecao(ctx, texto, { subtitulo = null } = {}) {
  const { doc } = ctx;
  garantirEspaco(ctx, 40);
  doc.rect(MARGEM_X, ctx.y, 4, 16).fill(COR.marinho);
  escrever(doc, texto, MARGEM_X + 12, ctx.y + 1, { fonte: "Helvetica-Bold", tamanho: 13, cor: COR.marinho, largura: LARGURA - 12 });
  ctx.y += 20;
  if (subtitulo) {
    escrever(doc, subtitulo, MARGEM_X + 12, ctx.y, { tamanho: 8.5, cor: COR.suave, largura: LARGURA - 12 });
    ctx.y += 14;
  }
  ctx.y += 6;
}

// Subtítulo de bloco; `nota` (opcional) é uma linha cinza logo abaixo.
export function subtitulo(ctx, texto, alturaMinimaSeguinte = 60, { nota = null } = {}) {
  garantirEspaco(ctx, 22 + (nota ? 12 : 0) + alturaMinimaSeguinte);
  escrever(ctx.doc, texto, MARGEM_X, ctx.y, { fonte: "Helvetica-Bold", tamanho: 11, cor: COR.marinho, largura: LARGURA });
  ctx.y += 16;
  if (nota) {
    escrever(ctx.doc, nota, MARGEM_X, ctx.y, { tamanho: 8, cor: COR.suave, largura: LARGURA });
    ctx.y += 12;
  }
  ctx.y += 2;
}

export const ALTURA_CAB_TABELA = 20;
export const ALTURA_LINHA_TABELA = 18;

// Altura de uma tabela com `n` linhas (cabeçalho + linhas + respiro), mais o subtítulo.
export function alturaTabelaComTitulo(n, { nota = false } = {}) {
  return 18 + (nota ? 12 : 0) + ALTURA_CAB_TABELA + ALTURA_LINHA_TABELA * n + 14;
}

// Texto quebrado em até `maxLinhas` linhas dentro de `largura` (na fonte/tamanho atuais). A última
// linha ganha "..." só se mesmo assim não couber.
export function quebrarLinhas(doc, texto, largura, maxLinhas = 2) {
  const palavras = textoPdf(texto).split(/\s+/).filter(Boolean);
  const linhas = [];
  let atual = "";
  for (const p of palavras) {
    const tentativa = atual ? `${atual} ${p}` : p;
    if (doc.widthOfString(tentativa) <= largura || !atual) atual = tentativa;
    else {
      linhas.push(atual);
      atual = p;
    }
  }
  if (atual) linhas.push(atual);
  if (linhas.length <= maxLinhas) return linhas.map((l) => caber(doc, l, largura));
  const cortadas = linhas.slice(0, maxLinhas);
  cortadas[maxLinhas - 1] = caber(doc, `${cortadas[maxLinhas - 1]} ${linhas.slice(maxLinhas).join(" ")}`, largura);
  return cortadas;
}

// Tabela com quebra de página: o cabeçalho se repete no topo de cada página nova.
// colunas: [{ titulo, largura, alinhamento, valor(linha, i), cor?(linha), negrito?(linha),
//             quebra? (texto em até `maxLinhas` linhas em vez de cortar com "..."), barra?(linha) }]
// destaque(linha) → linha de total (fundo cinza, negrito); fundo(linha) → cor de fundo própria.
// faixa(linha) → { texto, cor?, fundo? } para uma linha de grupo que ocupa a largura toda (ex.:
// o dia na tabela de críticos); quando a página quebra no meio de um grupo, a faixa é repetida
// com "(continuação)". Coluna com barra(linha) → fração 0..1 desenhada como barra no fundo.
// `tamanho` = corpo da fonte das linhas (9 padrão; 7 nas listas de chamados); a altura da linha
// cresce com o número de linhas de texto das colunas com `quebra`.
export function tabela(ctx, { colunas, linhas, destaque = null, fundo = null, faixa = null, tamanho = 9, maxLinhas = 2 }) {
  const { doc } = ctx;
  const PAD = tamanho < 9 ? 4 : 6;
  const alturaTexto = tamanho + 2;
  const alturaBase = Math.max(14, Math.round(tamanho * 2));
  const tamanhoCab = Math.min(8, tamanho);
  const alturaCab = tamanho < 9 ? 16 : ALTURA_CAB_TABELA;

  const cabecalho = () => {
    doc.rect(MARGEM_X, ctx.y, LARGURA, alturaCab).fill(COR.cabecalhoTabela);
    let x = MARGEM_X;
    for (const c of colunas) {
      escrever(doc, c.titulo, x + PAD, ctx.y + (alturaCab - tamanhoCab) / 2, {
        fonte: "Helvetica-Bold",
        tamanho: tamanhoCab,
        cor: COR.suave,
        largura: c.largura - 2 * PAD,
        alinhamento: c.alinhamento ?? "left",
      });
      x += c.largura;
    }
    ctx.y += alturaCab;
  };

  const desenharFaixa = (f, continuacao = false) => {
    doc.rect(MARGEM_X, ctx.y, LARGURA, alturaBase).fill(f.fundo ?? "#E2E8F0");
    escrever(doc, continuacao ? `${f.texto} (continuação)` : f.texto, MARGEM_X + PAD, ctx.y + (alturaBase - tamanho) / 2, {
      fonte: "Helvetica-Bold",
      tamanho,
      cor: f.cor ?? COR.marinho,
      largura: LARGURA - 2 * PAD,
    });
    ctx.y += alturaBase;
  };

  // Texto de cada célula (com quebra quando a coluna pede) e altura da linha.
  const montar = (linha, i, negritoLinha) => {
    const celulas = colunas.map((c) => {
      const negrito = negritoLinha || c.negrito?.(linha);
      const texto = c.valor(linha, i);
      if (!c.quebra) return { negrito, linhasTexto: [texto] };
      doc.font(negrito ? "Helvetica-Bold" : "Helvetica").fontSize(tamanho);
      return { negrito, linhasTexto: quebrarLinhas(doc, texto, c.largura - 2 * PAD, maxLinhas) };
    });
    const n = Math.max(1, ...celulas.map((c) => c.linhasTexto.length));
    return { celulas, altura: alturaBase + (n - 1) * alturaTexto };
  };

  let faixaAtual = null;
  garantirEspaco(ctx, alturaCab + alturaBase * (faixa ? 2 : 1));
  cabecalho();
  let zebra = 0;
  linhas.forEach((linha, i) => {
    const f = faixa?.(linha) ?? null;
    if (f) {
      // Faixa nunca fica sozinha no pé da página: precisa caber com a primeira linha do grupo.
      if (garantirEspaco(ctx, alturaBase * 2 + alturaTexto)) cabecalho();
      desenharFaixa(f);
      faixaAtual = f;
      zebra = 0;
      return;
    }
    const ehDestaque = destaque?.(linha);
    const { celulas, altura } = montar(linha, i, ehDestaque);
    if (garantirEspaco(ctx, altura)) {
      cabecalho();
      if (faixaAtual) desenharFaixa(faixaAtual, true);
    }
    zebra += 1;
    const corFundo = fundo?.(linha) ?? null;
    if (ehDestaque) doc.rect(MARGEM_X, ctx.y, LARGURA, altura).fill(COR.cabecalhoTabela);
    else if (corFundo) doc.rect(MARGEM_X, ctx.y, LARGURA, altura).fill(corFundo);
    else if ((faixa ? zebra - 1 : i) % 2 === 1) doc.rect(MARGEM_X, ctx.y, LARGURA, altura).fill(COR.fundo);
    let x = MARGEM_X;
    colunas.forEach((c, k) => {
      if (c.barra) {
        const fracao = Math.max(0, Math.min(1, c.barra(linha) ?? 0));
        if (fracao > 0) doc.rect(x + 2, ctx.y + 3, (c.largura - 4) * fracao, altura - 6).fill(c.corBarra ?? "#DBEAFE");
      }
      const cel = celulas[k];
      cel.linhasTexto.forEach((t, j) => {
        escrever(doc, t, x + PAD, ctx.y + (alturaBase - tamanho) / 2 + j * alturaTexto, {
          fonte: cel.negrito ? "Helvetica-Bold" : "Helvetica",
          tamanho,
          cor: c.cor?.(linha) ?? COR.texto,
          largura: c.largura - 2 * PAD,
          alinhamento: c.alinhamento ?? "left",
        });
      });
      x += c.largura;
    });
    doc
      .moveTo(MARGEM_X, ctx.y + altura)
      .lineTo(MARGEM_X + LARGURA, ctx.y + altura)
      .lineWidth(0.5)
      .strokeColor(COR.borda)
      .stroke();
    ctx.y += altura;
  });
  ctx.y += 14;
}

// Caixa de aviso (verde = positivo, vermelha = alerta). O texto quebra em até 3 linhas.
export function caixaAviso(ctx, texto, { positivo = true } = {}) {
  const { doc } = ctx;
  doc.font("Helvetica-Bold").fontSize(9.5);
  const linhas = quebrarLinhas(doc, texto, LARGURA - 24, 3);
  const altura = 14 + linhas.length * 12;
  garantirEspaco(ctx, altura + 8);
  doc.roundedRect(MARGEM_X, ctx.y, LARGURA, altura, 4).fill(positivo ? COR.okFundo : COR.alertaFundo);
  doc.rect(MARGEM_X, ctx.y, 3, altura).fill(positivo ? COR.fechados : COR.alerta);
  linhas.forEach((l, i) => {
    escrever(doc, l, MARGEM_X + 14, ctx.y + 8 + i * 12, {
      fonte: "Helvetica-Bold",
      tamanho: 9.5,
      cor: positivo ? "#166534" : "#991B1B",
      largura: LARGURA - 24,
    });
  });
  ctx.y += altura + 16;
}

// Quadro "Resumo do dia/da semana": título e bullets curtos (cada um quebra em até 2 linhas).
// itens: [{ texto, tom?: "bom" | "ruim" | "neutro" }]
export function quadroResumo(ctx, titulo, itens) {
  const { doc } = ctx;
  const LARG_TEXTO = LARGURA - 40;
  doc.font("Helvetica").fontSize(9.5);
  const blocos = itens.map((it) => ({ ...it, linhas: quebrarLinhas(doc, it.texto, LARG_TEXTO, 2) }));
  const altura = 30 + blocos.reduce((s, b) => s + b.linhas.length * 12 + 4, 0);
  garantirEspaco(ctx, altura + 12);
  doc.roundedRect(MARGEM_X, ctx.y, LARGURA, altura, 5).fillAndStroke(COR.branco, "#CBD5E1");
  doc.rect(MARGEM_X, ctx.y, LARGURA, 22).fill(COR.marinho);
  escrever(doc, titulo, MARGEM_X + 12, ctx.y + 6.5, { fonte: "Helvetica-Bold", tamanho: 10, cor: COR.branco, largura: LARGURA - 24 });
  let y = ctx.y + 30;
  const corTom = { bom: COR.fechados, ruim: COR.alerta };
  for (const b of blocos) {
    doc.circle(MARGEM_X + 16, y + 4.5, 2.6).fill(corTom[b.tom] ?? COR.suave);
    b.linhas.forEach((l, i) => {
      escrever(doc, l, MARGEM_X + 26, y + i * 12, { tamanho: 9.5, cor: COR.marinho, largura: LARG_TEXTO });
    });
    y += b.linhas.length * 12 + 4;
  }
  ctx.y += altura + 12;
}

// Cartões de KPI lado a lado: [{ rotulo, valor, cor, nota, corNota?, corValor? }].
// `compacto` = cartões mais baixos (linha de níveis de SLA).
export function cartoesKpi(ctx, cartoes, { compacto = false } = {}) {
  const { doc } = ctx;
  const ALTURA = compacto ? 52 : 66;
  const ESPACO = cartoes.length > 4 ? 8 : 10;
  const n = Math.max(cartoes.length, 1);
  const largura = (LARGURA - (n - 1) * ESPACO) / n;
  garantirEspaco(ctx, ALTURA + 10);
  cartoes.forEach((c, i) => {
    const x = MARGEM_X + i * (largura + ESPACO);
    doc.roundedRect(x, ctx.y, largura, ALTURA, 5).fillAndStroke(COR.fundo, COR.borda);
    doc.rect(x, ctx.y + 8, 3, ALTURA - 16).fill(c.cor);
    escrever(doc, c.rotulo, x + 12, ctx.y + 10, { fonte: "Helvetica-Bold", tamanho: 7, cor: COR.suave, largura: largura - 18 });
    escrever(doc, c.valor, x + 12, ctx.y + (compacto ? 21 : 24), {
      fonte: "Helvetica-Bold",
      tamanho: compacto ? 16 : 20,
      cor: c.corValor ?? c.cor,
      largura: largura - 18,
    });
    escrever(doc, c.nota, x + 12, ctx.y + (compacto ? 39 : 50), { tamanho: 7.5, cor: c.corNota ?? COR.suave, largura: largura - 18 });
  });
  ctx.y += ALTURA + (compacto ? 14 : 20);
}

// Faixa de "pílulas" rotuladas numa linha só: rótulo da faixa à esquerda e [{ rotulo, valor, cor? }].
export function pilulas(ctx, titulo, itens) {
  const { doc } = ctx;
  const ALTURA = 24;
  garantirEspaco(ctx, ALTURA + 12);
  const larguraTitulo = 70;
  escrever(doc, titulo, MARGEM_X, ctx.y + 8, { fonte: "Helvetica-Bold", tamanho: 7, cor: COR.suave, largura: larguraTitulo });
  const ESPACO = 6;
  const n = Math.max(itens.length, 1);
  const largura = (LARGURA - larguraTitulo - (n - 1) * ESPACO) / n;
  itens.forEach((it, i) => {
    const x = MARGEM_X + larguraTitulo + i * (largura + ESPACO);
    doc.roundedRect(x, ctx.y, largura, ALTURA, 11).fillAndStroke(it.valor > 0 ? COR.fundo : COR.branco, COR.borda);
    escrever(doc, it.rotulo, x + 10, ctx.y + 8, { tamanho: 8, cor: COR.texto, largura: largura - 44 });
    escrever(doc, numero(it.valor), x + largura - 38, ctx.y + 7, {
      fonte: "Helvetica-Bold",
      tamanho: 9.5,
      cor: it.valor > 0 ? it.cor ?? COR.marinho : COR.suave,
      largura: 30,
      alinhamento: "right",
    });
  });
  ctx.y += ALTURA + 12;
}

// Caixa de destaque azul com rótulo pequeno, texto principal grande e complemento à direita.
export function caixaDestaque(ctx, { rotulo, principal, complemento = null, detalhe = null }) {
  const { doc } = ctx;
  const ALTURA = detalhe ? 58 : 46;
  garantirEspaco(ctx, ALTURA + 14);
  doc.roundedRect(MARGEM_X, ctx.y, LARGURA, ALTURA, 5).fill(COR.destaqueFundo);
  doc.rect(MARGEM_X, ctx.y, 4, ALTURA).fill(COR.destaqueBorda);
  escrever(doc, rotulo, MARGEM_X + 14, ctx.y + 8, { fonte: "Helvetica-Bold", tamanho: 7.5, cor: COR.destaqueBorda, largura: LARGURA - 28 });
  const larguraComplemento = complemento ? 190 : 0;
  escrever(doc, principal, MARGEM_X + 14, ctx.y + 21, {
    fonte: "Helvetica-Bold",
    tamanho: 14,
    cor: COR.marinho,
    largura: LARGURA - 28 - larguraComplemento,
  });
  if (complemento) {
    escrever(doc, complemento, MARGEM_X + LARGURA - 14 - larguraComplemento, ctx.y + 23, {
      fonte: "Helvetica-Bold",
      tamanho: 10.5,
      cor: COR.destaqueBorda,
      largura: larguraComplemento,
      alinhamento: "right",
    });
  }
  if (detalhe) escrever(doc, detalhe, MARGEM_X + 14, ctx.y + 41, { tamanho: 8, cor: COR.suave, largura: LARGURA - 28 });
  ctx.y += ALTURA + 14;
}

function passoBonito(max) {
  if (max <= 4) return 1;
  const bruto = max / 4;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * potencia >= bruto) return m * potencia;
  }
  return 10 * potencia;
}

export const ALTURA_GRAFICO = 200;

// Gráfico de barras agrupadas com legenda no canto do título.
//   series: [{ rotulo, cor }]
//   grupos: [{ rotulo, valores: [n por série], destaque? }]  (destaque = rótulo em negrito)
export function graficoBarras(ctx, { titulo, series, grupos, nota = null, altura = ALTURA_GRAFICO }) {
  const { doc } = ctx;
  garantirEspaco(ctx, altura + 26 + (nota ? 12 : 0));
  subtitulo(ctx, titulo, 0, { nota });

  // Legenda (canto superior direito, na linha do título).
  const legendaY = ctx.y - (nota ? 30 : 18);
  let lx = MARGEM_X + LARGURA;
  for (const item of [...series].reverse()) {
    doc.font("Helvetica").fontSize(8.5);
    const w = doc.widthOfString(textoPdf(item.rotulo));
    lx -= w;
    escrever(doc, item.rotulo, lx, legendaY + 1, { tamanho: 8.5, cor: COR.texto });
    lx -= 14;
    doc.rect(lx, legendaY + 1, 9, 9).fill(item.cor);
    lx -= 14;
  }

  const eixoX = MARGEM_X + 30;
  const larguraArea = LARGURA - 30;
  const topo = ctx.y + 12;
  const alturaArea = altura - 50;
  const base = topo + alturaArea;

  const maximo = Math.max(0, ...grupos.flatMap((g) => g.valores));
  const passo = passoBonito(maximo);
  const teto = Math.max(passo * Math.ceil(maximo / passo), maximo <= 4 ? 4 : passo);
  const escala = (v) => (v / teto) * alturaArea;

  // Linhas de grade + rótulos do eixo Y.
  for (let v = 0; v <= teto + 1e-9; v += passo) {
    const y = base - escala(v);
    doc.moveTo(eixoX, y).lineTo(eixoX + larguraArea, y).lineWidth(0.5).strokeColor(COR.borda).stroke();
    escrever(doc, numero(Math.round(v * 100) / 100), MARGEM_X, y - 3.5, { tamanho: 7.5, cor: COR.suave, largura: 24, alinhamento: "right" });
  }

  const n = Math.max(grupos.length, 1);
  const k = Math.max(series.length, 1);
  const grupo = larguraArea / n;
  const ESPACO_BARRA = 2;
  const larguraBarra = Math.max(3, Math.min(26, (grupo * 0.72) / k - ESPACO_BARRA));
  const larguraBloco = k * larguraBarra + (k - 1) * ESPACO_BARRA;
  const tamanhoValor = k > 2 || larguraBarra < 14 ? 7 : 8;
  grupos.forEach((g, i) => {
    const centro = eixoX + grupo * i + grupo / 2;
    const inicio = centro - larguraBloco / 2;
    series.forEach((s, j) => {
      const valor = g.valores[j] ?? 0;
      const x = inicio + j * (larguraBarra + ESPACO_BARRA);
      const h = escala(valor);
      if (h > 0) doc.rect(x, base - h, larguraBarra, h).fill(s.cor);
      escrever(doc, numero(valor), x - 7, base - h - 10, {
        fonte: "Helvetica-Bold",
        tamanho: tamanhoValor,
        cor: COR.texto,
        largura: larguraBarra + 14,
        alinhamento: "center",
      });
    });
    escrever(doc, g.rotulo, centro - grupo / 2, base + 6, {
      fonte: g.destaque ? "Helvetica-Bold" : "Helvetica",
      tamanho: 8.5,
      cor: COR.texto,
      largura: grupo,
      alinhamento: "center",
    });
  });
  doc.moveTo(eixoX, base).lineTo(eixoX + larguraArea, base).lineWidth(0.8).strokeColor("#94A3B8").stroke();

  ctx.y = base + 34;
}

// ---------------------------------------------------------------------------------------------
// Documento
// ---------------------------------------------------------------------------------------------

// Faixa azul-marinho do topo da primeira página.
export function cabecalhoPrincipal(ctx, { titulo, periodo, alvo, geradoEm, nome }) {
  const { doc } = ctx;
  const altura = 92;
  doc.rect(0, 0, doc.page.width, altura).fill(COR.marinho);
  escrever(doc, titulo, MARGEM_X, 24, { fonte: "Helvetica-Bold", tamanho: 20, cor: COR.branco, largura: LARGURA });
  escrever(doc, `${periodo}  ·  ${alvo}`, MARGEM_X, 52, { fonte: "Helvetica-Bold", tamanho: 11, cor: "#CBD5E1", largura: LARGURA });
  escrever(doc, `Gerado em ${geradoEmTexto(geradoEm)} (horário de Brasília)`, MARGEM_X, 68, { tamanho: 8.5, cor: "#94A3B8", largura: LARGURA / 2 });
  if (nome) {
    escrever(doc, `Para: ${nome}`, MARGEM_X + LARGURA / 2, 68, { tamanho: 8.5, cor: "#94A3B8", largura: LARGURA / 2, alinhamento: "right" });
  }
  ctx.y = altura + 22;
}

// Cabeçalho corrido (páginas 2+) e rodapé com "Página X de Y", desenhados no fim (bufferPages).
function cabecalhosERodapes(doc, { textoCorrido }) {
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    const margemOriginal = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // escrever no rodapé sem disparar página nova
    if (i > start) {
      escrever(doc, textoCorrido, MARGEM_X, 24, { tamanho: 8, cor: COR.suave, largura: LARGURA });
      doc.moveTo(MARGEM_X, 38).lineTo(MARGEM_X + LARGURA, 38).lineWidth(0.5).strokeColor(COR.borda).stroke();
    }
    const yRodape = doc.page.height - 34;
    doc.moveTo(MARGEM_X, yRodape - 8).lineTo(MARGEM_X + LARGURA, yRodape - 8).lineWidth(0.5).strokeColor(COR.borda).stroke();
    escrever(doc, "Indicadores Desk · chamados de Manutenção + Engenharia (sem cancelados)", MARGEM_X, yRodape, {
      tamanho: 7.5,
      cor: COR.suave,
      largura: LARGURA * 0.7,
    });
    escrever(doc, `Página ${i - start + 1} de ${count}`, MARGEM_X + LARGURA * 0.7, yRodape, {
      tamanho: 7.5,
      cor: COR.suave,
      largura: LARGURA * 0.3,
      alinhamento: "right",
    });
    doc.page.margins.bottom = margemOriginal;
  }
}

// Cria o documento A4, roda `desenhar(ctx)` e devolve Promise<Buffer> com o PDF completo.
// `textoCorrido` vai no topo das páginas 2+.
export function gerarDocumento({ titulo, textoCorrido, geradoEm, desenhar }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: TOPO, bottom: 841.89 - BASE, left: MARGEM_X, right: MARGEM_X },
      bufferPages: true,
      info: { Title: textoPdf(titulo), Author: "Indicadores Desk", CreationDate: geradoEm },
    });
    const partes = [];
    doc.on("data", (p) => partes.push(p));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);

    try {
      desenhar(criarContexto(doc));
      cabecalhosERodapes(doc, { textoCorrido });
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Pequenos múltiplos: um mini gráfico de barras por painel (ex.: um por tipo de chamado), lado a
// lado, `colunas` por linha. Cada painel tem a própria escala (rótulos de valor em cima das
// barras) e uma linha de resumo opcional. Legenda única no título.
//   paineis: [{ titulo, resumo?, cor?, grupos: [{ rotulo, valores: [n por série], destaque? }] }]
// ---------------------------------------------------------------------------------------------
export function pequenosMultiplos(ctx, { titulo, nota = null, series, paineis, colunas = 3, altura = 128 }) {
  const { doc } = ctx;
  if (!paineis.length) return;
  const ESPACO = 10;
  const largura = (LARGURA - (colunas - 1) * ESPACO) / colunas;
  const linhasPaineis = Math.ceil(paineis.length / colunas);
  garantirEspaco(ctx, 34 + Math.min(linhasPaineis, 1) * (altura + ESPACO));
  subtitulo(ctx, titulo, 0, { nota });

  // Legenda (canto direito, na linha do título).
  const legendaY = ctx.y - (nota ? 30 : 18);
  let lx = MARGEM_X + LARGURA;
  for (const item of [...series].reverse()) {
    doc.font("Helvetica").fontSize(8);
    lx -= doc.widthOfString(textoPdf(item.rotulo));
    escrever(doc, item.rotulo, lx, legendaY + 1, { tamanho: 8, cor: COR.texto });
    lx -= 12;
    doc.rect(lx, legendaY + 1.5, 8, 8).fill(item.cor);
    lx -= 12;
  }

  for (let l = 0; l < linhasPaineis; l += 1) {
    garantirEspaco(ctx, altura + ESPACO);
    const topoLinha = ctx.y;
    paineis.slice(l * colunas, l * colunas + colunas).forEach((p, i) => {
      const x = MARGEM_X + i * (largura + ESPACO);
      doc.roundedRect(x, topoLinha, largura, altura, 4).fillAndStroke(COR.fundo, COR.borda);
      doc.rect(x, topoLinha + 6, 3, 14).fill(p.cor ?? COR.marinho);
      escrever(doc, p.titulo, x + 9, topoLinha + 7, { fonte: "Helvetica-Bold", tamanho: 9, cor: COR.marinho, largura: largura - 14 });
      // Resumo em até 2 linhas (painéis estreitos quando há 4 ou 5 tipos).
      if (p.resumo) {
        doc.font("Helvetica").fontSize(6.5);
        quebrarLinhas(doc, textoPdf(p.resumo), largura - 14, 2).forEach((linha, li) => {
          escrever(doc, linha, x + 9, topoLinha + 19 + li * 8, { tamanho: 6.5, cor: COR.suave, largura: largura - 14 });
        });
      }

      const area = { x: x + 6, y: topoLinha + 44, w: largura - 12, h: altura - 44 - 16 };
      const base = area.y + area.h;
      const maximo = Math.max(1, ...p.grupos.flatMap((g) => g.valores));
      const n = Math.max(p.grupos.length, 1);
      const k = Math.max(series.length, 1);
      const grupo = area.w / n;
      const larguraBarra = Math.max(2, Math.min(14, (grupo * 0.8) / k - 1));
      const bloco = k * larguraBarra + (k - 1);
      p.grupos.forEach((g, gi) => {
        const centro = area.x + grupo * gi + grupo / 2;
        series.forEach((s, si) => {
          const v = g.valores[si] ?? 0;
          const h = (v / maximo) * (area.h - 9);
          const bx = centro - bloco / 2 + si * (larguraBarra + 1);
          if (h > 0) doc.rect(bx, base - h, larguraBarra, h).fill(s.cor);
          // Barras estreitas (semana inteira com 3 séries): só as séries com `rotuloSempre`
          // levam número, para os rótulos não se sobreporem.
          const estreita = larguraBarra < 4.2;
          if ((estreita ? s.rotuloSempre && v > 0 : larguraBarra >= 5 || v > 0)) {
            escrever(doc, numero(v), bx - 6, base - h - 7.5, {
              fonte: "Helvetica-Bold",
              tamanho: 5.8,
              cor: v > 0 ? COR.texto : "#CBD5E1",
              largura: larguraBarra + 12,
              alinhamento: "center",
            });
          }
        });
        escrever(doc, g.rotulo, centro - grupo / 2, base + 4, {
          fonte: g.destaque ? "Helvetica-Bold" : "Helvetica",
          tamanho: grupo < 20 ? 5.2 : 6.5,
          cor: COR.texto,
          largura: grupo,
          alinhamento: "center",
        });
      });
      doc.moveTo(area.x, base).lineTo(area.x + area.w, base).lineWidth(0.6).strokeColor("#94A3B8").stroke();
    });
    ctx.y = topoLinha + altura + ESPACO;
  }
  ctx.y += 6;
}
