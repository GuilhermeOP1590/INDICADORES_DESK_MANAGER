// Cache em memória com stale-while-revalidate + dedupe de requisições em voo.
//
// - Sem valor em cache: aguarda a carga (requisições concorrentes compartilham a mesma promise).
// - Cache vencido (sem forceRefresh): devolve o valor atual na hora e dispara UMA atualização em
//   background; erro dessa atualização só é logado, o valor antigo continua sendo servido.
// - forceRefresh: aguarda uma carga nova (ou a que já estiver em voo).
//
// O valor devolvido mantém a mesma referência entre chamadas até a próxima carga concluir — isso
// permite memoizar cálculos derivados pela identidade do objeto (ver enriquecimento.js).
export function criarCacheSwr({ ttlMs, carregar, nome = "cache", agora = Date.now }) {
  let temValor = false;
  let valor;
  let carregadoEm = 0;
  let emVoo = null;

  function iniciarCarga() {
    if (!emVoo) {
      emVoo = Promise.resolve()
        .then(() => carregar())
        .then((novo) => {
          valor = novo;
          temValor = true;
          carregadoEm = agora();
          return novo;
        })
        .finally(() => {
          emVoo = null;
        });
    }
    return emVoo;
  }

  async function obter({ forceRefresh = false } = {}) {
    if (forceRefresh || !temValor) return iniciarCarga();

    const vencido = agora() - carregadoEm > ttlMs;
    if (vencido) {
      iniciarCarga().catch((erro) => {
        console.error(`[${nome}] Falha ao atualizar cache em background:`, erro);
      });
    }
    return valor;
  }

  return {
    obter,
    // Só pra testes/diagnóstico.
    get emVoo() {
      return emVoo;
    },
  };
}
