import { test } from "node:test";
import assert from "node:assert/strict";
import { agruparPorLoja, errosConfiguracaoPreventivas, filtrarLinhasPlano, resumoPeriodicidades, rotuloPrazo } from "./planoPreventivas.js";

const linhas = [
  { cliente: "LOJA A", uf: "BA", equipamento: "Empilhadeira", grupo: "Movimentação", situacao: "vencida" },
  { cliente: "LOJA A", uf: "BA", equipamento: "Câmara de congelado", grupo: "Refrigeração", situacao: "vence" },
  { cliente: "LOJA B", uf: "MG", equipamento: "Gerador", grupo: "Energia", situacao: "em-dia" },
];

test("filtrarLinhasPlano por situação e por busca sem acento", () => {
  assert.equal(filtrarLinhasPlano(linhas, { situacao: "vencida" }).length, 1);
  assert.deepEqual(filtrarLinhasPlano(linhas, { busca: "camara" }).map((l) => l.equipamento), ["Câmara de congelado"]);
  assert.equal(filtrarLinhasPlano(linhas, { busca: "loja b" }).length, 1);
});

test("agruparPorLoja mantém a ordem e conta vencidas / vencem", () => {
  const grupos = agruparPorLoja(linhas);
  assert.deepEqual(grupos.map((g) => [g.cliente, g.linhas.length, g.vencidas, g.vencem]), [
    ["LOJA A", 2, 1, 1],
    ["LOJA B", 1, 0, 0],
  ]);
});

test("resumoPeriodicidades e rotuloPrazo", () => {
  assert.equal(
    resumoPeriodicidades({ porGrupo: { "Climatização": 3 }, porEquipamento: { empilhadeira: 1, "carrinho de compras": null } }),
    "Climatização 3 meses · empilhadeira 1 mês · carrinho de compras sem periodicidade"
  );
  assert.equal(rotuloPrazo(-45), "venceu há 45 dias");
  assert.equal(rotuloPrazo(0), "vence hoje");
  assert.equal(rotuloPrazo(1), "em 1 dia");
});

test("errosConfiguracaoPreventivas aceita inteiro > 0 ou vazio e recusa 0, negativo e fracionado", () => {
  assert.deepEqual(errosConfiguracaoPreventivas({ janelaAvisoDias: 15, porGrupo: { A: 3 }, porEquipamento: { x: null } }), []);
  assert.equal(errosConfiguracaoPreventivas({ janelaAvisoDias: 15, porGrupo: { A: 0 }, porEquipamento: {} }).length, 1);
  assert.equal(errosConfiguracaoPreventivas({ janelaAvisoDias: 15, porGrupo: {}, porEquipamento: { x: -1, y: 1.5 } }).length, 2);
  assert.equal(errosConfiguracaoPreventivas({ janelaAvisoDias: null, porGrupo: {}, porEquipamento: {} }).length, 1);
});
