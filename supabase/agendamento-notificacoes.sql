-- =============================================================================
-- Agendamento das notificações por Telegram (pg_cron + pg_net)
-- =============================================================================
--
-- Este arquivo NÃO é uma migração numerada: ele depende da URL do backend e de um
-- segredo, que não podem ficar no repositório. Rode-o manualmente no Supabase em
-- SQL Editor → New query, depois de trocar os dois placeholders abaixo.
--
-- ┌───────────────────────────────────────────────────────────────────────────┐
-- │ TROQUE ANTES DE RODAR (use "Localizar e substituir" do editor):           │
-- │                                                                           │
-- │   <APP_URL>  → endereço público do backend no Render, SEM barra no final. │
-- │                Ex.: https://indicadores-desk.onrender.com                 │
-- │                                                                           │
-- │   <SEGREDO>  → o MESMO valor da variável NOTIFICACOES_SEGREDO no Render.  │
-- │                Gere um valor forte (32+ caracteres aleatórios), ex.:      │
-- │                  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
-- │                ou, no PowerShell:                                         │
-- │                  [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
-- │                Não use aspas simples dentro do segredo.                   │
-- └───────────────────────────────────────────────────────────────────────────┘
--
-- Horários: o pg_cron do Supabase trabalha em UTC. Brasília = UTC-3 (sem horário
-- de verão), então:
--   notificacoes-abertura   → 11:00 UTC = 08:00 Brasília, segunda a sexta
--   notificacoes-fechamento → 21:00 UTC = 18:00 Brasília, segunda a sexta
--   notificacoes-semanal    → 17:00 UTC = 14:00 Brasília, só na sexta
--
-- As lojas abrem chamados todos os dias, mas os relatórios só saem em dias úteis.
-- A abertura de segunda já cobre o movimento de sábado + domingo.
--
-- O script é idempotente: pode ser rodado de novo (por exemplo, para trocar a URL
-- ou o segredo) sem duplicar os agendamentos.
-- =============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Remove os agendamentos anteriores, se existirem (não dá erro quando não existem).
select cron.unschedule(jobid)
from cron.job
where jobname in ('notificacoes-abertura', 'notificacoes-fechamento', 'notificacoes-semanal');

-- 08h (Brasília), segunda a sexta: relatório de abertura (pendências por UF / consolidado).
select cron.schedule(
  'notificacoes-abertura',
  '0 11 * * 1-5',
  $$
  select net.http_post(
    url := '<APP_URL>/api/notificacoes/disparar?tipo=abertura',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-notificacoes-segredo', '<SEGREDO>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- 18h (Brasília), segunda a sexta: relatório de fechamento (abertos × fechados loja a loja).
select cron.schedule(
  'notificacoes-fechamento',
  '0 21 * * 1-5',
  $$
  select net.http_post(
    url := '<APP_URL>/api/notificacoes/disparar?tipo=fechamento',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-notificacoes-segredo', '<SEGREDO>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- 14h (Brasília), só na sexta: resumo da semana (segunda até sexta).
select cron.schedule(
  'notificacoes-semanal',
  '0 17 * * 5',
  $$
  select net.http_post(
    url := '<APP_URL>/api/notificacoes/disparar?tipo=semanal',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-notificacoes-segredo', '<SEGREDO>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- =============================================================================
-- Diagnóstico (descomente e rode a consulta desejada, uma de cada vez)
-- =============================================================================
--
-- Agendamentos cadastrados (confira URL e horário em "schedule" e "command"):
--   select jobid, jobname, schedule, active, command from cron.job;
--
-- Últimas execuções do pg_cron (status "succeeded" = a requisição foi enfileirada):
--   select j.jobname, d.status, d.return_message, d.start_time, d.end_time
--   from cron.job_run_details d
--   join cron.job j using (jobid)
--   order by d.start_time desc
--   limit 20;
--
-- Respostas HTTP recebidas pelo pg_net (status_code 202 = backend aceitou;
-- 401 = segredo diferente do Render; 503 = NOTIFICACOES_SEGREDO não definido no Render;
-- timed_out = Render demorou mais de 60 s para acordar):
--   select id, status_code, timed_out, error_msg, content, created
--   from net._http_response
--   order by created desc
--   limit 20;
--
-- =============================================================================
-- Desativar as notificações automáticas
-- =============================================================================
--
--   select cron.unschedule(jobid)
--   from cron.job
--   where jobname in ('notificacoes-abertura', 'notificacoes-fechamento', 'notificacoes-semanal');
--
-- Para pausar só um deles sem apagar:
--   select cron.alter_job(jobid, active := false)
--   from cron.job where jobname = 'notificacoes-fechamento';
