import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LIMITE_ENVIOS,
  RELATORIOS,
  acumularEnvios,
  destinatariosDoRelatorio,
  editarDestinatario,
  gerarCodigoAtivacao,
  montarDestinatario,
  proximoIdDestinatario,
  inserirDestinatario,
  lerDestinatarios,
  recarregarDestinatarios,
  removerDestinatario,
  substituirDestinatario,
  validarDestinatario,
  vincularChat,
} from "./notificacoes.js";

const AGORA = "2026-12-21T11:00:00.000Z";

test("validarDestinatario aceita supervisor com UF e gerente sem UF", () => {
  assert.deepEqual(validarDestinatario({ nome: "Ana", perfil: "supervisor", uf: "BA", relatorios: ["abertura"] }), []);
  assert.deepEqual(validarDestinatario({ nome: "Beto", perfil: "gerente", relatorios: ["abertura", "fechamento"] }), []);
});

test("validarDestinatario aponta nome, perfil, UF e relatórios inválidos", () => {
  assert.deepEqual(validarDestinatario(null), ["Corpo da requisição inválido"]);
  const erros = validarDestinatario({ nome: " ", perfil: "diretor", relatorios: [] });
  assert.equal(erros.length, 3);
  assert.match(erros[0], /Nome/);
  assert.match(erros[1], /Perfil/);
  assert.match(erros[2], /relatório/i);
  assert.match(validarDestinatario({ nome: "Ana", perfil: "supervisor", relatorios: ["abertura"] })[0], /UF/);
  assert.match(validarDestinatario({ nome: "Ana", perfil: "gerente", relatorios: ["almoço"] })[0], /Relatório inválido/);
});

test("montarDestinatario normaliza e zera ativação; gerente fica sem UF", () => {
  const d = montarDestinatario(
    { nome: " Ana ", perfil: "supervisor", uf: " ba ", relatorios: ["fechamento", "abertura", "fechamento"] },
    { id: "d1", codigoAtivacao: "abc12345", agoraIso: AGORA }
  );
  assert.deepEqual(d, {
    id: "d1",
    nome: "Ana",
    perfil: "supervisor",
    uf: "BA",
    relatorios: ["abertura", "fechamento"],
    ativo: true,
    codigoAtivacao: "abc12345",
    chatId: null,
    telegramUsuario: null,
    ativadoEm: null,
    criadoEm: AGORA,
  });
  const g = montarDestinatario({ nome: "Beto", perfil: "gerente", uf: "BA", relatorios: ["abertura"], ativo: false }, { id: "d2", codigoAtivacao: "zzz", agoraIso: AGORA });
  assert.equal(g.uf, null);
  assert.equal(g.ativo, false);
});

test("editarDestinatario preserva id, código, chat e ativação", () => {
  const atual = {
    ...montarDestinatario({ nome: "Ana", perfil: "supervisor", uf: "BA", relatorios: ["abertura"] }, { id: "d1", codigoAtivacao: "abc12345", agoraIso: AGORA }),
    chatId: 999,
    telegramUsuario: "ana",
    ativadoEm: AGORA,
  };
  const e = editarDestinatario(atual, { nome: "Ana Maria", perfil: "gerente", uf: "BA", relatorios: ["fechamento"], ativo: false, chatId: 1, codigoAtivacao: "hack" });
  assert.equal(e.id, "d1");
  assert.equal(e.codigoAtivacao, "abc12345");
  assert.equal(e.chatId, 999);
  assert.equal(e.telegramUsuario, "ana");
  assert.equal(e.ativadoEm, AGORA);
  assert.equal(e.criadoEm, AGORA);
  assert.equal(e.nome, "Ana Maria");
  assert.equal(e.perfil, "gerente");
  assert.equal(e.uf, null);
  assert.deepEqual(e.relatorios, ["fechamento"]);
  assert.equal(e.ativo, false);
});

test("proximoIdDestinatario usa o maior número existente", () => {
  assert.equal(proximoIdDestinatario([]), "d1");
  assert.equal(proximoIdDestinatario([{ id: "d2" }, { id: "d10" }, { id: "x" }]), "d11");
});

test("gerarCodigoAtivacao: 8 caracteres [a-z0-9] e único", () => {
  const codigo = gerarCodigoAtivacao([]);
  assert.match(codigo, /^[a-z0-9]{8}$/);

  // random determinístico: a primeira tentativa colide, a segunda não
  const sequencia = [...Array(8).fill(0), ...Array(8).fill(0.5)];
  let i = 0;
  const random = () => sequencia[i++];
  const existentes = [{ codigoAtivacao: "aaaaaaaa" }];
  const novo = gerarCodigoAtivacao(existentes, random);
  assert.notEqual(novo, "aaaaaaaa");
  assert.match(novo, /^[a-z0-9]{8}$/);
  // também aceita lista de strings
  assert.match(gerarCodigoAtivacao(["aaaaaaaa"]), /^[a-z0-9]{8}$/);
});

test("gerarCodigoAtivacao desiste em vez de entrar em loop infinito", () => {
  assert.throws(() => gerarCodigoAtivacao(["aaaaaaaa"], () => 0), /código/i);
});

test("vincularChat grava chatId e usuário no destinatário do código", () => {
  const lista = [
    { id: "d1", nome: "Ana", codigoAtivacao: "abc12345", chatId: null, telegramUsuario: null, ativadoEm: null },
    { id: "d2", nome: "Beto", codigoAtivacao: "zzz99999", chatId: null, telegramUsuario: null, ativadoEm: null },
  ];
  const { lista: nova, destinatario } = vincularChat(lista, " ABC12345 ", { chatId: 555, usuario: "ana_sup", agoraIso: AGORA });
  assert.equal(destinatario.id, "d1");
  assert.equal(destinatario.chatId, 555);
  assert.equal(destinatario.telegramUsuario, "ana_sup");
  assert.equal(destinatario.ativadoEm, AGORA);
  assert.equal(nova[0], destinatario);
  assert.equal(nova[1], lista[1]);
  assert.equal(lista[0].chatId, null, "não muta a lista original");
});

test("vincularChat com código inexistente devolve a lista intacta e destinatário null", () => {
  const lista = [{ id: "d1", codigoAtivacao: "abc12345", chatId: null }];
  const r = vincularChat(lista, "naoexiste", { chatId: 1, usuario: null, agoraIso: AGORA });
  assert.equal(r.destinatario, null);
  assert.equal(r.lista, lista);
  assert.equal(vincularChat(lista, "", { chatId: 1 }).destinatario, null);
});

test("destinatariosDoRelatorio: só ativos, com chatId e que assinam o tipo", () => {
  const lista = [
    { id: "d1", ativo: true, chatId: 1, relatorios: ["abertura", "fechamento"] },
    { id: "d2", ativo: false, chatId: 2, relatorios: ["abertura"] },
    { id: "d3", ativo: true, chatId: null, relatorios: ["abertura"] },
    { id: "d4", ativo: true, chatId: 4, relatorios: ["fechamento"] },
  ];
  assert.deepEqual(destinatariosDoRelatorio(lista, "abertura").map((d) => d.id), ["d1"]);
  assert.deepEqual(destinatariosDoRelatorio(lista, "fechamento").map((d) => d.id), ["d1", "d4"]);
});

test("acumularEnvios põe os novos primeiro e mantém só os 300 mais recentes", () => {
  assert.equal(LIMITE_ENVIOS, 300);
  const antigos = Array.from({ length: 299 }, (_, i) => ({ em: `antigo-${i}` }));
  const r = acumularEnvios(antigos, [{ em: "novo-1" }, { em: "novo-2" }]);
  assert.equal(r.length, 300);
  assert.equal(r[0].em, "novo-2");
  assert.equal(r[1].em, "novo-1");
  assert.equal(r[299].em, "antigo-297");
});

test("RELATORIOS inclui o semanal e validarDestinatario aceita só o semanal", () => {
  assert.deepEqual(RELATORIOS, ["abertura", "fechamento", "semanal"]);
  assert.deepEqual(validarDestinatario({ nome: "Ana", perfil: "supervisor", uf: "BA", relatorios: ["semanal"] }), []);
  const d = montarDestinatario(
    { nome: "Beto", perfil: "gerente", relatorios: ["semanal", "abertura"] },
    { id: "d1", codigoAtivacao: "abc12345", agoraIso: AGORA }
  );
  assert.deepEqual(d.relatorios, ["abertura", "semanal"]);
});

test("vincularChat: sucesso informa alterado e motivo nulo", () => {
  const lista = [{ id: "d1", nome: "Ana", codigoAtivacao: "abc12345", chatId: null }];
  const r = vincularChat(lista, "abc12345", { chatId: 555, usuario: "ana", agoraIso: AGORA });
  assert.equal(r.motivo, null);
  assert.equal(r.alterado, true);
  assert.equal(r.destinatario.chatId, 555);
});

test("vincularChat: código inexistente informa motivo 'codigo-desconhecido'", () => {
  const lista = [{ id: "d1", codigoAtivacao: "abc12345", chatId: null }];
  const r = vincularChat(lista, "naoexiste", { chatId: 1, agoraIso: AGORA });
  assert.equal(r.motivo, "codigo-desconhecido");
  assert.equal(r.alterado, false);
});

test("vincularChat: link já usado por outro chat não altera nada (motivo 'ja-ativado')", () => {
  const lista = [{ id: "d1", nome: "Ana", codigoAtivacao: "abc12345", chatId: 111, telegramUsuario: "ana", ativadoEm: "2026-12-01T00:00:00.000Z" }];
  const r = vincularChat(lista, "abc12345", { chatId: 222, usuario: "intruso", agoraIso: AGORA });
  assert.equal(r.destinatario, null);
  assert.equal(r.motivo, "ja-ativado");
  assert.equal(r.alterado, false);
  assert.equal(r.lista, lista);
  assert.equal(lista[0].chatId, 111);
  assert.equal(lista[0].telegramUsuario, "ana");
});

test("vincularChat: mesmo chat de novo é sucesso idempotente, sem regravar", () => {
  const atual = { id: "d1", nome: "Ana", codigoAtivacao: "abc12345", chatId: 111, telegramUsuario: "ana", ativadoEm: "2026-12-01T00:00:00.000Z" };
  const lista = [atual];
  const r = vincularChat(lista, "abc12345", { chatId: 111, usuario: "ana", agoraIso: AGORA });
  assert.equal(r.destinatario, atual);
  assert.equal(r.motivo, null);
  assert.equal(r.alterado, false);
  assert.equal(r.lista, lista);
  assert.equal(r.destinatario.ativadoEm, "2026-12-01T00:00:00.000Z", "não troca a data da ativação");
});

// Supabase falso: guarda o payload "remoto" de notificacoes_destinatarios e registra os upserts.
function supabaseFalso(payloadInicial) {
  const estado = { payload: payloadInicial, upserts: [], leituras: 0 };
  estado.cliente = {
    from(tabela) {
      assert.equal(tabela, "app_config");
      return {
        select() {
          return {
            eq(coluna, valor) {
              assert.equal(coluna, "key");
              assert.equal(valor, "notificacoes_destinatarios");
              return {
                maybeSingle: async () => {
                  estado.leituras += 1;
                  return { data: estado.payload === undefined ? null : { payload: estado.payload }, error: null };
                },
              };
            },
          };
        },
        upsert: async (linha) => {
          estado.upserts.push(linha);
          estado.payload = linha.payload;
          return { error: null };
        },
      };
    },
  };
  return estado;
}

test("recarregarDestinatarios relê o app_config e atualiza o cache", async () => {
  const remoto = supabaseFalso({ destinatarios: [{ id: "d7", nome: "Remoto" }] });
  const lista = await recarregarDestinatarios({ supabase: remoto.cliente });
  assert.deepEqual(lista, [{ id: "d7", nome: "Remoto" }]);
  assert.deepEqual(lerDestinatarios(), [{ id: "d7", nome: "Remoto" }]);

  const vazio = supabaseFalso(undefined);
  assert.deepEqual(await recarregarDestinatarios({ supabase: vazio.cliente }), []);
});

test("inserir/substituir/remover releem a lista antes de gravar (não sobrescrevem com cache velho)", async () => {
  // Cache local começa vazio; no banco já existe d1 (gravado por outra instância).
  await recarregarDestinatarios({ supabase: supabaseFalso({ destinatarios: [] }).cliente });
  const remoto = supabaseFalso({ destinatarios: [{ id: "d1", nome: "Ana" }] });

  await inserirDestinatario({ id: "d2", nome: "Beto" }, { supabase: remoto.cliente });
  assert.deepEqual(remoto.upserts.at(-1).payload.destinatarios.map((d) => d.id), ["d1", "d2"]);
  assert.equal(remoto.upserts.at(-1).key, "notificacoes_destinatarios");

  // Outra instância acrescenta d3 por fora.
  remoto.payload = { destinatarios: [...remoto.payload.destinatarios, { id: "d3", nome: "Caio" }] };
  await substituirDestinatario({ id: "d1", nome: "Ana Maria" }, { supabase: remoto.cliente });
  assert.deepEqual(remoto.upserts.at(-1).payload.destinatarios, [
    { id: "d1", nome: "Ana Maria" },
    { id: "d2", nome: "Beto" },
    { id: "d3", nome: "Caio" },
  ]);

  await removerDestinatario("d2", { supabase: remoto.cliente });
  assert.deepEqual(remoto.upserts.at(-1).payload.destinatarios.map((d) => d.id), ["d1", "d3"]);
  assert.deepEqual(lerDestinatarios().map((d) => d.id), ["d1", "d3"]);
  assert.equal(remoto.leituras, 3, "uma releitura por escrita");
});
