import { test } from "node:test";
import assert from "node:assert/strict";
import { diasDaSemana, deslocarSemana, agruparPorDia, conflitosComRascunho } from "./carteiraSemana.js";

test("diasDaSemana começa na segunda e cobre 7 dias, inclusive virando o mês", () => {
  assert.deepEqual(diasDaSemana("2026-12-16"), [
    "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20",
  ]);
  // domingo pertence à semana que começou na segunda anterior
  assert.equal(diasDaSemana("2026-12-20")[0], "2026-12-14");
  assert.deepEqual(diasDaSemana("2026-12-31").slice(3, 6), ["2026-12-31", "2027-01-01", "2027-01-02"]);
});

test("deslocarSemana anda 7 dias para frente e para trás", () => {
  assert.equal(deslocarSemana("2026-12-16", 1), "2026-12-23");
  assert.equal(deslocarSemana("2026-12-16", -1), "2026-12-09");
  assert.equal(deslocarSemana("2026-12-30", 1), "2027-01-06");
});

test("agruparPorDia separa as carteiras por data e ignora as de fora da semana", () => {
  const dias = diasDaSemana("2026-12-14");
  const carteiras = [
    { id: "CT-1", dataVisita: "2026-12-14", loja: "B" },
    { id: "CT-2", dataVisita: "2026-12-14", loja: "A" },
    { id: "CT-3", dataVisita: "2026-12-30", loja: "C" },
  ];
  const mapa = agruparPorDia(carteiras, dias);
  assert.deepEqual(mapa.get("2026-12-14").map((c) => c.id), ["CT-2", "CT-1"]); // por loja
  assert.deepEqual(mapa.get("2026-12-15"), []);
  assert.equal(mapa.has("2026-12-30"), false);
});

test("conflitosComRascunho aponta carro e técnico repetidos no mesmo dia (só carteiras não concluídas)", () => {
  const carteiras = [
    { id: "CT-1", dataVisita: "2026-12-14", loja: "UBERABA", situacao: "Pendente", equipe: ["Ana", "Bia"], veiculo: { id: "VEI-1", placa: "ABC1D23" } },
    { id: "CT-2", dataVisita: "2026-12-14", loja: "ARAXA", situacao: "Concluída", equipe: ["Caio"], veiculo: { id: "VEI-2", placa: "XYZ1234" } },
    { id: "CT-3", dataVisita: "2026-12-15", loja: "PATOS", situacao: "Pendente", equipe: ["Ana"], veiculo: { id: "VEI-1", placa: "ABC1D23" } },
    { id: "CT-4", dataVisita: "2026-12-14", loja: "FRUTAL", situacao: "Em andamento", tecnico: "Caio", veiculo: null },
  ];
  const r = conflitosComRascunho(carteiras, { dataVisita: "2026-12-14", equipe: ["Ana", "Caio"], veiculoId: "VEI-1" });
  assert.deepEqual(r.veiculo, [{ id: "CT-1", loja: "UBERABA" }]);
  assert.deepEqual(r.tecnicos, [
    { pessoa: "Ana", id: "CT-1", loja: "UBERABA" },
    { pessoa: "Caio", id: "CT-4", loja: "FRUTAL" },
  ]);
  assert.deepEqual([...r.ids].sort(), ["CT-1", "CT-4"]);

  const vazio = conflitosComRascunho(carteiras, { dataVisita: "2026-12-14", equipe: [], veiculoId: "" });
  assert.deepEqual(vazio, { veiculo: [], tecnicos: [], ids: new Set() });
});
