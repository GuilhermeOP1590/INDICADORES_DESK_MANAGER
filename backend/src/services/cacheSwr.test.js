import { test } from "node:test";
import assert from "node:assert/strict";
import { criarCacheSwr } from "./cacheSwr.js";

function adiado() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Deixa as microtasks/then pendentes rodarem.
const esperarTicks = () => new Promise((resolve) => setImmediate(resolve));

test("sem cache: chamadas concorrentes compartilham a mesma carga", async () => {
  let chamadas = 0;
  const pendente = adiado();
  const cache = criarCacheSwr({
    ttlMs: 1000,
    carregar: () => {
      chamadas++;
      return pendente.promise;
    },
  });

  const a = cache.obter();
  const b = cache.obter();
  pendente.resolve("v1");

  assert.equal(await a, "v1");
  assert.equal(await b, "v1");
  assert.equal(chamadas, 1);
});

test("cache válido: devolve o mesmo valor sem recarregar", async () => {
  let chamadas = 0;
  const valor = { x: 1 };
  const cache = criarCacheSwr({ ttlMs: 1000, carregar: async () => (chamadas++, valor) });

  assert.equal(await cache.obter(), valor);
  assert.equal(await cache.obter(), valor);
  assert.equal(chamadas, 1);
});

test("cache vencido: devolve o valor antigo na hora e atualiza em background uma vez só", async () => {
  let agora = 0;
  let chamadas = 0;
  const pendente = adiado();
  const cache = criarCacheSwr({
    ttlMs: 100,
    agora: () => agora,
    carregar: () => {
      chamadas++;
      return chamadas === 1 ? Promise.resolve("v1") : pendente.promise;
    },
  });

  assert.equal(await cache.obter(), "v1");
  agora = 500;

  assert.equal(await cache.obter(), "v1");
  assert.equal(await cache.obter(), "v1");
  assert.equal(chamadas, 2, "só uma atualização em background por vez");

  pendente.resolve("v2");
  await esperarTicks();
  assert.equal(await cache.obter(), "v2");
  assert.equal(chamadas, 2);
});

test("erro na atualização em background só loga e mantém o valor antigo", async () => {
  let agora = 0;
  let chamadas = 0;
  const erros = [];
  const consoleErrorOriginal = console.error;
  console.error = (...args) => erros.push(args);

  try {
    const cache = criarCacheSwr({
      ttlMs: 100,
      agora: () => agora,
      carregar: async () => {
        chamadas++;
        if (chamadas > 1) throw new Error("falhou");
        return "v1";
      },
    });

    assert.equal(await cache.obter(), "v1");
    agora = 500;
    assert.equal(await cache.obter(), "v1");
    await esperarTicks();

    assert.equal(erros.length, 1);
    assert.equal(await cache.obter(), "v1");
  } finally {
    console.error = consoleErrorOriginal;
  }
});

test("forceRefresh aguarda carga nova e compartilha a promise em voo", async () => {
  let chamadas = 0;
  const cache = criarCacheSwr({ ttlMs: 1000, carregar: async () => `v${++chamadas}` });

  assert.equal(await cache.obter(), "v1");
  const a = cache.obter({ forceRefresh: true });
  const b = cache.obter({ forceRefresh: true });
  assert.equal(await a, "v2");
  assert.equal(await b, "v2");
  assert.equal(chamadas, 2);
});

test("sem cache e carga falhando: propaga o erro e permite tentar de novo", async () => {
  let chamadas = 0;
  const cache = criarCacheSwr({
    ttlMs: 1000,
    carregar: async () => {
      chamadas++;
      if (chamadas === 1) throw new Error("rede");
      return "ok";
    },
  });

  await assert.rejects(cache.obter(), /rede/);
  assert.equal(await cache.obter(), "ok");
});
