# Notificações por Telegram

Guia para configurar e acompanhar os relatórios automáticos de chamados que o painel envia pelo Telegram.

## O que o recurso faz

As lojas abrem chamados todos os dias, mas os relatórios saem só em **dias úteis (segunda a sexta)**. O bot **@EcoManutbot** manda as mensagens com os chamados do setor (Manutenção + Engenharia):

| Quando (Brasília) | Relatório | Conteúdo |
|---|---|---|
| **08h**, segunda a sexta | Abertura (**PDF**) | Quantos chamados estão pendentes, quantos foram abertos e fechados desde o último relatório, a **evolução dia a dia da semana** (até ontem) comparada com os mesmos dias da semana anterior e as 10 lojas com mais pendências. |
| **18h**, segunda a sexta | Fechamento (**PDF**) | Quantos chamados foram abertos e fechados hoje, a **evolução dia a dia da semana** (de segunda até hoje) comparada com os mesmos dias da semana anterior e o movimento **loja a loja** do dia, com destaque das lojas que **fecharam menos do que abriram**. |
| **Sexta, 14h** | Semanal (**PDF**) | Resumo da semana (de segunda até a hora do envio): cartões com abertos, fechados, saldo e pendentes (início × agora), gráfico dia a dia (abertos × fechados), a **evolução das últimas 6 semanas** (a atual + 5 anteriores), as 10 lojas que mais fecharam e a lista **completa** das lojas que **fecharam menos do que abriram** no acumulado da semana (da pior para a melhor). |

Os três relatórios chegam como **PDF anexo**, com uma legenda curta na mensagem (números principais, **a loja que mais abriu chamados** no período, **quantos chamados críticos** — SLA nível 1 e 2 — foram abertos e quantos seguem em aberto, saudação e o link do painel). Se o PDF não puder ser gerado, a pessoa recebe a mensagem em texto, como antes.

Além do que está na tabela acima, os três PDFs trazem, em cada seção (consolidado e por UF), na ordem **resumo → críticos → rankings → evolução → detalhes**:

- **Loja que mais abriu chamados** no período (a "loja que domina a abertura"): nome, quantidade e % do total.
- **Indicadores do período no formato do Dashboard**: Total no período, Em aberto, Finalizados, Tempo médio de resolução e Backlog; contagem por tipo (Preventiva, Corretiva, Rotina, Segurança, Outros); e um cartão por **nível de SLA** (1 Muito Alta a 5 Planejada, com as mesmas cores do painel) mostrando quantos estão em aberto e quantos foram abertos no período. Os números seguem os mesmos critérios do Dashboard do sistema para o mesmo período.
- **Chamados críticos (SLA nível 1 e 2) abertos, dia a dia**: código, loja, assunto, tipo, nível, status (finalizado/em aberto) e idade (ou quanto levou para fechar). Na abertura, o período da abertura; no fechamento e no semanal, a semana atual até hoje. A lista é completa e continua nas páginas seguintes se precisar.
- **Críticos ainda em aberto há mais tempo** (de qualquer data) e o **ranking das lojas que mais abriram chamados** (com críticos e em aberto de cada uma).

O período de cada relatório é: abertura = ontem (ou sábado + domingo na segunda); fechamento = hoje; semanal = de segunda até a hora do envio.

**Abertura de segunda-feira:** como não há relatório no fim de semana, a abertura de segunda mostra o movimento de **sábado + domingo** (aparece como "no fim de semana (sáb–dom)"). Nos outros dias, mostra o movimento de ontem.

Quem recebe o quê:

- **Supervisor** — recebe os relatórios só da UF dele (**MG** ou **BA**).
- **Gerente** — recebe um **consolidado MG + BA** (as duas UFs lado a lado e o total). Nos PDFs, o gerente recebe primeiro o consolidado (loja líder, indicadores do período, tabela por UF, ranking de lojas com a UF e a evolução consolidada MG + BA) e, depois, uma seção de MG e outra de BA, cada uma em página nova. Para o PDF não ficar longo demais, nas seções por UF do gerente o ranking e a lista de críticos em aberto há mais tempo mostram os 5 primeiros e o gráfico da evolução diária fica só no consolidado; a lista de **críticos dia a dia é sempre completa**.

Os relatórios consideram só **MG e BA**, as UFs com filial: chamados de SP (sem filial) e chamados sem UF ficam de fora do consolidado do gerente.

Cada pessoa escolhe (na tela de configuração) quais relatórios recebe: abertura, fechamento e/ou semanal. As mensagens chegam no chat individual de cada pessoa com o bot — não há grupos.

## Como funciona por trás

Você não precisa deixar nenhum computador ligado:

1. O **Supabase** tem um "despertador" (`pg_cron`) que, às 08h e às 18h (segunda a sexta) e às 14h de sexta, chama o endereço do painel no **Render**.
2. O painel no Render busca os chamados, monta a mensagem de cada pessoa e manda pelo Telegram.
3. Cada envio (com sucesso ou erro) fica registrado no **Histórico de envios**, na própria tela de configuração.

## Configuração única (fazer uma vez só)

### Passo 1 — Variáveis de ambiente no Render

No painel do Render, abra o serviço do backend → **Environment** → **Add Environment Variable** e cadastre:

| Variável | Obrigatória? | O que colocar |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Sim | O token do bot **@EcoManutbot**. Para consultar ou gerar um novo, abra o **@BotFather** no Telegram → `/mybots` → EcoManutbot → **API Token**. |
| `NOTIFICACOES_SEGREDO` | Sim | Uma senha longa e aleatória que só o Supabase e o Render conhecem (veja abaixo como gerar). |
| `APP_URL` | Não | O endereço público do painel (ex.: `https://indicadores-desk.onrender.com`, sem barra no final). Se preenchido, as mensagens trazem um link "abrir painel". |

> ⚠️ **O token do bot é uma senha.** Quem tiver o token controla o bot. Nunca coloque o token em arquivos do repositório, prints ou mensagens. Ele fica apenas no Render e no `backend/.env` local (que não vai para o Git).

**Como gerar o `NOTIFICACOES_SEGREDO`** (escolha um):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

```powershell
[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
```

Guarde o valor gerado: ele será usado de novo no passo 2. Depois de salvar as variáveis, o Render reinicia o serviço sozinho.

### Passo 2 — Agendamento no Supabase

1. Abra o arquivo [`supabase/agendamento-notificacoes.sql`](../supabase/agendamento-notificacoes.sql) e copie todo o conteúdo.
2. No Supabase, vá em **SQL Editor** → **New query** e cole.
3. Troque os dois marcadores (use Ctrl+H, "localizar e substituir"):
   - `<APP_URL>` → o endereço do painel no Render, **sem barra no final**.
   - `<SEGREDO>` → o **mesmo** valor de `NOTIFICACOES_SEGREDO` cadastrado no Render.
4. Clique em **Run**.

Pronto: os três agendamentos (`notificacoes-abertura`, `notificacoes-fechamento` e `notificacoes-semanal`) estão criados. O script pode ser rodado de novo quando quiser trocar a URL ou o segredo — ele substitui os agendamentos antigos em vez de duplicar.

> Se você trocar o `NOTIFICACOES_SEGREDO` no Render, rode o SQL de novo com o valor novo. Se os dois forem diferentes, o painel recusa o disparo (erro 401).

> ⚠️ **Projeto gratuito do Supabase pausa após 7 dias sem uso.** Se o projeto for pausado, o agendador para junto e nenhum relatório sai. O próprio painel mantém o banco em uso no dia a dia, mas, se ele ficar uma semana sem acesso (férias, recesso), confira no Supabase se o projeto está ativo e, se estiver pausado, clique em **Restore**. Depois disso os agendamentos voltam a funcionar sozinhos.

### Passo 3 — Cadastrar quem recebe

1. No painel, abra **Configurações → Notificações**.
2. Preencha **Nome**, **Perfil** (Supervisor ou Gerente), a **UF** (só para supervisor) e marque os relatórios: **Abertura 08h**, **Fechamento 18h** e/ou **Semanal (sexta 14h)**. Deixe **Ativo** marcado.
3. Salve. A pessoa aparece na tabela como ⏳ **Aguardando ativação**.
4. Clique em **Copiar link** e envie o link para a pessoa (WhatsApp, e-mail etc.).
5. A pessoa abre o link no celular — o Telegram abre a conversa com o @EcoManutbot — e toca em **Iniciar**.
6. O bot responde "✅ Pronto, <nome>! Você vai receber os relatórios por aqui.". Em até 1 minuto a tela mostra ✅ **Ativado (@usuario)**. Para conferir na hora, clique em **Verificar ativações**.

> **Ativação fora do horário de uso (fim de semana, à noite):** quem lê o "Iniciar" é o painel no Render. Se ele estiver "dormindo" (plano gratuito), a confirmação do bot só chega quando o painel acordar — no próximo acesso à tela ou no próximo relatório agendado. Não é preciso tocar em **Iniciar** de novo: abra o painel e clique em **Verificar ativações**.

Cada link vale para **uma pessoa só**: depois de ativado, se outra pessoa abrir o mesmo link, o bot responde "Este link já foi usado. Peça um novo link a quem cadastrou você." e nada muda. Para trocar o celular/conta de alguém, use **Gerar novo link**.

Na mesma tabela você pode:

- **Pré-visualizar** — ver exatamente a mensagem (texto) que a pessoa receberia agora. A janela tem o botão **Abrir PDF**, que abre em outra aba o PDF daquele relatório (abertura, fechamento ou semanal) que a pessoa receberia (com os dados atuais).
- **Enviar teste** — mandar o relatório na hora para aquela pessoa (fica marcado como "teste" no histórico). O teste já manda o PDF.
- **Gerar novo link** — desvincula o Telegram atual e cria um link novo (útil se a pessoa trocou de celular/conta ou se o link foi parar com outra pessoa).
- **Editar** / **Excluir** — mudar UF, relatórios, pausar (desmarcando **Ativo**) ou remover.

## Teste manual do disparo

Para simular o que o Supabase faz às 08h/18h, rode no terminal (trocando os marcadores):

```bash
curl -X POST "<APP_URL>/api/notificacoes/disparar?tipo=fechamento" -H "x-notificacoes-segredo: <SEGREDO>"
```

Use `tipo=abertura` para testar o relatório da manhã e `tipo=semanal` para o resumo de sexta. A resposta esperada é `{"aceito":true}` (código **202**): o painel aceita o pedido na hora e envia as mensagens em segundo plano. Confira o resultado no **Histórico de envios** da tela, alguns segundos depois.

> Atenção: esse comando envia o relatório de verdade para **todos** os destinatários ativos. Para testar com uma pessoa só, prefira o botão **Enviar teste** na tela.

## Horários: UTC × Brasília

O agendador do Supabase usa o horário **UTC**. Brasília está 3 horas atrás (UTC-3, sem horário de verão). Por isso, no SQL:

| Agendamento | No SQL (UTC) | Em Brasília |
|---|---|---|
| `notificacoes-abertura` | `0 11 * * 1-5` | 08h, segunda a sexta |
| `notificacoes-fechamento` | `0 21 * * 1-5` | 18h, segunda a sexta |
| `notificacoes-semanal` | `0 17 * * 5` | 14h, só na sexta |

Para mudar o horário, edite a expressão no SQL (formato `minuto hora dia mês dia-da-semana`, sempre em UTC; `1-5` = segunda a sexta, `5` = sexta) e rode o script de novo. Ex.: 07h30 em Brasília = `30 10 * * 1-5`.

## Problemas comuns

### A mensagem chegou atrasada ou não chegou no horário

O Render (plano gratuito) **"dorme"** quando fica um tempo sem acesso e leva de 30 s a 1 min para acordar. Por isso:

- o Supabase espera até **60 segundos** pela resposta;
- o painel responde **202** imediatamente e só depois processa e envia — assim o Supabase não desiste no meio.

Atrasos de 1–2 minutos são normais. Se não chegou nada, veja o **Histórico de envios** e as consultas de diagnóstico abaixo.

### A pessoa não aparece como "Ativado"

- Ela precisa **abrir o link** enviado e tocar em **Iniciar**. Só abrir a conversa com o bot ou mandar "oi" não ativa.
- Clique em **Verificar ativações** para forçar a leitura.
- Se o bot respondeu "Código não reconhecido", o link é antigo (alguém clicou em **Gerar novo link** depois). Copie o link atual e envie de novo.
- Se o bot respondeu "Este link já foi usado", o link já ativou outra conta do Telegram. Clique em **Gerar novo link** e envie o link novo.
- Se o bot respondeu "Não consegui concluir agora", houve uma falha passageira ao gravar a ativação. Clique em **Gerar novo link** e envie de novo.
- Se foi fim de semana ou à noite, o painel pode estar dormindo: abra a tela e clique em **Verificar ativações**.
- Destinatário com ⏳ **Aguardando ativação** não recebe nada — a mensagem não tem para onde ir.

### Todos os envios falham com erro de autorização ("Unauthorized")

O token do bot foi revogado ou trocado no @BotFather. Pegue o token atual no @BotFather (`/mybots` → EcoManutbot → **API Token**) e atualize a variável `TELEGRAM_BOT_TOKEN` no Render. As ativações já feitas continuam valendo — não é preciso reenviar os links.

### Erro "bot was blocked by the user" no histórico

A pessoa bloqueou ou apagou a conversa com o bot. Peça para ela desbloquear o @EcoManutbot, ou clique em **Gerar novo link** e envie o link novo.

### A tela mostra aviso de "Telegram não configurado"

A variável `TELEGRAM_BOT_TOKEN` não está definida no Render (ou o serviço ainda não reiniciou depois de cadastrar). Sem ela, o painel funciona normalmente, mas não envia nada.

### Ver o histórico de envios

Em **Configurações → Notificações → Histórico de envios** aparecem os últimos envios com data/hora, tipo, destinatário, ✅ ou ❌ com a mensagem de erro, e a marcação "teste" para os envios manuais.

### Diagnóstico pelo Supabase

Se o histórico estiver vazio no horário em que deveria haver envio, o problema está antes do painel. No **SQL Editor** do Supabase, rode (as mesmas consultas estão comentadas no final do arquivo SQL):

```sql
-- Os agendamentos existem? (confira URL e horário)
select jobid, jobname, schedule, active, command from cron.job;

-- O agendador rodou?
select j.jobname, d.status, d.return_message, d.start_time
from cron.job_run_details d join cron.job j using (jobid)
order by d.start_time desc limit 20;

-- O que o painel respondeu?
select id, status_code, timed_out, error_msg, content, created
from net._http_response order by created desc limit 20;
```

Como ler o `status_code` da última consulta:

| Código | Significado | O que fazer |
|---|---|---|
| `202` | Painel aceitou o disparo | Tudo certo do lado do Supabase; veja o histórico na tela. |
| `401` | Segredo diferente | O `<SEGREDO>` do SQL não bate com `NOTIFICACOES_SEGREDO` do Render. Rode o SQL de novo com o valor certo. |
| `503` | Segredo não configurado | Cadastre `NOTIFICACOES_SEGREDO` no Render. |
| `404` | Endereço errado | Confira o `<APP_URL>` (sem barra no final). |
| `timed_out = true` | Render demorou mais de 60 s | Normalmente é o Render acordando; se repetir todo dia, verifique se o serviço está no ar. |

### Desativar as notificações automáticas

No SQL Editor do Supabase:

```sql
select cron.unschedule(jobid)
from cron.job
where jobname in ('notificacoes-abertura', 'notificacoes-fechamento', 'notificacoes-semanal');
```

Para voltar a ativar, basta rodar o `agendamento-notificacoes.sql` de novo. Para parar só uma pessoa, desmarque **Ativo** no cadastro dela.

## Observação para quem desenvolve

O bot descobre as ativações perguntando ao Telegram de tempos em tempos (`getUpdates`), e cada "Iniciar" é entregue **uma vez só** para quem perguntar primeiro. Por isso a leitura das ativações (polling e o botão **Verificar ativações**) **só roda no Render** (variável `RENDER=true`, que o próprio Render define). No backend local ela fica **desligada** — o botão responde que a sincronização está desativada.

Não ligue o polling local (`TELEGRAM_POLLING_ATIVO=true`) apontando para o mesmo Supabase e o mesmo bot de produção sem necessidade: o backend local "roubaria" as ativações do Render, e como os dois gravam a mesma lista de destinatários, uma gravação local pode sobrescrever alterações feitas pela tela do Render (o cache de cada processo é relido antes de cada escrita, mas isso não elimina a disputa). Se precisar testar a ativação localmente, use um bot de teste (outro token) ou desligue o Render durante o teste.

No ambiente local, rode o backend com `NODE_OPTIONS=--use-system-ca` (a rede corporativa intercepta HTTPS) e mantenha o token apenas no `backend/.env`.

## PDFs dos relatórios

- Os arquivos chegam como documento no Telegram, com nome no formato `relatorio-fechamento-BA-2026-12-23.pdf` / `relatorio-abertura-MG-BA-2026-12-23.pdf` (diários) e `resumo-semanal-BA-2026-12-15-a-2026-12-19.pdf` / `resumo-semanal-MG-BA-…pdf` (semanal).
- **Evolução dia a dia (abertura e fechamento):** uma linha por dia da semana atual — abertos, fechados, saldo, pendentes no fim do dia e **taxa de fechamento** (fechados ÷ abertos; "-" quando não houve abertura) — ao lado dos fechados do **mesmo dia da semana anterior** e a diferença. A linha "Acumulado" soma a semana até agora contra o mesmo trecho da semana anterior, e o gráfico mostra abertos, fechados e fechados da semana anterior por dia. No fechamento a semana vai de segunda até hoje; na abertura, até ontem — na abertura de **segunda**, aparece a semana anterior inteira (seg a dom) comparada com a retrasada.
- **Evolução das últimas semanas (semanal):** a semana atual (até agora) e as 5 anteriores completas (seg a dom), com abertos, fechados, saldo, taxa de fechamento, críticos, pendentes no fim da semana (na atual, pendentes agora) e quantas lojas fecharam menos do que abriram; mais um mini gráfico abertos × fechados **por tipo** (cada semana identificada pela segunda-feira, "dd/mm"). O número de semanas é configurável no código (`SEMANAS_EVOLUCAO`, padrão 6).
- **Resumo no topo:** cada seção (consolidado e cada UF) abre com o quadro "Resumo do dia" / "Resumo da abertura" / "Resumo da semana": 4 bullets curtos (movimento × semana passada, pendentes agora e variação, tipo que mais abriu, abertos/fechados por tipo). A mesma lista, com a loja que mais abriu e os críticos, é o texto da mensagem do Telegram.
- **Espelho por tipo:** Preventiva, Corretiva e Rotina sempre separadas (Segurança e Outros só quando têm movimento ou pendências), lado a lado com abertos, fechados (e os do mesmo período 7 dias antes), saldo, em aberto agora, críticos novos e pendentes e tempo médio de resolução. Na evolução, um mini gráfico por tipo (dia a dia nos diários; semana a semana no semanal) em vez de um gráfico único.
- **Tabelas de chamados:** fonte menor (7 pt) e o **assunto completo** em até 2 linhas, sem cortar; a coluna Tipo mostra a cor do tipo e os críticos do dia vêm agrupados por tipo.
- **PDF do gerente enxuto:** nas seções de MG e BA do gerente as listas de apoio são curtas (top 5 no ranking e nos críticos em aberto; no fechamento, só as lojas em alerta; no semanal, as 10 piores em alerta) — as listas completas ficam no PDF do supervisor da UF.
- Cada página tem o período, a UF (ou "MG + BA") e, no rodapé, "Página X de Y". A primeira página mostra também quando o relatório foi gerado (horário de Brasília).
- Se a lista de lojas que fecharam menos do que abriram for grande, ela continua nas páginas seguintes (o cabeçalho da tabela se repete). Se nenhuma loja ficou devendo, aparece uma mensagem positiva no lugar da tabela.
- **Se o PDF não puder ser gerado**, a pessoa recebe o relatório em texto (como antes) e o **Histórico de envios** mostra a observação "PDF indisponível (…); enviado em texto".
- **Críticos:** "nível de SLA mais baixo" = níveis **1 (Muito Alta) e 2 (Alta)**. Para mudar o recorte, troque `NIVEIS_CRITICOS` em `backend/src/services/controleRelatorios.js`.
- **De onde vêm os números do painel no PDF:** as mesmas funções da rota do Dashboard (`/api/indicadores`) — `buildSla` (tempo médio), `buildBacklog`, `buildPorNivel` (em aberto por nível = status de atendimento em aberto; "Aguardando Aprovação" não conta) e os tipos de `taxonomia.js`. Filtro de período pela data de criação, igual ao seletor de datas do Dashboard.
