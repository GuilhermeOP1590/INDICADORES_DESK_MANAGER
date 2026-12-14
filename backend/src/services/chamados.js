import { deskPost } from "./deskApi.js";
import { criarCacheSwr } from "./cacheSwr.js";

const CACHE_TTL_MS = 5 * 60 * 1000;

// A API pagina em blocos de até 3000 registros. "Tatual" define a partir de
// qual linha exibir (offset), então seguimos buscando até cobrir o "total".
async function fetchAllChamados() {
  let all = [];
  let total = Infinity;

  while (all.length < total) {
    const body = all.length > 0 ? { Tatual: String(all.length) } : {};
    const result = await deskPost("/ChamadosSuporte/lista", body);
    const page = result.root ?? [];
    total = Number(result.total ?? all.length);

    if (page.length === 0) break;
    all = all.concat(page);
  }

  return { data: all, total };
}

// Stale-while-revalidate: com cache vencido, devolve a lista atual na hora e atualiza em
// background — a paginação completa no Desk leva vários segundos e não deve travar a tela.
const cache = criarCacheSwr({
  nome: "chamados",
  ttlMs: CACHE_TTL_MS,
  carregar: async () => {
    const { data, total } = await fetchAllChamados();
    return { data, total, fetchedAt: Date.now() };
  },
});

export async function fetchChamados({ forceRefresh = false } = {}) {
  return cache.obter({ forceRefresh });
}
