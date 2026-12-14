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
