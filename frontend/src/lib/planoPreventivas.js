// Funções puras da tela "Plano de preventivas" (components/PlanoPreventivas.jsx).

export const SITUACOES_PLANO = [
  { value: "vencida", label: "Vencida", selo: "selo-vencida" },
  { value: "vence", label: "Vence em breve", selo: "selo-vence" },
  { value: "sem-execucao", label: "Sem execução", selo: "selo-sem-exec" },
  { value: "em-dia", label: "Em dia", selo: "selo-em-dia" },
  { value: "sem-periodicidade", label: "Sem periodicidade", selo: "selo-sem-periodicidade" },
];

export function infoSituacao(situacao) {
  return SITUACOES_PLANO.find((s) => s.value === situacao) ?? { value: situacao, label: situacao, selo: "" };
}

// Mesmas regras do backend (validarConfiguracaoPreventivas): meses inteiros > 0 ou vazio (null);
// janela inteira >= 0. Devolve a lista de problemas (vazia = pode salvar).
export function errosConfiguracaoPreventivas(config) {
  if (!config) return [];
  const erros = [];
  const mesesValido = (v) => v === null || v === undefined || (Number.isInteger(v) && v > 0);
  if (!(Number.isInteger(config.janelaAvisoDias) && config.janelaAvisoDias >= 0)) {
    erros.push("Janela de aviso: use um número inteiro de dias (0 ou mais).");
  }
  for (const [grupo, meses] of Object.entries(config.porGrupo ?? {})) {
    if (!mesesValido(meses)) erros.push(`Grupo "${grupo}": use um número inteiro de meses maior que zero (ou deixe vazio).`);
  }
  for (const [equipamento, meses] of Object.entries(config.porEquipamento ?? {})) {
    if (!mesesValido(meses)) erros.push(`"${equipamento}": use um número inteiro de meses maior que zero (ou deixe vazio).`);
  }
  return erros;
}

export function rotuloPeriodicidade(meses) {
  if (!meses) return "sem periodicidade";
  return meses === 1 ? "1 mês" : `${meses} meses`;
}

// "Climatização 3 meses · Refrigeração 1 mês · empilhadeira 1 mês · carrinho de compras sem periodicidade"
export function resumoPeriodicidades(config) {
  if (!config) return "";
  const partes = [
    ...Object.entries(config.porGrupo ?? {}).map(([grupo, meses]) => `${grupo} ${rotuloPeriodicidade(meses)}`),
    ...Object.entries(config.porEquipamento ?? {}).map(([equip, meses]) => `${equip} ${rotuloPeriodicidade(meses)}`),
  ];
  return partes.join(" · ");
}

function semAcento(texto) {
  return (texto ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function filtrarLinhasPlano(linhas, { situacao = "", busca = "" } = {}) {
  const termo = semAcento(busca.trim());
  return linhas.filter((l) => {
    if (situacao && l.situacao !== situacao) return false;
    if (termo && ![l.cliente, l.equipamento, l.grupo].some((v) => semAcento(v).includes(termo))) return false;
    return true;
  });
}

// Agrupa por loja mantendo a ordem que veio do backend (lojas mais atrasadas primeiro).
export function agruparPorLoja(linhas) {
  const grupos = [];
  const porCliente = new Map();
  for (const linha of linhas) {
    let grupo = porCliente.get(linha.cliente);
    if (!grupo) {
      grupo = { cliente: linha.cliente, uf: linha.uf, linhas: [], vencidas: 0, vencem: 0 };
      porCliente.set(linha.cliente, grupo);
      grupos.push(grupo);
    }
    grupo.linhas.push(linha);
    if (linha.situacao === "vencida") grupo.vencidas += 1;
    if (linha.situacao === "vence") grupo.vencem += 1;
  }
  return grupos;
}

// "vence em 9 dias" / "venceu há 45 dias" / "vence hoje"
export function rotuloPrazo(dias) {
  if (dias === null || dias === undefined) return "";
  if (dias === 0) return "vence hoje";
  if (dias < 0) return `venceu há ${-dias} ${dias === -1 ? "dia" : "dias"}`;
  return `em ${dias} ${dias === 1 ? "dia" : "dias"}`;
}
