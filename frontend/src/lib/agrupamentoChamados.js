// frontend/src/lib/agrupamentoChamados.js
// Lógica pura da lista de chamados (ChamadosList): agrupamento por campo, ordem dos grupos,
// agrupamento e expansão padrão, opções do filtro de cliente.

// Fallback de "em aberto" para listas que não trazem dataFinalizacao.
const SITUACOES_EM_ABERTO = new Set(["aberto", "aguardandoAprovacao"]);

export const SEM_AGRUPAMENTO = "nenhum";
export const LIMITE_LINHAS = 200;

// "Em aberto" = ainda não finalizado (sem dataFinalizacao). Status como "Elaborando Orçamento"
// ou "Em Trânsito" caem na situação "outro", mas o chamado segue aberto.
export function estaEmAberto(chamado) {
  if ("dataFinalizacao" in chamado) return !chamado.dataFinalizacao;
  return SITUACOES_EM_ABERTO.has(chamado.situacao);
}

function valorDoGrupo(chamado, campo) {
  const valor = chamado[campo];
  if (valor === null || valor === undefined) return "";
  const texto = String(valor).trim();
  return texto === "—" ? "" : texto;
}

// Agrupa mantendo a ordem dos chamados dentro de cada grupo (a lista já vem ordenada).
// Grupos por quantidade (desc), empate por nome; o grupo vazio ("—") fica sempre por último.
// Devolve [{ chave, rotulo, itens, total, emAberto }].
export function agruparChamados(chamados, campo) {
  const mapa = new Map();
  for (const c of chamados) {
    const chave = valorDoGrupo(c, campo);
    let grupo = mapa.get(chave);
    if (!grupo) {
      grupo = { chave, rotulo: chave || "—", itens: [], total: 0, emAberto: 0 };
      mapa.set(chave, grupo);
    }
    grupo.itens.push(c);
    grupo.total += 1;
    if (estaEmAberto(c)) grupo.emAberto += 1;
  }
  return [...mapa.values()].sort((a, b) => {
    if (!a.chave !== !b.chave) return a.chave ? -1 : 1;
    if (b.total !== a.total) return b.total - a.total;
    return a.rotulo.localeCompare(b.rotulo, "pt-BR");
  });
}

// Agrupamento inicial: a lista já filtrada por cliente agrupa por equipamento (se o dado
// existir); filtrada por equipamento agrupa por cliente; lista curta (≤ 20) fica sem grupo;
// o resto agrupa por cliente.
// Com cliente E equipamento fixados (ex.: drill equipamento › loja) não há o que agrupar.
export function agrupamentoPadrao(filtros, total, temEquipamento) {
  if (filtros?.cliente && filtros?.equipamento) return SEM_AGRUPAMENTO;
  if (filtros?.cliente) return temEquipamento ? "equipamento" : SEM_AGRUPAMENTO;
  if (filtros?.equipamento) return "cliente";
  if (total <= 20) return SEM_AGRUPAMENTO;
  return "cliente";
}

// Até 5 grupos: todos abertos. Mais que isso: só o primeiro (o maior).
export function expandidosPadrao(grupos) {
  if (grupos.length <= 5) return new Set(grupos.map((g) => g.chave));
  return new Set(grupos.length > 0 ? [grupos[0].chave] : []);
}

// Opções do filtro de cliente: [{ valor, qtd }] por quantidade (desc), empate por nome.
export function opcoesPorQuantidade(chamados, campo) {
  const mapa = new Map();
  for (const c of chamados) {
    const valor = c[campo];
    if (!valor) continue;
    mapa.set(valor, (mapa.get(valor) || 0) + 1);
  }
  return [...mapa.entries()]
    .map(([valor, qtd]) => ({ valor, qtd }))
    .sort((a, b) => b.qtd - a.qtd || String(a.valor).localeCompare(String(b.valor), "pt-BR"));
}

// Teto GLOBAL de linhas desenhadas: percorre os grupos na ordem e só os abertos consomem o
// orçamento de `limite` linhas. Devolve cada grupo com { aberto, visiveis, ocultos } — um grupo
// aberto depois que o orçamento acabou mostra só o cabeçalho e quantos ficaram de fora.
export function cortarGrupos(grupos, abertos, limite) {
  let restante = limite;
  return grupos.map((g) => {
    if (!abertos.has(g.chave)) return { ...g, aberto: false, visiveis: [], ocultos: 0 };
    const qtd = Math.max(0, Math.min(restante, g.itens.length));
    restante -= qtd;
    return { ...g, aberto: true, visiveis: g.itens.slice(0, qtd), ocultos: g.itens.length - qtd };
  });
}
