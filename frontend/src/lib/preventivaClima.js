// frontend/src/lib/preventivaClima.js
// Regras puras da Preventiva Climatização (aba PCM). Sem React, sem DOM, sem estado global e sem
// mutar o que recebe. Contrato: docs/superpowers/specs/2026-12-29-preventiva-climatizacao-contrato.md
//
// ─── CONTEXTO ────────────────────────────────────────────────────────────────────────────────
// ctx = { hoje, config, lojas, registros, chamados } = a resposta de GET /pcm/climatizacao, sem
// adaptação. Datas em ISO "AAAA-MM-DD", meses em "AAAA-MM", tipos "C" | "A" (sempre nesta ordem).
// filtros = { busca, uf, tipo, resp } (todos opcionais; "" = sem filtro). Buscando UMA loja, o
// filtro de responsável é ignorado em calendário, mapa, lista e resumo (ver resolverFiltros).
//
// ─── FONTE ÚNICA DAS CONTAGENS ───────────────────────────────────────────────────────────────
// Estado = situação de um ciclo em aberto da loja (estadosDaLoja). C e A viram UM estado quando
//   estão na mesma programação ou têm o mesmo prazo.
//   { tipos, sit, prog, limite, proxima, falta, ultima, pend, prazoVencido, porTipo, mantidas }
//   sit: vencida | vence | sem-execucao | parcial | programada | em-dia | pausada
//   limite = prazo do ciclo; proxima = data programada ou o limite; falta = dias até `proxima`;
//   pend = { meta, ate, faltam, reg } se há parcial; mantidas = programações de loja pausada.
// Item = marca no calendário/mapa/lista. Cada estado com data gera exatamente UM item aberto.
//   { chave, loja, lojaId, tipos, letra, data, situacao, registro, limite, prazoVencido, conferir,
//     parcial, estado }
//   situacao: realizada | programada | prevista (prazo futuro, FALTA PROGRAMAR) | vencida |
//             pausada | projecao (ciclos seguintes, até 12 meses à frente)
// Contagens (contarItens): { realizadas, programadas, aProgramar, vencidas, pausadas, previstas,
//   aFazer, conferir, parciais }. aProgramar = situacao "prevista"; previstas = "projecao";
//   aFazer = programadas + aProgramar + vencidas. Pausadas e projeções nunca entram em aFazer.
//
// ─── EXPORTAÇÕES ─────────────────────────────────────────────────────────────────────────────
// Constantes: TIPOS, NOME_TIPO, CONFIG_PADRAO, SITUACAO_ESTADO, SITUACAO_ITEM, SITUACOES_MAPA,
//   SITUACOES_LISTA, SEMANA, MESES, MESES_CURTOS, MAX_REGISTROS
// Datas: dataValida(iso), diasEntre(de, ate), somarDias(iso, n), somarMeses(iso, n),
//   mesMais(mes, n), diaDaSemana(iso), feriado(iso), ehFimDeSemana(iso), ehDiaUtil(iso),
//   proximoDiaUtil(iso), dataSugerida(limite, hoje), gradeDoMes(mes)
// Textos: dataBr(iso), mesPorExtenso(mes), plural(n, um, varios), textoPrazo(dias),
//   nomesTipos(tipos), textoParcial(pend), textoPendencia(ctx, lojaId, tipos),
//   notasDoCiclo(ctx, registro), notaDoPrazo(item, hoje), normalizar(texto)
// Dinheiro e telefone: lerReais(texto) -> número | null (em branco) | NaN (inválido),
//   formatarReais(valor), textoCampoReais(valor), somaCusto(custo, tipos), custoDoRegistro(r),
//   textoCusto(soma), totalizarCustos(registros, tipo?), mascararTelefone(texto),
//   telefoneValido(texto)
// Loja, ciclo e estado: lojaPorId(ctx, id), registroPorId(ctx, id), lojaAtiva(loja),
//   tiposDaLoja(loja), totalMaquinas(maq), realizadasDaLoja(ctx, lojaId) (recente primeiro),
//   abertasDaLoja(ctx, lojaId), ciclo(ctx, lojaId, tipo, { ate }?), estadoDoTipo(ctx, loja, tipo),
//   estadosDaLoja(ctx, loja), estadoSemData(estado), limiteMaquinas(ctx, { lojaId, tipo,
//   registroId?, data? }) -> { maximo, meta, pend }
// Itens e contagens: resolverFiltros(ctx, filtros), itensDaLoja(ctx, loja),
//   itensCalendario(ctx, filtros), contarItens(itens), resumoDoMes(itens, mes),
//   inicioDaJanela(ctx, deslocamento?, mes?), faixaDeMeses(itens, inicio, quantidade?),
//   itensDoDia(itens, data), pendentesAnteriores(itens, mes), lojasSemData(ctx, filtros),
//   lojasPausadas(ctx, filtros), linhasMapa(ctx, filtros + { situacao }),
//   listaProgramacoes(ctx, filtros + { situacao }), resumoGeral(ctx, filtros),
//   linhaDoTempo(ctx, lojaId, { maxRealizadas }?)
//   Na lista, `item.registro` é null nas vencidas ainda sem programação (situações vencida/todas).
// Histórico: filtrarHistorico(ctx, { busca, uf, tipo, resp, de, ate }) -> [{ registro, loja }],
//   totaisHistorico(linhas, tipo?), periodoHistorico("mes" | "ano" | "", hoje), anosHistorico(ctx)
// Apoio aos formulários: responsaveis(ctx), telefoneConhecido(ctx, nome),
//   telefoneParaNome(ctx, nome, registro), responsavelSugerido(ctx, lojaId, tipos), sugestaoProgramacao(ctx, lojaId, tipos),
//   pedeConferencia(ctx, registro), avisosData(ctx, dados), avisosChamado(ctx, dados),
//   candidatosLote(ctx, filtros), avisosLote(ctx, { resp, itens }), efeitoDias(ctx, config),
//   previaConclusao(ctx, { registroId | lojaId, data, maq })
// Operações: devolvem { erros, corpo, ...extras }. Com erros, corpo = null e
//   erros = [{ campo, mensagem }]. Sem erros, `corpo` vai direto para salvarPreventivaClima
//   (corpo = {} quando não há nada para gravar). O último parâmetro { novoId } permite repetir o mesmo id.
//   Custos e quantidades aceitam número ou o texto digitado; custo em branco vira null.
//   criarProgramacao(ctx, { lojaId, tipos, maq?, data, resp, tel, chamado?, custo?, obs? })
//   editarProgramacao(ctx, id, { ...campos alterados, motivo? })
//   remarcarProgramacao(ctx, id, { data, motivo? })
//   cancelarProgramacao(ctx, id)
//   concluirProgramacao(ctx, id, { data, maq, custo?, chamado?, obs?, resp?, tel? })
//      -> extras { completas, parciais, naoAtendidas, restanteId }
//   corrigirRealizada(ctx, id, { data, maq, custo?, chamado?, obs?, resp?, tel? })
//   registrarFeita(ctx, { lojaId, data, maq, custo?, chamado?, obs?, resp?, tel? })
//   conferirNaoFeita(ctx, id, { data?, motivo?, chamado?, obs? })
//   encerrarRestante(ctx, lojaId, tipo, motivo) -> extra { proxima }
//   vincularChamado(ctx, id, chamado)
//   programarVarias(ctx, { resp, tel, itens: [{ chave, lojaId, tipos, data }] }) -> extra { meses }
//   salvarCadastro(ctx, [{ id, maq?: { C, A }, ultima?, incluida?, aceitaC? }])
//   pausarLoja(ctx, lojaId, { motivo, retorno?, programacoes?: "manter" | "cancelar" })
//   reativarLoja(ctx, lojaId, { data?, resp?, tel?, motivo? })  (sem data = definir depois)
//   salvarDias(ctx, { C: { per, aviso }, A: { per, aviso } })
//   aplicarSalvos(ctx, resposta) -> ctx novo com a resposta de /salvar (ou um corpo) aplicada
// Campos dos erros: loja, tipos, maq-C, maq-A, maqs, data, resp, tel, chamado, custo-C-mo,
//   custo-C-mat, custo-A-mo, custo-A-mat, obs, motivo, retorno, programacoes, per-C, aviso-C...,
//   itens, `data-<chave>` (lote), `<id da loja>-C|A|ultima|incluida|aceitaC` (cadastro).

export const TIPOS = ["C", "A"];
export const NOME_TIPO = { C: "Climatizador", A: "Ar-condicionado" };
export const CONFIG_PADRAO = { C: { per: 90, aviso: 15 }, A: { per: 90, aviso: 15 } };
export const MAX_REGISTROS = 500; // teto do servidor por chamada (registros e, à parte, lojas)

const MESES_PROJECAO = 12;
const CUSTO_MAXIMO = 10_000_000;
const LIMITE_TEXTO = { resp: 120, tel: 40, obs: 1000, motivo: 500 }; // iguais aos do servidor
const MAX_HISTORICO = 200; // mudanças de data por registro e pausas por loja

// `ordem`: mais urgente primeiro no mapa.
export const SITUACAO_ESTADO = {
  vencida: { rotulo: "Vencida", ordem: 0 },
  vence: { rotulo: "Vence em breve", ordem: 1 },
  "sem-execucao": { rotulo: "Sem execução", ordem: 2 },
  parcial: { rotulo: "Parcial", ordem: 2 },
  programada: { rotulo: "Programada", ordem: 3 },
  "em-dia": { rotulo: "Em dia", ordem: 4 },
  pausada: { rotulo: "Pausada", ordem: 9 },
};

export const SITUACAO_ITEM = {
  vencida: { rotulo: "Vencida", ordem: 1 },
  programada: { rotulo: "Programada", ordem: 2 },
  prevista: { rotulo: "Falta programar", ordem: 3 },
  realizada: { rotulo: "Realizada", ordem: 4 },
  projecao: { rotulo: "Prevista", ordem: 5 },
  pausada: { rotulo: "Loja pausada", ordem: 6 },
};

// Opções dos filtros de situação: [valor, rótulo].
export const SITUACOES_MAPA = [
  ["", "Todas as situações"],
  ["vencida", "Vencida"],
  ["vence", "Vence em breve"],
  ["sem-data", "Sem data"],
  ["programada", "Programada"],
  ["em-dia", "Em dia"],
  ["parcial", "Parcial, faltam máquinas"],
  ["conferir", "Chamado fechado, conferir"],
  ["pausada", "Pausada"],
];
export const SITUACOES_LISTA = [
  ["abertas", "Em aberto"],
  ["programada", "Programada"],
  ["vencida", "Vencida"],
  ["conferir", "Chamado fechado, conferir"],
  ["parcial", "Parcial, faltam máquinas"],
  ["pausada", "Loja pausada"],
  ["todas", "Todas as situações"],
];

/* ═════════════════════════════════ Datas ═════════════════════════════════ */

const MS_POR_DIA = 86_400_000;
export const SEMANA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
export const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

// Tudo em UTC para não sofrer com fuso/horário de verão.
function paraMs(iso) {
  const [ano, mes, dia] = iso.split("-").map(Number);
  return Date.UTC(ano, mes - 1, dia);
}

function paraIso(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// Data que existe de verdade (30/02 não passa), entre 2000 e 2100 como no servidor.
export function dataValida(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  if (iso < "2000-01-01" || iso > "2100-12-31") return false;
  const ms = paraMs(iso);
  return !Number.isNaN(ms) && paraIso(ms) === iso;
}

export function diasEntre(de, ate) {
  return Math.round((paraMs(ate) - paraMs(de)) / MS_POR_DIA);
}

export function somarDias(iso, n) {
  return paraIso(paraMs(iso) + n * MS_POR_DIA);
}

// 31/01 + 1 mês = último dia de fevereiro.
export function somarMeses(iso, n) {
  const [ano, mes, dia] = iso.split("-").map(Number);
  const primeiro = new Date(Date.UTC(ano, mes - 1 + n, 1));
  const ultimoDia = new Date(Date.UTC(primeiro.getUTCFullYear(), primeiro.getUTCMonth() + 1, 0)).getUTCDate();
  return paraIso(Date.UTC(primeiro.getUTCFullYear(), primeiro.getUTCMonth(), Math.min(dia, ultimoDia)));
}

export function mesMais(mes, n) {
  return somarMeses(`${mes}-01`, n).slice(0, 7);
}

export function diaDaSemana(iso) {
  return new Date(paraMs(iso)).getUTCDay(); // 0 = domingo
}

const FERIADOS_FIXOS = {
  "01-01": "Confraternização Universal",
  "04-21": "Tiradentes",
  "05-01": "Dia do Trabalho",
  "09-07": "Independência",
  "10-12": "Nossa Senhora Aparecida",
  "11-02": "Finados",
  "11-15": "Proclamação da República",
  "11-20": "Consciência Negra",
  "12-25": "Natal",
};

// Domingo de Páscoa pelo algoritmo gregoriano anônimo (Meeus/Jones/Butcher).
function pascoa(ano) {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return paraIso(Date.UTC(ano, mes - 1, dia));
}

// Nome do feriado nacional, ou "".
export function feriado(iso) {
  if (iso === somarDias(pascoa(Number(iso.slice(0, 4))), -2)) return "Sexta-feira Santa";
  return FERIADOS_FIXOS[iso.slice(5)] ?? "";
}

export function ehFimDeSemana(iso) {
  return [0, 6].includes(diaDaSemana(iso));
}

export function ehDiaUtil(iso) {
  return !ehFimDeSemana(iso) && !feriado(iso);
}

export function proximoDiaUtil(iso) {
  let dia = somarDias(iso, 1);
  while (!ehDiaUtil(dia)) dia = somarDias(dia, 1);
  return dia;
}

// Data para programar: o prazo, ou o dia útil anterior; se já ficou para trás, o próximo dia útil.
export function dataSugerida(limite, hoje) {
  if (limite < hoje) return proximoDiaUtil(hoje);
  let dia = limite;
  while (!ehDiaUtil(dia)) dia = somarDias(dia, -1);
  return dia < hoje ? proximoDiaUtil(hoje) : dia;
}

// Semanas de segunda a domingo; null = dia de outro mês.
export function gradeDoMes(mes) {
  const primeiro = `${mes}-01`;
  const total = diasEntre(primeiro, `${mesMais(mes, 1)}-01`);
  const dias = [
    ...Array((diaDaSemana(primeiro) + 6) % 7).fill(null),
    ...Array.from({ length: total }, (_, i) => somarDias(primeiro, i)),
  ];
  while (dias.length % 7) dias.push(null);
  return Array.from({ length: dias.length / 7 }, (_, i) => dias.slice(i * 7, i * 7 + 7));
}

/* ═════════════════════════════════ Textos ═════════════════════════════════ */

export function dataBr(iso) {
  return iso ? iso.split("-").reverse().join("/") : "";
}

export function mesPorExtenso(mes) {
  return `${MESES[Number(mes.slice(5)) - 1]} de ${mes.slice(0, 4)}`;
}

export function plural(n, um, varios) {
  return `${n} ${n === 1 ? um : varios}`;
}

export function textoPrazo(dias) {
  if (dias === 0) return "hoje";
  return dias < 0 ? `venceu há ${plural(-dias, "dia", "dias")}` : `em ${plural(dias, "dia", "dias")}`;
}

export function nomesTipos(tipos) {
  return tipos.map((t) => NOME_TIPO[t]).join(" e ");
}

export function normalizar(texto) {
  return String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

export function textoParcial(pend) {
  return `${pend.ate} de ${pend.meta} feitas, ${pend.faltam === 1 ? "falta" : "faltam"} ${pend.faltam}`;
}

// O que falta nos tipos de uma programação ou previsão; "" se não há parcial.
export function textoPendencia(ctx, lojaId, tipos) {
  return tipos
    .map((t) => [t, ciclo(ctx, lojaId, t).pend])
    .filter(([, pend]) => pend)
    .map(([t, pend]) => `${tipos.length > 1 ? `${NOME_TIPO[t]}: ` : ""}${textoParcial(pend)}`)
    .join(". ");
}

// O que aconteceu com o ciclo numa preventiva realizada: parcial, completada ou encerrada.
export function notasDoCiclo(ctx, registro) {
  if (registro.status !== "realizada") return [];
  return registro.tipos.flatMap((t) => {
    const info = ciclo(ctx, registro.lojaId, t).info[registro.id];
    if (!info || info.meta <= registro.maq[t]) return [];
    let nota = `${NOME_TIPO[t]}: ${info.ate} de ${info.meta} feitas${info.ate >= info.meta ? ", completou" : ""}.`;
    if (info.enc) {
      nota += ` Restante encerrado em ${dataBr(info.enc.em)}, ${plural(info.enc.faltaram, "máquina não feita", "máquinas não feitas")}. Motivo: ${info.enc.motivo}`;
    }
    return [nota];
  });
}

// "prazo venceu em dd/mm" (já passou) ou "prazo era dd/mm" (programada para depois do prazo).
export function notaDoPrazo(item, hoje) {
  if (!item.limite || item.situacao !== "programada" || item.data <= item.limite) return "";
  const diaMes = dataBr(item.limite).slice(0, 5);
  return item.limite < hoje ? `prazo venceu em ${diaMes}` : `prazo era ${diaMes}`;
}

/* ═══════════════════════════ Dinheiro e telefone ═══════════════════════════ */

// "1.250,00" -> 1250; "" -> null (não informado); "0" -> 0 (sem custo); inválido -> NaN.
export function lerReais(texto) {
  if (texto === null || texto === undefined) return null;
  if (typeof texto === "number") return texto;
  const limpo = String(texto).replace(/R\$|\s/g, "");
  if (!limpo) return null;
  if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(limpo)) return NaN;
  return Number(limpo.replace(/\./g, "").replace(",", "."));
}

export function formatarReais(valor) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
}

// Valor de volta para o campo de digitação (null = em branco).
export function textoCampoReais(valor) {
  if (valor === null || valor === undefined) return "";
  return valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const centavos = (valor) => Math.round(valor * 100) / 100;

// nada = nenhum campo informado; parcial = só parte informada; faltam = campos em branco.
export function somaCusto(custo, tipos) {
  const campos = tipos.flatMap((t) => [custo?.[t]?.mo ?? null, custo?.[t]?.mat ?? null]);
  const informados = campos.filter((v) => v !== null);
  const soma = (chave) => centavos(tipos.reduce((total, t) => total + (custo?.[t]?.[chave] ?? 0), 0));
  return {
    total: centavos(informados.reduce((a, b) => a + b, 0)),
    mo: soma("mo"),
    mat: soma("mat"),
    faltam: campos.length - informados.length,
    nada: informados.length === 0,
    parcial: informados.length > 0 && informados.length < campos.length,
  };
}

export function custoDoRegistro(registro) {
  return somaCusto(registro.custo, registro.tipos);
}

export function textoCusto(soma) {
  if (soma.nada) return "não informado";
  return `${formatarReais(soma.total)}${soma.parcial ? " (parcial)" : ""}`;
}

// Com `tipo`, soma só o custo daquele tipo. `ini` (data vinda do cadastro) não conta em semCusto.
export function totalizarCustos(registros, tipo = "") {
  const totais = { quantidade: registros.length, mo: 0, mat: 0, total: 0, semCusto: 0, custoParcial: 0, comCusto: 0 };
  for (const registro of registros) {
    const soma = somaCusto(registro.custo, tipo ? [tipo] : registro.tipos);
    totais.mo += soma.mo;
    totais.mat += soma.mat;
    totais.total += soma.total;
    if (!soma.nada) totais.comCusto += 1;
    else if (!registro.ini) totais.semCusto += 1;
    if (soma.parcial) totais.custoParcial += 1;
  }
  for (const chave of ["mo", "mat", "total"]) totais[chave] = centavos(totais[chave]);
  return totais;
}

function digitosTelefone(texto) {
  const digitos = String(texto ?? "").replace(/\D/g, "");
  return digitos.length > 11 && digitos.startsWith("55") ? digitos.slice(2) : digitos;
}

export function mascararTelefone(texto) {
  const d = digitosTelefone(texto).slice(0, 11);
  if (d.length < 3) return d;
  const numero = d.slice(2);
  const corte = d.length > 10 ? 5 : 4;
  return `(${d.slice(0, 2)}) ${numero.length > 4 ? `${numero.slice(0, corte)}-${numero.slice(corte)}` : numero}`;
}

export function telefoneValido(texto) {
  return [10, 11].includes(digitosTelefone(texto).length);
}

/* ═════════════════════════ Lojas, ciclo e estado ═════════════════════════ */

const mesmoId = (a, b) => String(a) === String(b);
const ordenarTipos = (tipos) => TIPOS.filter((t) => tipos.includes(t));
const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
const configDe = (ctx, t) => ctx.config?.[t] ?? CONFIG_PADRAO[t];

export function lojaPorId(ctx, id) {
  return ctx.lojas.find((l) => mesmoId(l.id, id)) ?? null;
}

export function registroPorId(ctx, id) {
  return ctx.registros.find((r) => r.id === id) ?? null;
}

const aceitaTipo = (loja, t) => t === "A" || !!loja.aceitaC;

// Tipos com máquinas cadastradas.
export function tiposDaLoja(loja) {
  return TIPOS.filter((t) => aceitaTipo(loja, t) && (loja.maq?.[t] ?? 0) > 0);
}

export function totalMaquinas(maq) {
  return (maq?.C ?? 0) + (maq?.A ?? 0);
}

// Só estas entram em calendário, mapa, resumo e lista.
export function lojaAtiva(loja) {
  return !!loja.incluida && tiposDaLoja(loja).length > 0;
}

// Desempate no mesmo dia: a data do cadastro vem antes; o que ainda não foi gravado vem por último.
function compararVisitas(a, b) {
  return (
    a.data.localeCompare(b.data) ||
    Number(!!b.ini) - Number(!!a.ini) ||
    (a.criadoEm ?? "~").localeCompare(b.criadoEm ?? "~") ||
    String(a.id).localeCompare(String(b.id))
  );
}

export function realizadasDaLoja(ctx, lojaId) {
  return ctx.registros
    .filter((r) => mesmoId(r.lojaId, lojaId) && r.status === "realizada")
    .sort((a, b) => compararVisitas(b, a));
}

export function abertasDaLoja(ctx, lojaId) {
  return ctx.registros
    .filter((r) => mesmoId(r.lojaId, lojaId) && r.status === "programada")
    .sort((a, b) => a.data.localeCompare(b.data));
}

const abertaDoTipo = (ctx, lojaId, t) => abertasDaLoja(ctx, lojaId).find((r) => r.tipos.includes(t)) ?? null;

// Um ciclo fecha quando todas as máquinas do tipo foram feitas (em uma ou mais visitas) ou quando o
// restante é encerrado com motivo. A visita que fecha é a `ultima`: a próxima conta dela.
// Uma visita só completa o ciclo anterior se couber no que faltava; maior que isso, é ciclo novo.
// Assim, corrigir uma visita antiga para menos não "gasta" as máquinas das visitas seguintes.
// `ate` (opcional) considera só as visitas até aquela data.
export function ciclo(ctx, lojaId, tipo, { ate } = {}) {
  const visitas = realizadasDaLoja(ctx, lojaId)
    .reverse()
    .filter((r) => r.tipos.includes(tipo) && (!ate || r.data <= ate));
  const ciclos = [];
  const info = {};
  let aberto = null;
  let ultima = null;

  for (const visita of visitas) {
    const feitas = visita.maq[tipo];
    if (!aberto || feitas > aberto.meta - aberto.ate) {
      aberto = { meta: visita.meta?.[tipo] ?? feitas, ate: 0, visitas: [] };
      ciclos.push(aberto);
    }
    aberto.ate += feitas;
    aberto.visitas.push(visita);
    const enc = visita.enc?.[tipo] ?? null;
    info[visita.id] = { meta: aberto.meta, ate: aberto.ate, enc };
    if (aberto.ate >= aberto.meta || enc) {
      ultima = visita;
      aberto = null;
    }
  }

  const pend = aberto
    ? { meta: aberto.meta, ate: aberto.ate, faltam: aberto.meta - aberto.ate, reg: aberto.visitas.at(-1) }
    : null;
  return { ultima, pend, info, ciclos };
}

export function estadoDoTipo(ctx, loja, tipo) {
  const { ultima, pend } = ciclo(ctx, loja.id, tipo);
  const { per, aviso } = configDe(ctx, tipo);
  const prog = abertaDoTipo(ctx, loja.id, tipo);
  const limite = ultima ? somarDias(ultima.data, per) : null;
  const proxima = prog ? prog.data : limite;

  let sit;
  if (loja.pausa) sit = "pausada";
  else if (prog) sit = prog.data < ctx.hoje ? "vencida" : "programada";
  else if (!limite) sit = pend ? "parcial" : "sem-execucao";
  else if (limite < ctx.hoje) sit = "vencida";
  else if (diasEntre(ctx.hoje, limite) <= aviso) sit = "vence";
  else sit = pend ? "parcial" : "em-dia";

  return {
    tipo, tipos: [tipo], sit, prog, limite, proxima, ultima, pend,
    falta: proxima ? diasEntre(ctx.hoje, proxima) : null,
    prazoVencido: prog && prog.data >= ctx.hoje && limite && limite < ctx.hoje ? limite : null,
  };
}

function mesmoCiclo(a, b) {
  if (a.prog || b.prog) return a.prog?.id === b.prog?.id;
  return a.limite === b.limite && (!!a.limite || a.sit === b.sit);
}

const ordemEstado = (a, b) =>
  SITUACAO_ESTADO[a.sit].ordem - SITUACAO_ESTADO[b.sit].ordem ||
  (a.proxima ?? "9").localeCompare(b.proxima ?? "9");

export function estadosDaLoja(ctx, loja) {
  const abertas = abertasDaLoja(ctx, loja.id);
  // Tipo zerado no cadastro mas ainda com programação aberta não pode sumir da tela.
  const comMaquinas = tiposDaLoja(loja);
  const tipos = TIPOS.filter((t) => comMaquinas.includes(t) || abertas.some((r) => r.tipos.includes(t)));
  const porTipo = tipos.map((t) => estadoDoTipo(ctx, loja, t));
  if (!porTipo.length) return [];

  if (loja.pausa) {
    return [{
      tipos, sit: "pausada", prog: null, limite: null, proxima: null, falta: null, ultima: porTipo[0].ultima,
      pend: null, prazoVencido: null, porTipo, mantidas: abertas,
    }];
  }
  if (porTipo.length === 2 && mesmoCiclo(...porTipo)) {
    // O prazo que vale para os dois é o mais apertado; a situação, a mais urgente.
    const maisApertado = [...porTipo].sort((a, b) => (a.limite ?? "9").localeCompare(b.limite ?? "9"))[0];
    const { tipo: _tipo, ...base } = maisApertado;
    return [{
      ...base,
      tipos,
      sit: [...porTipo].sort(ordemEstado)[0].sit,
      pend: porTipo.find((e) => e.pend)?.pend ?? null,
      porTipo,
      mantidas: [],
    }];
  }
  return porTipo.map(({ tipo: _tipo, ...e }, i) => ({ ...e, porTipo: [porTipo[i]], mantidas: [] })).sort(ordemEstado);
}

// Ativa, sem programação e sem prazo calculável: alguém precisa escolher a data.
export function estadoSemData(estado) {
  return estado.sit !== "pausada" && !estado.proxima;
}

// Quantas máquinas do tipo cabem numa visita. Sem registroId (ou programada): o que falta do ciclo,
// ou o cadastro. Realizada (correção): o ciclo dela menos o que as outras visitas já fizeram.
export function limiteMaquinas(ctx, { lojaId, tipo, registroId = null, data = null }) {
  const registro = registroId ? registroPorId(ctx, registroId) : null;
  const loja = lojaPorId(ctx, registro?.lojaId ?? lojaId);
  const cadastro = loja?.maq?.[tipo] ?? 0;
  if (registro?.status === "realizada") {
    const doRegistro = ciclo(ctx, loja.id, tipo).ciclos.find((c) => c.visitas.some((v) => v.id === registro.id));
    if (!doRegistro) return { maximo: 0, meta: 0, pend: null };
    const outras = doRegistro.ate - registro.maq[tipo];
    return { maximo: Math.max(doRegistro.meta, cadastro) - outras, meta: doRegistro.meta, pend: null };
  }
  const { pend } = ciclo(ctx, loja?.id, tipo, { ate: dataValida(data) ? data : ctx.hoje });
  return pend ? { maximo: pend.faltam, meta: pend.meta, pend } : { maximo: cadastro, meta: cadastro, pend: null };
}

/* ══════════════════════ Chamado do Desk (só avisa) ══════════════════════ */

const CHAMADO_OK = /^[A-Za-z0-9-]{1,20}$/; // mesma regra do servidor

// Fechado no Desk nunca conclui a preventiva: pede que alguém confira.
export function pedeConferencia(ctx, registro) {
  if (!registro || registro.status !== "programada" || !registro.chamado) return false;
  if (lojaPorId(ctx, registro.lojaId)?.pausa) return false;
  const chamado = ctx.chamados?.[registro.chamado];
  return !!chamado?.fechadoEm && !chamado.cancelado && registro.conferido?.chamado !== registro.chamado;
}

// `info` = resposta de fetchChamadoPreventivaClima (ou ctx.chamados[cod]). Avisa, não bloqueia.
export function avisosChamado(ctx, { chamado, lojaId, registroId = null, info = ctx.chamados?.[chamado] }) {
  if (!chamado) return [];
  const avisos = [];
  if (info && !info.encontrado) avisos.push({ codigo: "inexistente", texto: "Chamado não encontrado no Desk." });
  if (info?.cancelado) avisos.push({ codigo: "cancelado", texto: "Chamado cancelado no Desk." });
  if (info?.encontrado && info.lojaId && !mesmoId(info.lojaId, lojaId)) {
    avisos.push({ codigo: "outra-loja", texto: `Este chamado é de outra loja${info.cliente ? `: ${info.cliente}` : ""}.` });
  }
  const repetido = ctx.registros.find((r) => r.chamado === chamado && r.id !== registroId && r.status !== "cancelada");
  if (repetido) {
    const nome = lojaPorId(ctx, repetido.lojaId)?.nome ?? "outra loja";
    avisos.push({ codigo: "repetido", texto: `Já usado na preventiva de ${dataBr(repetido.data)}, ${nome}.` });
  }
  return avisos;
}

/* ═════════════════════════ Itens e contagens ═════════════════════════ */

// Situação dos ciclos seguintes, por tipo (as periodicidades podem ser diferentes). Tipos que caem
// no mesmo dia viram um item só.
function projecoes(ctx, estados) {
  const fim = somarMeses(ctx.hoje, MESES_PROJECAO);
  const tiposPorData = new Map();
  for (const estado of estados) {
    if (estado.sit === "pausada" || !estado.proxima) continue;
    // Vencida e sem data futura: o quanto antes é hoje, então os próximos ciclos contam de hoje. Contar
    // do prazo antigo daria uma previsão logo depois da preventiva atrasada.
    const base = estado.proxima < ctx.hoje ? ctx.hoje : estado.proxima;
    for (const t of estado.tipos) {
      const { per } = configDe(ctx, t);
      for (let data = somarDias(base, per); data <= fim; data = somarDias(data, per)) {
        tiposPorData.set(data, [...(tiposPorData.get(data) ?? []), t]);
      }
    }
  }
  return [...tiposPorData].map(([data, tipos]) => ({ data, tipos: ordenarTipos(tipos) }));
}

export function itensDaLoja(ctx, loja) {
  if (!lojaAtiva(loja)) return [];
  const estados = estadosDaLoja(ctx, loja);
  const tiposLoja = tiposDaLoja(loja);
  const itens = [];

  const incluir = ({ tipos, data, situacao, registro = null, estado = null }) => {
    const emAberto = !["realizada", "pausada", "projecao"].includes(situacao);
    itens.push({
      chave: [loja.id, situacao, data, tipos.join(""), registro?.id ?? ""].join("|"),
      loja,
      lojaId: loja.id,
      tipos,
      letra: tiposLoja.every((t) => tipos.includes(t)) ? "" : tipos.join(""),
      data,
      situacao,
      registro,
      estado,
      limite: emAberto ? estado.limite : null,
      prazoVencido: emAberto ? estado.prazoVencido : null,
      conferir: pedeConferencia(ctx, registro),
      parcial: emAberto && estado.porTipo.some((e) => e.pend),
    });
  };

  for (const registro of realizadasDaLoja(ctx, loja.id)) {
    incluir({ tipos: registro.tipos, data: registro.data, situacao: "realizada", registro });
  }
  for (const estado of estados) {
    if (estado.sit === "pausada") {
      for (const registro of estado.mantidas) {
        incluir({ tipos: registro.tipos, data: registro.data, situacao: "pausada", registro, estado });
      }
    } else if (estado.proxima) {
      const situacao = estado.proxima < ctx.hoje ? "vencida" : estado.prog ? "programada" : "prevista";
      incluir({ tipos: estado.tipos, data: estado.proxima, situacao, registro: estado.prog, estado });
    }
  }
  for (const projecao of projecoes(ctx, estados)) incluir({ ...projecao, situacao: "projecao" });

  return itens.sort((a, b) => a.data.localeCompare(b.data));
}

// Lojas que casam com a busca e a UF. Nome digitado por inteiro vale como escolha da loja.
function lojasDaBusca(lojas, busca, uf) {
  const termo = normalizar(busca);
  const achadas = lojas.filter((l) => (!uf || l.uf === uf) && (!termo || normalizar(l.nome).includes(termo)));
  const exatas = termo ? achadas.filter((l) => normalizar(l.nome) === termo) : [];
  return exatas.length ? exatas : achadas;
}

// { lojas, lojaUnica, resp, responsavelIgnorado }: use responsavelIgnorado para o aviso curto.
export function resolverFiltros(ctx, { busca = "", uf = "", resp = "" } = {}) {
  const lojas = lojasDaBusca(ctx.lojas.filter(lojaAtiva), busca, uf).sort(porNome);
  const lojaUnica = normalizar(busca) && lojas.length === 1 ? lojas[0] : null;
  return { lojas, lojaUnica, resp: lojaUnica ? "" : resp, responsavelIgnorado: !!(lojaUnica && resp) };
}

// Base comum de calendário, mapa, lista e resumo: lojas ativas filtradas, com estados e itens.
function visaoDasLojas(ctx, filtros = {}) {
  const { lojas, resp } = resolverFiltros(ctx, filtros);
  const { tipo = "" } = filtros;
  const registrosPorLoja = new Map();
  for (const r of ctx.registros) {
    const chave = String(r.lojaId);
    if (!registrosPorLoja.has(chave)) registrosPorLoja.set(chave, []);
    registrosPorLoja.get(chave).push(r);
  }
  const alvo = normalizar(resp);
  const doResp = (r) => !alvo || normalizar(r?.resp) === alvo;
  const doTipo = (x) => !tipo || x.tipos.includes(tipo);

  return lojas.map((loja) => {
    const ctxLoja = { ...ctx, registros: registrosPorLoja.get(String(loja.id)) ?? [] };
    return {
      loja,
      estados: estadosDaLoja(ctxLoja, loja).filter(doTipo),
      // estados que também atendem ao responsável: são eles que decidem se a loja aparece
      estadosDoResp: estadosDaLoja(ctxLoja, loja)
        .filter(doTipo)
        .filter((e) => !alvo || (e.sit === "pausada" ? e.mantidas.some(doResp) : doResp(e.prog))),
      itens: itensDaLoja(ctxLoja, loja).filter((i) => doTipo(i) && doResp(i.registro)),
    };
  });
}

export function itensCalendario(ctx, filtros = {}) {
  return visaoDasLojas(ctx, filtros).flatMap((v) => v.itens).sort((a, b) => a.data.localeCompare(b.data));
}

export function contarItens(itens) {
  const conta = (situacao) => itens.filter((i) => i.situacao === situacao).length;
  const programadas = conta("programada");
  const aProgramar = conta("prevista");
  const vencidas = conta("vencida");
  return {
    realizadas: conta("realizada"),
    programadas,
    aProgramar,
    vencidas,
    pausadas: conta("pausada"),
    previstas: conta("projecao"),
    aFazer: programadas + aProgramar + vencidas,
    conferir: itens.filter((i) => i.conferir).length,
    parciais: itens.filter((i) => i.parcial).length,
  };
}

export function resumoDoMes(itens, mes) {
  return contarItens(itens.filter((i) => i.data.startsWith(mes)));
}

// Primeiro mês da janela de 12 do mapa e da faixa: alcança hoje + a maior periodicidade (de 3 a 11
// meses à frente). `deslocamento` em meses, sem limite. Com `mes`, a janela desliza para contê-lo.
export function inicioDaJanela(ctx, deslocamento = 0, mes = null) {
  const atual = ctx.hoje.slice(0, 7);
  const numeroDoMes = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  const maiorPer = Math.max(...TIPOS.map((t) => configDe(ctx, t).per));
  const alcance = numeroDoMes(somarDias(ctx.hoje, maiorPer)) - numeroDoMes(atual);
  const inicio = mesMais(atual, Math.min(11, Math.max(3, alcance)) - 11 + deslocamento);
  if (mes && mes < inicio) return mes;
  if (mes && mes > mesMais(inicio, 11)) return mesMais(mes, -11);
  return inicio;
}

export function faixaDeMeses(itens, inicio, quantidade = 12) {
  return Array.from({ length: quantidade }, (_, i) => {
    const mes = mesMais(inicio, i);
    return { mes, ...resumoDoMes(itens, mes) };
  });
}

export function itensDoDia(itens, data) {
  return itens
    .filter((i) => i.data === data)
    .sort(
      (a, b) =>
        Number(b.conferir) - Number(a.conferir) ||
        SITUACAO_ITEM[a.situacao].ordem - SITUACAO_ITEM[b.situacao].ordem ||
        porNome(a.loja, b.loja)
    );
}

// Vencidas de meses anteriores ao mês aberto: não somem quando o mês muda.
export function pendentesAnteriores(itens, mes) {
  return itens
    .filter((i) => i.situacao === "vencida" && i.data < `${mes}-01`)
    .sort((a, b) => a.data.localeCompare(b.data));
}

// Mesmo conjunto de linhasMapa com situacao "sem-data".
export function lojasSemData(ctx, filtros = {}) {
  return linhasMapa(ctx, { ...filtros, situacao: "sem-data" })
    .map(({ loja, estados }) => ({ loja, tipos: ordenarTipos(estados.filter(estadoSemData).flatMap((e) => e.tipos)) }))
    .sort((a, b) => porNome(a.loja, b.loja));
}

export function lojasPausadas(ctx, filtros = {}) {
  return linhasMapa(ctx, { ...filtros, situacao: "pausada" }).map((linha) => linha.loja).sort(porNome);
}

function estadoNaSituacao(ctx, estado, situacao) {
  switch (situacao) {
    case "": return true;
    case "sem-data": return estadoSemData(estado);
    case "parcial": return estado.porTipo.some((e) => e.pend) && estado.sit !== "pausada";
    case "conferir": return pedeConferencia(ctx, estado.prog);
    default: return estado.sit === situacao;
  }
}

// [{ loja, estados, itens }], mais urgentes primeiro.
export function linhasMapa(ctx, { situacao = "", ...filtros } = {}) {
  return visaoDasLojas(ctx, filtros)
    .filter((v) => v.estadosDoResp.some((e) => estadoNaSituacao(ctx, e, situacao)))
    .map(({ loja, estados, itens }) => ({ loja, estados, itens }))
    .sort((a, b) => ordemEstado(a.estados[0], b.estados[0]) || porNome(a.loja, b.loja));
}

function itemNaLista(item, situacao) {
  switch (situacao) {
    case "abertas": return item.registro?.status === "programada" && item.situacao !== "pausada";
    case "conferir": return item.conferir;
    case "parcial": return item.parcial;
    case "todas": return true;
    default: return item.situacao === situacao;
  }
}

// Itens em aberto por data. "vencida" traz também as que ainda não têm programação (registro null),
// para o número bater com calendário, mapa e resumo.
export function listaProgramacoes(ctx, { situacao = "abertas", ...filtros } = {}) {
  return itensCalendario(ctx, filtros).filter(
    (i) => !["realizada", "projecao"].includes(i.situacao) && itemNaLista(i, situacao)
  );
}

// Números dos cartões. `itens` = o que calendário e lista contam; `lojas` = linhas do mapa.
export function resumoGeral(ctx, filtros = {}) {
  const visao = visaoDasLojas(ctx, filtros);
  const itens = visao.flatMap((v) => v.itens);
  const estados = visao.flatMap((v) => v.estadosDoResp.map((estado) => ({ estado, lojaId: v.loja.id })));
  const deEstado = (teste) => {
    const achados = estados.filter(({ estado }) => teste(estado));
    return { itens: achados.length, lojas: new Set(achados.map((x) => x.lojaId)).size };
  };
  const abertas = itens.filter((i) => itemNaLista(i, "abertas"));
  const programadas = itens.filter((i) => i.situacao === "programada");
  const ano = ctx.hoje.slice(0, 4);
  return {
    totalLojas: visao.length,
    vencidas: deEstado((e) => e.sit === "vencida"),
    vencem: deEstado((e) => e.sit === "vence"),
    semData: deEstado(estadoSemData),
    pausadas: deEstado((e) => e.sit === "pausada"),
    programadas: { itens: programadas.length, comPrazoVencido: programadas.filter((i) => i.prazoVencido).length },
    abertas: { itens: abertas.length, semChamado: abertas.filter((i) => !i.registro.chamado).length },
    conferir: itens.filter((i) => i.conferir).length,
    custoAno: { ano, ...totaisHistorico(filtrarHistorico(ctx, { ...filtros, de: `${ano}-01-01`, ate: `${ano}-12-31` }), filtros.tipo) },
  };
}

// Passado e futuro da loja numa linha só, com as remarcações. Entradas: { classe: "item", data, item }
// ou { classe: "remarcacao", data, para, em, motivo, registroId }.
export function linhaDoTempo(ctx, lojaId, { maxRealizadas = 8 } = {}) {
  const loja = lojaPorId(ctx, lojaId);
  if (!loja) return { passado: [], futuro: [], totalRealizadas: 0, realizadasMostradas: 0 };
  const itens = itensDaLoja(ctx, loja);
  const realizadas = itens.filter((i) => i.situacao === "realizada");
  const mostradas = maxRealizadas > 0 ? realizadas.slice(-maxRealizadas) : [];

  // Ao dividir uma preventiva, o restante copia as remarcações: mostra cada uma só uma vez.
  const remarcacoes = new Map();
  for (const registro of ctx.registros) {
    if (!mesmoId(registro.lojaId, lojaId) || registro.status === "cancelada") continue;
    (registro.mud ?? []).forEach((m, i) => {
      const chave = [m.de, m.para, m.em, i].join("|");
      if (!remarcacoes.has(chave)) {
        remarcacoes.set(chave, { classe: "remarcacao", data: m.de, para: m.para, em: m.em, motivo: m.motivo, registroId: registro.id });
      }
    });
  }

  const entradas = [
    ...[...mostradas, ...itens.filter((i) => i.situacao !== "realizada")].map((item) => ({ classe: "item", data: item.data, item })),
    ...remarcacoes.values(),
  ].sort((a, b) => a.data.localeCompare(b.data));
  const jaPassou = (e) => e.data < ctx.hoje || e.item?.situacao === "realizada";
  return {
    passado: entradas.filter(jaPassou),
    futuro: entradas.filter((e) => !jaPassou(e)),
    totalRealizadas: realizadas.length,
    realizadasMostradas: mostradas.length,
  };
}

/* ═════════════════════════════ Histórico ═════════════════════════════ */

// Todas as realizadas, mais recente primeiro, inclusive de lojas retiradas depois.
export function filtrarHistorico(ctx, { busca = "", uf = "", tipo = "", resp = "", de = "", ate = "" } = {}) {
  const porId = new Map(ctx.lojas.map((l) => [String(l.id), l]));
  const lojaDe = (r) => porId.get(String(r.lojaId)) ?? { id: String(r.lojaId), nome: `Loja ${r.lojaId}`, uf: "" };
  const alvo = normalizar(resp);
  const realizadas = ctx.registros
    .filter((r) => r.status === "realizada")
    .map((registro) => ({ registro, loja: lojaDe(registro) }));
  // Mesma busca das outras visões, inclusive de lojas que saíram da lista.
  const todas = [...new Map([...ctx.lojas, ...realizadas.map(({ loja }) => loja)].map((l) => [String(l.id), l])).values()];
  const achadas = new Set(lojasDaBusca(todas, busca, uf).map((l) => String(l.id)));
  return realizadas
    .filter(
      ({ registro, loja }) =>
        achadas.has(String(loja.id)) &&
        (!tipo || registro.tipos.includes(tipo)) &&
        (!alvo || normalizar(registro.resp) === alvo) &&
        (!de || registro.data >= de) &&
        (!ate || registro.data <= ate)
    )
    .sort((a, b) => compararVisitas(b.registro, a.registro));
}

// Com filtro de tipo, passe o tipo: numa visita dos dois, só o custo daquele tipo entra.
export function totaisHistorico(linhas, tipo = "") {
  return totalizarCustos(linhas.map((l) => l.registro), tipo);
}

export function periodoHistorico(atalho, hoje) {
  const mes = hoje.slice(0, 7);
  const ano = hoje.slice(0, 4);
  if (atalho === "mes") return { de: `${mes}-01`, ate: somarDias(`${mesMais(mes, 1)}-01`, -1) };
  if (atalho === "ano") return { de: `${ano}-01-01`, ate: `${ano}-12-31` };
  return { de: "", ate: "" };
}

export function anosHistorico(ctx) {
  const anos = ctx.registros.filter((r) => r.status === "realizada").map((r) => r.data.slice(0, 4));
  return [...new Set(anos)].sort().reverse();
}

/* ═══════════════════════ Apoio aos formulários ═══════════════════════ */

// Pessoas já usadas, com o telefone mais recente: [{ nome, tel }] por ordem alfabética.
export function responsaveis(ctx) {
  const maisRecentes = [...ctx.registros]
    .filter((r) => r.resp && r.status !== "cancelada")
    .sort((a, b) => (b.atualizadoEm ?? b.data).localeCompare(a.atualizadoEm ?? a.data));
  const porChave = new Map();
  for (const { resp, tel } of maisRecentes) {
    const chave = normalizar(resp);
    const atual = porChave.get(chave);
    if (!atual) porChave.set(chave, { nome: resp.trim(), tel: tel ?? "" });
    else if (!atual.tel && tel) atual.tel = tel;
  }
  return [...porChave.values()].sort(porNome);
}

export function telefoneConhecido(ctx, nome) {
  const chave = normalizar(nome);
  return (chave && responsaveis(ctx).find((p) => normalizar(p.nome) === chave)?.tel) || "";
}

// Telefone para o nome digitado num registro que já existe. Mesma pessoa: mantém o do registro.
// Outra pessoa: o conhecido dela ou vazio, nunca o da anterior.
export function telefoneParaNome(ctx, nome, registro) {
  if (registro && normalizar(nome) === normalizar(registro.resp)) return registro.tel ?? "";
  return telefoneConhecido(ctx, nome);
}

// Quem atendeu por último esta loja e estes tipos: { resp, tel, data } ou null.
export function responsavelSugerido(ctx, lojaId, tipos = TIPOS) {
  const visita = realizadasDaLoja(ctx, lojaId).find((r) => r.resp && r.tipos.some((t) => tipos.includes(t)));
  return visita ? { resp: visita.resp, tel: visita.tel ?? "", data: visita.data } : null;
}

// Base do quadro "De onde vem a data": { estados (um por tipo), limite, data }.
export function sugestaoProgramacao(ctx, lojaId, tipos) {
  const loja = lojaPorId(ctx, lojaId);
  if (!loja || !tipos.length) return null;
  const estados = ordenarTipos(tipos).map((t) => estadoDoTipo(ctx, loja, t));
  const limite = estados.map((e) => e.limite).filter(Boolean).sort()[0] ?? null;
  return { estados, limite, data: limite ? dataSugerida(limite, ctx.hoje) : "" };
}

// Avisos de agenda: informam e não bloqueiam. [{ codigo, curto, texto }]; `curto` serve de selo.
// `limite` é o prazo do ciclo; `outras` são lojas da mesma tela ainda não salvas: [{ lojaId, data }].
export function avisosData(ctx, { data, resp = "", lojaId = null, limite = null, outras = [] }) {
  if (!dataValida(data)) return [];
  const avisos = [];
  if (ehFimDeSemana(data)) {
    const dia = SEMANA[diaDaSemana(data)];
    avisos.push({ codigo: "fim-de-semana", curto: dia, texto: `A data cai em ${dia}.` });
  }
  if (feriado(data)) avisos.push({ codigo: "feriado", curto: "feriado", texto: `Feriado nacional: ${feriado(data)}.` });
  if (limite && limite >= ctx.hoje && data > limite) {
    const passa = plural(diasEntre(limite, data), "dia", "dias");
    avisos.push({ codigo: "passa-prazo", curto: `${passa} após o prazo`, texto: `Passa ${passa} do prazo.` });
  }
  const chave = normalizar(resp);
  if (chave) {
    const ocupadas = [
      ...ctx.registros.filter((r) => r.status === "programada" && normalizar(r.resp) === chave),
      ...outras,
    ].filter((x) => x.data === data && !mesmoId(x.lojaId, lojaId));
    const lojas = [...new Set(ocupadas.map((x) => String(x.lojaId)))]
      .map((id) => lojaPorId(ctx, id))
      .filter((l) => l && !l.pausa);
    if (lojas.length) {
      const nomes = lojas.slice(0, 3).map((l) => l.nome).join(", ");
      const resto = lojas.length > 3 ? ` e mais ${lojas.length - 3}` : "";
      avisos.push({
        codigo: "mesmo-dia",
        curto: `+${plural(lojas.length, "loja", "lojas")} no dia`,
        texto: `${resp.trim()} já tem ${plural(lojas.length, "loja", "lojas")} neste dia: ${nomes}${resto}.`,
      });
    }
  }
  return avisos;
}

// Ciclos ativos ainda sem programação, prazo mais próximo primeiro.
export function candidatosLote(ctx, filtros = {}) {
  return visaoDasLojas(ctx, { ...filtros, resp: "" })
    .flatMap(({ loja, estados }) =>
      estados
        .filter((e) => e.sit !== "pausada" && !e.prog)
        .map((estado) => ({
          chave: `${loja.id}-${estado.tipos.join("")}`,
          loja,
          lojaId: loja.id,
          estado,
          tipos: estado.tipos,
          limite: estado.limite,
          maq: Object.fromEntries(estado.tipos.map((t) => [t, limiteMaquinas(ctx, { lojaId: loja.id, tipo: t }).maximo])),
          data: estado.limite ? dataSugerida(estado.limite, ctx.hoje) : "",
        }))
    )
    .sort((a, b) => (a.limite ?? "9").localeCompare(b.limite ?? "9") || porNome(a.loja, b.loja));
}

// { [chave]: avisos } para os itens do lote (mesmo formato de programarVarias).
export function avisosLote(ctx, { resp, itens }) {
  return Object.fromEntries(
    itens.map((item) => [
      item.chave,
      avisosData(ctx, {
        data: item.data,
        resp,
        lojaId: item.lojaId,
        limite: sugestaoProgramacao(ctx, item.lojaId, item.tipos)?.limite ?? null,
        outras: itens,
      }),
    ])
  );
}

// Efeito de novos dias nas lojas de hoje, antes de salvar.
export function efeitoDias(ctx, config) {
  const contar = (c) => {
    const { vencidas, vencem } = resumoGeral({ ...ctx, config: c });
    return { vencidas: vencidas.lojas, vencem: vencem.lojas };
  };
  return { antes: contar(ctx.config), depois: contar(config) };
}

/* ═════════════════════════ Operações: base ═════════════════════════ */

function substituirPorId(lista, novos) {
  const porId = new Map(novos.map((n) => [String(n.id), n]));
  const atuais = lista.map((x) => {
    const novo = porId.get(String(x.id));
    porId.delete(String(x.id));
    return novo ? { ...x, ...novo } : x;
  });
  return [...atuais, ...porId.values()];
}

export function aplicarSalvos(ctx, { config, lojas = [], registros = [] } = {}) {
  // Registro vem inteiro: substitui sem mesclar, senão um campo removido (ex.: rest) voltaria.
  const novos = new Map(registros.map((r) => [r.id, r]));
  const atuais = ctx.registros.map((r) => novos.get(r.id) ?? r);
  const ids = new Set(ctx.registros.map((r) => r.id));
  return {
    ...ctx,
    config: config ?? ctx.config,
    lojas: substituirPorId(ctx.lojas, lojas),
    registros: [...atuais, ...registros.filter((r) => !ids.has(r.id))].filter((r) => r.status !== "cancelada"),
  };
}

// crypto.randomUUID só existe em https ou localhost; getRandomValues existe também em http://IP.
export function novoUuid(cripto = globalThis.crypto) {
  if (cripto.randomUUID) return cripto.randomUUID();
  const b = cripto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const falha = (erros) => ({ erros, corpo: null });
const erro = (campo, mensagem) => ({ campo, mensagem });
const texto = (valor) => String(valor ?? "").trim();

function sucesso({ config, lojas = [], registros = [] }, extras = {}) {
  if (registros.length > MAX_REGISTROS) {
    return falha([erro("itens", `São ${registros.length} preventivas de uma vez. Salve em partes de até ${MAX_REGISTROS}.`)]);
  }
  if (lojas.length > MAX_REGISTROS) {
    return falha([erro("itens", `São ${lojas.length} lojas de uma vez. Salve em partes de até ${MAX_REGISTROS}.`)]);
  }
  const corpo = {};
  if (config) corpo.config = config;
  if (lojas.length) corpo.lojas = lojas;
  if (registros.length) corpo.registros = registros;
  return { erros: [], corpo, ...extras };
}

// Excluir só muda a situação: o servidor mantém o conteúdo guardado.
const cancelado = ({ id, versao }) => ({ id, versao, status: "cancelada" });

// Mantém o primeiro (a data original) e os mais recentes.
function comTeto(lista) {
  return lista.length > MAX_HISTORICO ? [lista[0], ...lista.slice(1 - MAX_HISTORICO)] : lista;
}

function semTipo(porTipo, t) {
  if (!porTipo) return undefined;
  const { [t]: _fora, ...resto } = porTipo;
  return Object.keys(resto).length ? resto : undefined;
}

// Troca (ou retira, se o valor for undefined) campos opcionais sem deixar chaves vazias no registro.
function comCampos(registro, campos) {
  const novo = { ...registro, ...campos };
  for (const [chave, valor] of Object.entries(novo)) if (valor === undefined) delete novo[chave];
  return novo;
}

// Depois de mexer nas realizadas de uma loja, acerta o que depende do ciclo:
// - encerramento cujo restante mudou (ou deixou de existir);
// - programação aberta: com parcial, cobre só o que falta; se o ciclo fechou, a parte que existia só
//   para o restante sai, e a programação comum volta à quantidade do cadastro.
function sincronizarLoja(antes, depois, lojaId) {
  const loja = lojaPorId(depois, lojaId);
  const mudados = new Map();
  const atual = (r) => mudados.get(r.id) ?? r;

  for (const t of TIPOS) {
    const { info, pend } = ciclo(depois, lojaId, t);

    for (const visita of realizadasDaLoja(depois, lojaId)) {
      const enc = visita.enc?.[t];
      if (!enc) continue;
      const faltaram = info[visita.id] ? info[visita.id].meta - info[visita.id].ate : 0;
      if (faltaram === enc.faltaram) continue;
      const r = atual(visita);
      const novoEnc = faltaram > 0 ? { ...r.enc, [t]: { ...enc, faltaram } } : semTipo(r.enc, t);
      mudados.set(r.id, comCampos(r, { enc: novoEnc }));
    }

    const encontrada = abertaDoTipo(depois, lojaId, t);
    if (!encontrada) continue;
    const aberta = atual(encontrada);
    if (aberta.status !== "programada") continue;
    if (pend) {
      if (aberta.maq[t] !== pend.faltam) mudados.set(aberta.id, { ...aberta, maq: { ...aberta.maq, [t]: pend.faltam } });
    } else if (aberta.rest?.[t]) {
      const tipos = aberta.tipos.filter((x) => x !== t);
      mudados.set(
        aberta.id,
        tipos.length
          ? comCampos(aberta, { tipos, maq: semTipo(aberta.maq, t), custo: semTipo(aberta.custo, t) ?? {}, rest: semTipo(aberta.rest, t) })
          : cancelado(aberta)
      );
    } else if (ciclo(antes, lojaId, t).pend && loja?.maq?.[t] > 0 && aberta.maq[t] !== loja.maq[t]) {
      mudados.set(aberta.id, { ...aberta, maq: { ...aberta.maq, [t]: loja.maq[t] } });
    }
  }
  return [...mudados.values()];
}

// Junta as mudanças pedidas com as que a sincronização provoca, um registro por id.
function comSincronizacao(ctx, registros, lojaId) {
  const extras = sincronizarLoja(ctx, aplicarSalvos(ctx, { registros }), lojaId);
  const porId = new Map([...registros, ...extras].map((r) => [r.id, r]));
  // Registro que nasceria e já sairia cancelado nem é enviado: para o servidor ele não existe.
  return [...porId.values()].filter((r) => r.status !== "cancelada" || r.versao > 0);
}

function lerInteiro(valor) {
  if (typeof valor === "string") return /^\s*\d+\s*$/.test(valor) ? Number(valor) : NaN;
  return Number.isInteger(valor) && valor >= 0 ? valor : NaN;
}

const emBranco = (valor) => valor === null || valor === undefined || texto(valor) === "";

function validarCusto(custo, tipos) {
  const erros = [];
  const lido = {};
  for (const t of tipos) {
    lido[t] = { mo: null, mat: null };
    for (const [chave, nome] of [["mo", "mão de obra"], ["mat", "material"]]) {
      const valor = lerReais(custo?.[t]?.[chave]);
      const campo = `custo-${t}-${chave}`;
      if (valor === null) continue;
      if (!Number.isFinite(valor) || valor < 0 || Math.abs(centavos(valor) - valor) > 1e-9) {
        erros.push(erro(campo, `${NOME_TIPO[t]}, ${nome}: use um valor como 1.250,00 ou deixe em branco.`));
      } else if (valor > CUSTO_MAXIMO) {
        erros.push(erro(campo, `${NOME_TIPO[t]}, ${nome}: o máximo é ${formatarReais(CUSTO_MAXIMO)}.`));
      } else lido[t][chave] = valor;
    }
  }
  return { custo: lido, erros };
}

function validarChamado(chamado, obrigatorio = false) {
  if (!chamado) return obrigatorio ? [erro("chamado", "Informe o número do chamado.")] : [];
  return CHAMADO_OK.test(chamado) ? [] : [erro("chamado", "Use só letras, números e hífen, como 1226-000123.")];
}

function validarTamanho(campo, valor, maximo) {
  return valor.length > maximo ? [erro(campo, `Use até ${maximo} caracteres.`)] : [];
}

function validarPessoa({ resp, tel }, obrigatorio) {
  const erros = [...validarTamanho("resp", resp, LIMITE_TEXTO.resp), ...validarTamanho("tel", tel, LIMITE_TEXTO.tel)];
  if (obrigatorio && !resp) erros.push(erro("resp", "Informe o responsável."));
  if ((obrigatorio || tel) && !telefoneValido(tel)) {
    erros.push(erro("tel", obrigatorio ? "Informe o telefone com DDD." : "Informe o telefone com DDD ou deixe em branco."));
  }
  return erros;
}

function validarDataFutura(ctx, data, campo = "data", vazia = "Informe a data programada.") {
  if (!data) return [erro(campo, vazia)];
  if (!dataValida(data)) return [erro(campo, "Informe uma data válida.")];
  return data < ctx.hoje ? [erro(campo, "Use hoje ou uma data futura.")] : [];
}

function validarDataRealizada(ctx, data, campo = "data") {
  if (!data) return [erro(campo, "Informe a data realizada.")];
  if (!dataValida(data)) return [erro(campo, "Informe uma data válida.")];
  return data > ctx.hoje ? [erro(campo, "A data realizada não pode ser futura.")] : [];
}

const erroAcimaDoLimite = (t, { maximo, pend }) =>
  erro(`maq-${t}`, pend
    ? `${NOME_TIPO[t]}: ${pend.faltam === 1 ? "falta só 1" : `faltam só ${pend.faltam}`}.`
    : `${NOME_TIPO[t]}: o máximo é ${maximo}, pelo cadastro da loja. Se estiver errado, corrija o cadastro.`);

// Toda mudança de data deixa rastro.
function mudarData(ctx, registro, para, motivo) {
  if (registro.data === para) return registro;
  const mudanca = { de: registro.data, para, em: ctx.hoje, motivo: texto(motivo) };
  return { ...registro, data: para, mud: comTeto([...(registro.mud ?? []), mudanca]) };
}

function programadaPorId(ctx, id) {
  const registro = registroPorId(ctx, id);
  if (registro?.status === "programada") return { registro, erros: [] };
  return { registro: null, erros: [erro("registro", "Esta programação não está mais aberta. Atualize a tela.")] };
}

/* ═════════════════════════ Operações: programação ═════════════════════════ */

function montarProgramacao(ctx, dados, anterior) {
  const loja = lojaPorId(ctx, dados.lojaId);
  if (!loja) return { erros: [erro("loja", "Escolha a loja.")] };
  const erros = [];
  if (!anterior && !lojaAtiva(loja)) erros.push(erro("loja", "Esta loja não está no cadastro da preventiva."));
  if (!anterior && loja.pausa) erros.push(erro("loja", "Loja pausada. Reative antes de programar."));

  const tipos = ordenarTipos(dados.tipos ?? []);
  if (!tipos.length) erros.push(erro("tipos", "Marque pelo menos um equipamento."));
  const semMaquina = tipos.filter((t) => !tiposDaLoja(loja).includes(t) && !anterior?.tipos.includes(t));
  if (semMaquina.length) erros.push(erro("tipos", `A loja não tem ${nomesTipos(semMaquina).toLowerCase()} no cadastro.`));

  const repetidos = tipos
    .map((t) => [t, abertasDaLoja(ctx, loja.id).find((r) => r.id !== anterior?.id && r.tipos.includes(t))])
    .filter(([, r]) => r);
  if (repetidos.length) {
    erros.push(erro("tipos", `${nomesTipos(repetidos.map(([t]) => t))} já tem programação aberta para ${dataBr(repetidos[0][1].data)}. Edite a que existe.`));
  }

  const maq = {};
  const rest = {};
  for (const t of tipos.filter((x) => !semMaquina.includes(x))) {
    const limite = limiteMaquinas(ctx, { lojaId: loja.id, tipo: t });
    if (limite.pend) {
      // Com parcial, a programação cobre exatamente o que falta. A marca `rest` só vale para quem
      // nasceu para isso; uma programação que já existia é a do próximo ciclo e não ganha a marca.
      maq[t] = limite.maximo;
      if (!anterior?.tipos.includes(t) || anterior.rest?.[t]) rest[t] = 1;
      continue;
    }
    const n = lerInteiro(dados.maq?.[t] ?? anterior?.maq[t] ?? limite.maximo);
    if (Number.isNaN(n) || n < 1) erros.push(erro(`maq-${t}`, `Informe a quantidade de ${NOME_TIPO[t].toLowerCase()} (1 ou mais).`));
    else if (n > limite.maximo && n !== anterior?.maq[t]) erros.push(erroAcimaDoLimite(t, limite));
    maq[t] = n;
  }

  // Uma programação vencida pode ser editada (telefone, chamado) sem mudar a data.
  if (!anterior || dados.data !== anterior.data) erros.push(...validarDataFutura(ctx, dados.data));

  const resp = texto(dados.resp);
  const tel = texto(dados.tel);
  const chamado = texto(dados.chamado);
  const obs = texto(dados.obs);
  const { custo, erros: errosCusto } = validarCusto(dados.custo, tipos);
  erros.push(
    ...validarPessoa({ resp, tel }, true),
    ...validarChamado(chamado),
    ...errosCusto,
    ...validarTamanho("obs", obs, LIMITE_TEXTO.obs),
    ...validarTamanho("motivo", texto(dados.motivo), LIMITE_TEXTO.motivo)
  );
  if (erros.length) return { erros };

  const campos = {
    lojaId: loja.id, tipos, maq, resp, tel, chamado, custo, obs, status: "programada",
    rest: Object.keys(rest).length ? rest : undefined,
  };
  return { erros, campos };
}

export function criarProgramacao(ctx, dados, { novoId = novoUuid } = {}) {
  const { erros, campos } = montarProgramacao(ctx, dados, null);
  if (erros.length) return falha(erros);
  const registro = comCampos({ id: novoId(), versao: 0, data: dados.data }, campos);
  return sucesso({ registros: [registro] }, { registro });
}

export function editarProgramacao(ctx, id, dados) {
  const { registro: anterior, erros: errosBusca } = programadaPorId(ctx, id);
  if (!anterior) return falha(errosBusca);
  const completos = { ...anterior, ...dados, lojaId: anterior.lojaId };
  const { erros, campos } = montarProgramacao(ctx, completos, anterior);
  if (erros.length) return falha(erros);
  const registro = comCampos(mudarData(ctx, anterior, completos.data, dados.motivo), campos);
  return sucesso({ registros: [registro] }, { registro, remarcada: registro.data !== anterior.data });
}

export function remarcarProgramacao(ctx, id, { data, motivo = "" }) {
  const { registro: anterior, erros } = programadaPorId(ctx, id);
  if (!anterior) return falha(erros);
  erros.push(...validarDataFutura(ctx, data, "data", "Informe a nova data."));
  erros.push(...validarTamanho("motivo", texto(motivo), LIMITE_TEXTO.motivo));
  if (!erros.length && data === anterior.data) erros.push(erro("data", "Escolha uma data diferente da atual."));
  if (erros.length) return falha(erros);
  const registro = mudarData(ctx, anterior, data, motivo);
  return sucesso({ registros: [registro] }, { registro, remarcada: true });
}

// Nada é apagado: a programação vira "cancelada". Se cobria um restante, ele continua pendente.
export function cancelarProgramacao(ctx, id) {
  const { registro, erros } = programadaPorId(ctx, id);
  if (!registro) return falha(erros);
  return sucesso(
    { registros: [cancelado(registro)] },
    { pendencia: textoPendencia(ctx, registro.lojaId, registro.tipos) }
  );
}

export function vincularChamado(ctx, id, chamado) {
  const registro = registroPorId(ctx, id);
  if (!registro) return falha([erro("registro", "Preventiva não encontrada. Atualize a tela.")]);
  const codigo = texto(chamado);
  const erros = validarChamado(codigo, true);
  return erros.length ? falha(erros) : sucesso({ registros: [{ ...registro, chamado: codigo }] });
}

// Chamado fechado, mas a preventiva não foi feita: continua aberta e a conferência fica registrada.
export function conferirNaoFeita(ctx, id, { data = "", motivo = "", chamado, obs } = {}) {
  const { registro, erros } = programadaPorId(ctx, id);
  if (!registro) return falha(erros);
  const novoChamado = chamado === undefined ? registro.chamado : texto(chamado);
  const novaObs = obs === undefined ? registro.obs : texto(obs);
  if (data && data !== registro.data) erros.push(...validarDataFutura(ctx, data));
  erros.push(
    ...validarChamado(novoChamado),
    ...validarTamanho("obs", novaObs ?? "", LIMITE_TEXTO.obs),
    ...validarTamanho("motivo", texto(motivo), LIMITE_TEXTO.motivo)
  );
  if (erros.length) return falha(erros);
  const conferido = {
    ...mudarData(ctx, registro, data || registro.data, motivo),
    chamado: novoChamado,
    obs: novaObs,
    conferido: { chamado: registro.chamado, em: ctx.hoje },
  };
  return sucesso({ registros: [conferido] }, { registro: conferido });
}

export function programarVarias(ctx, { resp, tel, itens }, { novoId = novoUuid } = {}) {
  const erros = validarPessoa({ resp: texto(resp), tel: texto(tel) }, true);
  if (!itens?.length) erros.push(erro("itens", "Marque pelo menos uma loja."));
  if (erros.length) return falha(erros);

  // Cada item é validado já considerando os anteriores: a mesma loja+tipo não entra duas vezes.
  let atual = ctx;
  const registros = [];
  for (const item of itens) {
    const nome = lojaPorId(ctx, item.lojaId)?.nome ?? "Loja";
    const resultado = criarProgramacao(atual, { ...item, resp, tel }, { novoId });
    if (resultado.erros.length) {
      erros.push(...resultado.erros.map((e) => erro(`data-${item.chave}`, `${nome}: ${e.mensagem}`)));
      continue;
    }
    registros.push(resultado.registro);
    atual = aplicarSalvos(atual, resultado.corpo);
  }
  if (erros.length) return falha(erros);
  return sucesso({ registros }, { meses: [...new Set(registros.map((r) => r.data.slice(0, 7)))].sort() });
}

/* ═════════════════════════ Operações: realizada ═════════════════════════ */

// Validação comum de concluir, corrigir e registrar já feita.
function lerVisita(ctx, { lojaId, tipos, registroId, dados, anterior = {} }) {
  const erros = validarDataRealizada(ctx, dados.data);
  const maq = {};
  const metas = {};
  let quantidadesOk = true;
  for (const t of tipos) {
    const n = lerInteiro(dados.maq?.[t] ?? 0);
    const limite = limiteMaquinas(ctx, { lojaId, tipo: t, registroId, data: dados.data });
    if (Number.isNaN(n)) {
      erros.push(erro(`maq-${t}`, `${NOME_TIPO[t]}: use um número inteiro, 0 ou mais.`));
      quantidadesOk = false;
    } else if (n > limite.maximo) {
      erros.push(erroAcimaDoLimite(t, limite));
      quantidadesOk = false;
    } else if (n > 0) {
      maq[t] = n;
      metas[t] = limite.meta;
    }
  }
  const feitos = tipos.filter((t) => maq[t] > 0);
  if (quantidadesOk && !feitos.length) erros.push(erro("maqs", "Informe pelo menos uma máquina atendida."));

  const manter = (campo) => texto(dados[campo] === undefined ? anterior[campo] : dados[campo]);
  const campos = { resp: manter("resp"), tel: manter("tel"), chamado: manter("chamado"), obs: manter("obs") };
  const { custo, erros: errosCusto } = validarCusto(dados.custo === undefined ? anterior.custo : dados.custo, feitos);
  erros.push(
    ...validarPessoa(campos, false),
    ...validarChamado(campos.chamado),
    ...errosCusto,
    ...validarTamanho("obs", campos.obs, LIMITE_TEXTO.obs)
  );
  return { erros, feitos, metas, campos: { ...campos, data: dados.data, tipos: feitos, maq, custo, status: "realizada" } };
}

const periodicidades = (ctx, tipos) => Object.fromEntries(tipos.map((t) => [t, configDe(ctx, t).per]));

export function concluirProgramacao(ctx, id, dados, { novoId = novoUuid } = {}) {
  const { registro: original, erros: errosBusca } = programadaPorId(ctx, id);
  if (!original) return falha(errosBusca);
  const { lojaId } = original;
  const { erros, feitos, metas, campos } = lerVisita(ctx, {
    lojaId, tipos: original.tipos, registroId: id, dados, anterior: original,
  });
  if (erros.length) return falha(erros);

  const feita = comCampos(original, { ...campos, meta: metas, per: periodicidades(ctx, feitos), rest: undefined });
  const depois = aplicarSalvos(ctx, { registros: [feita] });
  const parciais = feitos.filter((t) => ciclo(depois, lojaId, t).pend);
  const completas = feitos.filter((t) => !parciais.includes(t));
  const naoAtendidas = original.tipos.filter((t) => !feitos.includes(t));

  // O que não foi atendido (ou ficou pela metade) continua programado, com os dados que já tinha.
  // O custo estimado de um tipo parcial fica nesta visita, não se repete no restante.
  const seguem = original.tipos.filter((t) => !completas.includes(t));
  const registros = [feita];
  let restanteId = null;
  if (seguem.length) {
    restanteId = novoId();
    const rest = Object.fromEntries(seguem.filter((t) => parciais.includes(t) || original.rest?.[t]).map((t) => [t, 1]));
    const { criadoEm: _c, atualizadoEm: _a, ...copia } = original;
    registros.push(
      comCampos(copia, {
        id: restanteId,
        versao: 0,
        tipos: seguem,
        maq: Object.fromEntries(seguem.map((t) => [t, original.maq[t]])),
        custo: Object.fromEntries(
          seguem.map((t) => [t, naoAtendidas.includes(t) && original.custo?.[t] ? { ...original.custo[t] } : { mo: null, mat: null }])
        ),
        rest: Object.keys(rest).length ? rest : undefined,
        conferido: pedeConferencia(ctx, original) ? { chamado: original.chamado, em: ctx.hoje } : original.conferido,
      })
    );
  }
  return sucesso(
    { registros: comSincronizacao(ctx, registros, lojaId) },
    { completas, parciais, naoAtendidas, restanteId }
  );
}

export function registrarFeita(ctx, dados, { novoId = novoUuid } = {}) {
  const loja = lojaPorId(ctx, dados.lojaId);
  if (!loja || !lojaAtiva(loja)) return falha([erro("loja", "Escolha uma loja do cadastro da preventiva.")]);
  const { erros, feitos, metas, campos } = lerVisita(ctx, { lojaId: loja.id, tipos: tiposDaLoja(loja), registroId: null, dados });
  if (erros.length) return falha(erros);
  const registro = { id: novoId(), versao: 0, lojaId: loja.id, ...campos, meta: metas, per: periodicidades(ctx, feitos) };
  const registros = comSincronizacao(ctx, [registro], loja.id);
  return sucesso({ registros }, { registro });
}

export function corrigirRealizada(ctx, id, dados) {
  const original = registroPorId(ctx, id);
  if (original?.status !== "realizada") {
    return falha([erro("registro", "Preventiva realizada não encontrada. Atualize a tela.")]);
  }
  const { lojaId } = original;
  const { erros, feitos, metas, campos } = lerVisita(ctx, {
    lojaId, tipos: original.tipos, registroId: id, dados: { ...dados, data: dados.data ?? original.data, maq: dados.maq ?? original.maq }, anterior: original,
  });
  if (erros.length) return falha(erros);

  // Passou do total antigo do ciclo: o cadastro foi corrigido, então a meta nova é a do cadastro e
  // vale para todas as visitas daquele ciclo.
  const outrasVisitas = new Map();
  const cadastro = lojaPorId(ctx, lojaId)?.maq ?? {};
  for (const t of feitos) {
    const doRegistro = ciclo(ctx, lojaId, t).ciclos.find((c) => c.visitas.some((v) => v.id === id));
    if (doRegistro.ate - original.maq[t] + campos.maq[t] <= doRegistro.meta) continue;
    metas[t] = cadastro[t];
    for (const visita of doRegistro.visitas) {
      if (visita.id === id) continue;
      const atual = outrasVisitas.get(visita.id) ?? visita;
      outrasVisitas.set(visita.id, { ...atual, meta: { ...atual.meta, [t]: cadastro[t] } });
    }
  }

  const soFeitos = (porTipo) => {
    const mantidos = feitos.filter((t) => porTipo?.[t] !== undefined).map((t) => [t, porTipo[t]]);
    return mantidos.length ? Object.fromEntries(mantidos) : undefined;
  };
  const corrigida = comCampos(original, {
    ...campos, meta: metas, enc: soFeitos(original.enc), per: soFeitos(original.per),
  });
  return sucesso(
    { registros: comSincronizacao(ctx, [corrigida, ...outrasVisitas.values()], lojaId) },
    { registro: corrigida }
  );
}

// A próxima passa a contar da última visita feita neste ciclo.
export function encerrarRestante(ctx, lojaId, tipo, motivo) {
  const { pend } = ciclo(ctx, lojaId, tipo);
  if (!pend) return falha([erro("motivo", "Não há restante em aberto. Atualize a tela.")]);
  const razao = texto(motivo);
  const erros = razao
    ? validarTamanho("motivo", razao, LIMITE_TEXTO.motivo)
    : [erro("motivo", "Informe o motivo para encerrar.")];
  if (erros.length) return falha(erros);
  const visita = {
    ...pend.reg,
    enc: { ...pend.reg.enc, [tipo]: { motivo: razao, em: ctx.hoje, faltaram: pend.faltam } },
  };
  return sucesso(
    { registros: comSincronizacao(ctx, [visita], lojaId) },
    { proxima: somarDias(visita.data, configDe(ctx, tipo).per) }
  );
}

// Como cada tipo fica se a visita for salva assim, para mostrar antes de salvar.
// { erros, tipos: [{ tipo, situacao: "completa"|"parcial"|"nao-atendida", pend, proxima, prog }] }
export function previaConclusao(ctx, { registroId = null, lojaId = null, data, maq }) {
  const registro = registroId ? registroPorId(ctx, registroId) : null;
  const loja = lojaPorId(ctx, registro?.lojaId ?? lojaId);
  if (!loja) return { erros: [erro("loja", "Escolha a loja.")], tipos: [] };
  const opcoes = { novoId: () => "previa" };
  let resultado;
  if (!registro) resultado = registrarFeita(ctx, { lojaId: loja.id, data, maq }, opcoes);
  else if (registro.status === "realizada") resultado = corrigirRealizada(ctx, registroId, { data, maq });
  else resultado = concluirProgramacao(ctx, registroId, { data, maq }, opcoes);
  if (resultado.erros.length) return { erros: resultado.erros, tipos: [] };

  const depois = aplicarSalvos(ctx, resultado.corpo);
  return {
    erros: [],
    tipos: (registro?.tipos ?? tiposDaLoja(loja)).map((tipo) => {
      const { pend, limite, prog } = estadoDoTipo(depois, loja, tipo);
      const atendida = lerInteiro(maq?.[tipo] ?? 0) > 0;
      const situacao = !atendida ? "nao-atendida" : pend ? "parcial" : "completa";
      return { tipo, situacao, pend, proxima: situacao === "completa" ? limite : null, prog };
    }),
  };
}

/* ═════════════════════════ Operações: lojas e dias ═════════════════════════ */

// Só as linhas realmente alteradas são gravadas; linha com tudo em branco fica para depois.
export function salvarCadastro(ctx, linhas, { novoId = novoUuid } = {}) {
  const erros = [];
  const lojas = [];
  const registros = [];

  for (const linha of linhas) {
    const loja = lojaPorId(ctx, linha.id);
    const errar = (campo, mensagem) => erros.push(erro(`${linha.id}-${campo}`, `${loja?.nome ?? "Loja"}: ${mensagem}`));
    if (!loja) {
      errar("A", "não encontrada. Atualize a tela.");
      continue;
    }
    const antes = erros.length;
    const incluida = linha.incluida ?? loja.incluida;
    const aceitaC = linha.aceitaC ?? loja.aceitaC;
    const abertas = abertasDaLoja(ctx, loja.id);
    const temAberta = (t) => abertas.some((r) => r.tipos.includes(t));

    if (!incluida && loja.incluida && abertas.length) errar("incluida", "tem programação aberta. Cancele antes de retirar.");
    if (!aceitaC && loja.aceitaC && temAberta("C")) errar("aceitaC", "climatizador tem programação aberta. Cancele ou edite antes.");

    const digitado = { C: loja.maq?.C ?? null, A: loja.maq?.A ?? null, ...linha.maq };
    const maq = { C: null, A: null };
    const tipos = aceitaC ? TIPOS : ["A"];
    const nuncaPreenchida = TIPOS.every((t) => emBranco(loja.maq?.[t]));
    const vazia = tipos.every((t) => emBranco(digitado[t])) && !linha.ultima && (nuncaPreenchida || !incluida);
    for (const t of tipos) {
      const nome = NOME_TIPO[t].toLowerCase();
      if (emBranco(digitado[t])) {
        if (vazia && !temAberta(t)) continue;
        errar(t, `falta a quantidade de ${nome}.${t === "C" ? " Use 0 se não tem." : ""}`);
        continue;
      }
      const n = lerInteiro(digitado[t]);
      if (Number.isNaN(n) || n > 999) errar(t, "use um número inteiro, de 0 a 999.");
      else if (n === 0 && t === "A") errar(t, "toda loja tem ar-condicionado. Informe 1 ou mais.");
      else if (n === 0 && temAberta(t)) errar(t, `${nome} tem programação aberta. Cancele ou edite antes de zerar.`);
      else maq[t] = n;
    }

    if (linha.ultima) {
      if (!dataValida(linha.ultima)) errar("ultima", "informe uma data válida.");
      else if (linha.ultima > ctx.hoje) errar("ultima", "a última preventiva não pode ser futura.");
      else if (!incluida) errar("ultima", "inclua a loja para informar a última preventiva.");
      else if (realizadasDaLoja(ctx, loja.id).length) errar("ultima", "já tem histórico. Use Registrar preventiva já feita.");
    }
    if (erros.length > antes) continue;

    const mudanca = {};
    if (incluida !== loja.incluida) mudanca.incluida = incluida;
    if (aceitaC !== loja.aceitaC) mudanca.aceitaC = aceitaC;
    if (TIPOS.some((t) => maq[t] !== (loja.maq?.[t] ?? null))) mudanca.maq = maq;
    if (Object.keys(mudanca).length) lojas.push({ id: loja.id, versao: loja.versao ?? 0, ...mudanca });

    if (linha.ultima) {
      const feitos = TIPOS.filter((t) => maq[t] > 0);
      registros.push({
        id: novoId(), versao: 0, lojaId: loja.id, tipos: feitos, data: linha.ultima, resp: "", tel: "",
        maq: Object.fromEntries(feitos.map((t) => [t, maq[t]])), chamado: "",
        custo: Object.fromEntries(feitos.map((t) => [t, { mo: null, mat: null }])),
        obs: "Data informada no cadastro.", status: "realizada", ini: true, per: periodicidades(ctx, feitos),
      });
    }
  }
  return erros.length ? falha(erros) : sucesso({ lojas, registros });
}

export function pausarLoja(ctx, lojaId, { motivo, retorno = "", programacoes } = {}) {
  const loja = lojaPorId(ctx, lojaId);
  if (!loja) return falha([erro("loja", "Loja não encontrada. Atualize a tela.")]);
  if (loja.pausa) return falha([erro("loja", "Esta loja já está pausada.")]);
  const razao = texto(motivo);
  const abertas = abertasDaLoja(ctx, loja.id);
  const erros = razao ? validarTamanho("motivo", razao, LIMITE_TEXTO.motivo) : [erro("motivo", "Informe o motivo da pausa.")];
  if (retorno) erros.push(...validarDataFutura(ctx, retorno, "retorno"));
  if (abertas.length && !["manter", "cancelar"].includes(programacoes)) {
    erros.push(erro("programacoes", "Escolha manter ou cancelar a programação."));
  }
  if (erros.length) return falha(erros);
  return sucesso({
    lojas: [{ id: loja.id, versao: loja.versao ?? 0, pausa: { motivo: razao, retorno: retorno || null, em: ctx.hoje } }],
    registros: programacoes === "cancelar" ? abertas.map(cancelado) : [],
  });
}

// Com `data`, resolve o que ficou sem data válida: remarca a programação que venceu durante a pausa
// e programa os tipos vencidos ou sem data (responsável: o informado, ou o último que atendeu).
export function reativarLoja(ctx, lojaId, { data = "", resp, tel, motivo = "" } = {}, { novoId = novoUuid } = {}) {
  const loja = lojaPorId(ctx, lojaId);
  if (!loja?.pausa) return falha([erro("loja", "Esta loja não está pausada. Atualize a tela.")]);
  const mudanca = {
    id: loja.id,
    versao: loja.versao ?? 0,
    pausa: null,
    pausas: comTeto([...(loja.pausas ?? []), { ...loja.pausa, fim: ctx.hoje }]),
  };
  if (!data) return sucesso({ lojas: [mudanca] });
  const errosData = validarDataFutura(ctx, data);
  if (errosData.length) return falha(errosData);

  const reativada = aplicarSalvos(ctx, { lojas: [mudanca] });
  const estados = estadosDaLoja(reativada, lojaPorId(reativada, lojaId));
  const urgentes = estados.filter((e) => e.sit === "vencida" || estadoSemData(e));
  const alvos = urgentes.length ? urgentes : estados.filter((e) => !e.prog);
  if (!alvos.length) return falha([erro("data", "A loja já tem programação. Reative sem data e edite, se precisar.")]);

  const registros = alvos.filter((e) => e.prog).map((e) => mudarData(ctx, e.prog, data, motivo || "Loja reativada."));
  const semProgramacao = ordenarTipos(alvos.filter((e) => !e.prog).flatMap((e) => e.tipos));
  if (semProgramacao.length) {
    const sugerido = registros[0] ?? responsavelSugerido(ctx, lojaId, semProgramacao);
    const nova = criarProgramacao(
      reativada,
      { lojaId, tipos: semProgramacao, data, resp: resp ?? sugerido?.resp, tel: tel ?? sugerido?.tel },
      { novoId }
    );
    if (nova.erros.length) return falha(nova.erros);
    registros.push(nova.registro);
  }
  return sucesso({ lojas: [mudanca], registros });
}

export function salvarDias(ctx, dias) {
  const erros = [];
  const config = { versao: ctx.config?.versao ?? 0 };
  for (const t of TIPOS) {
    const per = lerInteiro(dias?.[t]?.per);
    const aviso = lerInteiro(dias?.[t]?.aviso);
    const perOk = per >= 1 && per <= 3650;
    if (!perOk) erros.push(erro(`per-${t}`, `${NOME_TIPO[t]}: periodicidade em dias inteiros, de 1 a 3650.`));
    if (!(aviso >= 0 && aviso <= 365)) erros.push(erro(`aviso-${t}`, `${NOME_TIPO[t]}: alerta em dias inteiros, de 0 a 365.`));
    else if (perOk && aviso >= per) erros.push(erro(`aviso-${t}`, `${NOME_TIPO[t]}: o alerta deve ser menor que a periodicidade.`));
    config[t] = { per, aviso };
  }
  return erros.length ? falha(erros) : sucesso({ config });
}
