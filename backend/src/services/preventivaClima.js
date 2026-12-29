// backend/src/services/preventivaClima.js
// Preventiva de climatização (aba PCM): configuração de dias, cadastro de máquinas por loja e
// registros de preventiva. Contrato: docs/superpowers/specs/2026-12-29-preventiva-climatizacao-contrato.md
//
// Persistência em app_config, UMA LINHA POR REGISTRO (sem blob único, sem DDL):
//   - "preventiva-clima:config"             → { C:{per,aviso}, A:{per,aviso}, versao }
//   - "preventiva-clima:loja:<chaveDesk>"   → parte editável da loja + nome/uf/razão social
//   - "preventiva-clima:registro:<uuid>"    → registro de preventiva
// Nada é apagado: excluir um registro = status "cancelada". Não há cache: cada GET lê o banco.
import { getSupabaseClient } from "./supabaseClient.js";
import { fetchClientesDesk } from "./clientesDesk.js";
import { fetchChamados } from "./chamados.js";
import { fetchCodigoClientePorUsuario, fetchUsuarios } from "./usuarios.js";
import { excluirCancelados } from "./filtros.js";
import { isFinalizado } from "./indicadores.js";
import { dataHojeBrasilia } from "./relatoriosDiarios.js";

export const PREFIXO = "preventiva-clima:";
export const CHAVE_CONFIG = `${PREFIXO}config`;
export const PREFIXO_LOJA = `${PREFIXO}loja:`;
export const PREFIXO_REGISTRO = `${PREFIXO}registro:`;

export const TIPOS = ["C", "A"]; // C = climatizador, A = ar-condicionado
export const STATUS = ["programada", "realizada", "cancelada"];
export const CONFIG_PADRAO = { C: { per: 90, aviso: 15 }, A: { per: 90, aviso: 15 } };

export const LIMITES = {
  porChamada: 500,
  maquinas: 999,
  custo: 10_000_000,
  resp: 120,
  tel: 40,
  obs: 1000,
  motivo: 500,
  mudancas: 200,
  pausas: 200,
  diasPeriodo: 60,
};

export const MENSAGEM_CONFLITO = "Esta informação foi alterada em outra tela. Atualize e tente de novo.";
const AVISO_CHAMADOS = "Não foi possível consultar os chamados no Desk agora. A situação deles pode não aparecer.";
const AVISO_LOJAS = "Não foi possível carregar a lista de lojas do Desk agora. Só aparecem as lojas já cadastradas aqui.";

const NOME_TIPO = { C: "climatizador", A: "ar-condicionado" };
const CHAVE_CD_BAHIA = "32"; // CD de Feira de Santana: único fora de MG com climatizador
const CHAVE_INCLUIDA_EXTRA = "6"; // loja cuja razão social foge do padrão MULTICOM
const PADRAO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PADRAO_CHAMADO = /^[A-Za-z0-9-]{1,20}$/;
const TAMANHO_PAGINA = 1000; // teto padrão de linhas por resposta do PostgREST
const IDADE_MINIMA_RECARGA_MS = 60 * 1000;

// Erro esperado (validação, conflito, Desk fora): a rota responde `status` com a mensagem.
export class ErroPreventiva extends Error {
  constructor(mensagem, { status = 400, conflito = false } = {}) {
    super(mensagem);
    this.name = "ErroPreventiva";
    this.status = status;
    this.conflito = conflito;
  }
}

const falhar = (mensagem) => {
  throw new ErroPreventiva(mensagem);
};
const erroConflito = () => new ErroPreventiva(MENSAGEM_CONFLITO, { status: 409, conflito: true });

// ---------------------------------------------------------------------------------------------
// Validação e normalização (puras)
// ---------------------------------------------------------------------------------------------

const ehObjeto = (valor) => valor !== null && typeof valor === "object" && !Array.isArray(valor);
const semVazios = (objeto) => Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== undefined));
const ausente = (valor) => valor === undefined || valor === null;
const ehInteiro = (valor, min, max) => Number.isInteger(valor) && valor >= min && valor <= max;

// "AAAA-MM-DD" que existe no calendário (30/02 não passa).
export function dataValida(valor) {
  const m = typeof valor === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor) : null;
  if (!m) return false;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (ano < 2000 || ano > 2100) return false;
  return new Date(Date.UTC(ano, mes - 1, dia)).toISOString().slice(0, 10) === valor;
}

function normalizarData(valor, rotulo) {
  if (!dataValida(valor)) falhar(`${rotulo} inválida.`);
  return valor;
}

// Uma preventiva dura um ou mais dias. Devolve a outra ponta do período, ou undefined se é o mesmo dia.
function normalizarPeriodo(inicio, fim, opcional) {
  if (ausente(opcional === "fim" ? fim : inicio)) return undefined;
  normalizarData(inicio, "Data de início");
  normalizarData(fim, "Data de fim");
  if (fim < inicio) falhar("O fim não pode ser antes do início.");
  if ((Date.parse(fim) - Date.parse(inicio)) / 86_400_000 >= LIMITES.diasPeriodo) {
    falhar(`O período pode ter até ${LIMITES.diasPeriodo} dias.`);
  }
  if (fim === inicio) return undefined;
  return opcional === "fim" ? fim : inicio;
}

function normalizarTexto(valor, rotulo, limite, { obrigatorio = false } = {}) {
  if (!ausente(valor) && typeof valor !== "string") falhar(`${rotulo}: texto inválido.`);
  // O jsonb do Postgres recusa o caractere nulo e surrogates soltos (emoji cortado ao meio).
  const texto = (valor ?? "").replaceAll("\u0000", "").toWellFormed().trim();
  if (obrigatorio && !texto) falhar(`${rotulo}: preenchimento obrigatório.`);
  if (texto.length > limite) falhar(`${rotulo}: use no máximo ${limite} caracteres.`);
  return texto;
}

function normalizarMotivo(valor, opcoes) {
  return normalizarTexto(valor, "Motivo", LIMITES.motivo, opcoes);
}

function normalizarObjeto(valor, rotulo) {
  if (!ehObjeto(valor)) falhar(`${rotulo}: formato inválido.`);
  return valor;
}

function normalizarLista(valor, rotulo, limite) {
  if (!Array.isArray(valor)) falhar(`${rotulo}: formato inválido.`);
  if (valor.length > limite) falhar(`${rotulo}: no máximo ${limite} itens.`);
  return valor.map((item) => normalizarObjeto(item, rotulo));
}

function normalizarVersao(valor) {
  if (ausente(valor)) return 0;
  if (!ehInteiro(valor, 0, Number.MAX_SAFE_INTEGER)) falhar("Versão inválida.");
  return valor;
}

export function codigoChamadoValido(valor) {
  return typeof valor === "string" && PADRAO_CHAMADO.test(valor);
}

function normalizarChamado(valor) {
  const codigo = normalizarTexto(valor, "Chamado do Desk", 20);
  if (codigo && !codigoChamadoValido(codigo)) falhar("Chamado do Desk: use só números e hífen, como 1226-000123.");
  return codigo;
}

function normalizarValor(valor, rotulo) {
  if (ausente(valor)) return null; // null = não informado; 0 = sem custo
  if (typeof valor !== "number" || !Number.isFinite(valor) || valor < 0) falhar(`${rotulo}: informe um valor igual ou maior que zero.`);
  if (valor > LIMITES.custo) falhar(`${rotulo}: valor acima do limite de R$ 10 milhões.`);
  const centavos = Math.round(valor * 100);
  if (Math.abs(valor * 100 - centavos) > 1e-5) falhar(`${rotulo}: use no máximo 2 casas decimais.`);
  return centavos / 100;
}

// Monta { C?, A? } só com os tipos do registro, ignorando os ausentes. Devolve undefined se vazio.
function porTipo(valor, tipos, rotulo, normalizar) {
  if (ausente(valor)) return undefined;
  normalizarObjeto(valor, rotulo);
  const saida = {};
  for (const tipo of tipos) {
    if (!ausente(valor[tipo])) saida[tipo] = normalizar(valor[tipo], tipo);
  }
  return Object.keys(saida).length > 0 ? saida : undefined;
}

function normalizarQuantidade(valor, tipo) {
  if (!ehInteiro(valor, 0, LIMITES.maquinas)) {
    falhar(`Quantidade de ${NOME_TIPO[tipo]}: use um número inteiro de 0 a ${LIMITES.maquinas}.`);
  }
  return valor;
}

export function normalizarConfig(entrada) {
  normalizarObjeto(entrada, "Configuração");
  const saida = {};
  for (const tipo of TIPOS) {
    const { per, aviso } = normalizarObjeto(entrada[tipo], `Configuração de ${NOME_TIPO[tipo]}`);
    if (!ehInteiro(per, 1, 3650)) falhar(`Periodicidade de ${NOME_TIPO[tipo]}: use de 1 a 3650 dias.`);
    if (!ehInteiro(aviso, 0, 365)) falhar(`Alerta de ${NOME_TIPO[tipo]}: use de 0 a 365 dias.`);
    saida[tipo] = { per, aviso };
  }
  return saida;
}

function normalizarPausa(entrada, { encerrada = false } = {}) {
  normalizarObjeto(entrada, "Pausa");
  const pausa = {
    motivo: normalizarMotivo(entrada.motivo, { obrigatorio: true }),
    retorno: entrada.retorno ? normalizarData(entrada.retorno, "Previsão de retorno") : null,
    em: normalizarData(entrada.em, "Data da pausa"),
  };
  if (encerrada) pausa.fim = normalizarData(entrada.fim, "Data do fim da pausa");
  return pausa;
}

// Campos editáveis da loja que vieram na chamada (parcial): o que não veio fica como estava.
export function normalizarLoja(entrada, salva = {}) {
  const saida = {};
  for (const campo of ["aceitaC", "incluida"]) {
    const valor = ausente(entrada[campo]) ? salva[campo] : entrada[campo];
    if (ausente(valor)) continue; // sem valor salvo: continua valendo o padrão
    if (typeof valor !== "boolean") falhar("Cadastro da loja: opção inválida.");
    saida[campo] = valor;
  }

  const maq = { C: salva.maq?.C ?? null, A: salva.maq?.A ?? null };
  if (!ausente(entrada.maq)) {
    normalizarObjeto(entrada.maq, "Máquinas");
    for (const tipo of TIPOS) {
      if (entrada.maq[tipo] === undefined) continue;
      maq[tipo] = entrada.maq[tipo] === null ? null : normalizarQuantidade(entrada.maq[tipo], tipo);
    }
  }
  saida.maq = maq;

  if (entrada.pausa === undefined) saida.pausa = salva.pausa ?? null;
  else saida.pausa = entrada.pausa === null ? null : normalizarPausa(entrada.pausa);

  saida.pausas = ausente(entrada.pausas)
    ? salva.pausas ?? []
    : normalizarLista(entrada.pausas, "Histórico de pausas", LIMITES.pausas).map((p) => normalizarPausa(p, { encerrada: true }));
  return saida;
}

function normalizarCustos(entrada, tipos) {
  const custos = ausente(entrada) ? {} : normalizarObjeto(entrada, "Custo");
  const custo = {};
  for (const tipo of tipos) {
    const valores = ausente(custos[tipo]) ? {} : normalizarObjeto(custos[tipo], "Custo");
    custo[tipo] = {
      mo: normalizarValor(valores.mo, `Mão de obra de ${NOME_TIPO[tipo]}`),
      mat: normalizarValor(valores.mat, `Material de ${NOME_TIPO[tipo]}`),
    };
  }
  return custo;
}

// Registro completo (não parcial), montado por lista de campos. `aceitaC` é da loja; um registro
// que já tinha climatizador pode ser corrigido mesmo que a loja tenha deixado de aceitar.
export function normalizarRegistro(entrada, { hoje, aceitaC, atual = null }) {
  if (!["programada", "realizada"].includes(entrada.status)) falhar("Situação da preventiva inválida.");
  const realizada = entrada.status === "realizada";

  if (!Array.isArray(entrada.tipos) || entrada.tipos.length === 0) falhar("Escolha pelo menos um tipo de equipamento.");
  if (entrada.tipos.some((tipo) => !TIPOS.includes(tipo))) falhar("Tipo de equipamento inválido.");
  if (new Set(entrada.tipos).size !== entrada.tipos.length) falhar("Tipo de equipamento repetido.");
  const tipos = TIPOS.filter((tipo) => entrada.tipos.includes(tipo));
  if (tipos.includes("C") && !aceitaC && !atual?.tipos?.includes("C")) falhar("Esta loja não tem climatizador.");

  const data = normalizarData(entrada.data, realizada ? "Data realizada" : "Data programada");
  if (realizada && data > hoje) falhar("A data realizada não pode ser futura.");

  const maq = porTipo(entrada.maq, tipos, "Máquinas", normalizarQuantidade) ?? {};
  const meta = porTipo(entrada.meta, tipos, "Total de máquinas", normalizarQuantidade);
  if (realizada) {
    for (const tipo of tipos) {
      if (!(maq[tipo] >= 1)) falhar(`Informe pelo menos 1 máquina atendida de ${NOME_TIPO[tipo]}.`);
      if (meta?.[tipo] !== undefined && maq[tipo] > meta[tipo]) {
        falhar(`Máquinas atendidas de ${NOME_TIPO[tipo]} (${maq[tipo]}) acima do total (${meta[tipo]}).`);
      }
    }
  }

  const custo = normalizarCustos(entrada.custo, tipos);

  const registro = {
    tipos,
    data,
    resp: normalizarTexto(entrada.resp, "Responsável", LIMITES.resp, { obrigatorio: !realizada }),
    tel: normalizarTexto(entrada.tel, "Telefone do responsável", LIMITES.tel, { obrigatorio: !realizada }),
    maq,
    chamado: normalizarChamado(entrada.chamado),
    custo,
    obs: normalizarTexto(entrada.obs, "Observação", LIMITES.obs),
    status: entrada.status,
  };

  // Opcionais: só entram quando têm conteúdo.
  const opcionais = {
    // Programada: `data` é o início. Realizada: `data` é o fim, que conta para a próxima.
    fim: realizada ? undefined : normalizarPeriodo(data, entrada.fim, "fim"),
    inicio: realizada ? normalizarPeriodo(entrada.inicio, data, "inicio") : undefined,
    meta,
    enc: porTipo(entrada.enc, tipos, "Encerramento", (enc) => {
      normalizarObjeto(enc, "Encerramento");
      if (!ehInteiro(enc.faltaram, 0, LIMITES.maquinas)) falhar("Encerramento: quantidade que faltou inválida.");
      return {
        motivo: normalizarMotivo(enc.motivo, { obrigatorio: true }),
        em: normalizarData(enc.em, "Data do encerramento"),
        faltaram: enc.faltaram,
      };
    }),
    rest: porTipo(entrada.rest, tipos.filter((tipo) => entrada.rest?.[tipo]), "Restante", () => 1),
    per: porTipo(entrada.per, tipos, "Periodicidade", (per) => {
      if (!ehInteiro(per, 1, 3650)) falhar("Periodicidade: use de 1 a 3650 dias.");
      return per;
    }),
  };
  if (!ausente(entrada.mud)) {
    const mud = normalizarLista(entrada.mud, "Mudanças de data", LIMITES.mudancas).map((m) => ({
      de: normalizarData(m.de, "Mudança de data: data anterior"),
      para: normalizarData(m.para, "Mudança de data: data nova"),
      em: normalizarData(m.em, "Mudança de data: dia da mudança"),
      motivo: normalizarMotivo(m.motivo),
      ...semVazios({ deFim: normalizarPeriodo(m.de, m.deFim, "fim"), paraFim: normalizarPeriodo(m.para, m.paraFim, "fim") }),
    }));
    if (mud.length > 0) opcionais.mud = mud;
  }
  if (!ausente(entrada.conferido)) {
    const chamado = normalizarChamado(normalizarObjeto(entrada.conferido, "Conferência").chamado);
    if (chamado) opcionais.conferido = { chamado, em: normalizarData(entrada.conferido.em, "Data da conferência") };
  }
  if (realizada && entrada.ini === true) opcionais.ini = true;
  // O que estava programado antes de concluir; é o que volta se a preventiva for reaberta.
  if (realizada && !ausente(entrada.plano)) {
    const plano = normalizarObjeto(entrada.plano, "Programação original");
    opcionais.plano = {
      data: normalizarData(plano.data, "Data programada original"),
      maq: porTipo(plano.maq, tipos, "Máquinas programadas", normalizarQuantidade) ?? {},
      custo: normalizarCustos(plano.custo, tipos),
      resp: normalizarTexto(plano.resp, "Responsável original", LIMITES.resp),
      tel: normalizarTexto(plano.tel, "Telefone original", LIMITES.tel),
      chamado: normalizarChamado(plano.chamado),
      obs: normalizarTexto(plano.obs, "Observação original", LIMITES.obs),
      ...semVazios({ fim: normalizarPeriodo(plano.data, plano.fim, "fim") }),
    };
    const rest = porTipo(plano.rest, tipos.filter((tipo) => plano.rest?.[tipo]), "Restante original", () => 1);
    if (rest) opcionais.plano.rest = rest;
    // Programação que nasceu desta conclusão, com o que não foi atendido.
    if (!ausente(plano.junto)) {
      if (typeof plano.junto !== "string" || !PADRAO_UUID.test(plano.junto)) falhar("Programação original: restante inválido.");
      opcionais.plano.junto = plano.junto.toLowerCase();
    }
  }

  return { ...registro, ...semVazios(opcionais) };
}

// ---------------------------------------------------------------------------------------------
// Lojas: padrões e montagem da resposta (puras)
// ---------------------------------------------------------------------------------------------

export function aceitaCPadrao({ id, uf }) {
  return uf === "MG" || id === CHAVE_CD_BAHIA;
}

export function incluidaPadrao({ id, razaoSocial, ativo = true }) {
  if (!ativo) return false;
  if (id === CHAVE_INCLUIDA_EXTRA) return true;
  const razao = String(razaoSocial ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  return razao.startsWith("MULTICOM ATACADO") || razao.startsWith("MULTICOM DISTRIBUICAO");
}

// Identificação da loja: o Desk manda; o que foi guardado no payload cobre loja que sumiu do Desk
// (ou o Desk fora do ar).
function identificar(id, cliente, salva) {
  return {
    id,
    nome: cliente?.nome || salva?.nome || `Cliente ${id}`,
    razaoSocial: cliente?.razaoSocial || salva?.razaoSocial || "",
    uf: cliente?.uf ?? salva?.uf ?? null,
    ativo: cliente?.ativo ?? true,
  };
}

export function montarLoja(id, cliente, salva) {
  const dados = identificar(id, cliente, salva);
  return {
    id,
    nome: dados.nome,
    uf: dados.uf,
    aceitaC: salva?.aceitaC ?? aceitaCPadrao(dados),
    incluida: salva?.incluida ?? incluidaPadrao(dados),
    maq: { C: salva?.maq?.C ?? null, A: salva?.maq?.A ?? null },
    pausa: salva?.pausa ?? null,
    pausas: salva?.pausas ?? [],
    versao: salva?.versao ?? 0,
  };
}

function montarConfig(salva) {
  return {
    C: { ...CONFIG_PADRAO.C, ...salva?.C },
    A: { ...CONFIG_PADRAO.A, ...salva?.A },
    versao: salva?.versao ?? 0,
  };
}

// Separa as linhas do app_config em config, lojas (Map id → payload) e registros (idem).
function organizar(linhas) {
  const estado = { config: null, lojas: new Map(), registros: new Map() };
  for (const { key, payload } of linhas) {
    if (key === CHAVE_CONFIG) estado.config = payload;
    else if (key.startsWith(PREFIXO_LOJA)) estado.lojas.set(key.slice(PREFIXO_LOJA.length), payload);
    else if (key.startsWith(PREFIXO_REGISTRO)) estado.registros.set(key.slice(PREFIXO_REGISTRO.length), payload);
  }
  return estado;
}

// ---------------------------------------------------------------------------------------------
// Chamados do Desk (puras)
// ---------------------------------------------------------------------------------------------

const CHAMADO_NAO_ENCONTRADO = {
  encontrado: false, status: null, abertura: null, fechadoEm: null, cancelado: false, cliente: null, lojaId: null,
};

const dataDesk = (valor) => (valor && !String(valor).startsWith("0000") ? String(valor).slice(0, 10) : null);

// Resumo de um chamado da lista BRUTA do Desk. Cancelado nunca conta como fechado, mesmo quando o
// Desk preenche a data de finalização.
export function resumirChamado(chamado, { clientePorUsuario, codigoClientePorUsuario }) {
  if (!chamado) return { ...CHAMADO_NAO_ENCONTRADO };
  const cancelado = excluirCancelados([chamado]).length === 0;
  const codigoCliente = codigoClientePorUsuario.get(chamado.ChaveUsuario);
  return {
    encontrado: true,
    status: chamado.NomeStatus ?? null,
    abertura: dataDesk(chamado.DataCriacao),
    fechadoEm: !cancelado && isFinalizado(chamado) ? dataDesk(chamado.DataFinalizacao) : null,
    cancelado,
    cliente: clientePorUsuario.get(chamado.ChaveUsuario) ?? null,
    lojaId: ausente(codigoCliente) || codigoCliente === "" ? null : String(codigoCliente),
  };
}

// { [codigo]: resumo } para os códigos pedidos, numa passada só pela lista.
export function resumirChamados(codigos, chamados, contexto) {
  const porCodigo = new Map([...codigos].map((codigo) => [codigo, null]));
  for (const chamado of chamados) {
    const codigo = String(chamado.CodChamado ?? "").trim();
    if (porCodigo.has(codigo)) porCodigo.set(codigo, chamado);
  }
  return Object.fromEntries([...porCodigo].map(([codigo, chamado]) => [codigo, resumirChamado(chamado, contexto)]));
}

async function carregarChamadosDesk({ forceRefresh = false } = {}) {
  const [{ data, fetchedAt }, clientePorUsuario, codigoClientePorUsuario] = await Promise.all([
    fetchChamados({ forceRefresh }),
    fetchUsuarios(),
    fetchCodigoClientePorUsuario(),
  ]);
  return { chamados: data, fetchedAt, clientePorUsuario, codigoClientePorUsuario };
}

// ---------------------------------------------------------------------------------------------
// Repositórios: { lerTudo() → [{ key, payload }], gravar([{ key, payload }]) }
// ---------------------------------------------------------------------------------------------

export function criarRepositorioSupabase({ obterCliente = getSupabaseClient } = {}) {
  return {
    // Paginação pela própria chave (e não por offset): uma linha inserida no meio da leitura não
    // desloca as páginas. O `count` é o que ainda falta a partir da última chave lida.
    async lerTudo() {
      const linhas = [];
      let ultima = null;
      for (;;) {
        let consulta = obterCliente()
          .from("app_config")
          .select("key, payload", { count: "exact" })
          .like("key", `${PREFIXO}%`);
        if (ultima !== null) consulta = consulta.gt("key", ultima);
        const { data, count, error } = await consulta.order("key", { ascending: true }).limit(TAMANHO_PAGINA);
        if (error) throw error;
        linhas.push(...data);
        if (data.length === 0 || data.length >= count) return linhas;
        ultima = data.at(-1).key;
      }
    },
    // Um único upsert = um único INSERT no Postgres: grava tudo ou nada.
    async gravar(linhas) {
      const updated_at = new Date().toISOString();
      const { error } = await obterCliente()
        .from("app_config")
        .upsert(linhas.map(({ key, payload }) => ({ key, payload, updated_at })));
      if (error) throw error;
    },
  };
}

// Versão em memória, para testes. `gravacoes` guarda cada chamada de gravar.
export function criarRepositorioMemoria(linhasIniciais = []) {
  const linhas = new Map(linhasIniciais.map(({ key, payload }) => [key, structuredClone(payload)]));
  const gravacoes = [];
  return {
    linhas,
    gravacoes,
    async lerTudo() {
      return [...linhas].map(([key, payload]) => ({ key, payload: structuredClone(payload) }));
    },
    async gravar(novas) {
      gravacoes.push(structuredClone(novas));
      for (const { key, payload } of novas) linhas.set(key, structuredClone(payload));
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Serviço
// ---------------------------------------------------------------------------------------------

function validarCorpo(corpo) {
  if (!ehObjeto(corpo)) falhar("Corpo da requisição inválido.");
  const lista = (campo, rotulo) =>
    ausente(corpo[campo]) ? [] : normalizarLista(corpo[campo], rotulo, LIMITES.porChamada);

  const lojas = lista("lojas", "Lojas").map((entrada) => {
    const id = String(entrada.id ?? "");
    if (!/^\d{1,12}$/.test(id)) falhar("Loja inválida.");
    return { id, entrada, versao: normalizarVersao(entrada.versao) };
  });
  const registros = lista("registros", "Registros").map((entrada) => {
    if (typeof entrada.id !== "string" || !PADRAO_UUID.test(entrada.id)) falhar("Identificador do registro inválido.");
    if (!STATUS.includes(entrada.status)) falhar("Situação da preventiva inválida.");
    const versao = normalizarVersao(entrada.versao);
    return { id: entrada.id.toLowerCase(), lojaId: String(entrada.lojaId ?? ""), entrada, versao };
  });
  for (const itens of [lojas, registros]) {
    if (new Set(itens.map((item) => item.id)).size !== itens.length) falhar("Há itens repetidos na mesma gravação.");
  }

  const config = ausente(corpo.config)
    ? null
    : { valores: normalizarConfig(corpo.config), versao: normalizarVersao(corpo.config.versao) };
  return { config, lojas, registros };
}

const dataBr = (data) => data.split("-").reverse().join("/");

export function criarServicoPreventivaClima({
  repositorio = criarRepositorioSupabase(),
  carregarClientes = fetchClientesDesk,
  carregarChamados = carregarChamadosDesk,
  obterHoje = dataHojeBrasilia,
  agora = () => new Date(),
  logErro = console.error,
} = {}) {
  // Fila de escrita: "reler → comparar versão → gravar" não pode intercalar entre requisições.
  let fila = Promise.resolve();
  function comTrava(fn) {
    const execucao = fila.then(fn);
    fila = execucao.catch(() => {});
    return execucao;
  }

  // Map id → cliente do Desk, ou null com o Desk fora do ar.
  async function clientesPorId() {
    try {
      return new Map((await carregarClientes()).map((cliente) => [cliente.id, cliente]));
    } catch (erro) {
      logErro("[preventivaClima] Falha ao carregar os clientes do Desk:", erro);
      return null;
    }
  }

  async function obter() {
    const [linhas, clientes] = await Promise.all([repositorio.lerTudo(), clientesPorId()]);
    const estado = organizar(linhas);
    const registros = [...estado.registros.values()]
      .filter((r) => r.status !== "cancelada")
      .sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));

    const ids = new Set([...(clientes?.keys() ?? []), ...estado.lojas.keys()]);
    const lojas = [...ids]
      .map((id) => montarLoja(id, clientes?.get(id), estado.lojas.get(id)))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

    const avisos = clientes ? [] : [AVISO_LOJAS];
    let chamados = {};
    const codigos = new Set(registros.map((r) => r.chamado).filter(Boolean));
    if (codigos.size > 0) {
      try {
        const desk = await carregarChamados();
        chamados = resumirChamados(codigos, desk.chamados, desk);
      } catch (erro) {
        logErro("[preventivaClima] Falha ao consultar os chamados do Desk:", erro);
        avisos.push(AVISO_CHAMADOS);
      }
    }

    return {
      hoje: obterHoje(),
      config: montarConfig(estado.config),
      lojas,
      registros,
      chamados,
      ...(avisos.length > 0 ? { avisoDesk: avisos.join(" ") } : {}),
    };
  }

  async function consultarChamado(codigo) {
    const cod = String(codigo ?? "").trim();
    if (!codigoChamadoValido(cod)) falhar("Número de chamado inválido.");

    const [linhas, resumo] = await Promise.all([repositorio.lerTudo(), resumoDoChamado(cod)]);
    const usadoEm = [...organizar(linhas).registros.values()]
      .filter((r) => r.status !== "cancelada" && r.chamado === cod)
      .map((r) => r.id);
    return { ...resumo, usadoEm };
  }

  async function resumoDoChamado(cod) {
    try {
      const desk = await carregarChamados();
      const resumo = resumirChamados([cod], desk.chamados, desk)[cod];
      if (resumo.encontrado || agora().getTime() - (desk.fetchedAt ?? 0) < IDADE_MINIMA_RECARGA_MS) return resumo;
      // Chamado recém-aberto pode não estar na lista em cache: busca de novo antes de dizer que
      // não existe.
      const nova = await carregarChamados({ forceRefresh: true });
      return resumirChamados([cod], nova.chamados, nova)[cod];
    } catch (erro) {
      logErro("[preventivaClima] Falha ao consultar o chamado no Desk:", erro);
      throw new ErroPreventiva("Não foi possível consultar o Desk agora. Tente de novo em instantes.", { status: 502 });
    }
  }

  async function salvar(corpo) {
    const pedido = validarCorpo(corpo);
    if (!pedido.config && pedido.lojas.length === 0 && pedido.registros.length === 0) falhar("Nada para salvar.");
    // Fora da trava: a primeira consulta ao Desk leva segundos.
    const clientes = await clientesPorId();
    return comTrava(() => gravarPedido(pedido, clientes));
  }

  async function gravarPedido(pedido, clientes) {
    const estado = organizar(await repositorio.lerTudo());

    const conflito =
      (pedido.config && pedido.config.versao !== (estado.config?.versao ?? 0)) ||
      pedido.lojas.some(({ id, versao }) => versao !== (estado.lojas.get(id)?.versao ?? 0)) ||
      pedido.registros.some(({ id, versao }) => versao !== (estado.registros.get(id)?.versao ?? 0));
    if (conflito) throw erroConflito();

    const hoje = obterHoje();
    const agoraIso = agora().toISOString();
    const linhas = [];
    const resposta = { config: null, lojas: [], registros: [] };

    if (pedido.config) {
      const config = { ...pedido.config.valores, versao: pedido.config.versao + 1 };
      linhas.push({ key: CHAVE_CONFIG, payload: config });
      resposta.config = config;
    }

    const exigirLoja = (id) => {
      if (clientes?.has(id) || estado.lojas.has(id)) return;
      if (clientes) falhar("Loja não encontrada.");
      throw new ErroPreventiva("Não foi possível consultar as lojas no Desk agora. Tente de novo em instantes.", { status: 503 });
    };
    const guardarLoja = (id, campos) => {
      const { nome, razaoSocial, uf } = identificar(id, clientes?.get(id), estado.lojas.get(id));
      const payload = { id, nome, razaoSocial, uf, ...campos };
      estado.lojas.set(id, payload);
      linhas.push({ key: `${PREFIXO_LOJA}${id}`, payload });
    };

    for (const { id, entrada, versao } of pedido.lojas) {
      exigirLoja(id);
      const nome = montarLoja(id, clientes?.get(id), estado.lojas.get(id)).nome;
      comContexto(pedido.lojas.length > 1 ? nome : null, () => {
        guardarLoja(id, { ...normalizarLoja(entrada, estado.lojas.get(id)), versao: versao + 1 });
        const loja = montarLoja(id, clientes?.get(id), estado.lojas.get(id));
        if (loja.maq.C > 0 && !loja.aceitaC) falhar("Esta loja não aceita climatizador. Zere a quantidade ou libere o climatizador na loja.");
        resposta.lojas.push(loja);
      });
    }

    for (const { id, lojaId, entrada, versao } of pedido.registros) {
      const atual = estado.registros.get(id) ?? null;
      const comum = { criadoEm: atual?.criadoEm ?? agoraIso, atualizadoEm: agoraIso, versao: versao + 1 };
      let registro;
      if (entrada.status === "cancelada") {
        // Excluir só muda a situação: o conteúdo guardado fica como estava.
        if (!atual) falhar("A preventiva a excluir não existe.");
        registro = { ...atual, ...comum, status: "cancelada" };
      } else {
        if (atual?.lojaId !== lojaId) exigirLoja(lojaId);
        const loja = montarLoja(lojaId, clientes?.get(lojaId), estado.lojas.get(lojaId));
        registro = comContexto(pedido.registros.length > 1 ? loja.nome : null, () => ({
          id,
          lojaId,
          ...normalizarRegistro(entrada, { hoje, aceitaC: loja.aceitaC, atual }),
          ...comum,
        }));
        // Loja ainda sem linha própria: guarda nome/UF para ela não perder a identificação se
        // sumir do Desk. Versão 0 = continua "nova" para quem for editar o cadastro.
        if (!estado.lojas.has(lojaId) && clientes?.has(lojaId)) guardarLoja(lojaId, { versao: 0 });
      }
      estado.registros.set(id, registro);
      linhas.push({ key: `${PREFIXO_REGISTRO}${id}`, payload: registro });
      resposta.registros.push(registro);
    }

    // Conferido no estado FINAL do lote: pode concluir uma e abrir outra na mesma gravação.
    validarUmaAberta(resposta.registros, estado.registros.values(), (id) =>
      montarLoja(id, clientes?.get(id), estado.lojas.get(id)).nome
    );

    await repositorio.gravar(linhas);
    return resposta;
  }

  return { obter, consultarChamado, salvar };
}

// Num lote, diz de qual loja é o erro de validação.
function comContexto(nome, fn) {
  try {
    return fn();
  } catch (erro) {
    if (nome && erro instanceof ErroPreventiva) erro.message = `${nome}: ${erro.message}`;
    throw erro;
  }
}

function validarUmaAberta(gravados, todos, nomeDaLoja) {
  const abertas = new Map(); // "lojaId|tipo" → registros abertos
  for (const registro of todos) {
    if (registro.status !== "programada") continue;
    for (const tipo of registro.tipos) {
      const chave = `${registro.lojaId}|${tipo}`;
      abertas.set(chave, [...(abertas.get(chave) ?? []), registro]);
    }
  }
  for (const registro of gravados) {
    if (registro.status !== "programada") continue;
    for (const tipo of registro.tipos) {
      const outra = abertas.get(`${registro.lojaId}|${tipo}`).find((r) => r.id !== registro.id);
      if (outra) {
        falhar(`${nomeDaLoja(registro.lojaId)}: já existe programação aberta de ${NOME_TIPO[tipo]} para ${dataBr(outra.data)}.`);
      }
    }
  }
}
