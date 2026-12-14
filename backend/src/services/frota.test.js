import { test } from "node:test";
import assert from "node:assert/strict";
import {
  editarVeiculo,
  formatarPlaca,
  montarVeiculo,
  normalizarPlaca,
  proximoIdVeiculo,
  validarVeiculo,
  veiculoJaUsado,
} from "./frota.js";

test("normalizarPlaca: maiúsculas, sem espaço nem hífen", () => {
  assert.equal(normalizarPlaca(" abc-1234 "), "ABC1234");
  assert.equal(normalizarPlaca("abc 1d23"), "ABC1D23");
  assert.equal(normalizarPlaca(null), "");
});

test("formatarPlaca: hífen só no padrão antigo", () => {
  assert.equal(formatarPlaca("ABC1234"), "ABC-1234");
  assert.equal(formatarPlaca("ABC1D23"), "ABC1D23");
});

test("proximoIdVeiculo usa o maior número existente", () => {
  assert.equal(proximoIdVeiculo([]), "VEI-1");
  assert.equal(proximoIdVeiculo([{ id: "VEI-2" }, { id: "VEI-9" }, { id: "lixo" }]), "VEI-10");
});

test("validarVeiculo aceita padrão antigo e Mercosul", () => {
  assert.deepEqual(validarVeiculo({ placa: "abc-1234", modelo: "Strada", area: "Manutenção" }, []), []);
  assert.deepEqual(validarVeiculo({ placa: "ABC1D23", modelo: "Saveiro", area: "Ambas" }, []), []);
});

test("validarVeiculo aponta placa inválida, modelo vazio e área inválida", () => {
  const erros = validarVeiculo({ placa: "AB12", modelo: "  ", area: "Frota" }, []);
  assert.equal(erros.length, 3);
  assert.match(erros[0], /inválida/);
  assert.deepEqual(validarVeiculo(null, []), ["Corpo da requisição inválido"]);
  assert.match(validarVeiculo({ placa: "", modelo: "X", area: "Ambas" }, [])[0], /obrigatória/);
});

test("validarVeiculo recusa placa duplicada, mas não contra o próprio veículo", () => {
  const veiculos = [{ id: "VEI-1", placa: "ABC1234" }];
  assert.match(validarVeiculo({ placa: "abc-1234", modelo: "X", area: "Ambas" }, veiculos)[0], /já cadastrada/);
  assert.deepEqual(validarVeiculo({ placa: "ABC1234", modelo: "X", area: "Ambas" }, veiculos, "VEI-1"), []);
});

test("montarVeiculo normaliza e assume ativo; editarVeiculo preserva id e criadoEm", () => {
  const v = montarVeiculo({ placa: "abc-1234", modelo: " Strada ", area: "Manutenção" }, { id: "VEI-1", agoraIso: "2026-12-14T00:00:00.000Z" });
  assert.deepEqual(v, { id: "VEI-1", placa: "ABC1234", modelo: "Strada", area: "Manutenção", ativo: true, criadoEm: "2026-12-14T00:00:00.000Z" });
  const e = editarVeiculo(v, { placa: "XYZ9K87", modelo: "Saveiro", area: "Ambas", ativo: false });
  assert.equal(e.id, "VEI-1");
  assert.equal(e.criadoEm, v.criadoEm);
  assert.equal(e.placa, "XYZ9K87");
  assert.equal(e.ativo, false);
});

test("veiculoJaUsado olha o snapshot do veículo nas carteiras", () => {
  const carteiras = [{ id: "CT-1", veiculo: { id: "VEI-1" } }, { id: "CT-2", veiculo: null }, { id: "CT-3" }];
  assert.equal(veiculoJaUsado("VEI-1", carteiras), true);
  assert.equal(veiculoJaUsado("VEI-2", carteiras), false);
});
