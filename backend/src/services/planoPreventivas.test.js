import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularPlano, somarMeses, periodicidadeDoEquipamento } from "./planoPreventivas.js";
import { normalizarConfiguracaoPreventivas, PADRAO_PREVENTIVAS, validarConfiguracaoPreventivas } from "./configuracaoPreventivas.js";

const CONFIG_EQUIP = {
  grupos: ["Climatização", "Refrigeração", "Movimentação", "Energia"],
  atribuicoes: {
    "ar condicionado central": "Climatização",
    "camara de congelado": "Refrigeração",
    "empilhadeira": "Movimentação",
    "carrinho de compras": "Movimentação",
    "gerador": "Energia",
  },
};
const CONFIG = PADRAO_PREVENTIVAS;
const HOJE = "2026-12-16";

let seq = 0;
function prev(cliente, equipamento, { finalizado = null, criado = "2026-07-01", tipo = "Preventiva" } = {}) {
  seq += 1;
  return {
    Chave: seq,
    CodChamado: `C-${seq}`,
    tipo,
    cliente,
    uf: "BA",
    equipamento,
    DataCriacao: criado,
    DataFinalizacao: finalizado,
    NomeStatus: finalizado ? "Resolvido" : "Aguardando Atendimento",
  };
}

function linhaDe(plano, cliente, chaveEquipamento) {
  return plano.linhas.find((l) => l.cliente === cliente && l.chaveEquipamento === chaveEquipamento);
}

test("somarMeses usa meses de calendário e prende no último dia do mês", () => {
  assert.equal(somarMeses("2026-01-31", 1), "2026-02-28");
  assert.equal(somarMeses("2026-11-15", 3), "2027-02-15");
  assert.equal(somarMeses("2026-07-10", 6), "2027-01-10");
});

test("periodicidade: equipamento > grupo > sem; null explícito = sem periodicidade; prefixo do nome vale", () => {
  assert.equal(periodicidadeDoEquipamento("empilhadeira", "Movimentação", CONFIG), 1);
  assert.equal(periodicidadeDoEquipamento("gerador - quinzenal", "Energia", CONFIG), 6);
  assert.equal(periodicidadeDoEquipamento("ar condicionado central", "Climatização", CONFIG), 3);
  assert.equal(periodicidadeDoEquipamento("carrinho de compras", "Movimentação", { ...CONFIG, porGrupo: { "Movimentação": 2 } }), null);
  assert.equal(periodicidadeDoEquipamento("paleteira", "Movimentação", CONFIG), null);
});

test("calcularPlano classifica vencida, vence (≤ janela), em dia, sem execução e sem periodicidade", () => {
  const chamados = [
    // Empilhadeira (1 mês): última concluída 2026-10-01 -> próxima 2026-11-01 -> vencida.
    prev("LOJA A", "Empilhadeira", { finalizado: "2026-09-01" }),
    prev("LOJA A", "Empilhadeira", { finalizado: "2026-10-01" }),
    // Câmara (Refrigeração, 1 mês): 2026-11-25 -> 2026-12-25 -> 9 dias -> vence.
    prev("LOJA A", "Camara de Congelado", { finalizado: "2026-11-25" }),
    // Ar central (Climatização, 3 meses): 2026-11-20 -> 2027-02-20 -> em dia.
    prev("LOJA B", "Ar condicionado central", { finalizado: "2026-11-20" }),
    // Gerador só com preventiva aberta -> sem execução.
    prev("LOJA B", "Gerador", { criado: "2026-12-01" }),
    // Carrinho -> sem periodicidade, mesmo com execução.
    prev("LOJA B", "Carrinho de compras", { finalizado: "2026-08-01" }),
    // Corretiva não entra no plano.
    prev("LOJA C", "Empilhadeira", { finalizado: "2026-08-01", tipo: "Corretiva" }),
  ];

  const plano = calcularPlano(chamados, CONFIG, HOJE, CONFIG_EQUIP);

  const empilhadeira = linhaDe(plano, "LOJA A", "empilhadeira");
  assert.equal(empilhadeira.situacao, "vencida");
  assert.equal(empilhadeira.ultima.data, "2026-10-01");
  assert.equal(empilhadeira.proxima, "2026-11-01");
  assert.equal(empilhadeira.diasParaVencer, -45);

  assert.equal(linhaDe(plano, "LOJA A", "camara de congelado").situacao, "vence");
  assert.equal(linhaDe(plano, "LOJA A", "camara de congelado").diasParaVencer, 9);
  assert.equal(linhaDe(plano, "LOJA B", "ar condicionado central").situacao, "em-dia");
  assert.equal(linhaDe(plano, "LOJA B", "ar condicionado central").proxima, "2027-02-20");
  const gerador = linhaDe(plano, "LOJA B", "gerador");
  assert.equal(gerador.situacao, "sem-execucao");
  assert.equal(gerador.ultima, null);
  assert.equal(gerador.proxima, null);
  assert.equal(linhaDe(plano, "LOJA B", "carrinho de compras").situacao, "sem-periodicidade");
  assert.equal(linhaDe(plano, "LOJA C", "empilhadeira"), undefined);

  assert.deepEqual(
    { ...plano.totais },
    { vencida: 1, vence: 1, "em-dia": 1, "sem-execucao": 1, "sem-periodicidade": 1, abertas: 1, pares: 5 }
  );
});

test("calcularPlano: abertas = preventivas sem dataFinalizacao; última = maior dataFinalizacao; par por nome normalizado", () => {
  const chamados = [
    prev("LOJA A", "Empilhadeira", { finalizado: "2026-12-10" }),
    prev("LOJA A", "EMPILHADEIRA ", { finalizado: "2026-11-30" }),
    prev("LOJA A", "empilhadeira", { criado: "2026-12-12" }),
    prev("LOJA A", "Empilhadeira", { criado: "2026-12-14", finalizado: "0000-00-00" }),
  ];
  const plano = calcularPlano(chamados, CONFIG, HOJE, CONFIG_EQUIP);
  assert.equal(plano.linhas.length, 1);
  const linha = plano.linhas[0];
  assert.equal(linha.ultima.data, "2026-12-10");
  assert.equal(linha.abertas.length, 2);
  assert.equal(linha.situacao, "em-dia"); // 2027-01-10 = 25 dias > janela de 15
  assert.equal(plano.totais.abertas, 2);
});

test("calcularPlano ordena lojas por vencidas e monta o ranking só com quem tem vencida", () => {
  const chamados = [
    prev("LOJA Z", "Empilhadeira", { finalizado: "2026-08-01" }),
    prev("LOJA Z", "Camara de Congelado", { finalizado: "2026-08-01" }),
    prev("LOJA Y", "Empilhadeira", { finalizado: "2026-08-01" }),
    prev("LOJA X", "Ar condicionado central", { finalizado: "2026-12-01" }),
  ];
  const plano = calcularPlano(chamados, CONFIG, HOJE, CONFIG_EQUIP);
  assert.deepEqual(plano.linhas.map((l) => l.cliente), ["LOJA Z", "LOJA Z", "LOJA Y", "LOJA X"]);
  assert.deepEqual(plano.ranking.map((l) => [l.cliente, l.vencidas]), [["LOJA Z", 2], ["LOJA Y", 1]]);
});

test("normalizarConfiguracaoPreventivas normaliza chaves e descarta periodicidades inválidas", () => {
  const config = normalizarConfiguracaoPreventivas({
    janelaAvisoDias: "10",
    porGrupo: { "Climatização": "3", "Portas": 0 },
    porEquipamento: { "  Empilhadeira ": 2, "Carrinho de compras": null },
  });
  assert.deepEqual(config, {
    janelaAvisoDias: 10,
    porGrupo: { "Climatização": 3 },
    porEquipamento: { "empilhadeira": 2, "carrinho de compras": null },
  });
});

test("preventiva geral do grupo (equipamento = nome do grupo) cobre os itens do grupo na mesma loja", () => {
  const chamados = [
    // Itens antigos de refrigeração, concluídos em agosto (estariam vencidos sozinhos).
    prev("LOJA A", "Camara de Congelado", { finalizado: "2026-08-10" }),
    prev("LOJA A", "Casa de maquinas", { finalizado: "2026-12-12" }),
    // Preventiva geral de Refrigeração concluída em dezembro + uma aberta.
    prev("LOJA A", "Refrigeração", { finalizado: "2026-12-05" }),
    prev("LOJA A", "Refrigeração", { criado: "2026-12-15" }),
    // Outra loja sem preventiva geral: continua vencida.
    prev("LOJA B", "Camara de Congelado", { finalizado: "2026-08-10" }),
    // Item de outro grupo na mesma loja não é coberto.
    prev("LOJA A", "Empilhadeira", { finalizado: "2026-08-10" }),
  ];
  const config = { ...CONFIG_EQUIP, grupos: [...CONFIG_EQUIP.grupos], atribuicoes: { ...CONFIG_EQUIP.atribuicoes, "casa de maquinas": "Refrigeração" } };
  const plano = calcularPlano(chamados, CONFIG, HOJE, config);

  const camara = linhaDe(plano, "LOJA A", "camara de congelado");
  assert.equal(camara.ultima.data, "2026-12-05");
  assert.equal(camara.coberturaPor, "Refrigeração");
  assert.equal(camara.situacao, "em-dia"); // próxima 2027-01-05 = 20 dias > janela de 15
  assert.deepEqual(camara.abertas, []);

  // Item com execução própria mais recente que a geral mantém a dele.
  const casa = linhaDe(plano, "LOJA A", "casa de maquinas");
  assert.equal(casa.ultima.data, "2026-12-12");
  assert.equal(casa.coberturaPor, null);

  const geral = linhaDe(plano, "LOJA A", "refrigeração");
  assert.equal(geral.preventivaGeral, true);
  assert.equal(geral.abertas.length, 1);
  assert.equal(plano.totais.abertas, 1, "aberta da geral contada uma vez só");

  assert.equal(linhaDe(plano, "LOJA B", "camara de congelado").situacao, "vencida");
  assert.equal(linhaDe(plano, "LOJA A", "empilhadeira").situacao, "vencida");
});

test("validarConfiguracaoPreventivas: só inteiro > 0 ou null explícito; janela inteira >= 0", () => {
  assert.deepEqual(validarConfiguracaoPreventivas({ janelaAvisoDias: 0, porGrupo: { A: 1 }, porEquipamento: { x: null } }), []);
  assert.equal(validarConfiguracaoPreventivas({ porGrupo: { A: 0, B: 1.5 }, porEquipamento: { x: -2, y: "3" } }).length, 4);
  assert.equal(validarConfiguracaoPreventivas({ janelaAvisoDias: -1 }).length, 1);
});

test("serviço emergencial (classificado como Corretiva pela taxonomia) não entra no plano", () => {
  const configEquip = { ...CONFIG_EQUIP, atribuicoes: { ...CONFIG_EQUIP.atribuicoes, "climatizador": "Climatização" } };
  const chamados = [
    prev("LOJA A", "Climatizador - Ar condicionado - Emergencial de eletrica", { finalizado: "2026-08-01", tipo: "Corretiva" }),
    prev("LOJA A", "Climatizador", { finalizado: "2026-11-01" }),
  ];
  const plano = calcularPlano(chamados, CONFIG, HOJE, configEquip);
  assert.deepEqual(plano.linhas.map((l) => l.chaveEquipamento), ["climatizador"]);
  assert.equal(plano.linhas[0].periodicidadeMeses, 3);
});
