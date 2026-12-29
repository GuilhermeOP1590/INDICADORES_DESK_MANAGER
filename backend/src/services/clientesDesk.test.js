import { test } from "node:test";
import assert from "node:assert/strict";
import { montarClientes } from "./clientesDesk.js";

test("montarClientes: id texto, nome com reserva, UF e ativo; APROVADORES e sem chave ficam fora", () => {
  const ufs = new Map([[32, "BA"], ["6", "MG"]]);
  const clientes = montarClientes(
    [
      { Chave: 32, Fantasia: " CD BAHIA ", RazaoSocial: "MULTICOM DISTRIBUICAO", PsAtivo: "S" },
      { Chave: "6", Fantasia: "", RazaoSocial: "LOJA SEIS", PsAtivo: "N" },
      { Chave: 9, Fantasia: "Aprovadores", RazaoSocial: "X", PsAtivo: "S" },
      { Fantasia: "SEM CHAVE" },
    ],
    ufs
  );
  assert.deepEqual(clientes, [
    { id: "32", nome: "CD BAHIA", razaoSocial: "MULTICOM DISTRIBUICAO", uf: "BA", ativo: true },
    { id: "6", nome: "LOJA SEIS", razaoSocial: "LOJA SEIS", uf: "MG", ativo: false },
  ]);
});
