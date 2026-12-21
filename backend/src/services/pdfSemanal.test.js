import { test } from "node:test";
import assert from "node:assert/strict";
import { gerarPdfSemanal, nomeArquivoPdfSemanal, textoPdf } from "./pdfSemanal.js";

function ch(cliente, uf, criado, finalizado = null) {
  return { cliente, uf, DataCriacao: criado, DataFinalizacao: finalizado ?? "0000-00-00", NomeStatus: finalizado ? "Finalizado" : "Aberto" };
}

const SEXTA = "2026-12-25";
const GERADO_EM = new Date("2026-12-25T17:00:00Z");

function ehPdf(buffer) {
  assert.ok(Buffer.isBuffer(buffer), "deveria devolver um Buffer");
  assert.equal(buffer.subarray(0, 5).toString("latin1"), "%PDF-");
  assert.match(buffer.subarray(-8).toString("latin1"), /%%EOF/);
}

// Número de páginas pelo /Count da árvore de páginas.
function paginas(buffer) {
  const m = /\/Type \/Pages[\s\S]*?\/Count (\d+)/.exec(buffer.toString("latin1"));
  return m ? Number(m[1]) : 0;
}

function semana({ lojasAlerta = 3 } = {}) {
  const lista = [
    ch("Loja MG 1", "MG", "2026-12-10"),
    ch("Loja MG 1", "MG", "2026-12-22", "2026-12-23"),
    ch("Loja MG 2", "MG", "2026-12-01", "2026-12-24"),
    ch("Loja SP", "SP", "2026-12-22"),
    ch("Sem UF", null, "2026-12-22"),
  ];
  for (let i = 0; i < lojasAlerta; i += 1) {
    const loja = `Loja BA com nome comprido número ${String(i).padStart(3, "0")}`;
    lista.push(ch(loja, "BA", "2026-12-22"), ch(loja, "BA", "2026-12-23"), ch(loja, "BA", "2026-12-24", "2026-12-24"));
  }
  return lista;
}

test("textoPdf troca o sinal de menos e remove o que a fonte WinAnsi não desenha", () => {
  assert.equal(textoPdf("saldo −3 → ok 📊 São João — ação…"), "saldo -3 -> ok  São João — ação…");
  assert.equal(textoPdf(null), "");
});

test("nomeArquivoPdfSemanal: UF do supervisor ou MG-BA do gerente", () => {
  assert.equal(nomeArquivoPdfSemanal({ hoje: SEXTA, destinatario: { perfil: "supervisor", uf: "BA" } }), "resumo-semanal-BA-2026-12-21-a-2026-12-25.pdf");
  assert.equal(nomeArquivoPdfSemanal({ hoje: SEXTA, destinatario: { perfil: "gerente" } }), "resumo-semanal-MG-BA-2026-12-21-a-2026-12-25.pdf");
});

test("gerarPdfSemanal (gerente): PDF válido com consolidado e seções MG e BA", async () => {
  const buffer = await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: semana(), destinatario: { perfil: "gerente", nome: "Gerente" }, geradoEm: GERADO_EM });
  ehPdf(buffer);
  assert.ok(paginas(buffer) >= 2, "gerente: consolidado + uma seção por UF");
});

test("gerarPdfSemanal (supervisor): PDF válido de uma UF", async () => {
  const buffer = await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: semana(), destinatario: { perfil: "supervisor", uf: "BA", nome: "Ana" }, geradoEm: GERADO_EM });
  ehPdf(buffer);
  // Cartões + gráfico do dia a dia + evolução das últimas semanas + listas: 2 páginas.
  assert.ok(paginas(buffer) >= 1 && paginas(buffer) <= 3, `veio ${paginas(buffer)}`);
});

test("gerarPdfSemanal: evolução cobre ~7 semanas de dados e aceita número de semanas configurável", async () => {
  const lista = [];
  // 7 semanas de movimento em MG e BA (e SP, que não entra).
  for (let d = 1; d <= 49; d += 1) {
    const dia = new Date(Date.UTC(2026, 10, 6 + d)).toISOString().slice(0, 10);
    for (const uf of ["MG", "BA", "SP"]) {
      lista.push(ch(`Loja ${uf} ${d % 7}`, uf, dia, d % 3 ? dia : null));
    }
  }
  for (const semanas of [6, 8]) {
    for (const destinatario of [{ perfil: "gerente" }, { perfil: "supervisor", uf: "MG" }]) {
      ehPdf(await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: lista, destinatario, geradoEm: GERADO_EM, semanas }));
    }
  }
});

test("gerarPdfSemanal: muitas lojas em alerta quebram página (lista completa)", async () => {
  const poucas = await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: semana({ lojasAlerta: 3 }), destinatario: { perfil: "supervisor", uf: "BA" }, geradoEm: GERADO_EM });
  const muitas = await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: semana({ lojasAlerta: 120 }), destinatario: { perfil: "supervisor", uf: "BA" }, geradoEm: GERADO_EM });
  ehPdf(muitas);
  assert.ok(paginas(muitas) >= 3, `esperava 3+ páginas, veio ${paginas(muitas)}`);
  assert.ok(paginas(muitas) > paginas(poucas));

  const gerente = await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: semana({ lojasAlerta: 120 }), destinatario: { perfil: "gerente" }, geradoEm: GERADO_EM });
  ehPdf(gerente);
  assert.ok(paginas(gerente) >= 4);
});

test("gerarPdfSemanal: zero chamados ainda gera o PDF (gerente e supervisor)", async () => {
  for (const destinatario of [{ perfil: "gerente" }, { perfil: "supervisor", uf: "MG" }]) {
    const buffer = await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: [], destinatario, geradoEm: GERADO_EM });
    ehPdf(buffer);
  }
  // Na segunda a semana tem um dia só.
  ehPdf(await gerarPdfSemanal({ hoje: "2026-12-21", chamadosSetor: [], destinatario: { perfil: "supervisor", uf: "BA" } }));
});

test("gerarPdfSemanal aceita nomes de loja com emoji e sinal de menos", async () => {
  const buffer = await gerarPdfSemanal({
    hoje: SEXTA,
    chamadosSetor: [ch("Loja 🚀 −Centro", "BA", "2026-12-22")],
    destinatario: { perfil: "supervisor", uf: "BA" },
    geradoEm: GERADO_EM,
  });
  ehPdf(buffer);
});

test("gerarPdfSemanal: críticos da semana (lista completa), ranking e painel — gerente, supervisor e zero", async () => {
  const criticos = [];
  for (let i = 0; i < 90; i += 1) {
    const dia = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", SEXTA][i % 5];
    criticos.push({
      ...ch(`Loja ${i % 2 ? "BA" : "MG"} ${i % 9}`, i % 2 ? "BA" : "MG", dia, i % 3 ? null : SEXTA),
      CodChamado: `1226-${String(i).padStart(6, "0")}`,
      Assunto: "Ar-condicionado da sala de vendas não gela — loja muito quente",
      HoraCriacao: "10:00:00",
      HoraFinalizacao: "16:00:00",
      slaNivel: i % 4 ? 1 : 2,
      slaNivelLabel: i % 4 ? "Muito Alta" : "Alta",
      tipo: "Corretiva",
    });
  }
  const poucos = await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: semana(), destinatario: { perfil: "supervisor", uf: "MG" }, geradoEm: GERADO_EM });
  const muitos = await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: [...semana(), ...criticos], destinatario: { perfil: "supervisor", uf: "MG" }, geradoEm: GERADO_EM });
  ehPdf(muitos);
  assert.ok(paginas(muitos) > paginas(poucos), `poucos=${paginas(poucos)} muitos=${paginas(muitos)}`);
  ehPdf(await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: [...semana(), ...criticos], destinatario: { perfil: "gerente", nome: "G" }, geradoEm: GERADO_EM }));
  ehPdf(await gerarPdfSemanal({ hoje: SEXTA, chamadosSetor: [], destinatario: { perfil: "gerente" }, geradoEm: GERADO_EM }));
});

test("gerarPdfSemanal: cinco tipos com movimento (pequenos múltiplos em uma linha) para gerente e supervisor", async () => {
  const tipos = ["Preventiva", "Corretiva", "Rotina", "Segurança", "Outros/Não classificado"];
  const lista = [];
  for (let d = 0; d < 42; d += 1) {
    const dia = new Date(Date.UTC(2026, 10, 9 + d)).toISOString().slice(0, 10);
    for (const [i, uf] of ["MG", "BA"].entries()) {
      lista.push({
        cliente: `Loja ${uf} ${d % 6}`,
        uf,
        DataCriacao: dia,
        HoraCriacao: "09:00:00",
        DataFinalizacao: (d + i) % 3 ? dia : "0000-00-00",
        HoraFinalizacao: (d + i) % 3 ? "15:00:00" : "00:00:00",
        NomeStatus: (d + i) % 3 ? "Resolvido" : "Em Andamento",
        tipo: tipos[(d + i) % tipos.length],
        slaNivel: (d % 5) + 1,
        NomePrioridade: `${(d % 5) + 1} - x`,
        CodChamado: `1226-${String(d * 2 + i).padStart(6, "0")}`,
        Assunto: "Manutenção - Equipamento - assunto bem comprido para testar a quebra em duas linhas na tabela de críticos",
      });
    }
  }
  for (const destinatario of [{ perfil: "gerente" }, { perfil: "supervisor", uf: "BA" }]) {
    const pdf = await gerarPdfSemanal({ hoje: "2026-12-18", chamadosSetor: lista, destinatario, geradoEm: new Date("2026-12-18T17:00:00Z") });
    assert.equal(pdf.subarray(0, 5).toString("latin1"), "%PDF-");
  }
});
