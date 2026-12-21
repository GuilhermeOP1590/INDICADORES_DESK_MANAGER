# Notificações diárias por Telegram — Implementation Plan

> **For agentic workers:** execute task a task (um subagente por task). Steps usam checkbox (`- [ ]`).

**Goal:** Enviar automaticamente pelo Telegram (bot `@EcoManutbot`) relatórios diários de chamados do setor (Manutenção + Engenharia): às 08h a "abertura" (pendências) e às 18h o "fechamento" (abertos × fechados loja a loja, com alerta das lojas que **fecharam menos do que abriram** no dia). Supervisores recebem só a UF deles; gerentes recebem o consolidado de todas as UFs. Os destinatários são configurados numa aba nova **Configurações → Notificações**.

**Architecture:**
- Tudo roda no backend Node que já está no Render (sem Edge Functions).
- Destinatários e log de envios ficam em `app_config` (chaves `notificacoes_destinatarios` e `notificacoes_envios`), mesmo padrão de `services/frota.js` — **sem migração nova**.
- Agendamento: `pg_cron` + `pg_net` no Supabase fazem `POST {APP_URL}/api/notificacoes/disparar?tipo=abertura|fechamento` com header `x-notificacoes-segredo`. Essa rota é registrada **antes** do `basicAuth` e valida o segredo (`NOTIFICACOES_SEGREDO`). Responde `202` na hora e processa em segundo plano (o `pg_net` tem timeout curto e o Render pode estar acordando).
- Ativação no Telegram por **polling** (`getUpdates`), sem webhook: cada destinatário tem um `codigoAtivacao`; o link `https://t.me/EcoManutbot?start=<codigo>` faz o Telegram mandar `/start <codigo>`; o backend lê as atualizações a cada 60 s (e sob demanda pela tela), grava o `chatId` e responde "Ativado".
- Mensagens em `parse_mode: "HTML"` (escapar `& < >`), limite de 4096 caracteres por mensagem.

**Tech Stack:** Node 20 + Express (ESM, `node --test`), React 18 + Vite, Supabase (`app_config`, `pg_cron`, `pg_net`), Telegram Bot API via `fetch`.

## Global Constraints

- Backend ESM puro (`import`). Testes: `cd backend && npm test`. Frontend: `cd frontend && npm run build` (sem testes de UI).
- Comentários e textos de UI em português brasileiro, com acentuação correta.
- Não quebrar contratos de API existentes.
- Env vars novas: `TELEGRAM_BOT_TOKEN` (já no `backend/.env` local, gitignored — **nunca** commitar o token), `NOTIFICACOES_SEGREDO`, `APP_URL` (opcional, só para o link "abrir painel" nas mensagens). Sem `TELEGRAM_BOT_TOKEN`, tudo que é Telegram vira no-op com `console.warn`, sem derrubar o processo.
- Em dev local, chamadas HTTPS saem pela rede corporativa: rodar o backend com `NODE_OPTIONS=--use-system-ca`.
- "Setor" = Manutenção + Engenharia → reutilizar `filtrarPorEspecialidadeSetor(chamados, "todas")` de `services/fechamentoSemanal.js`; sempre `excluirCancelados` antes. Loja = `chamado.cliente`; UF = `chamado.uf`; pendente = `!isFinalizado(chamado)` (`services/indicadores.js`); dia de criação = `DataCriacao`; dia de fechamento = `DataFinalizacao` de chamado finalizado. Datas como string `AAAA-MM-DD`; usar `dataLocalHoje`/`somarDias` de `fechamentoSemanal.js`.

---

### Task 1: Serviços puros + persistência (backend)

**Files:**
- Create: `backend/src/services/notificacoes.js` + `notificacoes.test.js`
- Create: `backend/src/services/relatoriosDiarios.js` + `relatoriosDiarios.test.js`
- Create: `backend/src/services/telegram.js` + `telegram.test.js`

**`notificacoes.js`** (padrão de `frota.js`: cache em memória, `inicializar()`, fila `comTravaNotificacoes`, upsert em `app_config`):
- Destinatário: `{ id: "d1", nome, perfil: "supervisor"|"gerente", uf: "BA"|null, relatorios: ["abertura","fechamento"], ativo: boolean, codigoAtivacao: string (8 chars [a-z0-9], único), chatId: number|null, telegramUsuario: string|null, ativadoEm: iso|null, criadoEm: iso }`. Supervisor exige `uf`; gerente tem `uf: null` (recebe consolidado).
- Exporta: `inicializar`, `lerDestinatarios`, `destinatarioPorId`, `inserirDestinatario`, `substituirDestinatario`, `removerDestinatario`, `comTravaNotificacoes`, e puras: `validarDestinatario(dados)` → array de erros, `montarDestinatario(dados, { id, codigoAtivacao, agoraIso })`, `editarDestinatario(atual, dados)` (preserva chatId/código/ativação), `proximoIdDestinatario(lista)`, `gerarCodigoAtivacao(existentes, random = Math.random)`, `vincularChat(lista, codigo, { chatId, usuario, agoraIso })` → `{ lista, destinatario|null }`, `destinatariosDoRelatorio(lista, tipo)` (ativos, com chatId, que assinam o tipo).
- Log: `registrarEnvios(entradas)` grava em `app_config` key `notificacoes_envios`, mantendo as **300 mais recentes**; `lerEnvios(limite=100)`. Entrada: `{ em, tipo, destinatarioId, nome, ok, erro|null, teste: boolean }`.

**`relatoriosDiarios.js`** (só funções puras sobre chamados já enriquecidos):
- `buildAbertura(chamados, { hoje, uf|null })` → `{ data: hoje, uf, pendentes, abertosOntem, fechadosOntem, evolucao: [{ data, pendentes }] (7 dias até ontem, pendentes no fim do dia: criado ≤ d e (não finalizado ou finalizado > d)), topLojas: [{ loja, pendentes }] (5 maiores) }`. `uf=null` = todas.
- `buildFechamento(chamados, { hoje, uf|null })` → `{ data, uf, abertos, fechados, saldo: fechados - abertos, pendentes, lojas: [{ loja, abertos, fechados, saldo }] (só lojas com movimento no dia, ordenadas por saldo crescente e depois nome), lojasAlerta: lojas com fechados < abertos }`.
- `buildConsolidado(chamados, { hoje, tipo })` → `{ data, tipo, porUf: [{ uf, abertos, fechados, saldo, pendentes, lojasAlerta: number }], total: {...} }` ("Sem UF" para uf vazia; ordenado por pendentes desc).
- Formatação HTML (escapar via `escaparHtml`): `formatarAbertura(r, { nome, appUrl })`, `formatarFechamento(r, { nome, appUrl })`, `formatarConsolidado(r, { nome, appUrl })` → string ≤ 4096 chars (se a lista de lojas estourar, cortar e acrescentar "… e mais N lojas"). Estilo dos exemplos: título em `<b>`, emojis ✅ 🆕 📋 ⚠️ 📈, alerta em lista `• Loja X — abriu 3, fechou 1`. Data exibida `dd/mm`. Se não houver alerta: "✅ Nenhuma loja fechou menos do que abriu hoje.".

**`telegram.js`**:
- `enviarMensagem(chatId, texto, { token = process.env.TELEGRAM_BOT_TOKEN, fetchFn = fetch })` → `POST /sendMessage` `{ chat_id, text, parse_mode: "HTML", disable_web_page_preview: true }`; lança erro com `description` do Telegram se `ok:false`.
- `buscarAtualizacoes(offset, { token, fetchFn })` → `getUpdates?offset=&timeout=0`.
- Pura: `extrairAtivacoes(updates)` → `[{ updateId, chatId, usuario, codigo }]` para mensagens `/start <codigo>` (ignora o resto); `proximoOffset(updates, atual)`.
- `sincronizarAtivacoes()` (orquestra: getUpdates → `vincularChat` dentro de `comTravaNotificacoes` → salva → responde ao usuário "✅ Pronto, <nome>! Você vai receber os relatórios por aqui." ou "Código não reconhecido…"); guarda offset em memória. `iniciarPollingTelegram(intervaloMs = 60000)` com `setInterval` (`unref()`), no-op sem token.

- [ ] Escrever testes que falham para todas as funções puras (incluindo: evolução de pendentes com chamado finalizado depois do dia; loja no alerta só quando fechados < abertos; escape de HTML; corte de 4096; `extrairAtivacoes` ignora texto sem código; `vincularChat` com código inexistente).
- [ ] Implementar até `npm test` passar.
- [ ] Commit: `feat: serviços de notificações (destinatários, relatórios diários e Telegram)`.

---

### Task 2: Rotas + integração no `index.js` (backend)

**Files:**
- Create: `backend/src/routes/notificacoes.js`
- Create: `backend/src/services/disparoNotificacoes.js` (+ teste da parte pura)
- Modify: `backend/src/index.js`

**`disparoNotificacoes.js`**: `montarMensagens(chamados, destinatarios, { tipo, hoje, appUrl })` (pura) → `[{ destinatario, texto }]` (supervisor → abertura/fechamento da UF dele; gerente → consolidado). `dispararRelatorio(tipo, { somenteId = null, teste = false })`: carrega `carregarChamadosEnriquecidos()`, aplica `excluirCancelados` + setor, chama `sincronizarAtivacoes()` antes, monta, envia um a um (erro de um não para os outros), `registrarEnvios`. Retorna resumo `{ enviados, falhas }`.

**Rotas** (`notificacoesRouter`, montado em `/api`, atrás do basicAuth):
- `GET /notificacoes/destinatarios` → `{ destinatarios (com linkAtivacao = https://t.me/EcoManutbot?start=<codigo>), botUsuario: "EcoManutbot", telegramConfigurado: boolean, perfis, relatorios }`.
- `POST /notificacoes/destinatarios`, `PUT /notificacoes/destinatarios/:id`, `DELETE /notificacoes/destinatarios/:id` (padrão de `routes/frota.js`).
- `POST /notificacoes/destinatarios/:id/novo-codigo` (gera novo código e zera chatId — "desvincular").
- `POST /notificacoes/sincronizar` → roda `sincronizarAtivacoes()` e devolve a lista atualizada.
- `GET /notificacoes/previa?tipo=&id=` → `{ texto }` (mensagem que aquele destinatário receberia agora).
- `POST /notificacoes/testar` body `{ id, tipo }` → envia na hora para um destinatário (`teste: true`).
- `GET /notificacoes/envios` → últimos 100.

**Rota pública** (registrar em `index.js` ANTES do `app.use(basicAuth)`): `POST /api/notificacoes/disparar?tipo=abertura|fechamento` — 401 se header `x-notificacoes-segredo` ≠ `NOTIFICACOES_SEGREDO` (comparação timing-safe; 503 se a env não estiver definida); 400 se tipo inválido; senão `202 { aceito: true }` e dispara em background com `.catch(console.error)`.

**`index.js`**: incluir `inicializar` de notificacoes no `Promise.all`; montar router; após `listen`, `iniciarPollingTelegram()`.

- [ ] Testes da parte pura (`montarMensagens`).
- [ ] Implementar; `npm test` verde; subir local (`NODE_OPTIONS=--use-system-ca npm run dev`) e conferir com `curl` `GET /api/notificacoes/destinatarios` e `GET /api/notificacoes/previa`.
- [ ] Commit: `feat: rotas de notificações e disparo agendado protegido por segredo`.

---

### Task 3: Aba Configurações → Notificações (frontend)

**Files:**
- Create: `frontend/src/pages/ConfiguracaoNotificacoes.jsx`
- Modify: `frontend/src/pages/Configuracoes.jsx` (aba `{ value: "notificacoes", label: "Notificações" }`), `frontend/src/api.js` (funções novas, chamando `invalidarCache()` após escrita, padrão das funções de frota).

Tela (seguir visual de `ConfiguracaoFrota.jsx`):
- Aviso no topo se `telegramConfigurado` for falso.
- Formulário: Nome, Perfil (Supervisor/Gerente), UF (select com `fetchUfsDisponiveis`, só para supervisor), checkboxes Abertura 08h / Fechamento 18h, Ativo.
- Tabela: Nome · Perfil · UF · Relatórios · Telegram (✅ "Ativado (@usuario)" ou ⏳ "Aguardando ativação" + botão **Copiar link**) · Ativo · ações (Editar, Excluir, Pré-visualizar, Enviar teste, Gerar novo link).
- Botão **Verificar ativações** (chama `/notificacoes/sincronizar`).
- Pré-visualização em `Modal` existente, mostrando o texto (HTML do Telegram renderizado de forma simples: `<b>` → negrito; pode usar `dangerouslySetInnerHTML` porque o backend escapa o conteúdo).
- Seção **Histórico de envios** (data/hora, tipo, destinatário, ✅/❌ + erro, marcação "teste").
- Bloco explicativo curto: "Como ativar: copie o link e envie para a pessoa; ela abre no celular e toca em Iniciar."

- [ ] Implementar; `npm run build` sem erros.
- [ ] Commit: `feat: aba Notificações em Configurações para gerenciar destinatários do Telegram`.

---

### Task 4: Agendamento no Supabase + documentação

**Files:**
- Create: `supabase/agendamento-notificacoes.sql` (não é migração numerada: depende da URL e do segredo; placeholders `<APP_URL>` e `<SEGREDO>`).
- Create: `docs/notificacoes-telegram.md`.

SQL: `create extension if not exists pg_cron; create extension if not exists pg_net;` + `cron.unschedule` idempotente + dois `cron.schedule`:
- `notificacoes-abertura` `0 11 * * 1-6` (08h Brasília) e `notificacoes-fechamento` `0 21 * * 1-6` (18h), cada um `select net.http_post(url := '<APP_URL>/api/notificacoes/disparar?tipo=…', headers := jsonb_build_object('Content-Type','application/json','x-notificacoes-segredo','<SEGREDO>'), body := '{}'::jsonb, timeout_milliseconds := 60000);`
- Consultas úteis comentadas: `select * from cron.job;`, `select * from cron.job_run_details order by start_time desc limit 20;`, `select * from net._http_response order by created desc limit 20;`.

Doc: o que é, como ativar alguém, variáveis no Render (`TELEGRAM_BOT_TOKEN`, `NOTIFICACOES_SEGREDO`, `APP_URL`), como rodar o SQL, como testar manualmente com `curl`, troubleshooting (Render dormindo, pessoa não ativou, token revogado).

- [ ] Escrever arquivos; commit `docs: agendamento pg_cron e guia das notificações por Telegram`.

---

## Adendo 1 (2026-12-21): decisões do usuário + correções de risco validadas

### Agenda (substitui a da Task 4)
- Lojas abrem chamados **todos os dias**, mas os relatórios saem **só de segunda a sexta**:
  - **08h** abertura (seg–sex) — `0 11 * * 1-5`
  - **18h** fechamento (seg–sex) — `0 21 * * 1-5`
  - **Sexta 14h** novo relatório **semanal** — `0 17 * * 5`
- **Abertura de segunda** cobre o fim de semana: o movimento "desde o último relatório" = sábado + domingo (rótulo "fim de semana (sáb–dom)"), em vez de só "ontem". Nos outros dias continua "ontem".

### Novo tipo de relatório `semanal`
- `RELATORIOS = ["abertura", "fechamento", "semanal"]`; cada destinatário escolhe quais recebe (checkbox na tela). Supervisor recebe da UF dele; gerente recebe consolidado.
- `buildSemanal(chamados, { hoje, uf|null })` → semana = segunda da semana de `hoje` até `hoje` (inclusive): `{ inicio, fim, abertos, fechados, saldo, pendentesInicio (fim do domingo anterior), pendentesAgora, dias: [{ data, abertos, fechados }], lojasAlerta: lojas com fechados < abertos no acumulado da semana (ordenadas por saldo), melhoresLojas: top 3 por fechados }`.
- `buildConsolidadoSemanal(chamados, { hoje })` → por UF `{ uf, abertos, fechados, saldo, pendentesAgora, variacaoPendentes, lojasAlerta: number }` + total.
- `formatarSemanal` / `formatarConsolidadoSemanal`, mesmas regras de HTML/4096.

### Correções de risco aprovadas pelo validador (aplicar agora)
1. Disparo agendado usa `carregarChamadosEnriquecidos({ forceRefresh: true })`; se falhar, registra falha global e não envia. Prévia/teste usam cache normal.
2. `dataHojeBrasilia(agora)` via `Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" })` em todo o fluxo de notificações (testes: `2026-12-22T01:30Z`→`2026-12-21`; `2026-12-21T11:00Z`→`2026-12-21`). Também dia da semana em Brasília para a regra da segunda.
3. Trava em memória por tipo no disparo (`{ aceito: true, jaEmAndamento: true }`); `sincronizarAtivacoes()` não fatal (try/catch).
4. Falha global grava UMA entrada em `notificacoes_envios` com `destinatarioId: null`, `ok: false`, erro.
5. `recarregarDestinatarios()` (reler `app_config`) no início de inserir/substituir/remover (dentro da trava), antes de listar na rota e antes de disparar.
6. Polling/sincronização do Telegram só se `process.env.RENDER === "true"` ou `TELEGRAM_POLLING_ATIVO === "true"`; senão `sincronizarAtivacoes` devolve `{ ativados: [], naoReconhecidos: 0, desativado: true }`.
7. `vincularChat`: se já há `chatId` diferente → não altera, `motivo: "ja-ativado"` (bot responde "Este link já foi usado. Peça um novo link a quem cadastrou você."); mesmo `chatId` = sucesso idempotente.
8. `extrairAtivacoes` ignora `chat.type !== "private"`.
9. `chamarApi`: `signal: AbortSignal.timeout(15000)` e `.json().catch(() => null)` → erro `Telegram <método>: HTTP <status>`.
10. `processarAtualizacoes`: try/catch por ativação, resposta "Não consegui concluir agora; peça um novo link a quem cadastrou você."
11. Docs: corrigir "inofensivo" (a lista pode ser sobrescrita; polling local fica desligado), parágrafo do fim de semana (ativação pode demorar até o Render acordar; usar "Verificar ativações"), aviso de pausa do Supabase após 7 dias sem uso, nova agenda seg–sex + sexta 14h.

Rejeitados/adiados: ver relatório do validador (lock otimista, idempotência por log, Vault, retry 429, bloqueadoEm, validação de UF, corte HTML).

## Adendo 2 (2026-12-21): semanal em PDF e só MG + BA

Pedido do usuário: "mandar em PDF, a ideia é mandar da semana, somente MG e BA. SP não tem filial, pode desconsiderar."

- **Só MG e BA:** `UFS_RELATORIO = ["MG", "BA"]` (relatoriosDiarios.js). `buildConsolidado` e `buildConsolidadoSemanal` consideram só chamados dessas UFs (SP e "Sem UF" saem das linhas e do total) e sempre listam as duas, mesmo sem movimento; ordem por pendentes mantida. Tela: select de UF do supervisor só com MG e BA (mantém a UF antiga de quem já estava cadastrado); textos "MG + BA (consolidado)". Sem validação de UF no backend.
- **Semanal em PDF:** novo `services/pdfSemanal.js` (pdfkit, Helvetica/WinAnsi — `textoPdf` troca "−" por "-" e remove emoji). `gerarPdfSemanal({ hoje, chamadosSetor, destinatario, geradoEm })` → `Promise<Buffer>`, A4, cabeçalho + rodapé "Página X de Y" (bufferPages). Gerente: tabela consolidada MG + BA + seção completa por UF; supervisor: seção da UF. Seção: cartões de KPI, gráfico de barras dia a dia, top 10 "Lojas que mais fecharam" (`buildSemanal(..., { limiteMelhores })`, padrão 3 para o texto) e lista completa "Lojas que fecharam menos do que abriram" com cabeçalho repetido na quebra de página. Nome: `resumo-semanal-<UF|MG-BA>-<inicio>-a-<fim>.pdf`.
- **Envio:** `telegram.enviarDocumento(chatId, buffer, nomeArquivo, legenda)` via `sendDocument` multipart (FormData + Blob; `chamarApi` aceita `formulario` e timeout de 30 s no upload). `dispararRelatorio("semanal")` gera um PDF por chave (gerente / UF) e envia com `formatarLegendaSemanal` (≤ 1024). Se o PDF falhar → `enviarMensagem` com o texto atual e o log grava `ok: true` com a observação em `erro` (a tela passa a mostrar `erro` também quando `ok`). Abertura/fechamento seguem em texto. `DEPS_PADRAO` ganhou `enviarDocumento` e `gerarPdf`.
- **Prévia:** `GET /api/notificacoes/previa-pdf?id=` (`criarHandlerPreviaPdf`) devolve `application/pdf` inline; na tela, botão **Abrir PDF** na pré-visualização do semanal. "Enviar teste" do semanal já manda o PDF.


## Adendo 3 (2026-12-21): diários em PDF com evolução dia a dia; semanal com as últimas semanas

Pedido do usuário: "coloca nesse pdf diario, uma evolução de indicadores diarios dia a dia para ver a evolução de fechamento em comparação com a semana atual, e no fechamento semanal manda a comparação com todas as semanas anteriores, pelo ao menos 5 semanas."

- **Desenho comum:** `services/pdfComum.js` concentra o que era de `pdfSemanal.js` (textoPdf, cores, cabeçalho, cartões, tabela com quebra de página e `fundo` por linha, caixa de aviso, rodapé "Página X de Y") e ganhou `graficoBarras` genérico (N séries por grupo) e `gerarDocumento({ titulo, textoCorrido, geradoEm, desenhar })`. `pdfSemanal.js` reexporta `textoPdf`.
- **Builds puros (relatoriosDiarios.js):**
  - `buildEvolucaoDiaria(chamados, { hoje, tipo, uf })` — fechamento: segunda da semana de `hoje` até hoje; abertura: até o fim do `periodoAbertura` (ontem; na segunda, domingo → semana anterior inteira). Por dia: abertos, fechados, saldo, pendentes no fim do dia (hoje = pendentes agora), `taxa` (fechados/abertos em %, inteira, `null` sem abertura) e `anterior` (mesmo dia −7) + `diferencaFechados`; `total` × `totalAnterior` (acumulado da semana × mesmo trecho da anterior).
  - `buildEvolucaoSemanas(chamados, { hoje, uf, semanas = SEMANAS_EVOLUCAO })` — `SEMANAS_EVOLUCAO = 6` (atual + 5). Por semana (seg–dom; a atual até hoje): abertos, fechados, saldo, taxa, `pendentesFim` (fim do domingo; na atual, pendentes agora), `lojasAlerta`.
  - `chamadosDasUfsRelatorio` (só MG + BA para as evoluções consolidadas do gerente), `taxaFechamento`, `buildAbertura(..., { limiteLojas })` (5 no texto, 10 no PDF) e `formatarLegendaDiaria` (≤ 1024; a semanal ganhou a linha da evolução).
- **PDF diário:** `services/pdfDiario.js` → `gerarPdfDiario({ tipo, hoje, chamadosSetor, destinatario, geradoEm })` e `nomeArquivoPdfDiario` (`relatorio-<abertura|fechamento>-<UF|MG-BA>-<hoje>.pdf`). Gerente: consolidado MG + BA (`buildConsolidado`) + evolução consolidada, depois MG e BA em páginas novas; supervisor: a UF dele. Seção: cartões do dia, tabela da evolução com linha "Acumulado", caixa-resumo (verde se fechou ≥ semana anterior), gráfico abertos/fechados/fechados da semana anterior; fechamento: lista completa loja a loja (alerta em vermelho, primeiro); abertura: top 10 lojas com mais pendências.
- **PDF semanal:** seção "Evolução das últimas semanas" (tabela + gráfico) — no gerente, uma consolidada MG + BA na primeira página e uma por UF dentro de cada seção; no supervisor, da UF dele. `gerarPdfSemanal` aceita `semanas`.
- **Disparo:** os três tipos vão em PDF. `pdfDoDestinatario(chamadosSetor, destinatario, { tipo, hoje, geradoEm, gerarPdf })` (cache por `tipo:gerente` / `tipo:uf:X`; `pdfSemanalDoDestinatario` mantido como atalho), `gerarPdfRelatorio` escolhe o gerador por tipo, `legendaDoDestinatario` monta a legenda. Falha no PDF/legenda → texto de sempre e log `ok: true` com "PDF indisponível (…); enviado em texto".
- **Prévia:** `GET /api/notificacoes/previa-pdf?id=&tipo=` (padrão `semanal`; tipo inválido → 400). Tela: botão **Abrir PDF** em qualquer tipo; `urlPreviaPdfNotificacao(id, tipo)`.
- **Testes:** builds (semana anterior, segunda, domingo, 6 semanas com pendentes por semana, só MG/BA, legenda), PDFs diários (gerente/supervisor, zero chamados, segunda, domingo, 150 lojas quebrando página, emoji), semanal com ~7 semanas e `semanas` 6/8, disparo de abertura/fechamento com `enviarDocumento` e fallback, rota com `tipo`.

## Adendo 4 (2026-12-21): controle gerencial nos PDFs (loja líder, painel do Dashboard, críticos dia a dia)

Pedido do usuário: "no chamado que manda a abertura o PDF tem que ter a loja que domina o ranking de abertura do dia; [...] melhorar o relatório diário e também o semanal, para colocar informações importantes para o controle. Os chamados que foram abertos que possuem um nível de SLA mais baixo, e uma tabela com esses assuntos, dia a dia" — com print do Dashboard (cartões, abas por tipo, cartões por nível de SLA).

Decisão: "nível de SLA mais baixo" = níveis 1 e 2 (os mais críticos) — `NIVEIS_CRITICOS = [1, 2]`.

- **Builds puros (`services/controleRelatorios.js`, novo):** `periodoDoRelatorio(tipo, hoje)` (abertura = `periodoAbertura`; fechamento = hoje; semanal = seg–hoje), `janelaCriticos` (abertura = período; fechamento/semanal = semana até hoje), `buildPainel` (total/em aberto/finalizados por data de criação, `buildSla` → tempo médio, `buildBacklog`, contagem por `TIPOS_MANUTENCAO`, `buildPorNivel` → em aberto por nível; críticos e comparação com o mesmo período −7 dias), `buildRankingAbertura` (lojas que mais abriram: líder, empate, %, críticos e em aberto por loja), `buildCriticosDiaADia` (críticos abertos na janela, todos os dias, ordem nível → hora; idade até agora ou tempo até fechar, com `agoraComoDesk` para o relógio de Brasília), `buildCriticosEmAberto` (de qualquer data, mais antigos primeiro), `buildControle`, `resumoControle` (legenda), `contarCriticos`, `formatarHoras`/`formatarDuracao`. Nível vem de `slaNivel` (enriquecimento) ou, na falta, de `parseSlaNivel(NomePrioridade)`.
- **Mesma lógica do Dashboard:** `indicadores.js` passou a exportar `buildSla` e `TIPOS_MANUTENCAO`; nada duplicado do frontend (tipo vem de `taxonomia.js#classificarChamado`, nível de `slaNivel.js#parseSlaNivel`, os dois já anexados por `enriquecerChamados`). Teste compara `buildPainel` com `buildIndicadores(filtrarPorData(...))` + `buildBacklog`.
- **Desenho:** `pdfComum.js` ganhou `COR_NIVEL` (cores do Dashboard), `tabela` com `faixa` (linha de grupo de largura total, repetida com "(continuação)" na quebra) e coluna `barra`, `cartoesKpi` com N cartões e modo `compacto`, `pilulas`, `caixaDestaque`. Novo `pdfControle.js`: `blocoLider`, `blocoPainel`, `tabelaCriticos`, `tabelaCriticosEmAberto`, `tabelaRanking`.
- **PDF diário:** ordem resumo → críticos → rankings → evolução → detalhes. Seção da UF: loja líder, painel, cartões de movimento, críticos dia a dia (lista completa), críticos em aberto há mais tempo, ranking, evolução dia a dia, lojas do dia/pendências. Gerente: consolidado (líder, painel, movimento por UF, ranking com UF, evolução) + MG e BA "enxutas" (top 5 no ranking e nos críticos em aberto, sem o gráfico da evolução).
- **PDF semanal:** mesma estrutura com a semana; "Evolução das últimas semanas" ganhou a coluna **Críticos** por semana.
- **Legendas:** `formatarLegendaDiaria`/`formatarLegendaSemanal` aceitam `controle` (de `resumoControle`) e acrescentam "🏪 Loja que mais abriu …" e "🚨 Críticos (SLA 1 e 2) abertos …: N (M em aberto)"; `legendaDoDestinatario` calcula (gerente: só MG + BA).
- **Testes:** `controleRelatorios.test.js` (painel × Dashboard, ranking/empate, críticos dia a dia, idade, em aberto, períodos, legendas), PDFs diário/semanal com críticos (gerente/supervisor/zero, 120 críticos quebrando página), legenda do gerente só MG + BA.

## Adendo 5 (2026-12-21): espelho por tipo, assunto completo e resumo breve

Pedido do usuário: "ta focando na corretiva? é importante ter espelho de preventiva corretiva, e rotinas tudo separado. ficou tudo em um so grafico, reduza o tamanho da letra para caber o assunto do chamado, é importante ter uma atualização breve objetiva".

- **Espelho por tipo** (`controleRelatorios.js#buildEspelhoTipos` + `pdfControle.js#tabelaEspelho`): uma linha por tipo (Preventiva, Corretiva, Rotina sempre; Segurança/Outros com movimento) + total, com abertos, fechados, os do mesmo período −7 dias, saldo, em aberto agora, críticos novos/pendentes e tempo médio (`buildSla` dos fechados no período). No consolidado e em cada UF, nos três PDFs. `chamadosDoTipo` põe chamados sem tipo em Outros.
- **Pequenos múltiplos** (`pdfComum.js#pequenosMultiplos`, `pdfControle.js#multiplosPorTipo`): o gráfico único virou um mini gráfico por tipo, todos numa linha (até 5). Diários: dia a dia da semana × fechados da semana anterior; semanal: dia a dia (só no PDF do supervisor) e as 6 semanas. Com a semana cheia (barras estreitas) só os fechados levam número.
- **Críticos por tipo:** `buildCriticosDiaADia` ordena por tipo dentro do dia e traz `porTipo`; a faixa do dia mostra "Corretiva 9 · Rotina 2". O ranking de abertura traz Prev./Corr./Rot. por loja (`porTipo`).
- **Assunto completo:** `tabela` aceita colunas com `quebra` (até 2 linhas, altura da linha variável, faixas repetidas com "(continuação)" na quebra de página); tabelas de chamados em 7 pt; `caixaAviso` quebra linha em vez de cortar.
- **Resumo breve** (`controleRelatorios.js#buildResumo`): bullets movimento, pendentes, tipo principal, tipos, loja, críticos. No PDF o quadro mostra os 4 primeiros (loja e críticos já têm bloco próprio logo abaixo); a legenda do Telegram usa todos, com emoji, e corta linhas do fim para caber em 1024 caracteres.
- **Enxugar:** saíram os cartões de "Movimento" (repetiam o espelho) e o gráfico único; nas UFs do gerente, fechamento lista só as lojas em alerta, abertura não repete "Lojas com mais pendências", semanal mostra top 5 das que mais fecharam e as 10 piores em alerta.
- **Resultado com dados reais (gerente, 21/12):** abertura 6 páginas, fechamento 8, semanal 8.
- **Testes:** `buildEspelhoTipos`, `buildResumo`, `chamadosDoTipo`, `porTipo` do ranking e dos críticos, `quebrarLinhas`, PDFs com os 5 tipos e assuntos longos (gerente/supervisor/zero), legendas em bullets.
