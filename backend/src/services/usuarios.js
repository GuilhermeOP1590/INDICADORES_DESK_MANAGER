import { deskPost } from "./deskApi.js";
import { criarCacheSwr } from "./cacheSwr.js";

const CACHE_TTL_MS = 60 * 60 * 1000; // 1h — cadastro de usuários muda raramente

// O dedupe em voo do cacheSwr evita duas requisições concorrentes a /Usuarios/lista quando
// fetchUsuarios e fetchCodigoClientePorUsuario são chamados juntos (Promise.all) com cache frio.
const cache = criarCacheSwr({
  nome: "usuarios",
  ttlMs: CACHE_TTL_MS,
  carregar: async () => (await deskPost("/Usuarios/lista", {})).root ?? [],
});

async function getListaUsuarios({ forceRefresh = false } = {}) {
  return cache.obter({ forceRefresh });
}

// Memoiza um builder pela referência da lista: enquanto a lista cacheada for a mesma, o Map
// derivado também é o mesmo objeto — necessário para a memoização de
// carregarChamadosEnriquecidos (enriquecimento.js), que compara por identidade.
function memoizarPorLista(builder) {
  const memo = new WeakMap();
  return (lista) => {
    let mapa = memo.get(lista);
    if (!mapa) {
      mapa = builder(lista);
      memo.set(lista, mapa);
    }
    return mapa;
  };
}

export function buildClientePorUsuario(list) {
  const mapa = new Map();
  for (const usuario of list) {
    if (usuario.Chave === undefined || usuario.Chave === null) continue;
    mapa.set(usuario.Chave, usuario.Cliente ?? null);
  }
  return mapa;
}

// CodigoCliente é a Chave em Clientes/lista — usado para juntar o UF do cliente
// (ver clientesUf.js) a cada chamado via ChaveUsuario. Validado com dados reais em 2026-08-11.
export function buildCodigoClientePorUsuario(list) {
  const mapa = new Map();
  for (const usuario of list) {
    if (usuario.Chave === undefined || usuario.Chave === null) continue;
    mapa.set(usuario.Chave, usuario.CodigoCliente ?? null);
  }
  return mapa;
}

// Nome do solicitante do chamado — o Desk devolve só ChaveUsuario em ChamadosSuporte/lista,
// então o nome vem da mesma lista de usuários já cacheada aqui (sem request adicional).
export function buildNomePorUsuario(list) {
  const mapa = new Map();
  for (const usuario of list) {
    if (usuario.Chave === undefined || usuario.Chave === null) continue;
    const nome = [usuario.Nome, usuario.Sobrenome].filter(Boolean).join(" ").trim();
    mapa.set(usuario.Chave, nome || null);
  }
  return mapa;
}

const clientePorUsuarioMemo = memoizarPorLista(buildClientePorUsuario);
const codigoClientePorUsuarioMemo = memoizarPorLista(buildCodigoClientePorUsuario);
const nomePorUsuarioMemo = memoizarPorLista(buildNomePorUsuario);

export async function fetchUsuarios(opts = {}) {
  return clientePorUsuarioMemo(await getListaUsuarios(opts));
}

export async function fetchCodigoClientePorUsuario(opts = {}) {
  return codigoClientePorUsuarioMemo(await getListaUsuarios(opts));
}

export async function fetchNomePorUsuario(opts = {}) {
  return nomePorUsuarioMemo(await getListaUsuarios(opts));
}
