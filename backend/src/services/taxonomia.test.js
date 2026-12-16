import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSubCategoriaIndex } from "./subcategorias.js";
import { classificarChamado } from "./taxonomia.js";

const SUBCATEGORIAS_REAIS = [
  { Sequencia: "005705", SubCategoria: "Bebedouro", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005653", SubCategoria: "Preventiva - Empilhadeira", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005898", SubCategoria: "Rotinas - Carrinho de compras", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005743", SubCategoria: "Sesmt - Documentação", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005646", SubCategoria: "TESTE-DUPLO", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005901", SubCategoria: "Outros", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005902", SubCategoria: "Segurança - Bases dos porta palets", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005907", SubCategoria: "Demandas - Administrativas", Categoria: "Manutenção - Rotinas" },
  { Sequencia: "009001", SubCategoria: "Casa de máquinas", Categoria: "Manutenção - Rotinas" },
  { Sequencia: "005693", SubCategoria: "Lojas", Categoria: "Manutenção - Rotinas" },
  { Sequencia: "006151", SubCategoria: "Solicitação peças/materiais Estoque", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005764", SubCategoria: "Rotinas - Administrativas", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005912", SubCategoria: "Transporte - Empilhadeira", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "005529", SubCategoria: "Disjuntor desarmando", Categoria: "Engenharia - Elétrica" },
  { Sequencia: "005759", SubCategoria: "Acessiilidade", Categoria: "Sesmt - Solicitações" },
];

const INDEX = buildSubCategoriaIndex(SUBCATEGORIAS_REAIS);

test("equipamento sem prefixo é Corretiva", () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "005705" }, INDEX);
  assert.deepEqual(resultado, {
    especialidade: "Manutenção",
    tipo: "Corretiva",
    tipoAtividade: null,
    equipamento: "Bebedouro",
  });
});

test('prefixo "Preventiva - " vira tipo Preventiva e extrai o equipamento', () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "005653" }, INDEX);
  assert.deepEqual(resultado, {
    especialidade: "Manutenção",
    tipo: "Preventiva",
    tipoAtividade: null,
    equipamento: "Empilhadeira",
  });
});

test('prefixo "Rotinas - " vira tipo Rotina e extrai o equipamento', () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "005898" }, INDEX);
  assert.deepEqual(resultado, {
    especialidade: "Manutenção",
    tipo: "Rotina",
    tipoAtividade: null,
    equipamento: "Carrinho de compras",
  });
});

test('Categoria "Manutenção - Rotinas" é sempre tipo Rotina, mesmo sem prefixo', () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "009001" }, INDEX);
  assert.deepEqual(resultado, {
    especialidade: "Manutenção",
    tipo: "Rotina",
    tipoAtividade: null,
    equipamento: "Casa de máquinas",
  });
});

test('subcategoria "Sesmt - " dentro de Equipamentos cai em Outros/Não classificado', () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "005743" }, INDEX);
  assert.equal(resultado.tipo, "Outros/Não classificado");
  assert.equal(resultado.equipamento, null);
});

test("demandas administrativas, lojas, estoque e transporte são Outros/Não classificado sem equipamento", () => {
  for (const seq of ["005907", "005693", "006151", "005764", "005912"]) {
    const resultado = classificarChamado({ SequenciaSubCategoria: seq }, INDEX);
    assert.equal(resultado.tipo, "Outros/Não classificado", seq);
    assert.equal(resultado.equipamento, null, seq);
  }
});

test('"TESTE-DUPLO" cai em Outros/Não classificado', () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "005646" }, INDEX);
  assert.equal(resultado.tipo, "Outros/Não classificado");
});

test('"Outros" é tipo Corretiva (equipamento "Outros")', () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "005901" }, INDEX);
  assert.equal(resultado.tipo, "Corretiva");
  assert.equal(resultado.equipamento, "Outros");
});

test('prefixo "Segurança - " vira tipo Segurança e extrai o equipamento', () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "005902" }, INDEX);
  assert.deepEqual(resultado, {
    especialidade: "Manutenção",
    tipo: "Segurança",
    tipoAtividade: null,
    equipamento: "Bases dos porta palets",
  });
});

test("Engenharia usa a Categoria como tipoAtividade, tipo sempre Corretiva", () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "005529" }, INDEX);
  assert.deepEqual(resultado, {
    especialidade: "Engenharia",
    tipo: "Corretiva",
    tipoAtividade: "Elétrica",
    equipamento: null,
  });
});

test("especialidade fora de escopo (Sesmt) retorna null", () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "005759" }, INDEX);
  assert.equal(resultado, null);
});

test("SequenciaSubCategoria desconhecida retorna null", () => {
  const resultado = classificarChamado({ SequenciaSubCategoria: "999999" }, INDEX);
  assert.equal(resultado, null);
});

const SUBCATEGORIAS_LOTE3 = [
  { Sequencia: "P1", SubCategoria: "Manutenção - Equipamentos - Preventiva - Climatizador - Ar condicionado - Emergencial de eletrica -", Categoria: "Manutenção - Equipamentos - Preventiva" },
  { Sequencia: "P2", SubCategoria: "Climatizador /Ar condicionado - Emergencial de elétrica - Custos", Categoria: "Manutenção - Equipamentos - Preventiva" },
  { Sequencia: "P3", SubCategoria: "Manutenção - Equipamentos - Preventiva - Climatizador", Categoria: "Manutenção - Equipamentos - Preventiva" },
  { Sequencia: "P4", SubCategoria: "Preventiva - Ar condicionado EMERGÊNCIAL", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "C1", SubCategoria: "Empilhadeira", Categoria: "Manutenção - Compras" },
  { Sequencia: "E1", SubCategoria: "Refrigeração Peças", Categoria: "Manutenção - Estoque Materiais" },
  { Sequencia: "J1", SubCategoria: "Loja Nova", Categoria: "Manutenção - Projetos" },
  { Sequencia: "A1", SubCategoria: "Fiscal - Atividade", Categoria: "Manutenção - Auditoria" },
  { Sequencia: "R1", SubCategoria: "Rotinas - Segunda BA", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "R2", SubCategoria: "Rotinas -  Quinta CD BAHIA", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "R3", SubCategoria: "Rotinas - Terça", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "R4", SubCategoria: "Rotinas - Funcionamento Gerador", Categoria: "Manutenção - Equipamentos" },
  { Sequencia: "R5", SubCategoria: "Rotinas - Sexta BA", Categoria: "Manutenção - Rotinas" },
];
const INDEX_LOTE3 = buildSubCategoriaIndex(SUBCATEGORIAS_LOTE3);
const classificar = (seq) => classificarChamado({ SequenciaSubCategoria: seq }, INDEX_LOTE3);

test('categoria "Manutenção - Equipamentos - Preventiva": "emergencial" é Corretiva (serviço emergencial), mantendo o equipamento', () => {
  assert.deepEqual(classificar("P1"), {
    especialidade: "Manutenção",
    tipo: "Corretiva",
    tipoAtividade: null,
    equipamento: "Climatizador - Ar condicionado - Emergencial de eletrica",
  });
  // sem o marcador, a subcategoria inteira é o equipamento
  assert.equal(classificar("P2").tipo, "Corretiva");
  assert.equal(classificar("P2").equipamento, "Climatizador /Ar condicionado - Emergencial de elétrica - Custos");
  // acento/caixa não importam, e vale também para o prefixo "Preventiva - "
  assert.equal(classificar("P4").tipo, "Corretiva");
});

test('preventiva normal de climatização na categoria "Manutenção - Equipamentos - Preventiva" continua Preventiva', () => {
  assert.deepEqual(classificar("P3"), {
    especialidade: "Manutenção",
    tipo: "Preventiva",
    tipoAtividade: null,
    equipamento: "Climatizador",
  });
});

test("Compras, Estoque Materiais, Projetos e Auditoria não viram Corretiva nem equipamento", () => {
  for (const seq of ["C1", "E1", "J1", "A1"]) {
    assert.deepEqual(classificar(seq), {
      especialidade: "Manutenção",
      tipo: "Outros/Não classificado",
      tipoAtividade: null,
      equipamento: null,
    }, seq);
  }
});

test("rotinas por dia da semana ficam sem equipamento; as de equipamento continuam", () => {
  for (const seq of ["R1", "R2", "R3", "R5"]) {
    assert.equal(classificar(seq).tipo, "Rotina", seq);
    assert.equal(classificar(seq).equipamento, null, seq);
  }
  assert.equal(classificar("R4").equipamento, "Funcionamento Gerador");
});
