import { test } from "node:test";
import assert from "node:assert/strict";
import { lojaInicial, resumirPorCliente } from "./equipamentoPorCliente.js";

const ch = (cliente, tipo, dataFinalizacao = null) => ({ cliente, tipo, dataFinalizacao, situacao: "outro" });

test("resumirPorCliente conta total, em aberto, corretiva × preventiva e lojas", () => {
  const r = resumirPorCliente([
    ch("Loja B", "Corretiva"),
    ch("Loja A", "Preventiva", "2026-12-01"),
    ch("Loja B", "Corretiva", "2026-12-02"),
    ch("Loja C", "Corretiva"),
    ch(null, "Rotina"),
    ch("Loja A", "Corretiva"),
  ]);
  assert.equal(r.total, 6);
  assert.equal(r.emAberto, 4);
  assert.equal(r.corretiva, 4);
  assert.equal(r.preventiva, 1);
  assert.equal(r.lojasComChamado, 3);
  assert.deepEqual(r.lojas, [
    { cliente: "Loja A", total: 2, emAberto: 1 },
    { cliente: "Loja B", total: 2, emAberto: 1 },
    { cliente: "Loja C", total: 1, emAberto: 1 },
    { cliente: null, total: 1, emAberto: 1 },
  ]);
});

test("resumirPorCliente de lista vazia", () => {
  assert.deepEqual(resumirPorCliente([]), { total: 0, emAberto: 0, corretiva: 0, preventiva: 0, lojasComChamado: 0, lojas: [] });
});

test("lojaInicial mantém a escolhida, aceita 'todas' e cai na de mais chamados", () => {
  const lojas = [{ cliente: "A", total: 5 }, { cliente: "B", total: 2 }];
  assert.equal(lojaInicial(lojas, undefined), "A");
  assert.equal(lojaInicial(lojas, "B"), "B");
  assert.equal(lojaInicial(lojas, "Z"), "A");
  assert.equal(lojaInicial(lojas, ""), "");
  assert.equal(lojaInicial([{ cliente: null, total: 3 }], undefined), "");
});
