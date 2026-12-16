import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agruparEquipamentos,
  buildIndicadoresManutencao,
  buildIndicadoresEngenharia,
  buildCondenados,
  buildAguardandoPeca,
} from "./indicadoresPorTaxonomia.js";

const CONFIG_TESTE = {
  grupos: ["Movimentação", "Refrigeração"],
  atribuicoes: { "empilhadeira": "Movimentação", "camara de resfriado": "Refrigeração" },
};

test("agruparEquipamentos agrupa pelo grupo configurado e aninha o ranking por equipamento", () => {
  const chamados = [
    { equipamento: "Empilhadeira" },
    { equipamento: "Empilhadeira" },
    { equipamento: "Camara de Resfriado" },
    { equipamento: "Bebedouro" },
  ];

  const resultado = agruparEquipamentos(chamados, CONFIG_TESTE);

  assert.deepEqual(resultado, [
    { label: "Movimentação", total: 2, itens: [{ label: "Empilhadeira", total: 2 }] },
    { label: "Refrigeração", total: 1, itens: [{ label: "Camara de Resfriado", total: 1 }] },
    { label: "Não classificado", total: 1, itens: [{ label: "Bebedouro", total: 1 }] },
  ]);
});

test("agruparEquipamentos ignora chamados sem equipamento (caso Engenharia)", () => {
  const chamados = [{ equipamento: null }, { equipamento: "Empilhadeira" }];
  const resultado = agruparEquipamentos(chamados, CONFIG_TESTE);
  assert.deepEqual(resultado, [{ label: "Movimentação", total: 1, itens: [{ label: "Empilhadeira", total: 1 }] }]);
});

test("buildIndicadoresManutencao inclui porGrupoEquipamento em geral e em cada tipo", () => {
  const chamados = [{ tipo: "Corretiva", equipamento: "Empilhadeira", NomeStatus: "Resolvido" }];
  const resultado = buildIndicadoresManutencao(chamados);
  assert.ok(Array.isArray(resultado.geral.porGrupoEquipamento));
  assert.ok(Array.isArray(resultado.porTipoDetalhe["Corretiva"].porGrupoEquipamento));
});

test("buildIndicadoresEngenharia não inclui porGrupoEquipamento (Engenharia não tem equipamento)", () => {
  const chamados = [{ tipoAtividade: "Elétrica", equipamento: null, NomeStatus: "Resolvido" }];
  const resultado = buildIndicadoresEngenharia(chamados);
  assert.equal(resultado.geral.porGrupoEquipamento, undefined);
  assert.equal(resultado.porAtividadeDetalhe["Elétrica"].porGrupoEquipamento, undefined);
});

// "Orçamento Reprovado" não está em nenhum dos 3 baldes configurados por padrão
// (configuracaoIndicadores.js#PADRAO) — cai em "outro", rotulado "Ignorar (não entra nos
// indicadores de status)" na UI de Configurações > Status.
test("buildIndicadoresManutencao exclui status 'outro' de abertos/concluidos em operadores/porUf/porClienteDetalhado", () => {
  const chamados = [
    { tipo: "Corretiva", NomeOperador: "Ana", SobrenomeOperador: "Silva", uf: "SP", cliente: "Loja A", NomeStatus: "Resolvido" },
    {
      tipo: "Corretiva",
      NomeOperador: "Ana",
      SobrenomeOperador: "Silva",
      uf: "SP",
      cliente: "Loja A",
      NomeStatus: "Orçamento Reprovado",
    },
  ];

  const resultado = buildIndicadoresManutencao(chamados);

  const operador = resultado.geral.operadores.find((o) => o.operador === "Ana Silva");
  assert.equal(operador.total, 2);
  assert.equal(operador.concluidos, 1);
  assert.equal(operador.abertos, 0);
  assert.equal(operador.percentualResolucao, 100);

  const uf = resultado.geral.porUf.find((u) => u.uf === "SP");
  assert.equal(uf.abertos, 0);

  const cliente = resultado.geral.porClienteDetalhado.find((c) => c.cliente === "Loja A");
  assert.equal(cliente.abertos, 0);
});

test("buildIndicadoresManutencao conta condenados (status 'Condenado e Laudo Anexo (Atenção)') em geral e por tipo", () => {
  const chamados = [
    { tipo: "Corretiva", NomeStatus: "Condenado e Laudo Anexo (Atenção)" },
    { tipo: "Corretiva", NomeStatus: "Resolvido" },
    { tipo: "Preventiva", NomeStatus: "Condenado e Laudo Anexo (Atenção)" },
  ];

  const resultado = buildIndicadoresManutencao(chamados);

  assert.equal(resultado.geral.condenado, 2);
  assert.equal(resultado.porTipoDetalhe["Corretiva"].condenado, 1);
  assert.equal(resultado.porTipoDetalhe["Preventiva"].condenado, 1);
  assert.equal(resultado.porTipoDetalhe["Rotina"].condenado, 0);
});

test("buildIndicadoresManutencao conta aguardandoPeca (2 status: 'Aguardando Peça do Estoque' e 'Peça Enviada para Loja') em geral e por tipo", () => {
  const chamados = [
    { tipo: "Corretiva", NomeStatus: "Aguardando Peça do Estoque" },
    { tipo: "Corretiva", NomeStatus: "Peça Enviada para Loja" },
    { tipo: "Corretiva", NomeStatus: "Resolvido" },
    { tipo: "Preventiva", NomeStatus: "Aguardando Peça do Estoque" },
  ];

  const resultado = buildIndicadoresManutencao(chamados);

  assert.equal(resultado.geral.aguardandoPeca, 3);
  assert.equal(resultado.porTipoDetalhe["Corretiva"].aguardandoPeca, 2);
  assert.equal(resultado.porTipoDetalhe["Preventiva"].aguardandoPeca, 1);
  assert.equal(resultado.porTipoDetalhe["Rotina"].aguardandoPeca, 0);
});

test("buildCondenados filtra pelo status, calcula diasParado e junta causa/ics do histórico", () => {
  const chamados = [
    {
      Chave: 1,
      CodChamado: "0826-000001",
      Assunto: "Empilhadeira quebrada",
      cliente: "Loja A",
      especialidade: "Manutenção",
      uf: "MG",
      NomeOperador: "Ana",
      SobrenomeOperador: "Silva",
      DataCriacao: "2026-08-01",
      NomeStatus: "Condenado e Laudo Anexo (Atenção)",
    },
    {
      Chave: 2,
      CodChamado: "0826-000002",
      Assunto: "Poste danificado",
      cliente: "Loja B",
      especialidade: "Engenharia",
      uf: "BA",
      NomeOperador: null,
      SobrenomeOperador: null,
      DataCriacao: "2026-08-20",
      NomeStatus: "Condenado e Laudo Anexo (Atenção)",
    },
    {
      Chave: 3,
      CodChamado: "0826-000003",
      Assunto: "Outro chamado, não condenado",
      cliente: "Loja C",
      especialidade: "Manutenção",
      uf: "MG",
      DataCriacao: "2026-08-01",
      NomeStatus: "Resolvido",
    },
  ];
  const historicoMap = new Map([[1, { causa: "Desgaste Natural", ics: ["25 - Empilhadeira 02"] }]]);

  const resultado = buildCondenados(chamados, historicoMap, { hoje: new Date("2026-08-26T12:00:00") });

  assert.equal(resultado.total, 2);
  assert.equal(resultado.diasParadoMaisAntigo, 25);
  assert.deepEqual(
    resultado.itens.map((i) => i.codChamado),
    ["0826-000001", "0826-000002"]
  );

  const item1 = resultado.itens[0];
  assert.equal(item1.diasParado, 25);
  assert.equal(item1.causa, "Desgaste Natural");
  assert.deepEqual(item1.ics, ["25 - Empilhadeira 02"]);
  assert.equal(item1.operador, "Ana Silva");
  assert.equal(item1.cliente, "Loja A");
  assert.equal(item1.especialidade, "Manutenção");

  const item2 = resultado.itens[1];
  assert.equal(item2.diasParado, 6);
  assert.equal(item2.causa, null);
  assert.deepEqual(item2.ics, []);
  assert.equal(item2.operador, "Sem operador");
});

test("buildCondenados retorna total 0 e diasParadoMaisAntigo null sem nenhum condenado", () => {
  const resultado = buildCondenados([{ NomeStatus: "Resolvido" }], new Map());
  assert.deepEqual(resultado, { total: 0, diasParadoMaisAntigo: null, itens: [] });
});

test("buildAguardandoPeca filtra pelos 2 status de peça, calcula diasParado e junta causa/ics do histórico", () => {
  const chamados = [
    {
      Chave: 1,
      CodChamado: "0826-000010",
      Assunto: "Empilhadeira sem bateria",
      cliente: "Loja A",
      especialidade: "Manutenção",
      uf: "MG",
      NomeOperador: "Ana",
      SobrenomeOperador: "Silva",
      DataCriacao: "2026-08-01",
      NomeStatus: "Aguardando Peça do Estoque",
    },
    {
      Chave: 2,
      CodChamado: "0826-000011",
      Assunto: "Porta da câmara quebrada",
      cliente: "Loja B",
      especialidade: "Manutenção",
      uf: "BA",
      NomeOperador: null,
      SobrenomeOperador: null,
      DataCriacao: "2026-08-20",
      NomeStatus: "Peça Enviada para Loja",
    },
    {
      Chave: 3,
      CodChamado: "0826-000012",
      Assunto: "Outro chamado, sem peça pendente",
      cliente: "Loja C",
      especialidade: "Manutenção",
      uf: "MG",
      DataCriacao: "2026-08-01",
      NomeStatus: "Resolvido",
    },
  ];
  const historicoMap = new Map([[1, { causa: "Bateria danificada", ics: ["25 - Empilhadeira 02"] }]]);

  const resultado = buildAguardandoPeca(chamados, historicoMap, { hoje: new Date("2026-08-26T12:00:00") });

  assert.equal(resultado.total, 2);
  assert.equal(resultado.diasParadoMaisAntigo, 25);
  assert.deepEqual(
    resultado.itens.map((i) => i.codChamado),
    ["0826-000010", "0826-000011"]
  );

  const item1 = resultado.itens[0];
  assert.equal(item1.diasParado, 25);
  assert.equal(item1.causa, "Bateria danificada");
  assert.deepEqual(item1.ics, ["25 - Empilhadeira 02"]);
  assert.equal(item1.operador, "Ana Silva");

  const item2 = resultado.itens[1];
  assert.equal(item2.diasParado, 6);
  assert.equal(item2.causa, null);
  assert.equal(item2.operador, "Sem operador");
  assert.equal(item1.status, "Aguardando Peça do Estoque");
  assert.equal(item2.status, "Peça Enviada para Loja");
  assert.deepEqual(resultado.porStatus, { "Aguardando Peça do Estoque": 1, "Peça Enviada para Loja": 1 });
});

test("buildAguardandoPeca agrupa por loja com contagem por status e o mais antigo, ordenado por total desc e loja asc", () => {
  const base = { Assunto: "x", especialidade: "Manutenção" };
  const chamados = [
    { ...base, Chave: 1, CodChamado: "1", cliente: "Loja B", uf: "BA", DataCriacao: "2026-08-01", NomeStatus: "Aguardando Peça do Estoque" },
    { ...base, Chave: 2, CodChamado: "2", cliente: "Loja B", uf: "BA", DataCriacao: "2026-08-20", NomeStatus: "Peça Enviada para Loja" },
    { ...base, Chave: 3, CodChamado: "3", cliente: "Loja B", uf: "BA", DataCriacao: "2026-08-22", NomeStatus: "Aguardando Peça do Estoque" },
    { ...base, Chave: 4, CodChamado: "4", cliente: "Loja C", uf: "MG", DataCriacao: "2026-08-24", NomeStatus: "Peça Enviada para Loja" },
    { ...base, Chave: 5, CodChamado: "5", cliente: "Loja A", uf: "SP", DataCriacao: "2026-08-25", NomeStatus: "Aguardando Peça do Estoque" },
    { ...base, Chave: 6, CodChamado: "6", cliente: null, uf: null, DataCriacao: "2026-08-10", NomeStatus: "Aguardando Peça do Estoque" },
    { ...base, Chave: 7, CodChamado: "7", cliente: "Loja A", uf: "SP", DataCriacao: "2026-08-01", NomeStatus: "Resolvido" },
  ];

  const resultado = buildAguardandoPeca(chamados, new Map(), { hoje: new Date("2026-08-26T12:00:00") });

  assert.deepEqual(resultado.porStatus, { "Aguardando Peça do Estoque": 4, "Peça Enviada para Loja": 2 });
  assert.deepEqual(resultado.porLoja, [
    {
      loja: "Loja B", uf: "BA", total: 3, aguardandoEstoque: 2, enviadaParaLoja: 1, pecaNaLojaAtrasada: 0, diasMaisAntigo: 25,
      faixas: { "0-7": 2, "8-15": 0, "16-30": 1, "30+": 0 },
    },
    {
      loja: "Loja A", uf: "SP", total: 1, aguardandoEstoque: 1, enviadaParaLoja: 0, pecaNaLojaAtrasada: 0, diasMaisAntigo: 1,
      faixas: { "0-7": 1, "8-15": 0, "16-30": 0, "30+": 0 },
    },
    {
      loja: "Loja C", uf: "MG", total: 1, aguardandoEstoque: 0, enviadaParaLoja: 1, pecaNaLojaAtrasada: 0, diasMaisAntigo: 2,
      faixas: { "0-7": 1, "8-15": 0, "16-30": 0, "30+": 0 },
    },
    {
      loja: "Sem loja", uf: null, total: 1, aguardandoEstoque: 1, enviadaParaLoja: 0, pecaNaLojaAtrasada: 0, diasMaisAntigo: 16,
      faixas: { "0-7": 0, "8-15": 0, "16-30": 1, "30+": 0 },
    },
  ]);
});

test("buildAguardandoPeca retorna total 0 e diasParadoMaisAntigo null sem nenhum pendente", () => {
  const resultado = buildAguardandoPeca([{ NomeStatus: "Resolvido" }], new Map());
  assert.deepEqual(resultado, {
    total: 0,
    diasParadoMaisAntigo: null,
    porStatus: { "Aguardando Peça do Estoque": 0, "Peça Enviada para Loja": 0 },
    pecaNaLojaAtrasada: 0,
    porLoja: [],
    itens: [],
  });
});

test("buildAguardandoPeca classifica faixas de idade por loja nos limites 7/8, 15/16, 30/31", () => {
  const base = { Assunto: "x", cliente: "Loja X", uf: "SP", NomeStatus: "Aguardando Peça do Estoque" };
  const hoje = new Date("2026-08-31T12:00:00");
  const chamados = [
    { ...base, Chave: 1, DataCriacao: "2026-08-24" }, // 7 dias
    { ...base, Chave: 2, DataCriacao: "2026-08-23" }, // 8 dias
    { ...base, Chave: 3, DataCriacao: "2026-08-16" }, // 15 dias
    { ...base, Chave: 4, DataCriacao: "2026-08-15" }, // 16 dias
    { ...base, Chave: 5, DataCriacao: "2026-08-01" }, // 30 dias
    { ...base, Chave: 6, DataCriacao: "2026-07-31" }, // 31 dias
  ];
  const resultado = buildAguardandoPeca(chamados, new Map(), { hoje });
  assert.deepEqual(resultado.porLoja[0].faixas, { "0-7": 1, "8-15": 2, "16-30": 2, "30+": 1 });
});

test("buildAguardandoPeca calcula diasNoStatus pelo histórico e conta peça na loja há mais de 7 dias", () => {
  const hoje = new Date("2026-08-31T12:00:00");
  const base = { Assunto: "x", uf: "SP", DataCriacao: "2026-07-01" };
  const enviada = "Peça Enviada para Loja";
  const chamados = [
    // entrou em "Peça Enviada" há 10 dias -> atrasada
    { ...base, Chave: 1, cliente: "Loja A", NomeStatus: enviada },
    // entrou há exatamente 7 dias -> no limite, não atrasada
    { ...base, Chave: 2, cliente: "Loja A", NomeStatus: enviada },
    // sem histórico: fallback pro diasParado (61 dias) -> atrasada
    { ...base, Chave: 3, cliente: "Loja B", NomeStatus: enviada },
    // histórico defasado (status diferente do atual): fallback pro diasParado -> atrasada
    { ...base, Chave: 4, cliente: "Loja B", NomeStatus: enviada },
    // aguardando estoque há muito tempo não conta como peça na loja
    { ...base, Chave: 5, cliente: "Loja B", NomeStatus: "Aguardando Peça do Estoque" },
  ];
  const historicoMap = new Map([
    [1, { statusAtual: enviada, dataEntradaStatusAtual: "2026-08-21" }],
    [2, { statusAtual: enviada, dataEntradaStatusAtual: "2026-08-24" }],
    [4, { statusAtual: "Aguardando Peça do Estoque", dataEntradaStatusAtual: "2026-08-30" }],
    [5, { statusAtual: "Aguardando Peça do Estoque", dataEntradaStatusAtual: "2026-07-01" }],
  ]);

  const resultado = buildAguardandoPeca(chamados, historicoMap, { hoje });
  const porChave = Object.fromEntries(resultado.itens.map((i) => [i.chave, i]));

  assert.equal(porChave[1].diasNoStatus, 10);
  assert.equal(porChave[2].diasNoStatus, 7);
  assert.equal(porChave[3].diasNoStatus, 61);
  assert.equal(porChave[4].diasNoStatus, 61);
  assert.equal(resultado.pecaNaLojaAtrasada, 3);
  const lojaA = resultado.porLoja.find((l) => l.loja === "Loja A");
  const lojaB = resultado.porLoja.find((l) => l.loja === "Loja B");
  assert.equal(lojaA.pecaNaLojaAtrasada, 1);
  assert.equal(lojaB.pecaNaLojaAtrasada, 2);
});

test("agruparEquipamentos junta itens com a mesma chave normalizada (rótulo = primeiro visto)", () => {
  const chamados = [
    { equipamento: "Camara de Resfriado" },
    { equipamento: "camara  de resfriado " },
    { equipamento: "CAMARA DE RESFRIADO" },
  ];
  assert.deepEqual(agruparEquipamentos(chamados, CONFIG_TESTE), [
    { label: "Refrigeração", total: 3, itens: [{ label: "Camara de Resfriado", total: 3 }] },
  ]);
});
