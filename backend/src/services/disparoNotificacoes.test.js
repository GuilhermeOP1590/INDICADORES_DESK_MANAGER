import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dispararRelatorio,
  iniciarDisparo,
  legendaDoDestinatario,
  montarMensagens,
  pdfDoDestinatario,
  pdfSemanalDoDestinatario,
  prepararChamados,
  textoDoDestinatario,
} from "./disparoNotificacoes.js";

// Chamado mínimo no formato enriquecido.
function ch(cliente, uf, criado, finalizado = null, { especialidade = "Manutenção", status = null } = {}) {
  return {
    cliente,
    uf,
    especialidade,
    DataCriacao: criado,
    DataFinalizacao: finalizado ?? "0000-00-00",
    NomeStatus: status ?? (finalizado ? "Finalizado" : "Aberto"),
  };
}

const HOJE = "2026-12-22"; // terça-feira

function dest(id, perfil, uf, extra = {}) {
  return {
    id,
    nome: `Pessoa ${id}`,
    perfil,
    uf,
    relatorios: ["abertura", "fechamento", "semanal"],
    ativo: true,
    codigoAtivacao: `cod${id}`,
    chatId: 100 + Number(id.slice(1)),
    telegramUsuario: null,
    ativadoEm: null,
    criadoEm: "2026-12-01T00:00:00.000Z",
    ...extra,
  };
}

const CHAMADOS = [
  ch("Loja BA 1", "BA", HOJE),
  ch("Loja BA 1", "BA", HOJE),
  ch("Loja BA 2", "BA", "2026-12-10", HOJE),
  ch("Loja MG 1", "MG", HOJE),
  ch("Loja MG 1", "MG", "2026-12-21"),
  // Fora do setor e cancelado: não podem aparecer em nenhuma mensagem.
  ch("Loja TI", "BA", HOJE, null, { especialidade: "TI" }),
  ch("Loja Cancelada", "BA", HOJE, null, { status: "Cancelado" }),
];

test("prepararChamados exclui cancelados e o que não é Manutenção/Engenharia", () => {
  const lista = prepararChamados([
    ...CHAMADOS,
    ch("Loja Eng", "BA", HOJE, null, { especialidade: "Engenharia" }),
  ]);
  const lojas = lista.map((c) => c.cliente);
  assert.ok(!lojas.includes("Loja TI"));
  assert.ok(!lojas.includes("Loja Cancelada"));
  assert.ok(lojas.includes("Loja Eng"));
  assert.equal(lista.length, 6);
});

test("montarMensagens: supervisor recebe só a UF dele; gerente recebe o consolidado", () => {
  const sup = dest("d1", "supervisor", "BA");
  const ger = dest("d2", "gerente", null);
  const mensagens = montarMensagens(CHAMADOS, [sup, ger], { tipo: "fechamento", hoje: HOJE });

  assert.equal(mensagens.length, 2);
  assert.equal(mensagens[0].destinatario, sup);
  assert.equal(mensagens[1].destinatario, ger);

  const textoSup = mensagens[0].texto;
  assert.match(textoSup, /Fechamento do dia — 22\/12 · BA/);
  assert.match(textoSup, /Olá, Pessoa d1!/);
  assert.match(textoSup, /Abertos hoje: <b>2<\/b>/);
  assert.match(textoSup, /Fechados hoje: <b>1<\/b>/);
  assert.match(textoSup, /Loja BA 1 — abriu 2, fechou 0/);
  assert.doesNotMatch(textoSup, /Loja MG 1/);
  assert.doesNotMatch(textoSup, /Loja TI|Loja Cancelada/);

  const textoGer = mensagens[1].texto;
  assert.match(textoGer, /Fechamento — consolidado por UF — 22\/12/);
  assert.match(textoGer, /<b>BA<\/b>/);
  assert.match(textoGer, /<b>MG<\/b>/);
  // Total do setor: 3 abertos hoje (2 BA + 1 SE), sem o de TI nem o cancelado.
  assert.match(textoGer, /🆕 3 abertos hoje/);
});

test("montarMensagens: abertura e semanal usam os builders certos", () => {
  const sup = dest("d1", "supervisor", "MG");
  const ger = dest("d2", "gerente", null);

  const abertura = montarMensagens(CHAMADOS, [sup, ger], { tipo: "abertura", hoje: HOJE });
  assert.match(abertura[0].texto, /Abertura do dia — 22\/12 · MG/);
  assert.match(abertura[0].texto, /Pendentes agora: <b>2<\/b>/);
  assert.match(abertura[1].texto, /Abertura — consolidado por UF — 22\/12/);

  const semanal = montarMensagens(CHAMADOS, [sup, ger], { tipo: "semanal", hoje: HOJE });
  assert.match(semanal[0].texto, /Resumo da semana — 21\/12 a 22\/12 · MG/);
  assert.match(semanal[1].texto, /Resumo da semana — consolidado por UF — 21\/12 a 22\/12/);
});

test("montarMensagens inclui o link do painel quando há appUrl", () => {
  const [m] = montarMensagens(CHAMADOS, [dest("d1", "supervisor", "BA")], {
    tipo: "fechamento",
    hoje: HOJE,
    appUrl: "https://exemplo.com",
  });
  assert.match(m.texto, /<a href="https:\/\/exemplo.com">Abrir painel<\/a>/);
});

test("textoDoDestinatario rejeita tipo inválido", () => {
  assert.throws(() => textoDoDestinatario([], dest("d1", "gerente", null), { tipo: "mensal", hoje: HOJE }), /inválido/);
});

// ---------------------------------------------------------------------------------------------
// dispararRelatorio / iniciarDisparo com dependências injetadas
// ---------------------------------------------------------------------------------------------

function depsFalsas({ destinatarios, chamados = CHAMADOS, falharCarga = false, falharEnvioPara = [], falharPdf = false } = {}) {
  const chamadas = { sincronizar: 0, carregar: [], enviados: [], documentos: [], pdfsGerados: [], registrados: [] };
  const deps = {
    sincronizar: async () => {
      chamadas.sincronizar += 1;
      throw new Error("Telegram fora"); // não fatal
    },
    recarregar: async () => destinatarios,
    carregarChamados: async (opcoes) => {
      chamadas.carregar.push(opcoes);
      if (falharCarga) throw new Error("Desk indisponível");
      return { chamados };
    },
    enviar: async (chatId, texto) => {
      if (falharEnvioPara.includes(chatId)) throw new Error("Telegram sendMessage: Forbidden: bot was blocked by the user");
      chamadas.enviados.push({ chatId, texto });
    },
    enviarDocumento: async (chatId, buffer, nomeArquivo, legenda) => {
      if (falharEnvioPara.includes(chatId)) throw new Error("Telegram sendDocument: Forbidden: bot was blocked by the user");
      chamadas.documentos.push({ chatId, buffer, nomeArquivo, legenda });
    },
    gerarPdf: async (opcoes) => {
      chamadas.pdfsGerados.push(opcoes);
      if (falharPdf) throw new Error("pdfkit explodiu");
      return Buffer.from(`%PDF-falso ${opcoes.destinatario.perfil} ${opcoes.destinatario.uf ?? ""}`);
    },
    registrar: async (entradas) => {
      chamadas.registrados.push(...entradas);
    },
    agora: () => new Date("2026-12-22T21:00:00Z"), // 18h de Brasília, terça
  };
  return { deps, chamadas };
}

test("dispararRelatorio: envia aos inscritos com chat, segue após erro e registra cada envio", async () => {
  const destinatarios = [
    dest("d1", "supervisor", "BA"),
    dest("d2", "gerente", null),
    dest("d3", "supervisor", "MG", { chatId: null }), // não ativado
    dest("d4", "supervisor", "MG", { relatorios: ["abertura"] }), // não assina fechamento
    dest("d5", "supervisor", "MG", { ativo: false }),
  ];
  const { deps, chamadas } = depsFalsas({ destinatarios, falharEnvioPara: [101] });

  const resumo = await dispararRelatorio("fechamento", { forceRefresh: true, deps });

  assert.deepEqual(resumo, { tipo: "fechamento", data: "2026-12-22", enviados: 1, falhas: 1 });
  assert.equal(chamadas.sincronizar, 1);
  assert.deepEqual(chamadas.carregar, [{ forceRefresh: true }]);
  // Fechamento agora vai como PDF (documento), não como texto.
  assert.deepEqual(chamadas.documentos.map((e) => e.chatId), [102]);
  assert.equal(chamadas.enviados.length, 0);
  assert.equal(chamadas.registrados.length, 2);
  const [falha, sucesso] = chamadas.registrados;
  assert.equal(falha.destinatarioId, "d1");
  assert.equal(falha.ok, false);
  assert.match(falha.erro, /blocked/);
  assert.equal(falha.teste, false);
  assert.equal(falha.tipo, "fechamento");
  assert.equal(sucesso.destinatarioId, "d2");
  assert.equal(sucesso.nome, "Pessoa d2");
  assert.equal(sucesso.ok, true);
  assert.equal(sucesso.erro, null);
  assert.equal(sucesso.em, "2026-12-22T21:00:00.000Z");
});

test("dispararRelatorio: falha ao carregar chamados registra UMA falha global e não envia", async () => {
  const { deps, chamadas } = depsFalsas({ destinatarios: [dest("d1", "supervisor", "BA")], falharCarga: true });

  const resumo = await dispararRelatorio("abertura", { forceRefresh: true, deps });

  assert.equal(resumo.enviados, 0);
  assert.equal(resumo.falhas, 1);
  assert.match(resumo.erro, /Desk indisponível/);
  assert.equal(chamadas.enviados.length, 0);
  assert.deepEqual(chamadas.registrados, [
    {
      em: "2026-12-22T21:00:00.000Z",
      tipo: "abertura",
      destinatarioId: null,
      nome: null,
      ok: false,
      erro: "Falha ao carregar chamados: Desk indisponível",
      teste: false,
    },
  ]);
});

test("dispararRelatorio: sem destinatários não carrega chamados nem registra nada", async () => {
  const { deps, chamadas } = depsFalsas({ destinatarios: [dest("d1", "supervisor", "BA", { chatId: null })] });
  const resumo = await dispararRelatorio("fechamento", { deps });
  assert.deepEqual(resumo, { tipo: "fechamento", data: "2026-12-22", enviados: 0, falhas: 0 });
  assert.equal(chamadas.carregar.length, 0);
  assert.equal(chamadas.registrados.length, 0);
});

test("dispararRelatorio: teste envia a um destinatário só (mesmo sem assinar o tipo) e marca teste", async () => {
  const destinatarios = [dest("d1", "supervisor", "BA", { relatorios: ["abertura"] }), dest("d2", "gerente", null)];
  const { deps, chamadas } = depsFalsas({ destinatarios });

  const resumo = await dispararRelatorio("semanal", { somenteId: "d1", teste: true, deps });

  assert.equal(resumo.enviados, 1);
  assert.deepEqual(chamadas.carregar, [{ forceRefresh: false }]);
  assert.deepEqual(chamadas.documentos.map((e) => e.chatId), [101]);
  assert.equal(chamadas.enviados.length, 0);
  assert.equal(chamadas.registrados[0].teste, true);
  assert.equal(chamadas.registrados[0].tipo, "semanal");
});

test("dispararRelatorio: falha ao gravar o log não derruba o disparo", async () => {
  const { deps } = depsFalsas({ destinatarios: [dest("d2", "gerente", null)] });
  deps.registrar = async () => {
    throw new Error("Supabase fora");
  };
  const resumo = await dispararRelatorio("fechamento", { deps });
  assert.equal(resumo.enviados, 1);
});

test("iniciarDisparo: segundo disparo do mesmo tipo em andamento não envia de novo", async () => {
  let liberar;
  const bloqueio = new Promise((r) => {
    liberar = r;
  });
  const { deps, chamadas } = depsFalsas({ destinatarios: [dest("d2", "gerente", null)] });
  const carregarOriginal = deps.carregarChamados;
  deps.carregarChamados = async (opcoes) => {
    await bloqueio;
    return carregarOriginal(opcoes);
  };

  const primeiro = iniciarDisparo("fechamento", { deps });
  const segundo = iniciarDisparo("fechamento", { deps });
  const outroTipo = iniciarDisparo("abertura", { deps });

  assert.equal(primeiro.jaEmAndamento, false);
  assert.equal(segundo.jaEmAndamento, true);
  assert.equal(outroTipo.jaEmAndamento, false);

  liberar();
  await Promise.all([primeiro.execucao, outroTipo.execucao]);
  // Um envio (PDF) por tipo (fechamento e abertura), nenhum duplicado.
  assert.equal(chamadas.documentos.length, 2);
  assert.deepEqual(chamadas.carregar, [{ forceRefresh: true }, { forceRefresh: true }]);

  // Terminado, o tipo fica livre de novo.
  const depois = iniciarDisparo("fechamento", { deps });
  assert.equal(depois.jaEmAndamento, false);
  await depois.execucao;
});

test("iniciarDisparo: erro inesperado libera a trava", async () => {
  const { deps } = depsFalsas({ destinatarios: [] });
  deps.recarregar = async () => {
    throw new Error("Supabase fora");
  };
  const primeiro = iniciarDisparo("semanal", { deps });
  const resumo = await primeiro.execucao;
  assert.equal(resumo.falhas, 1);
  const segundo = iniciarDisparo("semanal", { deps });
  assert.equal(segundo.jaEmAndamento, false);
  await segundo.execucao;
});

// ---------------------------------------------------------------------------------------------
// Semanal em PDF
// ---------------------------------------------------------------------------------------------

test("dispararRelatorio semanal: envia PDF com legenda curta, um PDF por UF / gerente", async () => {
  const destinatarios = [
    dest("d1", "supervisor", "BA"),
    dest("d2", "gerente", null),
    dest("d3", "supervisor", "BA"),
    dest("d4", "gerente", null),
  ];
  const { deps, chamadas } = depsFalsas({ destinatarios });
  deps.appUrl = () => "https://painel.exemplo.com";

  const resumo = await dispararRelatorio("semanal", { deps });

  assert.deepEqual(resumo, { tipo: "semanal", data: HOJE, enviados: 4, falhas: 0 });
  assert.equal(chamadas.enviados.length, 0, "semanal não manda texto quando o PDF sai");
  assert.deepEqual(chamadas.documentos.map((d) => d.chatId), [101, 102, 103, 104]);
  // Cache: um PDF para BA e um para os gerentes.
  assert.equal(chamadas.pdfsGerados.length, 2);
  const [ba, ger] = chamadas.documentos;
  assert.equal(ba.nomeArquivo, "resumo-semanal-BA-2026-12-21-a-2026-12-22.pdf");
  assert.equal(ger.nomeArquivo, "resumo-semanal-MG-BA-2026-12-21-a-2026-12-22.pdf");
  assert.match(ba.buffer.toString(), /^%PDF/);
  assert.match(ba.legenda, /Resumo da semana — 21\/12 a 22\/12 · BA/);
  assert.match(ba.legenda, /Olá, Pessoa d1!/);
  assert.match(ba.legenda, /Abrir painel/);
  assert.match(ger.legenda, /MG \+ BA/);
  assert.ok(chamadas.registrados.every((e) => e.ok && e.erro === null));
  assert.ok(chamadas.pdfsGerados.every((o) => o.tipo === "semanal"));
});

// ---------------------------------------------------------------------------------------------
// Abertura e fechamento em PDF
// ---------------------------------------------------------------------------------------------

for (const tipo of ["abertura", "fechamento"]) {
  test(`dispararRelatorio ${tipo}: envia PDF com legenda curta, um PDF por UF / gerente`, async () => {
    const destinatarios = [dest("d1", "supervisor", "BA"), dest("d2", "gerente", null), dest("d3", "supervisor", "BA")];
    const { deps, chamadas } = depsFalsas({ destinatarios });
    deps.appUrl = () => "https://painel.exemplo.com";

    const resumo = await dispararRelatorio(tipo, { deps });

    assert.deepEqual(resumo, { tipo, data: HOJE, enviados: 3, falhas: 0 });
    assert.equal(chamadas.enviados.length, 0, `${tipo} não manda texto quando o PDF sai`);
    assert.deepEqual(chamadas.documentos.map((d) => d.chatId), [101, 102, 103]);
    assert.equal(chamadas.pdfsGerados.length, 2, "um PDF para BA e um para o gerente");
    assert.ok(chamadas.pdfsGerados.every((o) => o.tipo === tipo && o.hoje === HOJE));
    const [ba, ger] = chamadas.documentos;
    assert.equal(ba.nomeArquivo, `relatorio-${tipo}-BA-${HOJE}.pdf`);
    assert.equal(ger.nomeArquivo, `relatorio-${tipo}-MG-BA-${HOJE}.pdf`);
    const titulo = tipo === "abertura" ? "Abertura do dia" : "Fechamento do dia";
    assert.match(ba.legenda, new RegExp(`${titulo} — 22/12 · BA`));
    assert.match(ba.legenda, /Olá, Pessoa d1!/);
    assert.match(ba.legenda, /PDF anexo/);
    assert.match(ba.legenda, /Abrir painel/);
    assert.match(ger.legenda, new RegExp(`${titulo} — 22/12 · MG \\+ BA`));
    assert.ok(ba.legenda.length <= 1024 && ger.legenda.length <= 1024);
    assert.ok(chamadas.registrados.every((e) => e.ok && e.erro === null));
  });

  test(`dispararRelatorio ${tipo}: se o PDF falhar, envia o texto e anota no log`, async () => {
    const { deps, chamadas } = depsFalsas({ destinatarios: [dest("d1", "supervisor", "BA"), dest("d2", "gerente", null)], falharPdf: true });

    const resumo = await dispararRelatorio(tipo, { deps });

    assert.equal(resumo.enviados, 2);
    assert.equal(resumo.falhas, 0);
    assert.equal(chamadas.documentos.length, 0);
    assert.deepEqual(chamadas.enviados.map((e) => e.chatId), [101, 102]);
    const titulo = tipo === "abertura" ? "Abertura do dia" : "Fechamento do dia";
    assert.match(chamadas.enviados[0].texto, new RegExp(`${titulo} — 22/12 · BA`));
    for (const e of chamadas.registrados) {
      assert.equal(e.ok, true);
      assert.match(e.erro, /PDF indisponível \(pdfkit explodiu\); enviado em texto/);
    }
  });
}

test("legendaDoDestinatario: fechamento do supervisor traz números do dia e alerta", () => {
  const legenda = legendaDoDestinatario(prepararChamados(CHAMADOS), dest("d1", "supervisor", "BA"), { tipo: "fechamento", hoje: HOJE });
  // Atualização breve: bullets do resumo (controleRelatorios.js#buildResumo).
  assert.match(legenda, /📊 Hoje: 1 fechados x 2 abertos \(50%\)/);
  assert.match(legenda, /📋 Pendentes agora: 2 \(\+1 vs fim de ontem\)/);
  assert.match(legenda, /1 loja fechou menos do que abriu/);
  assert.match(legenda, /No PDF: espelho por tipo, críticos dia a dia e evolução da semana/);
  // Loja que domina a abertura do dia e críticos (nenhum: os chamados de teste não têm nível).
  assert.match(legenda, /🏪 Loja que mais abriu: Loja BA 1, 2 chamados \(100%\)/);
  assert.match(legenda, /🚨 Nenhum crítico \(N1\/N2\) aberto/);
});

test("legendaDoDestinatario: gerente usa só MG + BA na loja líder (abertura e semanal)", () => {
  const lista = prepararChamados([...CHAMADOS, ch("Loja SP", "SP", "2026-12-21"), ch("Loja SP", "SP", "2026-12-21"), ch("Loja SP", "SP", "2026-12-21")]);
  const abertura = legendaDoDestinatario(lista, dest("d2", "gerente", null), { tipo: "abertura", hoje: HOJE });
  assert.match(abertura, /🏪 Loja que mais abriu: Loja MG 1 \(MG\), 1 chamado \(100%\)/);
  assert.doesNotMatch(abertura, /Loja SP/);
  const semanal = legendaDoDestinatario(lista, dest("d2", "gerente", null), { tipo: "semanal", hoje: HOJE });
  assert.match(semanal, /🏪 Loja que mais abriu: Loja BA 1 \(BA\), 2 chamados \(50%, empatada com mais 1\)/);
  assert.doesNotMatch(semanal, /Loja SP/);
});

test("pdfDoDestinatario gera PDFs diários de verdade (sem gerarPdf injetado)", async () => {
  for (const tipo of ["abertura", "fechamento"]) {
    for (const d of [dest("d1", "supervisor", "BA"), dest("d2", "gerente", null)]) {
      const { buffer, nomeArquivo } = await pdfDoDestinatario(prepararChamados(CHAMADOS), d, {
        tipo,
        hoje: HOJE,
        geradoEm: new Date("2026-12-22T21:00:00Z"),
      });
      assert.equal(buffer.subarray(0, 4).toString(), "%PDF");
      assert.match(nomeArquivo, new RegExp(`^relatorio-${tipo}-(BA|MG-BA)-2026-12-22\\.pdf$`));
    }
  }
});

test("dispararRelatorio semanal: se o PDF falhar, envia o texto e anota no log", async () => {
  const { deps, chamadas } = depsFalsas({ destinatarios: [dest("d1", "supervisor", "BA"), dest("d2", "gerente", null)], falharPdf: true });

  const resumo = await dispararRelatorio("semanal", { deps });

  assert.equal(resumo.enviados, 2);
  assert.equal(resumo.falhas, 0);
  assert.equal(chamadas.documentos.length, 0);
  assert.deepEqual(chamadas.enviados.map((e) => e.chatId), [101, 102]);
  assert.match(chamadas.enviados[0].texto, /Resumo da semana — 21\/12 a 22\/12 · BA/);
  for (const e of chamadas.registrados) {
    assert.equal(e.ok, true);
    assert.match(e.erro, /PDF indisponível \(pdfkit explodiu\); enviado em texto/);
  }
});

test("dispararRelatorio semanal: erro no envio do documento conta como falha", async () => {
  const { deps, chamadas } = depsFalsas({ destinatarios: [dest("d1", "supervisor", "BA"), dest("d2", "gerente", null)], falharEnvioPara: [101] });
  const resumo = await dispararRelatorio("semanal", { deps });
  assert.equal(resumo.enviados, 1);
  assert.equal(resumo.falhas, 1);
  assert.match(chamadas.registrados[0].erro, /sendDocument/);
});

test("pdfSemanalDoDestinatario gera PDF de verdade (sem gerarPdf injetado)", async () => {
  const { buffer, nomeArquivo } = await pdfSemanalDoDestinatario(prepararChamados(CHAMADOS), dest("d1", "supervisor", "BA"), {
    hoje: HOJE,
    geradoEm: new Date("2026-12-22T21:00:00Z"),
  });
  assert.ok(Buffer.isBuffer(buffer));
  assert.equal(buffer.subarray(0, 4).toString(), "%PDF");
  assert.equal(nomeArquivo, "resumo-semanal-BA-2026-12-21-a-2026-12-22.pdf");
});
