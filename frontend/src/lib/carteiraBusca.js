// frontend/src/lib/carteiraBusca.js
// Busca textual da tela "Nova carteira": sem diferenciar maiúsculas/acentos, todas as palavras
// digitadas precisam aparecer em algum dos campos do chamado.

export function normalizarTexto(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function chamadoCombinaBusca(chamado, termo) {
  const palavras = normalizarTexto(termo).trim().split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return true;

  const alvo = normalizarTexto(
    [chamado.codChamado, chamado.assunto, chamado.descricaoAbertura, chamado.solicitante, ...(chamado.ics ?? [])]
      .filter(Boolean)
      .join(" ")
  );
  return palavras.every((p) => alvo.includes(p));
}

// Período pela data de abertura do chamado (ISO "YYYY-MM-DD..."). "de" e "até" são opcionais e
// inclusivos; chamado sem data só aparece quando nenhum período foi informado.
export function chamadoNoPeriodo(chamado, de, ate) {
  if (!de && !ate) return true;
  const dia = (chamado.dataCriacao ?? "").slice(0, 10);
  if (!dia) return false;
  if (de && dia < de) return false;
  if (ate && dia > ate) return false;
  return true;
}

// filtro: "" = todas; "sem" = sem urgência definida; "urgentes" = Crítica ou Alta; senão a urgência exata.
export function urgenciaCombina(urgencia, filtro) {
  if (!filtro) return true;
  if (filtro === "sem") return !urgencia;
  if (filtro === "urgentes") return urgencia === "Crítica" || urgencia === "Alta";
  return urgencia === filtro;
}

// niveis: Set dos níveis de SLA marcados (1..5 e "sem" = chamado sem nível). Vazio = todos.
export function nivelSlaCombina(nivel, niveis) {
  if (!niveis || niveis.size === 0) return true;
  return niveis.has(nivel ?? "sem");
}
