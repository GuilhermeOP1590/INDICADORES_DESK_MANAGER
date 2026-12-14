# Carteira de Trabalho — equipe, frota, situação automática e impressão paisagem

Data: 2026-12-14 · Status: aprovado

## Objetivo

Evoluir a Carteira de Trabalho (loja a loja) para a programação real de campo:

1. Ver a descrição completa do chamado e buscar atividades por texto ao montar a carteira.
2. Programar o **veículo** (frota limitada) de cada carteira e ver fácil qual carro vai a qual loja.
3. Enviar **equipe de 2+ técnicos** para a mesma loja.
4. Acompanhar carteiras em **Pendentes / Em andamento / Concluídas**, com a conclusão automática quando todos os chamados estiverem resolvidos no Desk.
5. Imprimir a carteira em **A4 paisagem**.

## Decisões tomadas

| Tema | Decisão |
|---|---|
| Armazenamento | Padrão atual: blobs em `app_config` (`carteiras_trabalho` + nova chave `frota_veiculos`). Sem migração SQL. |
| Cadastro da frota | Em **Configurações → aba "Frota"**. A carteira só seleciona. |
| Mesmo carro em 2+ carteiras no mesmo dia | Permitido, com **aviso** (rota com várias lojas). |
| Equipe | Vários técnicos, um marcado como **responsável**. O PCM recebe o responsável. A observação do PCM registra a equipe. |
| Situação | **Derivada do Desk** na leitura. Não é mais gravada como "Emitida/Em campo/Baixada". |
| Baixa manual | Mantida para registrar resultado e motivo. Item "Pendente"/"Não executado" vira **devolvido**. |

## 1. Frota (Configurações → "Frota")

Chave `app_config.frota_veiculos`: `{ veiculos: [{ id, placa, modelo, area, ativo, criadoEm }] }`.

- `placa`: obrigatória, normalizada em maiúsculas sem espaços, **única**. Aceita os padrões antigo (`ABC-1234`) e Mercosul (`ABC1D23`), e o hífen é opcional na entrada.
- `modelo`: obrigatório (ex.: "Fiat Strada").
- `area`: "Manutenção" | "Engenharia" | "Ambas".
- `ativo`: booleano. Um veículo **não é excluído** se já foi usado em carteira, só desativado. A exclusão só é permitida quando ele nunca foi usado.
- `id`: gerado (`VEI-<n>`), estável mesmo se a placa for corrigida.

Backend: `services/frota.js` (mesmo padrão de `carteiras.js`: cache em memória, `inicializar()`, `comTrava`) + rotas `GET/POST/PUT/DELETE /api/frota`.
Frontend: `pages/ConfiguracaoFrota.jsx`, com tabela editável (placa, modelo, área, ativo) e o uso de hoje ("em uso: CT-0011 · Loja Y").

## 2. Montagem da carteira ("Nova carteira")

**Busca e descrição**
- Campo de busca acima da tabela: filtra por código, assunto, descrição de abertura, solicitante e ICs (sem diferenciar maiúsculas e acentos). Combina com os filtros de área e status.
- Cada linha tem um botão ▸. Ao clicar, abre uma linha extra com a descrição de abertura completa, o solicitante, os ICs e a data de abertura. Mais de uma linha pode ficar aberta.

**Equipe**
- O select único de técnico vira uma lista com checkboxes dos técnicos do PCM (com grupo) e uma estrela ★ para o responsável.
- Regras: ao menos 1 técnico. O responsável precisa estar na equipe. Ao marcar o primeiro técnico, ele vira o responsável automaticamente.

**Veículo**
- Select com "Sem veículo" + os veículos **ativos**. Cada opção mostra `PLACA · Modelo — livre` ou `— em uso: CT-xxxx (Loja)` para a data da visita escolhida.
- O uso considera carteiras **não concluídas** com a mesma `dataVisita`.
- Carro em uso → banner de aviso, mas o salvamento continua permitido.

**Gravação no PCM** (por item): `pessoa = responsável`, `grupo = grupo do responsável`, urgência, prazo, e a observação mesclada com `[CT-xxxx] Equipe: A, B` mais a observação do item.

## 3. Modelo da carteira

Campos novos e alterados:

```
equipe: ["Ana", "João"]          // novo
responsavel: "Ana"               // novo (substitui `tecnico`)
grupo: <grupo do responsável>
veiculo: { id, placa, modelo } | null   // snapshot no momento da emissão
emCampo: boolean                 // marcação manual "saiu para campo"
itens[].resultado / motivo       // como hoje
itens[].devolvidoEm: ISO | null  // novo
```

**Compatibilidade (normalização na leitura, função pura `normalizarCarteira`)**: carteira antiga com `tecnico` vira `equipe: [tecnico]`, `responsavel: tecnico`, `veiculo: null`. `situacao: "Em campo"` vira `emCampo: true`. `tecnico` continua sendo devolvido nas respostas (igual a `responsavel`) para não quebrar telas.

## 4. Situação derivada e item devolvido

Função pura `derivarSituacao(carteira, finalizadoPorCodigo)`, em que `finalizadoPorCodigo` vem dos chamados enriquecidos (`isFinalizado(c)` ou chamado cancelado ⇒ encerrado):

- Item **devolvido**: `resultado` ∈ {"Pendente", "Não executado"}.
- Item **resolvido**: chamado finalizado no Desk (independentemente da baixa).
- Itens **ativos** = não devolvidos.

| Situação | Regra |
|---|---|
| **Concluída** | Todos os itens ativos resolvidos no Desk (e há ao menos 1 item resolvido **ou** todos foram devolvidos) |
| **Em andamento** | Não concluída, e (`emCampo` **ou** algum item resolvido **ou** algum item com baixa) |
| **Pendente** | Caso contrário |

Progresso exibido: `3/5 resolvidos · 1 devolvido`. Um item com baixa "Concluído" mas ainda aberto no Desk aparece como "aguardando fechamento no Desk".

**Efeitos do devolvido:**
- `chamadosEmCarteiraAberta` passa a bloquear o chamado só enquanto ele estiver num item **ativo** de carteira **não concluída**. O devolvido fica livre para entrar numa carteira nova.
- A baixa que devolve o item acrescenta no PCM `[CT-xxxx] devolvido: <motivo>` (via `mesclarObservacao`).
- **Proteção:** na baixa, mudar um item devolvido para "Concluído" é recusado (409) se o chamado já estiver em outra carteira não concluída.

**Ações por situação:** "Em campo" só em Pendente. Excluir só em Pendente sem nenhuma baixa (antes: "Emitida"). Baixa e reimpressão em qualquer situação.

O `GET /carteiras` passa a carregar os chamados enriquecidos (cache SWR) para derivar a situação e aceita `?situacao=Pendente|Em andamento|Concluída` e `?dataVisita=YYYY-MM-DD`.

## 5. Acompanhamento (sub-abas)

As sub-abas da página passam a ser: **Nova carteira · Pendentes · Em andamento · Concluídas** (cada uma com o contador).

Colunas: Número · Loja · Equipe (responsável em negrito) · Veículo (`PLACA · Modelo` ou "—") · Data visita · Progresso · Ações. Há um filtro por data da visita, para ver o dia: quais carros saem e para onde.

## 6. Impressão A4 paisagem

- `@page { size: A4 landscape; margin: 10mm; }` (hoje `A4` retrato).
- Grade do cabeçalho: Loja · Equipe (★ responsável) · Veículo (placa + modelo) · Data da visita · Atividades.
- Quando há veículo: campos "KM saída ____ / KM chegada ____".
- `LIMITE_DESCRICAO` 220 → 400. As colunas são redistribuídas para a largura de 277 mm.
- Linhas de assinatura: um campo por membro da equipe + responsável da loja.

## 7. Testes (node:test, `*.test.js`)

- `frota.test.js`: normalização e validação de placa, placa duplicada, bloqueio de exclusão de veículo usado, `usoDoVeiculo(carteiras, data)`.
- `carteiras.test.js` (ampliar): `normalizarCarteira` (legado), `derivarSituacao` (todas as linhas da tabela, todos devolvidos, Concluído sem fechamento no Desk), `chamadosEmCarteiraAberta` com devolvidos, `validarNovaCarteira` com equipe/responsável/veículo inativo, a recusa de "desdevolver" e a observação de equipe no PCM.

## Fora do escopo

Carteira com várias lojas (rota), controle de quilometragem/abastecimento no sistema, agenda semanal da frota.
