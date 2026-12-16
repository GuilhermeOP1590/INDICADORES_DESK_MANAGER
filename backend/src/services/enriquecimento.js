import { classificarChamado } from "./taxonomia.js";
import { fetchSubCategorias } from "./subcategorias.js";
import { fetchUsuarios, fetchCodigoClientePorUsuario, fetchNomePorUsuario } from "./usuarios.js";
import { fetchUfPorCodigoCliente } from "./clientesUf.js";
import { fetchChamados } from "./chamados.js";
import { parseSlaNivel } from "./slaNivel.js";
import { textoDeHtml } from "./textoHtml.js";

// "APROVADORES" é um cliente/unidade fictício, criado só pra testar o fluxo de aprovação de
// orçamento no DeskManager — não é uma unidade real, não deve aparecer em nenhum indicador.
export const CLIENTE_FICTICIO = "APROVADORES";

// ChaveUsuario -> CodigoCliente (usuarios.js) -> Uf (clientesUf.js). Ver
// decisoes/uf-do-chamado.md no Obsidian pra a origem desse encadeamento.
export function ufDoChamado(chamado, { codigoClientePorUsuario, ufPorCodigoCliente }) {
  return ufPorCodigoCliente.get(codigoClientePorUsuario.get(chamado.ChaveUsuario)) || null;
}

export function anexarUf(chamados, contexto) {
  return chamados.map((chamado) => ({ ...chamado, uf: ufDoChamado(chamado, contexto) }));
}

// "Distribuição" no Desk Manager não é um campo próprio — é a junção visual de
// NomeOperador+SobrenomeOperador (quem está com o chamado) com NomeGrupo (fila interna do
// Desk, ex: "MANUTENÇÃO - GERAL", que NÃO é o "grupo" deste projeto e é ignorada aqui).
// Confirmado inspecionando a API real do Desk em 2026-09-16.
export function distribuicaoSistemaDoChamado(chamado) {
  const nome = [chamado.NomeOperador, chamado.SobrenomeOperador].filter(Boolean).join(" ");
  return nome || null;
}

// Reaproveita a mesma classificação de taxonomia usada em Manutenção/Engenharia, mas sem
// descartar quem fica de fora do escopo (Sesmt, Transporte...) — essas viram "Outras áreas"
// em vez de sumir, já que aqui (Dashboard) o objetivo é enxergar TODOS os departamentos.
// Também anexa "tipo" (Preventiva/Corretiva/Rotina/Segurança) — mesma chamada de
// classificarChamado, sem custo extra — pra dar filtro por tipo nos painéis do Dashboard.
export function anexarArea(chamados, subCategoriaIndex) {
  return chamados.map((chamado) => {
    const classificacao = classificarChamado(chamado, subCategoriaIndex);
    return {
      ...chamado,
      area: classificacao?.especialidade ?? "Outras áreas",
      tipo: classificacao?.tipo ?? null,
      equipamento: classificacao?.equipamento ?? null,
    };
  });
}

export function enriquecerChamados(chamados, { subCategoriaIndex, clientePorUsuario, codigoClientePorUsuario, ufPorCodigoCliente, nomePorUsuario }) {
  const enriquecidos = [];

  for (const chamado of chamados) {
    const classificacao = classificarChamado(chamado, subCategoriaIndex);
    if (!classificacao) continue;

    const cliente = clientePorUsuario.get(chamado.ChaveUsuario) ?? null;
    if (cliente === CLIENTE_FICTICIO) continue;

    enriquecidos.push({
      ...chamado,
      ...classificacao,
      ...parseSlaNivel(chamado.NomePrioridade),
      cliente,
      solicitante: nomePorUsuario?.get(chamado.ChaveUsuario) ?? null,
      uf: ufDoChamado(chamado, { codigoClientePorUsuario, ufPorCodigoCliente }),
      distribuicaoSistema: distribuicaoSistemaDoChamado(chamado),
      descricaoAbertura: textoDeHtml(chamado.Descricao),
    });
  }

  return enriquecidos;
}

export function anexarSlaNivel(chamados) {
  return chamados.map((chamado) => ({ ...chamado, ...parseSlaNivel(chamado.NomePrioridade) }));
}

// Memoização por identidade: os caches de origem (chamados, subcategorias, usuários, UF) devolvem
// sempre o mesmo objeto até a próxima recarga, então se TODAS as referências forem as mesmas da
// última chamada o resultado enriquecido também é — evita reclassificar milhares de chamados a cada
// request. Quem consome o resultado NÃO deve mutar o array/objetos devolvidos.
let ultimoEnriquecimento = null; // { entradas: [...], resultado }

function mesmasEntradas(a, b) {
  return a.length === b.length && a.every((valor, indice) => valor === b[indice]);
}

export async function carregarChamadosEnriquecidos({ forceRefresh = false } = {}) {
  const [
    { data: chamados, total: totalOriginal },
    subCategoriaIndex,
    clientePorUsuario,
    codigoClientePorUsuario,
    ufPorCodigoCliente,
    nomePorUsuario,
  ] = await Promise.all([
    fetchChamados({ forceRefresh }),
    fetchSubCategorias({ forceRefresh }),
    fetchUsuarios({ forceRefresh }),
    fetchCodigoClientePorUsuario({ forceRefresh }),
    fetchUfPorCodigoCliente({ forceRefresh }),
    fetchNomePorUsuario({ forceRefresh }),
  ]);

  const entradas = [chamados, totalOriginal, subCategoriaIndex, clientePorUsuario, codigoClientePorUsuario, ufPorCodigoCliente, nomePorUsuario];
  if (ultimoEnriquecimento && mesmasEntradas(ultimoEnriquecimento.entradas, entradas)) {
    return ultimoEnriquecimento.resultado;
  }

  const enriquecidos = enriquecerChamados(chamados, {
    subCategoriaIndex,
    clientePorUsuario,
    codigoClientePorUsuario,
    ufPorCodigoCliente,
    nomePorUsuario,
  });

  const resultado = { chamados: enriquecidos, totalOriginal };
  ultimoEnriquecimento = { entradas, resultado };
  return resultado;
}
