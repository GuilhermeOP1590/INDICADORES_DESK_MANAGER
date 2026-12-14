import { deskPost } from "./deskApi.js";
import { criarCacheSwr } from "./cacheSwr.js";

// UF só existe no detalhe individual do cliente (TCliente.Uf), não em Clientes/lista —
// por isso o N+1. Validado com dados reais em 2026-08-11: 34 clientes, ~3s pra buscar todos
// em paralelo. Cache longo porque endereço de cliente muda raramente.
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6h

async function carregarUfPorCodigoCliente() {
  const lista = (await deskPost("/Clientes/lista", {})).root ?? [];
  const detalhes = await Promise.all(
    lista.map((cliente) => deskPost("/Clientes", { Chave: cliente.Chave }).catch(() => null))
  );

  const mapa = new Map();
  lista.forEach((cliente, indice) => {
    mapa.set(cliente.Chave, detalhes[indice]?.TCliente?.Uf || null);
  });
  return mapa;
}

const cache = criarCacheSwr({
  nome: "clientesUf",
  ttlMs: CACHE_TTL_MS,
  carregar: carregarUfPorCodigoCliente,
});

export async function fetchUfPorCodigoCliente({ forceRefresh = false } = {}) {
  return cache.obter({ forceRefresh });
}
