const ESPECIALIDADES_EM_ESCOPO = new Set(["Manutenção", "Engenharia"]);

const PREFIXO_PREVENTIVA = "Preventiva - ";
const PREFIXO_ROTINA = "Rotinas - ";
const PREFIXO_SEGURANCA = "Segurança - ";

// "Outros" (subcategoria exata) e "Segurança - " têm regra própria abaixo — não entram
// mais nesse catch-all "Outros/Não classificado".
const NAO_EQUIPAMENTO = ["Sesmt - ", "Transporte - ", "Tranporte - ", "TESTE-DUPLO"];

// Categoria cujos chamados são preventivas mesmo sem o prefixo "Preventiva - " na subcategoria
// (ex.: subcategoria "Manutenção - Equipamentos - Preventiva - Climatizador - ...").
const CATEGORIA_PREVENTIVA = "Manutenção - Equipamentos - Preventiva";
const MARCADOR_PREVENTIVA = "Preventiva - ";

// Categorias de Manutenção que não são atendimento a equipamento (compra, estoque, projeto,
// auditoria): não podem inflar Corretiva nem virar "equipamento" nos rankings.
const CATEGORIAS_NAO_EQUIPAMENTO = new Set([
  "Manutenção - Compras",
  "Manutenção - Estoque Materiais",
  "Manutenção - Projetos",
  "Manutenção - Auditoria",
]);

// Subcategorias (ou o que sobra delas sem "Rotinas - ") que são demanda administrativa/de
// estoque, não equipamento — ficam em "Outros/Não classificado" sem equipamento.
const NOMES_NAO_EQUIPAMENTO = new Set([
  "solicitação peças/materiais estoque",
  "lojas",
  "demandas - administrativas",
  "administrativas",
]);

function ehNomeNaoEquipamento(nome) {
  const chave = nome.trim().toLowerCase().replace(/\s+/g, " ");
  const semRotina = chave.startsWith("rotinas - ") ? chave.slice("rotinas - ".length).trim() : chave;
  return NOMES_NAO_EQUIPAMENTO.has(chave) || NOMES_NAO_EQUIPAMENTO.has(semRotina);
}

// Atendimento emergencial aberto em subcategoria de preventiva (ex.: "Climatizador - Ar
// condicionado - Emergencial de eletrica") é serviço corretivo, não preventiva — confirmado
// pelo usuário em 2026-12. Comparação sem acento e sem caixa.
function ehEmergencial(nome) {
  return /emergencial/i.test(nome.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
}

// Rotinas de checklist por dia da semana ("Rotinas - Segunda BA", "Rotinas -  Quinta CD BAHIA")
// são agenda, não equipamento.
const DIA_DA_SEMANA = /^(segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo)(\b|$)/i;

// Nome de equipamento limpo: espaços nas pontas e "-" solto no fim (há subcategorias como
// "... - Emergencial de eletrica -").
function limparEquipamento(nome) {
  const limpo = nome.trim().replace(/\s*-\s*$/, "").trim();
  return limpo || null;
}

function equipamentoDeRotina(nome) {
  const limpo = limparEquipamento(nome);
  if (!limpo || DIA_DA_SEMANA.test(limpo)) return null;
  return limpo;
}

function primeiroSegmento(categoria) {
  return categoria.split(" - ")[0].trim();
}

function restoSegmentos(categoria) {
  return categoria.split(" - ").slice(1).join(" - ").trim();
}

function ehNaoEquipamento(nomeSubCategoria) {
  return NAO_EQUIPAMENTO.some(
    (prefixo) => nomeSubCategoria === prefixo || nomeSubCategoria.startsWith(prefixo)
  );
}

export function classificarChamado(chamado, subCategoriaIndex) {
  const sub = subCategoriaIndex.get(chamado.SequenciaSubCategoria);
  if (!sub) return null;

  const especialidade = primeiroSegmento(sub.Categoria);
  if (!ESPECIALIDADES_EM_ESCOPO.has(especialidade)) return null;

  if (especialidade === "Engenharia") {
    return {
      especialidade,
      tipo: "Corretiva",
      tipoAtividade: restoSegmentos(sub.Categoria),
      equipamento: null,
    };
  }

  // especialidade === "Manutenção"
  const nomeSub = sub.SubCategoria;
  const categoria = sub.Categoria.trim();

  if (CATEGORIAS_NAO_EQUIPAMENTO.has(categoria) || ehNomeNaoEquipamento(nomeSub)) {
    return { especialidade, tipo: "Outros/Não classificado", tipoAtividade: null, equipamento: null };
  }

  if (categoria === CATEGORIA_PREVENTIVA) {
    const pos = nomeSub.indexOf(MARCADOR_PREVENTIVA);
    const resto = pos >= 0 ? nomeSub.slice(pos + MARCADOR_PREVENTIVA.length) : nomeSub;
    const tipo = ehEmergencial(nomeSub) ? "Corretiva" : "Preventiva";
    return { especialidade, tipo, tipoAtividade: null, equipamento: limparEquipamento(resto) };
  }

  if (categoria === "Manutenção - Rotinas") {
    const semPrefixo = nomeSub.startsWith(PREFIXO_ROTINA) ? nomeSub.slice(PREFIXO_ROTINA.length) : nomeSub;
    return { especialidade, tipo: "Rotina", tipoAtividade: null, equipamento: equipamentoDeRotina(semPrefixo) };
  }

  if (nomeSub.startsWith(PREFIXO_PREVENTIVA)) {
    return {
      especialidade,
      tipo: ehEmergencial(nomeSub) ? "Corretiva" : "Preventiva",
      tipoAtividade: null,
      equipamento: limparEquipamento(nomeSub.slice(PREFIXO_PREVENTIVA.length)),
    };
  }

  if (nomeSub.startsWith(PREFIXO_ROTINA)) {
    return {
      especialidade,
      tipo: "Rotina",
      tipoAtividade: null,
      equipamento: equipamentoDeRotina(nomeSub.slice(PREFIXO_ROTINA.length)),
    };
  }

  if (nomeSub.startsWith(PREFIXO_SEGURANCA)) {
    return {
      especialidade,
      tipo: "Segurança",
      tipoAtividade: null,
      equipamento: nomeSub.slice(PREFIXO_SEGURANCA.length),
    };
  }

  // Sesmt/Transporte/testes: não é falha de equipamento — sem equipamento, pra não poluir
  // rankings e o plano de preventivas.
  if (ehNaoEquipamento(nomeSub)) {
    return { especialidade, tipo: "Outros/Não classificado", tipoAtividade: null, equipamento: null };
  }

  return { especialidade, tipo: "Corretiva", tipoAtividade: null, equipamento: nomeSub };
}
