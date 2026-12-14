import { deskPost } from "./deskApi.js";
import { criarCacheSwr } from "./cacheSwr.js";

const CACHE_TTL_MS = 60 * 60 * 1000; // 1h — árvore de categorias muda raramente

export function buildSubCategoriaIndex(list) {
  const index = new Map();
  for (const item of list) {
    if (!item.Sequencia) continue;
    index.set(item.Sequencia, item);
  }
  return index;
}

const cache = criarCacheSwr({
  nome: "subcategorias",
  ttlMs: CACHE_TTL_MS,
  carregar: async () => {
    const result = await deskPost("/SubCategorias/lista", {});
    return buildSubCategoriaIndex(result.root ?? []);
  },
});

export async function fetchSubCategorias({ forceRefresh = false } = {}) {
  return cache.obter({ forceRefresh });
}
