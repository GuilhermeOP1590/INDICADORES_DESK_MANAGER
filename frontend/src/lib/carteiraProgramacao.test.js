import { test } from "node:test";
import assert from "node:assert/strict";
import { alternarMembro, definirResponsavel, equipeDaCarteira, formatarPlaca, rotuloVeiculo } from "./carteiraProgramacao.js";

test("alternarMembro: o primeiro marcado vira responsável", () => {
  assert.deepEqual(alternarMembro({ equipe: [], responsavel: "" }, "Ana"), { equipe: ["Ana"], responsavel: "Ana" });
});

test("alternarMembro: adicionar mais não troca o responsável", () => {
  assert.deepEqual(alternarMembro({ equipe: ["Ana"], responsavel: "Ana" }, "João"), { equipe: ["Ana", "João"], responsavel: "Ana" });
});

test("alternarMembro: tirar o responsável passa para o próximo (ou vazio)", () => {
  assert.deepEqual(alternarMembro({ equipe: ["Ana", "João"], responsavel: "Ana" }, "Ana"), { equipe: ["João"], responsavel: "João" });
  assert.deepEqual(alternarMembro({ equipe: ["Ana"], responsavel: "Ana" }, "Ana"), { equipe: [], responsavel: "" });
});

test("definirResponsavel inclui a pessoa na equipe se faltava", () => {
  assert.deepEqual(definirResponsavel({ equipe: ["Ana"], responsavel: "Ana" }, "João"), { equipe: ["Ana", "João"], responsavel: "João" });
  assert.deepEqual(definirResponsavel({ equipe: ["Ana", "João"], responsavel: "Ana" }, "João"), { equipe: ["Ana", "João"], responsavel: "João" });
});

test("formatarPlaca: hífen só no padrão antigo; vazio vira vazio", () => {
  assert.equal(formatarPlaca("ABC1234"), "ABC-1234");
  assert.equal(formatarPlaca("ABC1D23"), "ABC1D23");
  assert.equal(formatarPlaca(null), "");
});

test("rotuloVeiculo mostra livre ou onde está em uso", () => {
  assert.equal(rotuloVeiculo({ placaFormatada: "ABC-1234", modelo: "Strada", uso: [] }), "ABC-1234 · Strada — livre");
  assert.equal(
    rotuloVeiculo({ placaFormatada: "ABC1D23", modelo: "Saveiro", uso: [{ id: "CT-2026-0011", loja: "Loja Y" }] }),
    "ABC1D23 · Saveiro — em uso: CT-2026-0011 (Loja Y)"
  );
});

test("equipeDaCarteira lida com carteira antiga (só tecnico)", () => {
  assert.deepEqual(equipeDaCarteira({ tecnico: "Ana" }), { equipe: ["Ana"], responsavel: "Ana" });
  assert.deepEqual(equipeDaCarteira({ equipe: ["Ana", "João"], responsavel: "João", tecnico: "João" }), { equipe: ["Ana", "João"], responsavel: "João" });
  assert.deepEqual(equipeDaCarteira({}), { equipe: [], responsavel: null });
});
