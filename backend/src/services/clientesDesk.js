// backend/src/services/clientesDesk.js
// Lista de clientes (lojas) do Desk com a UF de cada um. A lista vem de uma chamada só
// (/Clientes/lista); a UF, que exige um detalhe por cliente, é reaproveitada do cache de
// clientesUf.js — aqui não há N+1.
import { deskPost } from "./deskApi.js";
import { criarCacheSwr } from "./cacheSwr.js";
import { fetchUfPorCodigoCliente } from "./clientesUf.js";
import { CLIENTE_FICTICIO } from "./enriquecimento.js";

const CACHE_TTL_MS = 60 * 60 * 1000; // 1h — loja nova não pode demorar o dia todo pra aparecer

const cache = criarCacheSwr({
  nome: "clientesDesk",
  ttlMs: CACHE_TTL_MS,
  carregar: async () => (await deskPost("/Clientes/lista", {})).root ?? [],
});

const texto = (valor) => String(valor ?? "").trim();

// [{ id, nome, razaoSocial, uf, ativo }]. `id` é a Chave do Desk sempre como string. O cliente
// fictício "APROVADORES" nunca entra.
export function montarClientes(lista, ufPorCodigoCliente) {
  const clientes = [];
  for (const cliente of lista) {
    const id = texto(cliente.Chave);
    const fantasia = texto(cliente.Fantasia);
    const razaoSocial = texto(cliente.RazaoSocial);
    if (!id) continue;
    if ([fantasia, razaoSocial].some((nome) => nome.toUpperCase() === CLIENTE_FICTICIO)) continue;
    clientes.push({
      id,
      nome: fantasia || razaoSocial || `Cliente ${id}`,
      razaoSocial,
      uf: ufPorCodigoCliente.get(cliente.Chave) || null,
      ativo: cliente.PsAtivo !== "N",
    });
  }
  return clientes;
}

export async function fetchClientesDesk({ forceRefresh = false } = {}) {
  const [lista, ufPorCodigoCliente] = await Promise.all([
    cache.obter({ forceRefresh }),
    // Sem UF a lista ainda serve (a loja salva guarda a própria UF).
    fetchUfPorCodigoCliente({ forceRefresh }).catch((erro) => {
      console.error("[clientesDesk] Falha ao carregar a UF dos clientes:", erro);
      return new Map();
    }),
  ]);
  return montarClientes(lista, ufPorCodigoCliente);
}
