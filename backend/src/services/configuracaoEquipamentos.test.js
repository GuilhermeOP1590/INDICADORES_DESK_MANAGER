import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarEquipamento, grupoDoEquipamento, lerConfiguracaoEquipamentos } from "./configuracaoEquipamentos.js";

test("normalizarEquipamento remove espaços extras nas bordas e no meio, e usa minúsculo", () => {
  assert.equal(normalizarEquipamento("Ar  condicionado Central"), "ar condicionado central");
  assert.equal(normalizarEquipamento("  Empilhadeira  "), "empilhadeira");
});

test("grupoDoEquipamento retorna o grupo configurado pra uma chave conhecida", () => {
  const config = { grupos: ["Movimentação"], atribuicoes: { "empilhadeira": "Movimentação" } };
  assert.equal(grupoDoEquipamento("Empilhadeira", config), "Movimentação");
});

test("grupoDoEquipamento casa por chave normalizada (espaço duplo e maiúscula não importam)", () => {
  const config = { grupos: ["Climatização"], atribuicoes: { "ar condicionado central": "Climatização" } };
  assert.equal(grupoDoEquipamento("Ar  condicionado Central", config), "Climatização");
});

test("grupoDoEquipamento retorna 'Não classificado' quando a chave não está no mapeamento", () => {
  const config = { grupos: [], atribuicoes: {} };
  assert.equal(grupoDoEquipamento("Bebedouro", config), "Não classificado");
});

test("grupoDoEquipamento retorna null quando não há equipamento", () => {
  const config = { grupos: [], atribuicoes: {} };
  assert.equal(grupoDoEquipamento(null, config), null);
  assert.equal(grupoDoEquipamento(undefined, config), null);
});

test("grupoDoEquipamento cai no prefixo antes do 1º ' - ' quando o nome exato não está mapeado", () => {
  const config = { grupos: ["Refrigeração", "Movimentação"], atribuicoes: { "casa de máquinas": "Refrigeração", "carrinho de compras": "Movimentação" } };
  assert.equal(grupoDoEquipamento("Casa de máquinas - Insumos - MG", config), "Refrigeração");
  assert.equal(grupoDoEquipamento("Carrinho de compras - Zincagem", config), "Movimentação");
});

test("grupoDoEquipamento usa a família de chaves com o mesmo prefixo, se todas forem do mesmo grupo", () => {
  const config = {
    grupos: ["Refrigeração", "Portas"],
    atribuicoes: { "porta de resfriado - não fecha": "Refrigeração", "porta de resfriado - vedação ruim": "Refrigeração", "portões - x": "Portas", "portões - y": "Refrigeração" },
  };
  assert.equal(grupoDoEquipamento("Porta de Resfriado - Guia danificada", config), "Refrigeração");
  // prefixo ambíguo (chaves em grupos diferentes) não decide nada
  assert.equal(grupoDoEquipamento("Portões - Z", config), "Não classificado");
});

test("grupoDoEquipamento reconhece o próprio nome do grupo, 'Funcionamento X' e 'X /Y'", () => {
  const config = { grupos: ["Refrigeração", "Energia", "Movimentação", "Climatização"], atribuicoes: { "empilhadeira": "Movimentação", "climatizador": "Climatização" } };
  assert.equal(grupoDoEquipamento("Refrigeração", config), "Refrigeração");
  assert.equal(grupoDoEquipamento("  energia ", config), "Energia");
  assert.equal(grupoDoEquipamento("Funcionamento Empilhadeira", config), "Movimentação");
  assert.equal(grupoDoEquipamento("Climatizador /Ar condicionado - Emergencial de elétrica - Custos", config), "Climatização");
  assert.equal(grupoDoEquipamento("Climatizador - Ar condicionado - Emergencial de eletrica", config), "Climatização");
});

test("grupoDoEquipamento: atribuição exata ganha do fallback por prefixo", () => {
  const config = { grupos: ["Refrigeração", "Limpeza e Operação"], atribuicoes: { "casa de máquinas": "Refrigeração", "casa de máquinas - insumos - mg": "Limpeza e Operação" } };
  assert.equal(grupoDoEquipamento("Casa de máquinas - Insumos - MG", config), "Limpeza e Operação");
});

test("grupoDoEquipamento com a configuração padrão classifica os nomes reais que caíam em Não classificado", () => {
  const config = lerConfiguracaoEquipamentos();
  assert.equal(grupoDoEquipamento("Casa de máquinas - Insumos - MG", config), "Refrigeração");
  assert.equal(grupoDoEquipamento("Carrinho de compras - Zincagem", config), "Movimentação");
  assert.equal(grupoDoEquipamento("Porta de Resfriado - Guia danificada", config), "Refrigeração");
  assert.equal(grupoDoEquipamento("Funcionamento Empilhadeira", config), "Movimentação");
  assert.equal(grupoDoEquipamento("Refrigeração", config), "Refrigeração");
  assert.equal(grupoDoEquipamento("Energia", config), "Energia");
  // genérico continua sem grupo
  assert.equal(grupoDoEquipamento("Demandas - Administrativas", config), "Não classificado");
});

test("semente padrão classifica ar condicionado salas/PMOC, portas e rack de refrigeração", () => {
  const config = lerConfiguracaoEquipamentos();
  assert.equal(grupoDoEquipamento("Ar condicionado Salas", config), "Climatização");
  assert.equal(grupoDoEquipamento("Ar condicionado - PMOC", config), "Climatização");
  assert.equal(grupoDoEquipamento("Portas de vidro das lojas", config), "Portas");
  assert.equal(grupoDoEquipamento("Portas de congelados", config), "Refrigeração");
  assert.equal(grupoDoEquipamento("Portas de resfriado", config), "Refrigeração");
  assert.equal(grupoDoEquipamento("Rack de refrigeração", config), "Refrigeração");
});
