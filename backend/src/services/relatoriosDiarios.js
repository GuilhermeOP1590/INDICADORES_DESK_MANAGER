// backend/src/services/relatoriosDiarios.js
// Relatórios enviados pelo Telegram: "abertura" (08h, pendências), "fechamento" (18h,
// abertos × fechados loja a loja) e "semanal" (sexta 14h, acumulado da semana). Só funções
// puras sobre chamados JÁ enriquecidos e filtrados pelo chamador (sem cancelados, só o setor
// Manutenção + Engenharia).
// Campos usados: cliente (loja), uf, DataCriacao, DataFinalizacao. Datas sempre como string
// "AAAA-MM-DD" (mesma convenção de fechamentoSemanal.js — nada de new Date("AAAA-MM-DD")).
import { isFinalizado } from "./indicadores.js";
import { somarDias } from "./fechamentoSemanal.js";

// Limites do Telegram: texto de uma mensagem e legenda (caption) de um documento.
export const LIMITE_MENSAGEM = 4096;
export const LIMITE_LEGENDA = 1024;

const SEM_LOJA = "Sem loja";
const SEM_UF = "Sem UF";
const DIAS_EVOLUCAO = 7;
const TOP_LOJAS = 5;
const TOP_MELHORES_LOJAS = 3;
const FUSO_BRASILIA = "America/Sao_Paulo";
export const NOMES_DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const SEGUNDA_FEIRA = 1;

// UFs com filial atendida pelos relatórios. Os consolidados do gerente só consideram chamados
// dessas UFs (SP não tem filial; chamados sem UF também ficam de fora) e sempre listam as duas,
// mesmo sem movimento.
export const UFS_RELATORIO = ["MG", "BA"];

// ---------------------------------------------------------------------------------------------
// Datas (Brasília)
// ---------------------------------------------------------------------------------------------

const formatadorBrasilia = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO_BRASILIA,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// "AAAA-MM-DD" de hoje em Brasília, independente do fuso do servidor (o Render roda em UTC:
// às 22h de Brasília ele já está no dia seguinte).
export function dataHojeBrasilia(agora = new Date()) {
  const partes = Object.fromEntries(formatadorBrasilia.formatToParts(agora).map((p) => [p.type, p.value]));
  return `${partes.year}-${partes.month}-${partes.day}`;
}

// Dia da semana de uma data "AAAA-MM-DD" (0 = domingo … 6 = sábado), sem depender de fuso.
export function diaDaSemana(data) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(data ?? "");
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
}

// Dia da semana de agora em Brasília (0 = domingo … 6 = sábado).
export function diaDaSemanaBrasilia(agora = new Date()) {
  return diaDaSemana(dataHojeBrasilia(agora));
}

// Movimento que a abertura reporta: "desde o último relatório". Os relatórios só saem de
// segunda a sexta, então na segunda o período é o fim de semana (sábado + domingo); nos outros
// dias, só ontem.
export function periodoAbertura(hoje) {
  const ontem = somarDias(hoje, -1);
  if (diaDaSemana(hoje) === SEGUNDA_FEIRA) return { inicio: somarDias(hoje, -2), fim: ontem, fimDeSemana: true };
  return { inicio: ontem, fim: ontem, fimDeSemana: false };
}

// Segunda-feira da semana de `hoje` (a própria data, se já for segunda).
export function inicioDaSemana(hoje) {
  const dia = diaDaSemana(hoje);
  return somarDias(hoje, -((dia + 6) % 7));
}

function diasEntre(inicio, fim) {
  const dias = [];
  for (let d = inicio; d <= fim; d = somarDias(d, 1)) dias.push(d);
  return dias;
}

function noPeriodo(data, inicio, fim) {
  return data !== null && data >= inicio && data <= fim;
}

// ---------------------------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------------------------

// parse_mode HTML do Telegram: só & < > precisam de escape no texto.
export function escaparHtml(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// "AAAA-MM-DD" → "dd/mm".
export function formatarData(data) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(data ?? "");
  return m ? `${m[3]}/${m[2]}` : "";
}

function diaCriacao(chamado) {
  const data = chamado.DataCriacao;
  if (!data || data === "0000-00-00") return null;
  return String(data).slice(0, 10);
}

function diaFechamento(chamado) {
  return isFinalizado(chamado) ? String(chamado.DataFinalizacao).slice(0, 10) : null;
}

function lojaDe(chamado) {
  return chamado.cliente || SEM_LOJA;
}

function ufDe(chamado) {
  return chamado.uf || SEM_UF;
}

function filtrarUf(chamados, uf) {
  return uf ? chamados.filter((c) => c.uf === uf) : chamados;
}

// Pendente no fim do dia `data`: já criado até esse dia e ainda não finalizado nele.
export function pendenteNoFimDe(chamado, data) {
  const criado = diaCriacao(chamado);
  if (!criado || criado > data) return false;
  const fechado = diaFechamento(chamado);
  return !fechado || fechado > data;
}

// Abertos/fechados por loja num período [inicio, fim] (um dia só quando fim é omitido);
// devolve só as lojas com movimento, por saldo crescente e depois nome.
function movimentoPorLoja(chamados, inicio, fim = inicio) {
  const porLoja = new Map();
  const linha = (loja) => {
    if (!porLoja.has(loja)) porLoja.set(loja, { loja, abertos: 0, fechados: 0, saldo: 0 });
    return porLoja.get(loja);
  };
  for (const c of chamados) {
    if (noPeriodo(diaCriacao(c), inicio, fim)) linha(lojaDe(c)).abertos += 1;
    if (noPeriodo(diaFechamento(c), inicio, fim)) linha(lojaDe(c)).fechados += 1;
  }
  return [...porLoja.values()]
    .map((l) => ({ ...l, saldo: l.fechados - l.abertos }))
    .sort((a, b) => a.saldo - b.saldo || a.loja.localeCompare(b.loja, "pt-BR"));
}

function contarPendentes(chamados) {
  return chamados.filter((c) => !isFinalizado(c)).length;
}

// ---------------------------------------------------------------------------------------------
// Relatórios (dados)
// ---------------------------------------------------------------------------------------------

// `limiteLojas` = quantas lojas entram em "Lojas com mais pendências" (5 no texto; o PDF pede mais).
export function buildAbertura(chamados, { hoje, uf = null, limiteLojas = TOP_LOJAS }) {
  const lista = filtrarUf(chamados, uf);
  const ontem = somarDias(hoje, -1);
  const periodo = periodoAbertura(hoje);
  const pendentesAgora = lista.filter((c) => !isFinalizado(c));

  const evolucao = [];
  for (let i = DIAS_EVOLUCAO - 1; i >= 0; i -= 1) {
    const data = somarDias(ontem, -i);
    evolucao.push({ data, pendentes: lista.filter((c) => pendenteNoFimDe(c, data)).length });
  }

  const porLoja = new Map();
  for (const c of pendentesAgora) porLoja.set(lojaDe(c), (porLoja.get(lojaDe(c)) ?? 0) + 1);
  const topLojas = [...porLoja.entries()]
    .map(([loja, pendentes]) => ({ loja, pendentes }))
    .sort((a, b) => b.pendentes - a.pendentes || a.loja.localeCompare(b.loja, "pt-BR"))
    .slice(0, limiteLojas);

  return {
    data: hoje,
    uf: uf || null,
    periodo,
    pendentes: pendentesAgora.length,
    abertosPeriodo: lista.filter((c) => noPeriodo(diaCriacao(c), periodo.inicio, periodo.fim)).length,
    fechadosPeriodo: lista.filter((c) => noPeriodo(diaFechamento(c), periodo.inicio, periodo.fim)).length,
    evolucao,
    topLojas,
  };
}

export function buildFechamento(chamados, { hoje, uf = null }) {
  const lista = filtrarUf(chamados, uf);
  const lojas = movimentoPorLoja(lista, hoje);
  const abertos = lista.filter((c) => diaCriacao(c) === hoje).length;
  const fechados = lista.filter((c) => diaFechamento(c) === hoje).length;

  return {
    data: hoje,
    uf: uf || null,
    abertos,
    fechados,
    saldo: fechados - abertos,
    pendentes: contarPendentes(lista),
    lojas,
    lojasAlerta: lojas.filter((l) => l.fechados < l.abertos),
  };
}

function agruparPorUf(chamados) {
  const porUf = new Map();
  for (const c of chamados) {
    const uf = ufDe(c);
    if (!porUf.has(uf)) porUf.set(uf, []);
    porUf.get(uf).push(c);
  }
  return porUf;
}

// Só as UFs do relatório (UFS_RELATORIO), cada uma presente mesmo sem chamados.
function agruparPorUfRelatorio(chamados) {
  const porUf = new Map(UFS_RELATORIO.map((uf) => [uf, []]));
  for (const [uf, lista] of agruparPorUf(chamados)) {
    if (porUf.has(uf)) porUf.set(uf, lista);
  }
  return porUf;
}

function somarCampos(linhas, campos) {
  const total = Object.fromEntries(campos.map((c) => [c, 0]));
  for (const l of linhas) {
    for (const campo of campos) total[campo] += l[campo];
  }
  return total;
}

// Visão do gerente: uma linha por UF (só MG e BA — UFS_RELATORIO). Na abertura o movimento considerado é o do período da
// abertura (ontem, ou sábado + domingo na segunda); no fechamento, o de hoje.
export function buildConsolidado(chamados, { hoje, tipo }) {
  const periodo = tipo === "abertura" ? periodoAbertura(hoje) : { inicio: hoje, fim: hoje, fimDeSemana: false };

  const linhas = [...agruparPorUfRelatorio(chamados).entries()]
    .map(([uf, lista]) => {
      const lojas = movimentoPorLoja(lista, periodo.inicio, periodo.fim);
      const abertos = lojas.reduce((s, l) => s + l.abertos, 0);
      const fechados = lojas.reduce((s, l) => s + l.fechados, 0);
      return {
        uf,
        abertos,
        fechados,
        saldo: fechados - abertos,
        pendentes: contarPendentes(lista),
        lojasAlerta: lojas.filter((l) => l.fechados < l.abertos).length,
      };
    })
    .sort((a, b) => b.pendentes - a.pendentes || a.uf.localeCompare(b.uf, "pt-BR"));

  const total = somarCampos(linhas, ["abertos", "fechados", "saldo", "pendentes", "lojasAlerta"]);
  return { data: hoje, tipo, periodo, porUf: linhas, total };
}

// Semana = segunda da semana de `hoje` até `hoje` (inclusive). Na sexta às 14h, a sexta entra
// parcial — é o retrato até aquele momento. `limiteMelhores` = quantas lojas entram em
// "Lojas que mais fecharam" (3 na mensagem de texto; o PDF pede mais).
export function buildSemanal(chamados, { hoje, uf = null, limiteMelhores = TOP_MELHORES_LOJAS }) {
  const lista = filtrarUf(chamados, uf);
  const inicio = inicioDaSemana(hoje);
  const fim = hoje;
  const vespera = somarDias(inicio, -1);

  const lojas = movimentoPorLoja(lista, inicio, fim);
  const abertos = lojas.reduce((s, l) => s + l.abertos, 0);
  const fechados = lojas.reduce((s, l) => s + l.fechados, 0);

  const dias = diasEntre(inicio, fim).map((data) => ({
    data,
    abertos: lista.filter((c) => diaCriacao(c) === data).length,
    fechados: lista.filter((c) => diaFechamento(c) === data).length,
  }));

  const melhoresLojas = lojas
    .filter((l) => l.fechados > 0)
    .sort((a, b) => b.fechados - a.fechados || a.loja.localeCompare(b.loja, "pt-BR"))
    .slice(0, limiteMelhores);

  return {
    uf: uf || null,
    inicio,
    fim,
    abertos,
    fechados,
    saldo: fechados - abertos,
    pendentesInicio: lista.filter((c) => pendenteNoFimDe(c, vespera)).length,
    pendentesAgora: contarPendentes(lista),
    dias,
    lojasAlerta: lojas.filter((l) => l.fechados < l.abertos),
    melhoresLojas,
  };
}

// Visão semanal do gerente: uma linha por UF (só MG e BA), ordenada por pendentes agora (desc).
export function buildConsolidadoSemanal(chamados, { hoje }) {
  const linhas = [...agruparPorUfRelatorio(chamados).entries()]
    .map(([uf, lista]) => {
      const s = buildSemanal(lista, { hoje, uf: null });
      return {
        uf,
        abertos: s.abertos,
        fechados: s.fechados,
        saldo: s.saldo,
        pendentesAgora: s.pendentesAgora,
        variacaoPendentes: s.pendentesAgora - s.pendentesInicio,
        lojasAlerta: s.lojasAlerta.length,
      };
    })
    .sort((a, b) => b.pendentesAgora - a.pendentesAgora || a.uf.localeCompare(b.uf, "pt-BR"));

  const total = somarCampos(linhas, ["abertos", "fechados", "saldo", "pendentesAgora", "variacaoPendentes", "lojasAlerta"]);
  return { inicio: inicioDaSemana(hoje), fim: hoje, porUf: linhas, total };
}

// ---------------------------------------------------------------------------------------------
// Evolução (PDFs): dia a dia da semana × semana anterior, e as últimas semanas
// ---------------------------------------------------------------------------------------------

// Quantas semanas entram em "Evolução das últimas semanas" do PDF semanal: a atual + 5 anteriores.
export const SEMANAS_EVOLUCAO = 6;

// Só os chamados das UFs do relatório (visão consolidada do gerente: MG + BA).
export function chamadosDasUfsRelatorio(chamados) {
  return chamados.filter((c) => UFS_RELATORIO.includes(c.uf));
}

// Taxa de fechamento em % (fechados / abertos), inteira; null quando não houve abertura.
export function taxaFechamento(abertos, fechados) {
  return abertos > 0 ? Math.round((fechados / abertos) * 100) : null;
}

// Pendentes no fim de `data`. Para hoje vale o "pendentes agora" (mesmo número dos cartões).
function pendentesNoFimDoDia(lista, data, hoje) {
  if (data === hoje) return contarPendentes(lista);
  return lista.filter((c) => pendenteNoFimDe(c, data)).length;
}

function movimentoDoDia(lista, data, hoje) {
  const abertos = lista.filter((c) => diaCriacao(c) === data).length;
  const fechados = lista.filter((c) => diaFechamento(c) === data).length;
  return {
    data,
    abertos,
    fechados,
    saldo: fechados - abertos,
    pendentes: pendentesNoFimDoDia(lista, data, hoje),
    taxa: taxaFechamento(abertos, fechados),
  };
}

function totalDosDias(dias) {
  const abertos = dias.reduce((s, d) => s + d.abertos, 0);
  const fechados = dias.reduce((s, d) => s + d.fechados, 0);
  return {
    abertos,
    fechados,
    saldo: fechados - abertos,
    pendentes: dias.length ? dias[dias.length - 1].pendentes : 0,
    taxa: taxaFechamento(abertos, fechados),
  };
}

// Evolução dia a dia da semana corrente, lado a lado com os MESMOS dias da semana anterior.
// Fechamento: de segunda até hoje. Abertura: até o último dia completo (fim do período da
// abertura) — na segunda, a semana anterior inteira (seg–dom), comparada com a retrasada.
// `uf` null = todos os chamados recebidos (o consolidado passa chamadosDasUfsRelatorio).
export function buildEvolucaoDiaria(chamados, { hoje, tipo = "fechamento", uf = null }) {
  const lista = filtrarUf(chamados, uf);
  const fim = tipo === "abertura" ? periodoAbertura(hoje).fim : hoje;
  const inicio = inicioDaSemana(fim);

  const dias = diasEntre(inicio, fim).map((data) => {
    const atual = movimentoDoDia(lista, data, hoje);
    const anterior = movimentoDoDia(lista, somarDias(data, -7), hoje);
    return { ...atual, anterior, diferencaFechados: atual.fechados - anterior.fechados };
  });

  const total = totalDosDias(dias);
  const totalAnterior = totalDosDias(dias.map((d) => d.anterior));
  return {
    uf: uf || null,
    tipo,
    inicio,
    fim,
    inicioAnterior: somarDias(inicio, -7),
    fimAnterior: somarDias(fim, -7),
    dias,
    total,
    totalAnterior,
    diferencaFechados: total.fechados - totalAnterior.fechados,
  };
}

// Evolução das últimas `semanas` semanas (seg–dom), da mais antiga para a atual. A atual vai de
// segunda até hoje e usa os pendentes de agora; as anteriores, os pendentes no fim do domingo.
export function buildEvolucaoSemanas(chamados, { hoje, uf = null, semanas = SEMANAS_EVOLUCAO }) {
  const lista = filtrarUf(chamados, uf);
  const inicioAtual = inicioDaSemana(hoje);
  const quantas = Math.max(1, Math.floor(semanas));

  const linhas = [];
  for (let i = quantas - 1; i >= 0; i -= 1) {
    const inicio = somarDias(inicioAtual, -7 * i);
    const atual = i === 0;
    const fim = atual ? hoje : somarDias(inicio, 6);
    const lojas = movimentoPorLoja(lista, inicio, fim);
    const abertos = lojas.reduce((s, l) => s + l.abertos, 0);
    const fechados = lojas.reduce((s, l) => s + l.fechados, 0);
    linhas.push({
      inicio,
      fim,
      atual,
      abertos,
      fechados,
      saldo: fechados - abertos,
      taxa: taxaFechamento(abertos, fechados),
      pendentesFim: atual ? contarPendentes(lista) : lista.filter((c) => pendenteNoFimDe(c, fim)).length,
      lojasAlerta: lojas.filter((l) => l.fechados < l.abertos).length,
    });
  }
  return { uf: uf || null, hoje, semanas: linhas };
}

// ---------------------------------------------------------------------------------------------
// Formatação (HTML do Telegram)
// ---------------------------------------------------------------------------------------------

function formatarSaldo(saldo) {
  if (saldo > 0) return `+${saldo}`;
  if (saldo < 0) return `−${Math.abs(saldo)}`;
  return "0";
}

function plural(n, singular, pluralTexto) {
  return `${n} ${n === 1 ? singular : pluralTexto}`;
}

function linhaSaudacao(nome) {
  return nome ? `Olá, ${escaparHtml(nome)}!` : null;
}

function linhaPainel(appUrl) {
  if (!appUrl) return null;
  const href = escaparHtml(appUrl).replace(/"/g, "&quot;");
  return `🔗 <a href="${href}">Abrir painel</a>`;
}

// Monta a mensagem garantindo o limite do Telegram: se a lista não couber, corta itens do fim
// e acrescenta "… e mais N <rótulo>". `antes`/`depois` são blocos de texto já prontos.
function montarComLimite({ antes, itens, depois, rotulo }) {
  // A lista vem colada ao último bloco de `antes` (o título dela); o rodapé, separado.
  const juntar = (linhasLista) =>
    [[antes, ...linhasLista].filter((p) => p).join("\n"), depois].filter((p) => p).join("\n\n");

  let texto = juntar(itens);
  if (texto.length <= LIMITE_MENSAGEM) return texto;

  let quantos = itens.length;
  while (quantos > 0) {
    quantos -= 1;
    const restantes = itens.length - quantos;
    texto = juntar([...itens.slice(0, quantos), `… e mais ${restantes} ${rotulo}`]);
    if (texto.length <= LIMITE_MENSAGEM) return texto;
  }
  // Último recurso (cabeçalho absurdamente grande): corte seco.
  return texto.slice(0, LIMITE_MENSAGEM);
}

function blocos(...partes) {
  return partes
    .map((p) => (Array.isArray(p) ? p.filter((l) => l !== null && l !== undefined).join("\n") : p))
    .filter((p) => p)
    .join("\n\n");
}

// "ontem (20/12)" ou "no fim de semana (sáb–dom)".
function rotuloPeriodo(periodo) {
  return periodo.fimDeSemana ? "no fim de semana (sáb–dom)" : `ontem (${formatarData(periodo.fim)})`;
}

export function formatarAbertura(r, { nome = null, appUrl = null } = {}) {
  const quando = rotuloPeriodo(r.periodo);
  const titulo = `<b>📋 Abertura do dia — ${formatarData(r.data)}${r.uf ? ` · ${escaparHtml(r.uf)}` : ""}</b>`;

  const antes = blocos(
    [titulo, linhaSaudacao(nome)],
    [
      `📋 Pendentes agora: <b>${r.pendentes}</b>`,
      `🆕 Abertos ${quando}: ${r.abertosPeriodo}`,
      `✅ Fechados ${quando}: ${r.fechadosPeriodo}`,
    ],
    ["📈 <b>Evolução dos pendentes (fim do dia)</b>", ...r.evolucao.map((e) => `${formatarData(e.data)}: ${e.pendentes}`)],
    r.topLojas.length ? "⚠️ <b>Lojas com mais pendências</b>" : "✅ Nenhuma loja com pendências."
  );

  return montarComLimite({
    antes,
    itens: r.topLojas.map((l) => `• ${escaparHtml(l.loja)} — ${l.pendentes}`),
    depois: linhaPainel(appUrl),
    rotulo: "lojas",
  });
}

export function formatarFechamento(r, { nome = null, appUrl = null } = {}) {
  const titulo = `<b>✅ Fechamento do dia — ${formatarData(r.data)}${r.uf ? ` · ${escaparHtml(r.uf)}` : ""}</b>`;
  const temAlerta = r.lojasAlerta.length > 0;

  const antes = blocos(
    [titulo, linhaSaudacao(nome)],
    [
      `🆕 Abertos hoje: <b>${r.abertos}</b>`,
      `✅ Fechados hoje: <b>${r.fechados}</b>`,
      `📈 Saldo do dia: <b>${formatarSaldo(r.saldo)}</b> (fechados − abertos)`,
      `📋 Pendentes agora: <b>${r.pendentes}</b>`,
    ],
    temAlerta
      ? `⚠️ <b>Lojas que fecharam menos do que abriram (${r.lojasAlerta.length})</b>`
      : "✅ Nenhuma loja fechou menos do que abriu hoje."
  );

  return montarComLimite({
    antes,
    itens: r.lojasAlerta.map((l) => `• ${escaparHtml(l.loja)} — abriu ${l.abertos}, fechou ${l.fechados}`),
    depois: linhaPainel(appUrl),
    rotulo: "lojas",
  });
}

export function formatarConsolidado(r, { nome = null, appUrl = null } = {}) {
  const ehAbertura = r.tipo === "abertura";
  let quando = "hoje";
  if (ehAbertura) quando = r.periodo?.fimDeSemana ? "no fim de semana (sáb–dom)" : "ontem";
  const titulo = ehAbertura
    ? `<b>📋 Abertura — consolidado por UF — ${formatarData(r.data)}</b>`
    : `<b>✅ Fechamento — consolidado por UF — ${formatarData(r.data)}</b>`;

  const linhaUf = (l) => {
    const alerta = l.lojasAlerta ? ` · ⚠️ ${plural(l.lojasAlerta, "loja", "lojas")}` : "";
    return `• <b>${escaparHtml(l.uf)}</b> — 📋 ${plural(l.pendentes, "pendente", "pendentes")} · 🆕 ${l.abertos} · ✅ ${l.fechados}${alerta}`;
  };

  const t = r.total;
  const antes = blocos(
    [titulo, linhaSaudacao(nome)],
    [
      `<b>Total</b>: 📋 ${plural(t.pendentes, "pendente", "pendentes")} · 🆕 ${plural(t.abertos, "aberto", "abertos")} ${quando} · ✅ ${plural(t.fechados, "fechado", "fechados")} ${quando} · saldo ${formatarSaldo(t.saldo)}`,
      t.lojasAlerta
        ? `⚠️ ${plural(t.lojasAlerta, "loja fechou menos do que abriu", "lojas fecharam menos do que abriram")} ${quando}`
        : `✅ Nenhuma loja fechou menos do que abriu ${quando}.`,
    ],
    r.porUf.length ? "<b>Por UF</b>" : "Nenhum chamado do setor."
  );

  return montarComLimite({
    antes,
    itens: r.porUf.map(linhaUf),
    depois: linhaPainel(appUrl),
    rotulo: "UFs",
  });
}

function formatarIntervalo(inicio, fim) {
  return inicio === fim ? formatarData(inicio) : `${formatarData(inicio)} a ${formatarData(fim)}`;
}

function fraseAlertaSemana(quantidade) {
  if (!quantidade) return "✅ Nenhuma loja fechou menos do que abriu na semana.";
  return quantidade === 1
    ? "⚠️ 1 loja fechou menos do que abriu na semana"
    : `⚠️ ${quantidade} lojas fecharam menos do que abriram na semana`;
}

export function formatarSemanal(r, { nome = null, appUrl = null } = {}) {
  const titulo = `<b>📊 Resumo da semana — ${formatarIntervalo(r.inicio, r.fim)}${r.uf ? ` · ${escaparHtml(r.uf)}` : ""}</b>`;
  const variacao = r.pendentesAgora - r.pendentesInicio;
  const temAlerta = r.lojasAlerta.length > 0;

  const antes = blocos(
    [titulo, linhaSaudacao(nome)],
    [
      `🆕 Abertos na semana: <b>${r.abertos}</b>`,
      `✅ Fechados na semana: <b>${r.fechados}</b>`,
      `📈 Saldo da semana: <b>${formatarSaldo(r.saldo)}</b> (fechados − abertos)`,
      `📋 Pendentes: ${r.pendentesInicio} no início → <b>${r.pendentesAgora}</b> agora (${formatarSaldo(variacao)})`,
    ],
    ["📅 <b>Dia a dia</b>", ...r.dias.map((d) => `${NOMES_DIAS[diaDaSemana(d.data)]} ${formatarData(d.data)}: 🆕 ${d.abertos} · ✅ ${d.fechados}`)],
    r.melhoresLojas.length
      ? ["🏆 <b>Lojas que mais fecharam</b>", ...r.melhoresLojas.map((l) => `• ${escaparHtml(l.loja)} — fechou ${l.fechados}`)]
      : null,
    temAlerta
      ? `⚠️ <b>Lojas que fecharam menos do que abriram na semana (${r.lojasAlerta.length})</b>`
      : fraseAlertaSemana(0)
  );

  return montarComLimite({
    antes,
    itens: r.lojasAlerta.map((l) => `• ${escaparHtml(l.loja)} — abriu ${l.abertos}, fechou ${l.fechados}`),
    depois: linhaPainel(appUrl),
    rotulo: "lojas",
  });
}

export function formatarConsolidadoSemanal(r, { nome = null, appUrl = null } = {}) {
  const titulo = `<b>📊 Resumo da semana — consolidado por UF — ${formatarIntervalo(r.inicio, r.fim)}</b>`;

  const linhaUf = (l) => {
    const alerta = l.lojasAlerta ? ` · ⚠️ ${plural(l.lojasAlerta, "loja", "lojas")}` : "";
    return `• <b>${escaparHtml(l.uf)}</b> — 📋 ${plural(l.pendentesAgora, "pendente", "pendentes")} (${formatarSaldo(l.variacaoPendentes)} na semana) · 🆕 ${l.abertos} · ✅ ${l.fechados}${alerta}`;
  };

  const t = r.total;
  const antes = blocos(
    [titulo, linhaSaudacao(nome)],
    [
      `<b>Total</b>: 📋 ${plural(t.pendentesAgora, "pendente", "pendentes")} (${formatarSaldo(t.variacaoPendentes)} na semana) · 🆕 ${plural(t.abertos, "aberto", "abertos")} · ✅ ${plural(t.fechados, "fechado", "fechados")} · saldo ${formatarSaldo(t.saldo)}`,
      fraseAlertaSemana(t.lojasAlerta),
    ],
    r.porUf.length ? "<b>Por UF</b>" : "Nenhum chamado do setor."
  );

  return montarComLimite({
    antes,
    itens: r.porUf.map(linhaUf),
    depois: linhaPainel(appUrl),
    rotulo: "UFs",
  });
}

// Legenda curta que acompanha o PDF semanal no Telegram (o detalhe está no PDF). `r` é o
// buildConsolidadoSemanal (gerente) ou o buildSemanal (supervisor).
export function formatarLegendaSemanal(r, { nome = null, appUrl = null, controle = null } = {}) {
  const consolidado = Array.isArray(r.porUf);
  const numeros = consolidado
    ? { abertos: r.total.abertos, fechados: r.total.fechados, pendentes: r.total.pendentesAgora }
    : { abertos: r.abertos, fechados: r.fechados, pendentes: r.pendentesAgora };
  let alvo = null;
  if (consolidado) alvo = UFS_RELATORIO.join(" + ");
  else if (r.uf) alvo = escaparHtml(r.uf);
  const titulo = `<b>📊 Resumo da semana — ${formatarIntervalo(r.inicio, r.fim)}${alvo ? ` · ${alvo}` : ""}</b>`;
  const corpo = `🆕 Abertos: <b>${numeros.abertos}</b> · ✅ Fechados: <b>${numeros.fechados}</b> · 📋 Pendentes agora: <b>${numeros.pendentes}</b>`;

  const evolucao = `📈 No PDF: espelho por tipo e evolução das últimas ${SEMANAS_EVOLUCAO} semanas.`;
  if (controle?.resumo) return montarLegenda({ titulo, corpo: [...linhasResumo(controle.resumo), evolucao], nome, appUrl });
  return montarLegenda({ titulo, corpo: [corpo, ...linhasControle(controle, "na semana"), evolucao], nome, appUrl });
}

// Atualização breve: os bullets de controleRelatorios.js#buildResumo, um por linha, com emoji.
const EMOJI_RESUMO = { movimento: "📊", pendentes: "📋", tipoPrincipal: "🔧", tipos: "🗂️", loja: "🏪", criticos: "🚨" };
function linhasResumo(resumo) {
  return resumo.map((i) => `${EMOJI_RESUMO[i.chave] ?? "•"} ${escaparHtml(i.texto)}`);
}

// Linhas de controle da legenda (loja líder de abertura e críticos), a partir de
// controleRelatorios.js#resumoControle — `controle` null/ausente = sem essas linhas.
function linhasControle(controle, quando) {
  if (!controle) return [];
  const linhas = [];
  const l = controle.lider;
  if (l) {
    const empate = controle.empatadas > 1 ? `, empatada com mais ${controle.empatadas - 1}` : "";
    const pct = String(l.percentual).replace(".", ",");
    linhas.push(`🏪 Loja que mais abriu ${quando}: <b>${escaparHtml(l.loja)}</b> (${plural(l.abertos, "chamado", "chamados")}, ${pct}%${empate})`);
  }
  const c = controle.criticos;
  if (c) {
    const niveis = (controle.niveis ?? [1, 2]).join(" e ");
    linhas.push(
      c.total
        ? `🚨 Críticos (SLA ${niveis}) abertos ${quando}: <b>${c.total}</b> (${c.emAberto} em aberto)`
        : `✅ Nenhum chamado crítico (SLA ${niveis}) aberto ${quando}.`
    );
  }
  return linhas;
}

function montarLegenda({ titulo, corpo, nome, appUrl }) {
  const anexo = "📎 Detalhes no PDF anexo.";
  const completo = [titulo, linhaSaudacao(nome), ...corpo, anexo, linhaPainel(appUrl)].filter((l) => l).join("\n");
  if (completo.length <= LIMITE_LEGENDA) return completo;
  // Longa demais (nome de loja enorme…): tira linhas do corpo, do fim para o começo.
  for (let n = corpo.length - 1; n >= 1; n -= 1) {
    const menor = [titulo, linhaSaudacao(nome), ...corpo.slice(0, n), anexo, linhaPainel(appUrl)].filter((l) => l).join("\n");
    if (menor.length <= LIMITE_LEGENDA) return menor;
  }
  // Nome ou URL absurdamente grandes: fica só o essencial.
  return [titulo, ...corpo, anexo].join("\n").slice(0, LIMITE_LEGENDA);
}

// Legenda curta que acompanha o PDF de abertura/fechamento no Telegram. `r` é o
// buildConsolidado (gerente: só MG + BA) ou o buildAbertura/buildFechamento (supervisor).
export function formatarLegendaDiaria(r, { nome = null, appUrl = null, controle = null } = {}) {
  const consolidado = Array.isArray(r.porUf);
  const ehAbertura = consolidado ? r.tipo === "abertura" : Boolean(r.periodo);
  let alvo = null;
  if (consolidado) alvo = UFS_RELATORIO.join(" + ");
  else if (r.uf) alvo = escaparHtml(r.uf);
  const titulo = ehAbertura
    ? `<b>📋 Abertura do dia — ${formatarData(r.data)}${alvo ? ` · ${alvo}` : ""}</b>`
    : `<b>✅ Fechamento do dia — ${formatarData(r.data)}${alvo ? ` · ${alvo}` : ""}</b>`;

  let numeros;
  if (consolidado) {
    numeros = { ...r.total, alerta: r.total.lojasAlerta };
  } else if (ehAbertura) {
    numeros = {
      abertos: r.abertosPeriodo,
      fechados: r.fechadosPeriodo,
      saldo: r.fechadosPeriodo - r.abertosPeriodo,
      pendentes: r.pendentes,
      alerta: null,
    };
  } else {
    numeros = { abertos: r.abertos, fechados: r.fechados, saldo: r.saldo, pendentes: r.pendentes, alerta: r.lojasAlerta.length };
  }

  const corpo = [];
  if (ehAbertura) {
    const quando = rotuloPeriodo(r.periodo ?? periodoAbertura(r.data));
    corpo.push(`📋 Pendentes agora: <b>${numeros.pendentes}</b>`);
    corpo.push(`🆕 Abertos ${quando}: <b>${numeros.abertos}</b> · ✅ Fechados: <b>${numeros.fechados}</b> · saldo ${formatarSaldo(numeros.saldo)}`);
  } else {
    corpo.push(`🆕 Abertos hoje: <b>${numeros.abertos}</b> · ✅ Fechados hoje: <b>${numeros.fechados}</b> · saldo <b>${formatarSaldo(numeros.saldo)}</b>`);
    corpo.push(`📋 Pendentes agora: <b>${numeros.pendentes}</b>`);
  }
  if (numeros.alerta !== null && numeros.alerta !== undefined) {
    corpo.push(
      numeros.alerta
        ? `⚠️ ${plural(numeros.alerta, "loja fechou menos do que abriu", "lojas fecharam menos do que abriram")}`
        : "✅ Nenhuma loja fechou menos do que abriu."
    );
  }
  if (controle?.resumo) {
    const alerta = numeros.alerta ? [corpo[corpo.length - 1]] : [];
    corpo.length = 0;
    corpo.push(...linhasResumo(controle.resumo), ...alerta);
    corpo.push("📈 No PDF: espelho por tipo, críticos dia a dia e evolução da semana.");
    return montarLegenda({ titulo, corpo, nome, appUrl });
  }
  corpo.push(...linhasControle(controle, ehAbertura ? rotuloPeriodo(r.periodo ?? periodoAbertura(r.data)) : "hoje"));
  corpo.push("📈 No PDF: evolução dia a dia da semana × semana anterior.");
  return montarLegenda({ titulo, corpo, nome, appUrl });
}
