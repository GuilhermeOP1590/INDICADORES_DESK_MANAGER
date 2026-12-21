import { test } from "node:test";
import assert from "node:assert/strict";
import PDFDocument from "pdfkit";
import { gerarPdfDiario, nomeArquivoPdfDiario } from "./pdfDiario.js";
import { quebrarLinhas } from "./pdfComum.js";

function ch(cliente, uf, criado, finalizado = null) {
  return { cliente, uf, DataCriacao: criado, DataFinalizacao: finalizado ?? "0000-00-00", NomeStatus: finalizado ? "Finalizado" : "Aberto" };
}

const QUARTA = "2026-12-23";
const SEGUNDA = "2026-12-21";
const GERADO_EM = new Date("2026-12-23T21:00:00Z");

function ehPdf(buffer) {
  assert.ok(Buffer.isBuffer(buffer), "deveria devolver um Buffer");
  assert.equal(buffer.subarray(0, 5).toString("latin1"), "%PDF-");
  assert.match(buffer.subarray(-8).toString("latin1"), /%%EOF/);
}

function paginas(buffer) {
  const m = /\/Type \/Pages[\s\S]*?\/Count (\d+)/.exec(buffer.toString("latin1"));
  return m ? Number(m[1]) : 0;
}

// Duas semanas de movimento em MG e BA (+ SP e sem UF, que o consolidado ignora); `lojas`
// controla quantas lojas têm movimento hoje.
function chamados({ lojas = 5 } = {}) {
  const lista = [];
  for (let d = 0; d < 14; d += 1) {
    const dia = new Date(Date.UTC(2026, 11, 10 + d)).toISOString().slice(0, 10);
    lista.push(ch("Loja MG 1", "MG", dia, d % 2 ? dia : null), ch("Loja BA 1", "BA", dia, d % 3 ? dia : null));
  }
  for (let i = 0; i < lojas; i += 1) {
    const loja = `Loja BA com nome bem comprido número ${String(i).padStart(3, "0")}`;
    lista.push(ch(loja, "BA", QUARTA), ch(loja, "BA", QUARTA), ch(loja, "BA", "2026-12-15", i % 2 ? QUARTA : null));
  }
  lista.push(ch("Loja SP", "SP", QUARTA), ch("Sem UF", null, QUARTA));
  return lista;
}

test("nomeArquivoPdfDiario: relatorio-<tipo>-<UF|MG-BA>-<hoje>.pdf", () => {
  assert.equal(nomeArquivoPdfDiario({ tipo: "fechamento", hoje: QUARTA, destinatario: { perfil: "supervisor", uf: "BA" } }), "relatorio-fechamento-BA-2026-12-23.pdf");
  assert.equal(nomeArquivoPdfDiario({ tipo: "abertura", hoje: QUARTA, destinatario: { perfil: "gerente" } }), "relatorio-abertura-MG-BA-2026-12-23.pdf");
  assert.throws(() => nomeArquivoPdfDiario({ tipo: "semanal", hoje: QUARTA, destinatario: { perfil: "gerente" } }), /inválido/);
});

for (const tipo of ["abertura", "fechamento"]) {
  test(`gerarPdfDiario (${tipo}): gerente tem consolidado + uma página por UF; supervisor, só a UF`, async () => {
    const gerente = await gerarPdfDiario({ tipo, hoje: QUARTA, chamadosSetor: chamados(), destinatario: { perfil: "gerente", nome: "Gerente" }, geradoEm: GERADO_EM });
    ehPdf(gerente);
    assert.ok(paginas(gerente) >= 3, `gerente: consolidado + MG + BA (veio ${paginas(gerente)})`);

    const sup = await gerarPdfDiario({ tipo, hoje: QUARTA, chamadosSetor: chamados(), destinatario: { perfil: "supervisor", uf: "BA", nome: "Ana" }, geradoEm: GERADO_EM });
    ehPdf(sup);
    assert.ok(paginas(sup) < paginas(gerente));
  });

  test(`gerarPdfDiario (${tipo}): zero chamados, segunda-feira e domingo ainda geram o PDF`, async () => {
    for (const destinatario of [{ perfil: "gerente" }, { perfil: "supervisor", uf: "MG" }]) {
      ehPdf(await gerarPdfDiario({ tipo, hoje: QUARTA, chamadosSetor: [], destinatario, geradoEm: GERADO_EM }));
      ehPdf(await gerarPdfDiario({ tipo, hoje: SEGUNDA, chamadosSetor: chamados(), destinatario, geradoEm: GERADO_EM }));
      ehPdf(await gerarPdfDiario({ tipo, hoje: "2026-12-27", chamadosSetor: chamados(), destinatario }));
    }
  });
}

test("gerarPdfDiario (fechamento): muitas lojas com movimento quebram página (lista completa)", async () => {
  const poucas = await gerarPdfDiario({ tipo: "fechamento", hoje: QUARTA, chamadosSetor: chamados({ lojas: 3 }), destinatario: { perfil: "supervisor", uf: "BA" }, geradoEm: GERADO_EM });
  const muitas = await gerarPdfDiario({ tipo: "fechamento", hoje: QUARTA, chamadosSetor: chamados({ lojas: 150 }), destinatario: { perfil: "supervisor", uf: "BA" }, geradoEm: GERADO_EM });
  ehPdf(muitas);
  assert.ok(paginas(muitas) >= 4, `esperava 4+ páginas, veio ${paginas(muitas)}`);
  assert.ok(paginas(muitas) > paginas(poucas));
});

test("gerarPdfDiario rejeita tipo inválido e aceita nomes com emoji e sinal de menos", async () => {
  await assert.rejects(gerarPdfDiario({ tipo: "semanal", hoje: QUARTA, chamadosSetor: [], destinatario: { perfil: "gerente" } }), /inválido/);
  ehPdf(
    await gerarPdfDiario({
      tipo: "fechamento",
      hoje: QUARTA,
      chamadosSetor: [ch("Loja 🚀 −Centro", "BA", QUARTA)],
      destinatario: { perfil: "supervisor", uf: "BA", nome: "Zé 😀" },
      geradoEm: GERADO_EM,
    })
  );
});

// Chamados críticos (SLA 1/2) com código, assunto, tipo e hora — o que a tabela de críticos usa.
function criticos(qtd, { uf = "BA", dias = ["2026-12-21", "2026-12-22", QUARTA] } = {}) {
  const lista = [];
  for (let i = 0; i < qtd; i += 1) {
    const nivel = i % 3 === 0 ? 2 : 1;
    const fechado = i % 4 === 0;
    lista.push({
      ...ch(`Loja ${uf} crítica ${i % 7}`, uf, dias[i % dias.length], fechado ? QUARTA : null),
      CodChamado: `1226-${String(i).padStart(6, "0")}`,
      Assunto: `Câmara fria parada — risco de perda de mercadoria (chamado ${i}) 🚨`,
      HoraCriacao: "08:15:00",
      HoraFinalizacao: fechado ? "17:00:00" : "00:00:00",
      NomeStatus: fechado ? "Resolvido" : "Em Andamento",
      slaNivel: nivel,
      slaNivelLabel: nivel === 1 ? "Muito Alta" : "Alta",
      NomePrioridade: `${nivel} - ${nivel === 1 ? "Muito Alta" : "Alta"}`,
      tipo: i % 2 ? "Corretiva" : "Rotina",
    });
  }
  return lista;
}

for (const tipo of ["abertura", "fechamento"]) {
  test(`gerarPdfDiario (${tipo}): críticos, ranking e painel geram PDF para gerente e supervisor`, async () => {
    const lista = [...chamados(), ...criticos(12), ...criticos(5, { uf: "MG" })];
    for (const destinatario of [{ perfil: "gerente", nome: "Gerente" }, { perfil: "supervisor", uf: "BA" }, { perfil: "supervisor", uf: "MG" }]) {
      ehPdf(await gerarPdfDiario({ tipo, hoje: QUARTA, chamadosSetor: lista, destinatario, geradoEm: GERADO_EM }));
    }
  });
}

test("gerarPdfDiario (fechamento): lista completa de críticos da semana quebra página", async () => {
  const supervisor = { perfil: "supervisor", uf: "BA" };
  const poucos = await gerarPdfDiario({ tipo: "fechamento", hoje: QUARTA, chamadosSetor: [...chamados(), ...criticos(3)], destinatario: supervisor, geradoEm: GERADO_EM });
  const muitos = await gerarPdfDiario({ tipo: "fechamento", hoje: QUARTA, chamadosSetor: [...chamados(), ...criticos(120)], destinatario: supervisor, geradoEm: GERADO_EM });
  ehPdf(muitos);
  // 120 linhas de 18 pt + faixas dos dias: pelo menos 3 páginas a mais.
  assert.ok(paginas(muitos) >= paginas(poucos) + 3, `poucos=${paginas(poucos)} muitos=${paginas(muitos)}`);
});

test("gerarPdfDiario: gerente com dados típicos fica em poucas páginas", async () => {
  const lista = [...chamados({ lojas: 10 }), ...criticos(8), ...criticos(8, { uf: "MG" })];
  const pdf = await gerarPdfDiario({ tipo: "fechamento", hoje: QUARTA, chamadosSetor: lista, destinatario: { perfil: "gerente" }, geradoEm: GERADO_EM });
  assert.ok(paginas(pdf) <= 8, `veio ${paginas(pdf)} páginas`);
});

test("quebrarLinhas: texto longo em até N linhas, com reticências só na última", () => {
  const doc = new PDFDocument({ size: "A4" });
  doc.font("Helvetica").fontSize(7);
  const assunto = "Manutenção - Equipamento - Câmara fria do açougue parada desde ontem, temperatura subindo e risco de perda de mercadoria";
  const duas = quebrarLinhas(doc, assunto, 200, 2);
  assert.equal(duas.length, 2);
  assert.ok(duas.every((l) => doc.widthOfString(l) <= 200));
  assert.ok(assunto.startsWith(duas[0]));
  const todas = quebrarLinhas(doc, assunto, 200, 10);
  assert.equal(todas.join(" "), assunto);
  assert.deepEqual(quebrarLinhas(doc, "curto", 200, 2), ["curto"]);
  doc.end();
});

// Os cinco tipos com movimento (Preventiva, Corretiva, Rotina, Segurança, Outros) e assuntos longos.
function todosOsTipos() {
  const tipos = ["Preventiva", "Corretiva", "Rotina", "Segurança", "Outros/Não classificado"];
  return criticos(30).map((c, i) => ({
    ...c,
    tipo: tipos[i % tipos.length],
    Assunto: `Manutenção - Equipamento - ${tipos[i % tipos.length]} - descrição longa do problema na loja que precisa caber em duas linhas ${i}`,
  }));
}

test("gerarPdfDiario: espelho com os cinco tipos e assuntos longos (gerente, supervisor e zero chamados)", async () => {
  const lista = [...chamados({ lojas: 10 }), ...todosOsTipos(), ...criticos(8, { uf: "MG" })];
  for (const tipo of ["abertura", "fechamento"]) {
    const gerente = await gerarPdfDiario({ tipo, hoje: QUARTA, chamadosSetor: lista, destinatario: { perfil: "gerente" }, geradoEm: GERADO_EM });
    ehPdf(gerente);
    assert.ok(paginas(gerente) <= 9, `${tipo} gerente: ${paginas(gerente)} páginas`);
    ehPdf(await gerarPdfDiario({ tipo, hoje: QUARTA, chamadosSetor: lista, destinatario: { perfil: "supervisor", uf: "BA" }, geradoEm: GERADO_EM }));
    for (const destinatario of [{ perfil: "gerente" }, { perfil: "supervisor", uf: "MG" }]) {
      ehPdf(await gerarPdfDiario({ tipo, hoje: QUARTA, chamadosSetor: [], destinatario, geradoEm: GERADO_EM }));
    }
  }
});
