import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agruparChamados,
  cortarGrupos,
  estaEmAberto,
  agrupamentoPadrao,
  expandidosPadrao,
  opcoesPorQuantidade,
  SEM_AGRUPAMENTO,
} from "./agrupamentoChamados.js";

const ch = (codChamado, cliente, situacao = "concluido") => ({ codChamado, cliente, situacao });
// Com dataFinalizacao (formato de /chamados): aberto = sem data de finalização.
const chf = (codChamado, cliente, dataFinalizacao, situacao = "outro") => ({ codChamado, cliente, situacao, dataFinalizacao });

test("agruparChamados ordena por quantidade, empate por nome, vazio por último", () => {
  const lista = [
    ch("1", "B"),
    ch("2", null),
    ch("3", "A"),
    ch("4", "C", "aberto"),
    ch("5", "C", "aguardandoAprovacao"),
    ch("6", ""),
    ch("7", "—"),
    ch("8", "B", "aberto"),
  ];
  const grupos = agruparChamados(lista, "cliente");
  assert.deepEqual(grupos.map((g) => g.rotulo), ["B", "C", "A", "—"]);
  assert.deepEqual(grupos.map((g) => g.total), [2, 2, 1, 3]);
  assert.deepEqual(grupos.map((g) => g.emAberto), [1, 2, 0, 0]);
  // mantém a ordem original dentro do grupo
  assert.deepEqual(grupos[0].itens.map((c) => c.codChamado), ["1", "8"]);
  assert.equal(grupos[3].chave, "");
});

test("agrupamentoPadrao segue cliente → equipamento, equipamento → cliente, ≤20 sem grupo", () => {
  assert.equal(agrupamentoPadrao({ cliente: "X" }, 100, true), "equipamento");
  assert.equal(agrupamentoPadrao({ cliente: "X" }, 100, false), SEM_AGRUPAMENTO);
  assert.equal(agrupamentoPadrao({ equipamento: "Gerador" }, 5, true), "cliente");
  assert.equal(agrupamentoPadrao({ cliente: "X", equipamento: "Gerador" }, 100, true), SEM_AGRUPAMENTO);
  assert.equal(agrupamentoPadrao({}, 20, true), SEM_AGRUPAMENTO);
  assert.equal(agrupamentoPadrao({}, 21, true), "cliente");
  assert.equal(agrupamentoPadrao(undefined, 50, false), "cliente");
});

test("expandidosPadrao abre todos até 5 grupos, senão só o primeiro", () => {
  const g = (n) => Array.from({ length: n }, (_, i) => ({ chave: `g${i}` }));
  assert.deepEqual([...expandidosPadrao(g(5))], ["g0", "g1", "g2", "g3", "g4"]);
  assert.deepEqual([...expandidosPadrao(g(6))], ["g0"]);
  assert.deepEqual([...expandidosPadrao([])], []);
});

test("opcoesPorQuantidade conta, ignora vazio e ordena por quantidade", () => {
  const lista = [ch("1", "B"), ch("2", "A"), ch("3", "B"), ch("4", null), ch("5", "C"), ch("6", "A"), ch("7", "B")];
  assert.deepEqual(opcoesPorQuantidade(lista, "cliente"), [
    { valor: "B", qtd: 3 },
    { valor: "A", qtd: 2 },
    { valor: "C", qtd: 1 },
  ]);
});

test("estaEmAberto usa dataFinalizacao quando existe (situação 'outro' não finalizada conta como aberta)", () => {
  assert.equal(estaEmAberto(chf("1", "A", null, "outro")), true);
  assert.equal(estaEmAberto(chf("2", "A", "2026-12-01", "concluido")), false);
  // sem o campo, cai na situação
  assert.equal(estaEmAberto(ch("3", "A", "aberto")), true);
  assert.equal(estaEmAberto(ch("4", "A", "outro")), false);
  const grupos = agruparChamados([chf("1", "A", null), chf("2", "A", null, "aberto"), chf("3", "A", "2026-12-01")], "cliente");
  assert.equal(grupos[0].emAberto, 2);
});

test("cortarGrupos aplica um teto global somando só os grupos abertos", () => {
  const grupo = (chave, n) => ({ chave, itens: Array.from({ length: n }, (_, i) => `${chave}${i}`) });
  const grupos = [grupo("a", 3), grupo("b", 4), grupo("c", 2), grupo("d", 5)];
  const r = cortarGrupos(grupos, new Set(["a", "b", "d"]), 5);
  assert.deepEqual(r.map((g) => [g.chave, g.aberto, g.visiveis.length, g.ocultos]), [
    ["a", true, 3, 0],
    ["b", true, 2, 2],
    ["c", false, 0, 0],
    ["d", true, 0, 5],
  ]);
  const total = (lista) => lista.reduce((s, g) => s + g.visiveis.length, 0);
  assert.equal(total(r), 5);
  // "Mostrar mais" sobe o teto global
  assert.equal(total(cortarGrupos(grupos, new Set(["a", "b", "d"]), 10)), 10);
  assert.equal(total(cortarGrupos(grupos, new Set(["a", "b", "c", "d"]), 1000)), 14);
});
