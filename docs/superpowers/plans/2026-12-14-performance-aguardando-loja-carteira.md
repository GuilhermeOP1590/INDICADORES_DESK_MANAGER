# Performance + Aguardando Peça por loja + Carteira de Trabalho

Data: 2026-12-14

## Task 1 — Performance do backend
- `chamados.js` e `subcategorias.js`: stale-while-revalidate (cache vencido é servido na hora e atualizado em background) + promise em voo (dedupe de requisições concorrentes). `forceRefresh` continua aguardando a busca nova.
- `enriquecimento.js`: memoizar `carregarChamadosEnriquecidos` pela identidade dos datasets de origem (mesmas referências → mesmo array enriquecido).
- `historicoChamado.js`: dedupe em voo por chave; persistir histórico de chamados finalizados em `cache_kv` (Supabase, key `historico_finalizados`), carregado no startup e salvo com debounce — falha no Supabase nunca derruba nada (só loga).
- `index.js`: middleware `compression` (gzip), `Cache-Control: immutable` para `/assets`, warm-up do cache de chamados logo após o `listen`.

## Task 2 — Aguardando Peça: quantidade por loja
- `buildAguardandoPeca` passa a devolver `status` em cada item e `porLoja` (loja, uf, total, por status, dias do mais antigo), ordenado por total desc.
- Página: tabela "Por loja" fechadinha (com linha de total) antes da lista; clicar numa loja filtra a lista; StatTiles por status.

## Task 3 — Performance do frontend
- `React.lazy` + `Suspense` nas rotas; `xlsx` via `import()` dinâmico; `manualChunks` (react, recharts).
- `api.js`: cache em memória de GET (60s) + dedupe de requisição em voo; `forceRefresh` ignora o cache; escritas invalidam o cache.
- `content-visibility: auto` em linhas de tabelas longas.

## Task 4 — Carteira de Trabalho (loja a loja)
- Persistência em `app_config` (key `carteiras_trabalho`), sem migration nova.
- API: `GET /api/carteiras/chamados-abertos?loja=`, `GET/POST /api/carteiras`, `DELETE /api/carteiras/:id`.
- Página `/carteira`: escolher loja → lista de chamados abertos da loja (com checkbox) → técnico, data prevista, observações → salvar → visualização de impressão (A4, logo, cabeçalho, tabela de atividades com campos para "serviço executado", assinatura do técnico e do responsável da loja). Histórico de carteiras salvas com reimpressão.
