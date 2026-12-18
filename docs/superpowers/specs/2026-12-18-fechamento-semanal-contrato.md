# Fechamento Semanal: contrato e regras (v1)

Decisões do usuário (18/12/2026):
- V1 inclui **abertos × fechados**. Meta e heatmap ficam para depois.
- Card **Outros** junta "Segurança" e "Outros/Não classificado".
- O escopo padrão é **Manutenção + Engenharia** (o setor inteiro), com filtro `especialidade` = `todas` | `Manutenção` | `Engenharia`.
- Rótulo "Fechados na semana". Aviso: um chamado reaberto pode reduzir os números de semanas passadas.

## Regras de contagem (veracidade)
- **Fechado** = `isFinalizado(c)` (backend/src/services/indicadores.js), ou seja, `DataFinalizacao` preenchida e diferente de "0000-00-00", depois de passar por `excluirCancelados`.
- **Dia de fechamento** = string `DataFinalizacao` ("AAAA-MM-DD"). **Nunca** usar `new Date("AAAA-MM-DD")`. Para o dia da semana, use `new Date(Date.UTC(a, m-1, d)).getUTCDay()`.
- **Semana** vai de segunda a domingo. O parâmetro `semana` aceita qualquer dia da semana, e o backend normaliza para a segunda.
- **Tipo** vem de `c.tipo`: "Preventiva", "Corretiva" e "Rotina" contam nas chaves de mesmo nome. Qualquer outro valor, inclusive nulo, conta em `Outros`.
- **Aberto no dia** = `DataCriacao` (string) dentro do dia, com os mesmos filtros e sem considerar status (cancelados também ficam fora).
- **Pipeline**: `carregarChamadosEnriquecidos()` → `excluirCancelados` → `filtrarPorUf` → `filtrarPorCliente` → `buscarPorTexto(q)` → filtro de especialidade. **Não** usar `filtrarPorData` (ela filtra por DataCriacao).
- **TMR** (horas) = média de (DataFinalizacao+HoraFinalizacao − DataCriacao+HoraCriacao) dos fechados. Ignore os valores inválidos ou negativos.
- **Invariante**: soma dos 7 dias = `totais.total` = tamanho da lista do drill-down sem `dia` e sem `tipo`.

## Adendo 1: filtro por loja e gráfico por estado (pedido do usuário)
- O filtro **loja** é o parâmetro `cliente` (o campo de loja/cliente do chamado), que já existe no pipeline. A página deve ter um seletor de loja próprio, com busca, para ver uma loja individualmente. Esse seletor tem prioridade sobre o filtro global de cliente; quando está vazio, vale o filtro global.
- Novo campo no resumo: `porUf: [{ uf, total, Preventiva, Corretiva, Rotina, Outros }]`, ordenado por total decrescente, só com os **fechados da semana**. Ele é calculado com TODOS os filtros **exceto `uf`**, para permitir comparar estados e clicar num deles para filtrar a tela inteira por aquela UF. UF vazia ou nula vale como "Sem UF".
- Frontend: gráfico de barras horizontais "Fechados por estado" (empilhado por tipo, respeitando o card de tipo selecionado). Clicar numa UF aplica `uf` na página inteira, aparece um chip removível "UF: XX", e clicar de novo remove o filtro. A UF selecionada fica destacada e as outras esmaecidas.

## Endpoints (mesmo prefixo das demais rotas de indicadores)
`GET /api/fechamento-semanal?semana=AAAA-MM-DD&especialidade=&cliente=&uf=&q=`
```json
{
  "semana": { "inicio": "2026-12-14", "fim": "2026-12-20", "emAndamento": true, "hoje": "2026-12-18" },
  "atualizadoEm": "ISO",
  "dias": [ { "data": "2026-12-14", "total": 0, "Preventiva": 0, "Corretiva": 0, "Rotina": 0, "Outros": 0, "abertos": 0 } ],
  "totais": { "total": 0, "Preventiva": 0, "Corretiva": 0, "Rotina": 0, "Outros": 0, "abertos": 0, "tmrHoras": null },
  "semanaAnterior": { "inicio": "...", "fim": "...", "totais": { "...": "mesmo formato" }, "totaisAteMesmoDia": { "...": "mesmo formato; só quando emAndamento, senão null" } },
  "mediaQuatroSemanas": [0, 0, 0, 0, 0, 0, 0]
}
```
- `dias` sempre tem 7 itens, de segunda a domingo. `mediaQuatroSemanas[i]` é a média de fechados no dia i nas 4 semanas anteriores, com 1 casa decimal.
- Se `semana` for inválida, a resposta é 400 `{ erro }`.

`GET /api/fechamento-semanal/chamados?semana=&dia=AAAA-MM-DD(opcional)&tipo=Preventiva|Corretiva|Rotina|Outros(opcional)&especialidade=&cliente=&uf=&q=`
→ `{ total, chamados: [...] }` (o mesmo formato de `/dashboard/chamados`, consumido pelo `ChamadosList`). Usa o mesmo filtro do resumo.
