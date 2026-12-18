// O Desk Manager devolve a descrição do chamado como HTML (ex.: "manuten&ccedil;&atilde;o",
// "<p>...</p>"). Converte para texto puro legível, para telas, busca, exportação e impressão.

const ENTIDADES = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  ordf: "ª", ordm: "º", deg: "°", sup2: "²", sup3: "³", middot: "·",
  laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…", bull: "•",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", euro: "€", copy: "©", reg: "®",
  iexcl: "¡", iquest: "¿", szlig: "ß",
};

// Letras acentuadas: &<letra><acento>; → caractere composto via NFC.
const ACENTOS = { acute: "́", grave: "̀", circ: "̂", tilde: "̃", uml: "̈", cedil: "̧", ring: "̊" };

function decodificarEntidade(entidade, nome) {
  if (nome[0] === "#") {
    const codigo = nome[1] === "x" || nome[1] === "X" ? parseInt(nome.slice(2), 16) : parseInt(nome.slice(1), 10);
    return Number.isFinite(codigo) && codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : entidade;
  }
  if (ENTIDADES[nome] !== undefined) return ENTIDADES[nome];
  const m = /^([a-zA-Z])(acute|grave|circ|tilde|uml|cedil|ring)$/.exec(nome);
  if (m) return (m[1] + ACENTOS[m[2]]).normalize("NFC");
  return entidade;
}

export function decodificarEntidades(texto) {
  return texto.replace(/&(#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, decodificarEntidade);
}

// O Desk às vezes devolve o texto escapado mais de uma vez (ex.: checklist automático vem como
// "&amp;ndash;" e "&lt;br&gt;"). Desfaz o escape repetidamente (até 3 níveis) ANTES de tratar as tags,
// senão sobra "&ndash;" e "<br>" literais na tela.
function desescaparRepetido(texto) {
  let atual = texto;
  for (let i = 0; i < 3; i++) {
    const proximo = decodificarEntidades(atual);
    if (proximo === atual) break;
    atual = proximo;
  }
  return atual;
}

export function textoDeHtml(html) {
  if (html == null) return null;
  const semTags = desescaparRepetido(String(html))
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|li|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<\/?[a-zA-Z!][^<>]*>/g, "");
  const texto = semTags
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return texto;
}
