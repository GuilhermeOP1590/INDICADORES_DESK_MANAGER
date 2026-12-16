// frontend/src/lib/assunto.js
// Texto curto do assunto para tabelas: tira só o prefixo fixo "Manutenção - Equipamentos - "
// que se repete em quase todos os chamados. Busca e exportação continuam com o assunto original
// (use o assunto completo no title= da célula).
const PREFIXO_EQUIPAMENTOS = /^Manutenção\s*-\s*Equipamentos\s*-\s*/i;

export function assuntoSemPrefixo(assunto) {
  if (assunto === null || assunto === undefined) return "";
  const texto = String(assunto);
  const curto = texto.replace(PREFIXO_EQUIPAMENTOS, "");
  // Se o assunto era só o prefixo, mantém o original em vez de exibir vazio.
  return curto.trim() ? curto : texto;
}
