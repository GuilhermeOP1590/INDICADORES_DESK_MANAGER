// frontend/src/lib/equipamentoPorCliente.js
// Agregação por loja dos chamados de UM equipamento (passo "porCliente" do drill): indicadores
// do topo e a tabela de lojas. "Em aberto" segue a mesma regra da lista (sem dataFinalizacao).
import { estaEmAberto } from "./agrupamentoChamados.js";

// Devolve { total, emAberto, corretiva, preventiva, lojasComChamado, lojas: [{ cliente, total, emAberto }] }.
// Lojas por quantidade (desc), empate por nome; chamado sem cliente fica numa linha "—" no fim.
export function resumirPorCliente(chamados) {
  const porLoja = new Map();
  let emAberto = 0;
  let corretiva = 0;
  let preventiva = 0;
  for (const c of chamados) {
    const aberto = estaEmAberto(c);
    if (aberto) emAberto += 1;
    if (c.tipo === "Corretiva") corretiva += 1;
    if (c.tipo === "Preventiva") preventiva += 1;
    const cliente = c.cliente || null;
    const chave = cliente ?? "";
    const atual = porLoja.get(chave) || { cliente, total: 0, emAberto: 0 };
    atual.total += 1;
    if (aberto) atual.emAberto += 1;
    porLoja.set(chave, atual);
  }
  const lojas = [...porLoja.values()].sort((a, b) => {
    if (!a.cliente !== !b.cliente) return a.cliente ? -1 : 1;
    return b.total - a.total || a.cliente.localeCompare(b.cliente, "pt-BR");
  });
  return {
    total: chamados.length,
    emAberto,
    corretiva,
    preventiva,
    lojasComChamado: lojas.filter((l) => l.cliente).length,
    lojas,
  };
}

// Loja que abre selecionada: a escolhida antes (se ainda existir), senão a de mais chamados.
// "" = "Todas as lojas".
export function lojaInicial(lojas, escolhida) {
  if (escolhida === "") return "";
  if (escolhida && lojas.some((l) => l.cliente === escolhida)) return escolhida;
  return lojas.find((l) => l.cliente)?.cliente ?? "";
}
