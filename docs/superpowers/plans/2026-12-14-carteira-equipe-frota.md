# Carteira de Trabalho — equipe, frota, situação automática e A4 paisagem — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Evoluir a Carteira de Trabalho com busca/descrição dos chamados, frota de veículos (cadastro em Configurações), equipe de 2+ técnicos com responsável, situação automática Pendente/Em andamento/Concluída a partir do Desk (com item "devolvido") e impressão A4 paisagem.

**Architecture:** Backend Express (ESM) com persistência em blobs `app_config` no Supabase (padrão de `services/carteiras.js`: cache em memória + fila `comTrava`). Regras de negócio ficam em funções puras testadas com `node:test`; rotas só orquestram I/O. Frontend React + Vite; a página `CarteiraTrabalho.jsx` (771 linhas) é dividida em componentes em `frontend/src/components/carteira/`, e a lógica pura do frontend vai para `frontend/src/lib/` com testes `node:test`.

**Tech Stack:** Node 24, Express, Supabase JS, React 18, Vite, `node:test` + `node:assert/strict`.

**Spec:** `docs/superpowers/specs/2026-12-14-carteira-equipe-frota-design.md`

## Global Constraints

- Todo texto de UI, comentários e mensagens de erro em **português brasileiro com acentuação correta**.
- Sem dependências novas (nem backend nem frontend).
- Sem migração SQL: frota na chave `app_config.frota_veiculos`; carteiras continuam em `app_config.carteiras_trabalho`.
- Situações exibidas: exatamente `"Pendente"`, `"Em andamento"`, `"Concluída"`.
- Resultados de baixa continuam `"Concluído"`, `"Pendente"`, `"Não executado"`; item com `"Pendente"` ou `"Não executado"` = **devolvido**.
- Áreas da frota: exatamente `"Manutenção"`, `"Engenharia"`, `"Ambas"`.
- Placa armazenada normalizada (maiúsculas, sem espaço/hífen), validada por `/^[A-Z]{3}\d[A-Z0-9]\d{2}$/`; exibida com hífen só no padrão antigo (`ABC-1234`).
- Carteiras antigas (com `tecnico` e `situacao`) devem continuar abrindo, imprimindo e recebendo baixa.
- Impressão: `@page { size: A4 landscape; margin: 10mm; }`; `LIMITE_DESCRICAO = 400`.
- Testes backend: `cd backend && npm test`. Testes frontend: `cd frontend && npm test`. Build frontend: `cd frontend && npm run build`. Tudo precisa passar ao fim de cada task.
- Commits terminam com a linha `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Mapa de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `frontend/src/lib/carteiraBusca.js` (+test) | Normalização de texto e filtro de busca dos chamados |
| `frontend/src/lib/carteiraProgramacao.js` (+test) | Equipe (alternar membro, responsável), placa e rótulo do veículo |
| `frontend/src/components/carteira/constantes.js` | Constantes compartilhadas da carteira |
| `frontend/src/components/carteira/NovaCarteira.jsx` | Montagem da carteira (busca, detalhe, equipe, veículo) |
| `frontend/src/components/carteira/SeletorEquipe.jsx` | Seleção de técnicos + ★ responsável |
| `frontend/src/components/carteira/SeletorVeiculo.jsx` | Seleção do veículo com uso no dia |
| `frontend/src/components/carteira/CarteirasLista.jsx` | Lista por situação (Pendentes / Em andamento / Concluídas) |
| `frontend/src/components/carteira/BaixaModal.jsx` | Baixa manual dos itens |
| `frontend/src/pages/CarteiraTrabalho.jsx` | Só o shell: sub-abas + overlay de impressão |
| `frontend/src/pages/ConfiguracaoFrota.jsx` | Cadastro da frota |
| `frontend/src/components/CarteiraImpressao.jsx` | Folha A4 paisagem |
| `backend/src/services/frota.js` (+test) | Persistência e regras puras da frota |
| `backend/src/routes/frota.js` | CRUD `/api/frota` |
| `backend/src/services/carteiras.js` (+test) | Equipe, veículo, situação derivada, devolvido |
| `backend/src/routes/carteiras.js` | Rotas da carteira |

---

### Task 1: Dividir a página e adicionar busca + descrição expandível

**Files:**
- Create: `frontend/src/lib/carteiraBusca.js`
- Create: `frontend/src/lib/carteiraBusca.test.js`
- Create: `frontend/src/components/carteira/constantes.js`
- Create: `frontend/src/components/carteira/NovaCarteira.jsx`
- Create: `frontend/src/components/carteira/CarteirasEmitidas.jsx`
- Create: `frontend/src/components/carteira/BaixaModal.jsx`
- Modify: `frontend/src/pages/CarteiraTrabalho.jsx` (vira só o shell)
- Modify: `frontend/package.json` (script `test`)
- Modify: `frontend/src/styles.css` (bloco "Carteira de Trabalho", após `.carteira-linha-bloqueada`)

**Interfaces:**
- Produces: `normalizarTexto(texto: any): string` e `chamadoCombinaBusca(chamado: {codChamado, assunto, descricaoAbertura, solicitante, ics}, termo: string): boolean` em `lib/carteiraBusca.js`; constantes `URGENCIAS, STATUS_PECA_NA_LOJA, SITUACOES, RESULTADOS, MOTIVOS, CLASSE_SITUACAO` em `components/carteira/constantes.js`; componentes `NovaCarteira({ lojaInicial, preMarcarPecaEnviada, onImprimir })`, `CarteirasEmitidas({ onImprimir })`, `BaixaModal({ carteira, onFechar, onSalvo })` (named exports).

- [ ] **Step 1: Adicionar script de teste no frontend**

Em `frontend/package.json`, dentro de `"scripts"`, acrescentar (mantendo os existentes):

```json
"test": "node --test \"src/**/*.test.js\""
```

- [ ] **Step 2: Escrever o teste que falha**

`frontend/src/lib/carteiraBusca.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { chamadoCombinaBusca, normalizarTexto } from "./carteiraBusca.js";

const chamado = {
  codChamado: "1126-001490",
  assunto: "Manutenção - Equipamentos - Suporte de Bateria",
  descricaoAbertura: "Empilhadeira com VAZAMENTO hidráulico no setor B",
  solicitante: "José Araújo",
  ics: ["EMP-0042", "Bateria 48V"],
};

test("normalizarTexto tira acentos, caixa e aceita nulo", () => {
  assert.equal(normalizarTexto("Manutenção ÁGUA"), "manutencao agua");
  assert.equal(normalizarTexto(null), "");
});

test("busca vazia combina com tudo", () => {
  assert.equal(chamadoCombinaBusca(chamado, ""), true);
  assert.equal(chamadoCombinaBusca(chamado, "   "), true);
});

test("busca por código, assunto, descrição, solicitante e IC, sem acento", () => {
  assert.equal(chamadoCombinaBusca(chamado, "001490"), true);
  assert.equal(chamadoCombinaBusca(chamado, "manutencao"), true);
  assert.equal(chamadoCombinaBusca(chamado, "vazamento"), true);
  assert.equal(chamadoCombinaBusca(chamado, "araujo"), true);
  assert.equal(chamadoCombinaBusca(chamado, "emp-0042"), true);
});

test("várias palavras: todas precisam aparecer (em qualquer campo)", () => {
  assert.equal(chamadoCombinaBusca(chamado, "bateria vazamento"), true);
  assert.equal(chamadoCombinaBusca(chamado, "bateria gerador"), false);
});

test("campos ausentes não quebram", () => {
  assert.equal(chamadoCombinaBusca({ codChamado: "X1" }, "x1"), true);
  assert.equal(chamadoCombinaBusca({ codChamado: "X1" }, "outro"), false);
});
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `cd frontend && npm test`
Expected: FAIL — `Cannot find module ... carteiraBusca.js`.

- [ ] **Step 4: Implementar**

`frontend/src/lib/carteiraBusca.js`:

```js
// frontend/src/lib/carteiraBusca.js
// Busca textual da tela "Nova carteira": sem diferenciar maiúsculas/acentos, todas as palavras
// digitadas precisam aparecer em algum dos campos do chamado.

export function normalizarTexto(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function chamadoCombinaBusca(chamado, termo) {
  const palavras = normalizarTexto(termo).trim().split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return true;

  const alvo = normalizarTexto(
    [chamado.codChamado, chamado.assunto, chamado.descricaoAbertura, chamado.solicitante, ...(chamado.ics ?? [])]
      .filter(Boolean)
      .join(" ")
  );
  return palavras.every((p) => alvo.includes(p));
}
```

- [ ] **Step 5: Rodar e ver passar**

Run: `cd frontend && npm test`
Expected: PASS (5 testes).

- [ ] **Step 6: Criar `constantes.js`**

`frontend/src/components/carteira/constantes.js`:

```js
// Constantes compartilhadas pelos componentes da Carteira de Trabalho.
export const URGENCIAS = ["Crítica", "Alta", "Média", "Baixa"];
export const STATUS_PECA_NA_LOJA = "Peça Enviada para Loja";
export const SITUACOES = ["Emitida", "Em campo", "Baixada"];
export const RESULTADOS = ["Concluído", "Pendente", "Não executado"];
export const MOTIVOS = ["Sem peça", "Loja fechada/sem acesso", "Precisa de terceiro", "Falta de tempo", "Outro"];

export const CLASSE_SITUACAO = {
  Emitida: "carteira-selo-emitida",
  "Em campo": "carteira-selo-campo",
  Baixada: "carteira-selo-baixada",
};
```

- [ ] **Step 7: Mover código para os componentes (sem mudar comportamento)**

Mover **verbatim** de `frontend/src/pages/CarteiraTrabalho.jsx`:

1. `frontend/src/components/carteira/BaixaModal.jsx` ← linhas 649–771 (`motivoInicial` + `BaixaModal`). Trocar `function BaixaModal` por `export function BaixaModal`. Cabeçalho do arquivo:

```js
// frontend/src/components/carteira/BaixaModal.jsx
// Baixa manual da carteira: resultado e motivo por item.
import { useState } from "react";
import { darBaixaCarteira } from "../../api.js";
import { Modal } from "../Modal.jsx";
import { MOTIVOS, RESULTADOS } from "./constantes.js";
```

2. `frontend/src/components/carteira/CarteirasEmitidas.jsx` ← linhas 482–647 (`CarteirasEmitidas`). Trocar por `export function CarteirasEmitidas`. Cabeçalho:

```js
// frontend/src/components/carteira/CarteirasEmitidas.jsx
// Lista das carteiras emitidas: reimpressão, "Em campo", baixa e exclusão.
import { useEffect, useState } from "react";
import { atualizarSituacaoCarteira, excluirCarteira, fetchCarteira, fetchCarteiras } from "../../api.js";
import { formatBR } from "../../lib/datas.js";
import { CLASSE_SITUACAO, SITUACOES } from "./constantes.js";
import { BaixaModal } from "./BaixaModal.jsx";
```

3. `frontend/src/components/carteira/NovaCarteira.jsx` ← linhas 37–49 (`ordenarParaImpressao`) + linhas 97–480 (`NovaCarteira`). Trocar por `export function NovaCarteira`. Cabeçalho:

```js
// frontend/src/components/carteira/NovaCarteira.jsx
// Montagem da carteira: loja, seleção de chamados (com busca e detalhe), urgência/prazo,
// técnico e data. Salva (gravando no PCM) e abre a impressão.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  criarCarteira,
  fetchCarteira,
  fetchCarteiraChamadosAbertos,
  fetchCarteiraLojas,
  fetchCarteiraTecnicos,
} from "../../api.js";
import { SortableTh } from "../SortableTh.jsx";
import { useSort } from "../../lib/useSort.js";
import { formatBR, formatISO } from "../../lib/datas.js";
import { chamadoCombinaBusca } from "../../lib/carteiraBusca.js";
import { STATUS_PECA_NA_LOJA, URGENCIAS } from "./constantes.js";
```

4. `frontend/src/pages/CarteiraTrabalho.jsx` fica só com o shell (substituir o arquivo inteiro):

```jsx
// frontend/src/pages/CarteiraTrabalho.jsx
// Carteira de Trabalho (loja a loja): shell com as sub-abas e o overlay de impressão. A montagem
// e o acompanhamento ficam em components/carteira/.
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SubTabs } from "../components/SubTabs.jsx";
import { CarteiraImpressao } from "../components/CarteiraImpressao.jsx";
import { NovaCarteira } from "../components/carteira/NovaCarteira.jsx";
import { CarteirasEmitidas } from "../components/carteira/CarteirasEmitidas.jsx";

export default function CarteiraTrabalho() {
  const [searchParams] = useSearchParams();
  const [aba, setAba] = useState("nova");
  const [impressao, setImpressao] = useState(null); // { carteira, preVisualizacao }

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Carteira de Trabalho</h2>
          <p className="subtitle">
            Monte a carteira de atividades de um técnico para uma loja, imprima em A4 e dê baixa no retorno.
          </p>
        </div>
      </div>

      <SubTabs
        options={[
          { value: "nova", label: "Nova carteira" },
          { value: "emitidas", label: "Carteiras emitidas" },
        ]}
        active={aba}
        onChange={setAba}
      />

      {aba === "nova" ? (
        <NovaCarteira
          lojaInicial={searchParams.get("loja") ?? ""}
          preMarcarPecaEnviada={searchParams.get("pre") === "pecaEnviada"}
          onImprimir={setImpressao}
        />
      ) : (
        <CarteirasEmitidas onImprimir={setImpressao} />
      )}

      {impressao && (
        <CarteiraImpressao
          carteira={impressao.carteira}
          preVisualizacao={impressao.preVisualizacao}
          onFechar={() => setImpressao(null)}
        />
      )}
    </div>
  );
}
```

Run: `cd frontend && npm run build`
Expected: build OK (nenhum import faltando). Se acusar import não usado/ausente, corrigir só os imports.

- [ ] **Step 8: Busca e linha de detalhe em `NovaCarteira.jsx`**

8a. Novos estados, logo após `const [filtroStatus, setFiltroStatus] = useState("");`:

```js
  const [busca, setBusca] = useState("");
  const [expandidos, setExpandidos] = useState(() => new Set());
```

8b. No `useEffect` que depende de `[loja]` (o que chama `carregarChamados(loja)`), acrescentar após `setFiltroStatus("");`:

```js
    setBusca("");
    setExpandidos(new Set());
```

8c. Substituir o `useMemo` de `filtrados` por:

```js
  const filtrados = useMemo(
    () =>
      chamados.lista.filter(
        (c) =>
          (!filtroArea || c.especialidade === filtroArea) &&
          (!filtroStatus || c.status === filtroStatus) &&
          chamadoCombinaBusca(c, busca)
      ),
    [chamados.lista, filtroArea, filtroStatus, busca]
  );
```

8d. Após a função `alternar`, adicionar:

```js
  function alternarExpandido(codChamado) {
    setExpandidos((s) => {
      const novo = new Set(s);
      if (novo.has(codChamado)) novo.delete(codChamado);
      else novo.add(codChamado);
      return novo;
    });
  }
```

8e. Na `filter-bar`, logo após o `<select>` de status (antes do `{loja && (<> ... Selecionar todos`), inserir:

```jsx
          <input
            type="search"
            className="search-input"
            placeholder="Buscar código, assunto, descrição, IC..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            disabled={!loja}
          />
```

8f. Substituir todo o `{sorted.map((c) => { ... })}` do `<tbody>` por:

```jsx
                {sorted.map((c) => {
                  const bloqueado = Boolean(c.emCarteira);
                  const marcado = !bloqueado && selecionados.has(c.codChamado);
                  const faltaUrgencia = marcado && !urgenciaDe(c);
                  const aberto = expandidos.has(c.codChamado);
                  return (
                    <Fragment key={c.codChamado}>
                      <tr className={`${marcado ? "carteira-linha-marcada" : ""} ${bloqueado ? "carteira-linha-bloqueada" : ""}`}>
                        <td className="carteira-celula-controles">
                          <button
                            type="button"
                            className="carteira-btn-expandir"
                            aria-expanded={aberto}
                            aria-label={aberto ? "Esconder descrição" : "Ver descrição"}
                            title={aberto ? "Esconder descrição" : "Ver descrição"}
                            onClick={() => alternarExpandido(c.codChamado)}
                          >
                            {aberto ? "▾" : "▸"}
                          </button>
                          <input type="checkbox" checked={marcado} disabled={bloqueado} onChange={() => alternar(c.codChamado)} />
                        </td>
                        <td>{c.codChamado}</td>
                        <td className="carteira-assunto-clicavel" onClick={() => alternarExpandido(c.codChamado)}>
                          {c.assunto}
                          {bloqueado && (
                            <span className="carteira-selo carteira-selo-emitida carteira-selo-inline">
                              Na {c.emCarteira.id} · {c.emCarteira.tecnico}
                            </span>
                          )}
                        </td>
                        <td>{c.especialidade ?? "—"}</td>
                        <td>
                          {c.status}
                          {c.status === STATUS_PECA_NA_LOJA && <span className="carteira-selo carteira-selo-peca carteira-selo-inline">peça na loja</span>}
                        </td>
                        <td>
                          <select
                            className={faltaUrgencia ? "carteira-campo-invalido" : ""}
                            value={urgenciaDe(c)}
                            disabled={bloqueado}
                            onChange={(e) => editar(c.codChamado, "urgencia", e.target.value)}
                          >
                            <option value="">—</option>
                            {URGENCIAS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="date"
                            value={prazoDe(c)}
                            disabled={bloqueado}
                            onChange={(e) => editar(c.codChamado, "prazo", e.target.value)}
                          />
                        </td>
                        <td className="num">{c.diasEmAberto ?? "—"}</td>
                      </tr>
                      {aberto && (
                        <tr className="carteira-linha-detalhe">
                          <td colSpan={8}>
                            <div className="carteira-detalhe">
                              <div className="carteira-detalhe-meta">
                                {c.dataCriacao && (
                                  <span>
                                    <strong>Aberto em:</strong> {formatBR(c.dataCriacao)}
                                  </span>
                                )}
                                {c.solicitante && (
                                  <span>
                                    <strong>Solicitante:</strong> {c.solicitante}
                                  </span>
                                )}
                                {c.ics?.length > 0 && (
                                  <span>
                                    <strong>Equipamento/IC:</strong> {c.ics.join(", ")}
                                  </span>
                                )}
                                {c.pessoaAtual && (
                                  <span>
                                    <strong>Com:</strong> {c.pessoaAtual}
                                  </span>
                                )}
                              </div>
                              <p className="carteira-detalhe-descricao">
                                {c.descricaoAbertura?.trim() || "Sem descrição de abertura."}
                              </p>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
```

- [ ] **Step 9: CSS**

Em `frontend/src/styles.css`, logo após a linha `.carteira-linha-bloqueada { opacity: 0.6; }`:

```css
.carteira-celula-controles { white-space: nowrap; }
.carteira-btn-expandir {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 0 6px 0 0;
}
.carteira-assunto-clicavel { cursor: pointer; }
.carteira-linha-detalhe td { background: rgba(42, 120, 214, 0.04); }
.carteira-detalhe { display: flex; flex-direction: column; gap: 6px; padding: 4px 8px; font-size: 12px; }
.carteira-detalhe-meta { display: flex; flex-wrap: wrap; gap: 16px; color: var(--text-secondary); }
.carteira-detalhe-descricao { margin: 0; white-space: pre-wrap; line-height: 1.45; }
```

- [ ] **Step 10: Verificar**

Run: `cd frontend && npm test && npm run build`
Expected: testes PASS e build OK.

- [ ] **Step 11: Commit**

```bash
git add frontend/package.json frontend/src/lib/carteiraBusca.js frontend/src/lib/carteiraBusca.test.js frontend/src/components/carteira frontend/src/pages/CarteiraTrabalho.jsx frontend/src/styles.css
git commit -m "feat: busca e descrição expandível na montagem da carteira; divide a página em componentes"
```

---

### Task 2: Impressão em A4 paisagem

**Files:**
- Modify: `frontend/src/styles.css` (`.carteira-folha`, larguras de coluna, `@media print`)
- Modify: `frontend/src/components/CarteiraImpressao.jsx:11`

**Interfaces:**
- Consumes: nada novo.
- Produces: folha com largura `297mm` (usada pela Task 6).

- [ ] **Step 1: Folha em paisagem**

Em `.carteira-folha` (styles.css), trocar:

```css
  width: 210mm;
  max-width: 100%;
  min-height: 297mm;
  margin: 0 auto;
  padding: 12mm;
```

por:

```css
  width: 297mm;
  max-width: 100%;
  min-height: 210mm;
  margin: 0 auto;
  padding: 10mm;
```

- [ ] **Step 2: Colunas mais largas**

Substituir as linhas de largura das colunas:

```css
.carteira-col-num { width: 22px; text-align: center; }
.carteira-col-urg { width: 90px; }
.carteira-col-prazo { width: 66px; white-space: nowrap; }
.carteira-col-servico { width: 260px; }
.carteira-col-hora { width: 80px; white-space: nowrap; color: #333; }
.carteira-col-sit { width: 96px; white-space: nowrap; }
```

E `.carteira-espaco-escrita { min-height: 60px; }` → `.carteira-espaco-escrita { min-height: 54px; }`.

- [ ] **Step 3: `@page` paisagem**

No `@media print`, trocar `@page { size: A4; margin: 12mm; }` por:

```css
  @page { size: A4 landscape; margin: 10mm; }
```

- [ ] **Step 4: Descrição mais longa**

Em `frontend/src/components/CarteiraImpressao.jsx`, trocar `const LIMITE_DESCRICAO = 220;` por `const LIMITE_DESCRICAO = 400;`.

- [ ] **Step 5: Verificar**

Run: `cd frontend && npm run build`
Expected: OK. Verificação manual: na tela, "Só pré-visualizar" mostra a folha deitada; Ctrl+P abre com orientação Paisagem já selecionada e a tabela cabe na largura.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/styles.css frontend/src/components/CarteiraImpressao.jsx
git commit -m "feat: imprime a carteira em A4 paisagem com descrição mais longa"
```

---

### Task 3: Backend da frota (serviço, regras puras e rotas)

**Files:**
- Create: `backend/src/services/frota.js`
- Create: `backend/src/services/frota.test.js`
- Create: `backend/src/routes/frota.js`
- Modify: `backend/src/index.js` (import do router e do `inicializar`)

**Interfaces:**
- Produces (em `services/frota.js`): `AREAS_FROTA`, `inicializar()`, `lerVeiculos(): Veiculo[]`, `veiculoPorId(id): Veiculo|null`, `comTravaFrota(fn)`, `inserirVeiculo(v)`, `substituirVeiculo(v)`, `removerVeiculo(id)`, `normalizarPlaca(texto): string`, `formatarPlaca(placa): string`, `proximoIdVeiculo(veiculos): string`, `validarVeiculo(dados, veiculos, idAtual?): string[]`, `montarVeiculo(dados, { id, agoraIso? }): Veiculo`, `editarVeiculo(atual, dados): Veiculo`, `veiculoJaUsado(id, carteiras): boolean`.
- `Veiculo = { id: "VEI-<n>", placa: "ABC1D23", modelo: string, area: "Manutenção"|"Engenharia"|"Ambas", ativo: boolean, criadoEm: ISO }`.
- Rotas: `GET /api/frota` → `{ veiculos: (Veiculo & { placaFormatada })[], areas }`; `POST /api/frota` (body `{placa, modelo, area, ativo?}`) → 201 Veiculo; `PUT /api/frota/:id` (body `{placa, modelo, area, ativo}`) → Veiculo; `DELETE /api/frota/:id` → `{ ok: true }`, 400 se já usado.

- [ ] **Step 1: Escrever os testes que falham**

`backend/src/services/frota.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  editarVeiculo,
  formatarPlaca,
  montarVeiculo,
  normalizarPlaca,
  proximoIdVeiculo,
  validarVeiculo,
  veiculoJaUsado,
} from "./frota.js";

test("normalizarPlaca: maiúsculas, sem espaço nem hífen", () => {
  assert.equal(normalizarPlaca(" abc-1234 "), "ABC1234");
  assert.equal(normalizarPlaca("abc 1d23"), "ABC1D23");
  assert.equal(normalizarPlaca(null), "");
});

test("formatarPlaca: hífen só no padrão antigo", () => {
  assert.equal(formatarPlaca("ABC1234"), "ABC-1234");
  assert.equal(formatarPlaca("ABC1D23"), "ABC1D23");
});

test("proximoIdVeiculo usa o maior número existente", () => {
  assert.equal(proximoIdVeiculo([]), "VEI-1");
  assert.equal(proximoIdVeiculo([{ id: "VEI-2" }, { id: "VEI-9" }, { id: "lixo" }]), "VEI-10");
});

test("validarVeiculo aceita padrão antigo e Mercosul", () => {
  assert.deepEqual(validarVeiculo({ placa: "abc-1234", modelo: "Strada", area: "Manutenção" }, []), []);
  assert.deepEqual(validarVeiculo({ placa: "ABC1D23", modelo: "Saveiro", area: "Ambas" }, []), []);
});

test("validarVeiculo aponta placa inválida, modelo vazio e área inválida", () => {
  const erros = validarVeiculo({ placa: "AB12", modelo: "  ", area: "Frota" }, []);
  assert.equal(erros.length, 3);
  assert.match(erros[0], /inválida/);
  assert.deepEqual(validarVeiculo(null, []), ["Corpo da requisição inválido"]);
  assert.match(validarVeiculo({ placa: "", modelo: "X", area: "Ambas" }, [])[0], /obrigatória/);
});

test("validarVeiculo recusa placa duplicada, mas não contra o próprio veículo", () => {
  const veiculos = [{ id: "VEI-1", placa: "ABC1234" }];
  assert.match(validarVeiculo({ placa: "abc-1234", modelo: "X", area: "Ambas" }, veiculos)[0], /já cadastrada/);
  assert.deepEqual(validarVeiculo({ placa: "ABC1234", modelo: "X", area: "Ambas" }, veiculos, "VEI-1"), []);
});

test("montarVeiculo normaliza e assume ativo; editarVeiculo preserva id e criadoEm", () => {
  const v = montarVeiculo({ placa: "abc-1234", modelo: " Strada ", area: "Manutenção" }, { id: "VEI-1", agoraIso: "2026-12-14T00:00:00.000Z" });
  assert.deepEqual(v, { id: "VEI-1", placa: "ABC1234", modelo: "Strada", area: "Manutenção", ativo: true, criadoEm: "2026-12-14T00:00:00.000Z" });
  const e = editarVeiculo(v, { placa: "XYZ9K87", modelo: "Saveiro", area: "Ambas", ativo: false });
  assert.equal(e.id, "VEI-1");
  assert.equal(e.criadoEm, v.criadoEm);
  assert.equal(e.placa, "XYZ9K87");
  assert.equal(e.ativo, false);
});

test("veiculoJaUsado olha o snapshot do veículo nas carteiras", () => {
  const carteiras = [{ id: "CT-1", veiculo: { id: "VEI-1" } }, { id: "CT-2", veiculo: null }, { id: "CT-3" }];
  assert.equal(veiculoJaUsado("VEI-1", carteiras), true);
  assert.equal(veiculoJaUsado("VEI-2", carteiras), false);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `cd backend && npm test`
Expected: FAIL — módulo `./frota.js` não encontrado.

- [ ] **Step 3: Implementar o serviço**

`backend/src/services/frota.js`:

```js
// backend/src/services/frota.js
// Frota de veículos da área (placa, modelo, área, ativo), cadastrada em Configurações e
// selecionada na Carteira de Trabalho. Um único blob em app_config, mesmo padrão de carteiras.js.
import { getSupabaseClient } from "./supabaseClient.js";

const CHAVE = "frota_veiculos";
const PADRAO = { veiculos: [] };
const PADRAO_PLACA = /^[A-Z]{3}\d[A-Z0-9]\d{2}$/;

export const AREAS_FROTA = ["Manutenção", "Engenharia", "Ambas"];

let cacheConfig = null;

export async function inicializar() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.from("app_config").select("payload").eq("key", CHAVE).maybeSingle();
  if (error) throw error;

  cacheConfig = data?.payload?.veiculos ? data.payload : PADRAO;
  return cacheConfig;
}

export function lerVeiculos() {
  return (cacheConfig ?? PADRAO).veiculos;
}

export function veiculoPorId(id) {
  return lerVeiculos().find((v) => v.id === id) ?? null;
}

async function salvarVeiculos(veiculos) {
  const payload = { veiculos };
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from("app_config")
    .upsert({ key: CHAVE, payload, updated_at: new Date().toISOString() });
  if (error) throw error;

  cacheConfig = payload;
  return veiculos;
}

// Fila de escrita: "ler blob -> alterar -> gravar" não pode intercalar entre requisições.
let fila = Promise.resolve();

export function comTravaFrota(fn) {
  const execucao = fila.then(fn, fn);
  fila = execucao.catch(() => {});
  return execucao;
}

export async function inserirVeiculo(veiculo) {
  await salvarVeiculos([...lerVeiculos(), veiculo]);
  return veiculo;
}

export async function substituirVeiculo(veiculoNovo) {
  await salvarVeiculos(lerVeiculos().map((v) => (v.id === veiculoNovo.id ? veiculoNovo : v)));
  return veiculoNovo;
}

export async function removerVeiculo(id) {
  await salvarVeiculos(lerVeiculos().filter((v) => v.id !== id));
}

// ---------------------------------------------------------------------------------------------
// Funções puras (testadas em frota.test.js)
// ---------------------------------------------------------------------------------------------

export function normalizarPlaca(texto) {
  return String(texto ?? "").toUpperCase().replace(/[\s-]/g, "");
}

export function formatarPlaca(placa) {
  return /^[A-Z]{3}\d{4}$/.test(placa) ? `${placa.slice(0, 3)}-${placa.slice(3)}` : placa;
}

export function proximoIdVeiculo(veiculos) {
  let maior = 0;
  for (const v of veiculos) {
    const m = /^VEI-(\d+)$/.exec(v.id ?? "");
    if (m && Number(m[1]) > maior) maior = Number(m[1]);
  }
  return `VEI-${maior + 1}`;
}

export function validarVeiculo(dados, veiculos, idAtual = null) {
  if (!dados || typeof dados !== "object") return ["Corpo da requisição inválido"];
  const erros = [];

  const placa = normalizarPlaca(dados.placa);
  if (!placa) erros.push("Placa é obrigatória");
  else if (!PADRAO_PLACA.test(placa)) erros.push(`Placa "${dados.placa}" inválida — use ABC-1234 ou ABC1D23`);
  else if (veiculos.some((v) => v.placa === placa && v.id !== idAtual)) erros.push(`Placa ${formatarPlaca(placa)} já cadastrada`);

  if (!String(dados.modelo ?? "").trim()) erros.push("Modelo é obrigatório");
  if (!AREAS_FROTA.includes(dados.area)) erros.push(`Área inválida — use ${AREAS_FROTA.join(", ")}`);

  return erros;
}

export function montarVeiculo(dados, { id, agoraIso = new Date().toISOString() }) {
  return {
    id,
    placa: normalizarPlaca(dados.placa),
    modelo: String(dados.modelo).trim(),
    area: dados.area,
    ativo: dados.ativo !== false,
    criadoEm: agoraIso,
  };
}

export function editarVeiculo(atual, dados) {
  return {
    ...atual,
    placa: normalizarPlaca(dados.placa),
    modelo: String(dados.modelo).trim(),
    area: dados.area,
    ativo: dados.ativo !== false,
  };
}

// Já usado = alguma carteira guarda o snapshot dele. Nesse caso só pode ser desativado.
export function veiculoJaUsado(id, carteiras) {
  return carteiras.some((c) => c.veiculo?.id === id);
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `cd backend && npm test`
Expected: PASS (todos, incluindo os 8 novos).

- [ ] **Step 5: Rotas**

`backend/src/routes/frota.js`:

```js
// backend/src/routes/frota.js
// Cadastro da frota (Configurações → Frota).
import { Router } from "express";
import { lerCarteiras } from "../services/carteiras.js";
import {
  AREAS_FROTA,
  comTravaFrota,
  editarVeiculo,
  formatarPlaca,
  inserirVeiculo,
  lerVeiculos,
  montarVeiculo,
  proximoIdVeiculo,
  removerVeiculo,
  substituirVeiculo,
  validarVeiculo,
  veiculoJaUsado,
  veiculoPorId,
} from "../services/frota.js";

export const frotaRouter = Router();

const comPlacaFormatada = (v) => ({ ...v, placaFormatada: formatarPlaca(v.placa) });

frotaRouter.get("/frota", (req, res) => {
  const veiculos = [...lerVeiculos()].sort((a, b) => a.placa.localeCompare(b.placa)).map(comPlacaFormatada);
  res.json({ veiculos, areas: AREAS_FROTA });
});

frotaRouter.post("/frota", async (req, res) => {
  try {
    const resultado = await comTravaFrota(async () => {
      const erros = validarVeiculo(req.body, lerVeiculos());
      if (erros.length > 0) return { status: 400, erro: erros.join("; ") };
      const veiculo = montarVeiculo(req.body, { id: proximoIdVeiculo(lerVeiculos()) });
      return { veiculo: await inserirVeiculo(veiculo) };
    });
    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.status(201).json(comPlacaFormatada(resultado.veiculo));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

frotaRouter.put("/frota/:id", async (req, res) => {
  try {
    const resultado = await comTravaFrota(async () => {
      const atual = veiculoPorId(req.params.id);
      if (!atual) return { status: 404, erro: `Veículo ${req.params.id} não encontrado` };
      const erros = validarVeiculo(req.body, lerVeiculos(), atual.id);
      if (erros.length > 0) return { status: 400, erro: erros.join("; ") };
      return { veiculo: await substituirVeiculo(editarVeiculo(atual, req.body)) };
    });
    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json(comPlacaFormatada(resultado.veiculo));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

frotaRouter.delete("/frota/:id", async (req, res) => {
  try {
    const resultado = await comTravaFrota(async () => {
      const atual = veiculoPorId(req.params.id);
      if (!atual) return { status: 404, erro: `Veículo ${req.params.id} não encontrado` };
      if (veiculoJaUsado(atual.id, lerCarteiras())) {
        return { status: 400, erro: "Veículo já usado em carteira — desative em vez de excluir" };
      }
      await removerVeiculo(atual.id);
      return { ok: true };
    });
    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});
```

- [ ] **Step 6: Registrar no `index.js`**

Em `backend/src/index.js`:
- Após `import { carteirasRouter } from "./routes/carteiras.js";` adicionar `import { frotaRouter } from "./routes/frota.js";`
- Após `import { inicializar as inicializarCarteiras } from "./services/carteiras.js";` adicionar `import { inicializar as inicializarFrota } from "./services/frota.js";`
- Após `app.use("/api", carteirasRouter);` adicionar `app.use("/api", frotaRouter);`
- No `Promise.all([...])`, após `inicializarCarteiras(),` adicionar `inicializarFrota(),`

- [ ] **Step 7: Verificar**

Run: `cd backend && npm test && node --check src/index.js && node --check src/routes/frota.js`
Expected: PASS, sem erro de sintaxe.

- [ ] **Step 8: Commit**

```bash
git add backend/src/services/frota.js backend/src/services/frota.test.js backend/src/routes/frota.js backend/src/index.js
git commit -m "feat: cadastro de frota (placa, modelo, área, ativo) no backend"
```

---

### Task 4: Backend da carteira — equipe, responsável, veículo e uso do veículo no dia

**Files:**
- Modify: `backend/src/services/carteiras.js`
- Modify: `backend/src/services/carteiras.test.js`
- Modify: `backend/src/routes/carteiras.js`

**Interfaces:**
- Consumes (Task 3): `lerVeiculos()`, `veiculoPorId(id)`, `formatarPlaca(placa)` de `services/frota.js`.
- Produces (em `services/carteiras.js`): `normalizarCarteira(c)` (aplicado em `lerCarteiras()`), `normalizarEntradaEquipe(dados) → { ...dados, equipe: string[], responsavel: string|null }`, `ehDevolvido(item): boolean`, `textoObservacaoItem(equipe: string[], observacao: string): string`, `usoDosVeiculos(carteiras, dataVisita: "YYYY-MM-DD", abertos: Set<codChamado>) → Map<veiculoId, {id, loja}[]>`, `validarNovaCarteira(dados, tecnicos, veiculos = [])` (agora valida equipe/responsável/veículo), `montarCarteira(dados, { id, grupo, chamadoPorCodigo, veiculo = null, agoraIso })`.
- Carteira normalizada: `{ ..., equipe: string[], responsavel: string, tecnico: <= responsavel>, veiculo: {id, placa, modelo}|null, emCampo: boolean }`.
- Em `routes/carteiras.js`: `codigosAbertos(chamados) → Set<CodChamado>`; rota `GET /api/carteiras/veiculos?dataVisita=YYYY-MM-DD` → `{ dataVisita, veiculos: (Veiculo & { placaFormatada, uso: {id, loja}[] })[] }`; `POST /api/carteiras` aceita `{ loja, equipe, responsavel, veiculoId?, dataVisita, orientacoes, itens }` (e continua aceitando o legado `{ tecnico }`).

- [ ] **Step 1: Escrever os testes que falham**

Em `backend/src/services/carteiras.test.js`:

1a. Trocar o bloco de import por:

```js
import {
  aplicarBaixa,
  chamadosEmCarteiraAberta,
  contarResultados,
  detectarDuplicidade,
  ehDevolvido,
  mesclarObservacao,
  montarCarteira,
  normalizarCarteira,
  normalizarEntradaEquipe,
  ordenarItensCarteira,
  proximoNumero,
  textoObservacaoItem,
  usoDosVeiculos,
  validarNovaCarteira,
} from "./carteiras.js";
```

1b. Substituir o teste `"validarNovaCarteira aponta técnico sem grupo, urgência inválida e lista vazia"` por:

```js
test("validarNovaCarteira aponta equipe vazia, data inválida e lista vazia", () => {
  const tecnicos = new Map([["Ana", "Elétrica"]]);
  assert.deepEqual(
    validarNovaCarteira(
      { loja: "Loja 1", equipe: ["Ana"], responsavel: "Ana", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Alta" }] },
      tecnicos
    ),
    []
  );
  const erros = validarNovaCarteira({ loja: "", equipe: [], responsavel: null, dataVisita: "15/12", itens: [] }, tecnicos);
  assert.deepEqual(erros, [
    "Loja é obrigatória",
    "Escolha ao menos um técnico",
    "Data da visita inválida",
    "Selecione ao menos uma atividade",
  ]);
  const errosItem = validarNovaCarteira(
    { loja: "L", equipe: ["Ana"], responsavel: "Ana", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Urgente" }] },
    tecnicos
  );
  assert.match(errosItem[0], /Urgência inválida/);
});

test("validarNovaCarteira valida membros, duplicidade e responsável da equipe", () => {
  const tecnicos = new Map([["Ana", "Elétrica"], ["João", "Civil"]]);
  const base = { loja: "L", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Alta" }] };
  assert.deepEqual(validarNovaCarteira({ ...base, equipe: ["Ana", "João"], responsavel: "João" }, tecnicos), []);
  assert.deepEqual(validarNovaCarteira({ ...base, equipe: ["Ana", "Zé"], responsavel: "Ana" }, tecnicos), [
    'Técnico "Zé" não existe no PCM ou não tem grupo definido',
  ]);
  assert.deepEqual(validarNovaCarteira({ ...base, equipe: ["Ana", "Ana"], responsavel: "Ana" }, tecnicos), [
    "Técnico Ana repetido na equipe",
  ]);
  assert.deepEqual(validarNovaCarteira({ ...base, equipe: ["Ana"], responsavel: "João" }, tecnicos), [
    "O responsável precisa fazer parte da equipe",
  ]);
});

test("validarNovaCarteira valida o veículo (existe e ativo); sem veículo é permitido", () => {
  const tecnicos = new Map([["Ana", "Elétrica"]]);
  const veiculos = [{ id: "VEI-1", ativo: true }, { id: "VEI-2", ativo: false }];
  const base = { loja: "L", equipe: ["Ana"], responsavel: "Ana", dataVisita: "2026-12-15", itens: [{ codChamado: "A", urgencia: "Alta" }] };
  assert.deepEqual(validarNovaCarteira({ ...base, veiculoId: "VEI-1" }, tecnicos, veiculos), []);
  assert.deepEqual(validarNovaCarteira({ ...base, veiculoId: null }, tecnicos, veiculos), []);
  assert.deepEqual(validarNovaCarteira({ ...base, veiculoId: "VEI-2" }, tecnicos, veiculos), ["Veículo VEI-2 está inativo"]);
  assert.deepEqual(validarNovaCarteira({ ...base, veiculoId: "VEI-9" }, tecnicos, veiculos), ["Veículo VEI-9 não encontrado"]);
});

test("normalizarEntradaEquipe aceita o formato antigo (tecnico) e o novo (equipe/responsavel)", () => {
  assert.deepEqual(normalizarEntradaEquipe({ loja: "L", tecnico: "Ana" }), { loja: "L", tecnico: "Ana", equipe: ["Ana"], responsavel: "Ana" });
  assert.deepEqual(normalizarEntradaEquipe({ equipe: ["Ana", "João"], responsavel: "João" }), { equipe: ["Ana", "João"], responsavel: "João" });
  assert.deepEqual(normalizarEntradaEquipe({ equipe: ["Ana"] }), { equipe: ["Ana"], responsavel: "Ana" });
  assert.deepEqual(normalizarEntradaEquipe({}), { equipe: [], responsavel: null });
});
```

1c. Substituir o teste `"montarCarteira usa a data da visita como prazo padrão e copia dados do chamado"` por:

```js
test("montarCarteira usa a data da visita como prazo padrão, grava equipe, responsável e snapshot do veículo", () => {
  const chamadoPorCodigo = new Map([["A", { Chave: 10, Assunto: "Ar-condicionado", especialidade: "Refrigeração", NomeStatus: "Peça Enviada para Loja" }]]);
  const carteira = montarCarteira(
    {
      loja: "Loja 1",
      equipe: ["Ana", "João"],
      responsavel: "Ana",
      dataVisita: "2026-12-15",
      orientacoes: " chegar cedo ",
      itens: [{ codChamado: "A", urgencia: "Alta" }],
    },
    {
      id: "CT-2026-0001",
      grupo: "Elétrica",
      chamadoPorCodigo,
      veiculo: { id: "VEI-1", placa: "ABC1234", modelo: "Strada", area: "Ambas", ativo: true },
      agoraIso: "2026-12-14T00:00:00.000Z",
    }
  );
  assert.equal(carteira.situacao, "Emitida");
  assert.equal(carteira.emCampo, false);
  assert.deepEqual(carteira.equipe, ["Ana", "João"]);
  assert.equal(carteira.responsavel, "Ana");
  assert.equal(carteira.tecnico, "Ana");
  assert.deepEqual(carteira.veiculo, { id: "VEI-1", placa: "ABC1234", modelo: "Strada" });
  assert.equal(carteira.orientacoes, "chegar cedo");
  assert.equal(carteira.itens[0].prazo, "2026-12-15");
  assert.equal(carteira.itens[0].statusNaEmissao, "Peça Enviada para Loja");
  assert.equal(carteira.itens[0].chave, 10);
  assert.equal(carteira.itens[0].resultado, null);
  assert.equal(carteira.itens[0].devolvidoEm, null);
});

test("montarCarteira sem veículo grava null", () => {
  const carteira = montarCarteira(
    { loja: "L", equipe: ["Ana"], responsavel: "Ana", dataVisita: "2026-12-15", itens: [] },
    { id: "CT-2026-0002", grupo: "Elétrica", chamadoPorCodigo: new Map() }
  );
  assert.equal(carteira.veiculo, null);
});
```

1d. Adicionar ao fim do arquivo:

```js
test("normalizarCarteira converte o formato antigo e preserva o novo", () => {
  const antiga = normalizarCarteira({ id: "CT-1", tecnico: "Ana", situacao: "Em campo", itens: [] });
  assert.deepEqual(antiga.equipe, ["Ana"]);
  assert.equal(antiga.responsavel, "Ana");
  assert.equal(antiga.tecnico, "Ana");
  assert.equal(antiga.veiculo, null);
  assert.equal(antiga.emCampo, true);

  const emitida = normalizarCarteira({ id: "CT-2", tecnico: "Bia", situacao: "Emitida", itens: [] });
  assert.equal(emitida.emCampo, false);

  const nova = normalizarCarteira({ id: "CT-3", equipe: ["Ana", "João"], responsavel: "João", veiculo: { id: "VEI-1" }, emCampo: false, itens: [] });
  assert.equal(nova.tecnico, "João");
  assert.deepEqual(nova.veiculo, { id: "VEI-1" });
  assert.equal(nova.emCampo, false);
});

test("ehDevolvido: Pendente e Não executado", () => {
  assert.equal(ehDevolvido({ resultado: "Pendente" }), true);
  assert.equal(ehDevolvido({ resultado: "Não executado" }), true);
  assert.equal(ehDevolvido({ resultado: "Concluído" }), false);
  assert.equal(ehDevolvido({ resultado: null }), false);
});

test("textoObservacaoItem cita a equipe só quando há 2+ técnicos", () => {
  assert.equal(textoObservacaoItem(["Ana"], "levar escada"), "levar escada");
  assert.equal(textoObservacaoItem(["Ana", "João"], ""), "Equipe: Ana, João");
  assert.equal(textoObservacaoItem(["Ana", "João"], " levar escada "), "Equipe: Ana, João · levar escada");
  assert.equal(textoObservacaoItem(["Ana"], undefined), "");
});

test("usoDosVeiculos: mesma data, só carteiras com item ativo ainda aberto no Desk", () => {
  const abertos = new Set(["A", "B", "D"]);
  const carteiras = [
    { id: "CT-1", loja: "Loja 1", dataVisita: "2026-12-15", veiculo: { id: "VEI-1" }, itens: [item("A")] },
    { id: "CT-2", loja: "Loja 2", dataVisita: "2026-12-15", veiculo: { id: "VEI-1" }, itens: [item("B")] },
    { id: "CT-3", loja: "Loja 3", dataVisita: "2026-12-16", veiculo: { id: "VEI-1" }, itens: [item("D")] },
    { id: "CT-4", loja: "Loja 4", dataVisita: "2026-12-15", veiculo: { id: "VEI-2" }, itens: [item("C")] },
    { id: "CT-5", loja: "Loja 5", dataVisita: "2026-12-15", veiculo: { id: "VEI-3" }, itens: [item("D", { resultado: "Pendente" })] },
    { id: "CT-6", loja: "Loja 6", dataVisita: "2026-12-15", veiculo: null, itens: [item("A")] },
  ];
  const uso = usoDosVeiculos(carteiras, "2026-12-15", abertos);
  assert.deepEqual(uso.get("VEI-1"), [{ id: "CT-1", loja: "Loja 1" }, { id: "CT-2", loja: "Loja 2" }]);
  assert.equal(uso.has("VEI-2"), false, "CT-4 já concluída (C não está aberto)");
  assert.equal(uso.has("VEI-3"), false, "CT-5 só tem item devolvido");
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `cd backend && npm test`
Expected: FAIL — `normalizarCarteira`, `normalizarEntradaEquipe`, `ehDevolvido`, `textoObservacaoItem`, `usoDosVeiculos` não exportados.

- [ ] **Step 3: Implementar no serviço**

Em `backend/src/services/carteiras.js`:

3a. Substituir `lerCarteiras` por:

```js
export function lerCarteiras() {
  return (cacheConfig ?? PADRAO).carteiras.map(normalizarCarteira);
}
```

3b. Logo após o bloco de comentário `// Funções puras (testadas em carteiras.test.js)`, adicionar:

```js
// Carteiras antigas tinham um só `tecnico` e `situacao` gravada ("Emitida"/"Em campo"/"Baixada").
// Na leitura, todas viram o formato novo: equipe + responsável + veículo + emCampo. `tecnico`
// continua existindo (= responsável) para quem ainda lê esse campo.
export function normalizarCarteira(c) {
  const equipe = Array.isArray(c.equipe) && c.equipe.length > 0 ? c.equipe : c.tecnico ? [c.tecnico] : [];
  const responsavel = c.responsavel ?? c.tecnico ?? equipe[0] ?? null;
  return {
    ...c,
    equipe,
    responsavel,
    tecnico: responsavel,
    veiculo: c.veiculo ?? null,
    emCampo: typeof c.emCampo === "boolean" ? c.emCampo : c.situacao === "Em campo",
  };
}

// Corpo do POST: aceita o formato novo ({ equipe, responsavel }) e o antigo ({ tecnico }).
export function normalizarEntradaEquipe(dados) {
  const equipe = Array.isArray(dados?.equipe) ? dados.equipe : dados?.tecnico ? [dados.tecnico] : [];
  const responsavel = dados?.responsavel ?? dados?.tecnico ?? equipe[0] ?? null;
  return { ...dados, equipe, responsavel };
}

// Item "devolvido": a baixa registrou que não foi feito — o chamado fica livre para outra carteira.
export function ehDevolvido(item) {
  return item.resultado === "Pendente" || item.resultado === "Não executado";
}

// Texto que vai para a observação do PCM (com a marcação [CT-xxxx] aplicada por mesclarObservacao).
export function textoObservacaoItem(equipe, observacao) {
  const partes = [];
  if (equipe.length > 1) partes.push(`Equipe: ${equipe.join(", ")}`);
  const obs = (observacao ?? "").trim();
  if (obs) partes.push(obs);
  return partes.join(" · ");
}

// veiculoId -> [{ id, loja }] das carteiras na data com algum item ativo (não devolvido) cujo
// chamado ainda está aberto no Desk — ou seja, carteiras ainda não concluídas.
export function usoDosVeiculos(carteiras, dataVisita, abertos) {
  const uso = new Map();
  for (const c of carteiras) {
    if (!c.veiculo?.id || c.dataVisita !== dataVisita) continue;
    const ativa = c.itens.some((i) => !ehDevolvido(i) && abertos.has(i.codChamado));
    if (!ativa) continue;
    const lista = uso.get(c.veiculo.id) ?? [];
    lista.push({ id: c.id, loja: c.loja });
    uso.set(c.veiculo.id, lista);
  }
  return uso;
}
```

3c. Substituir `validarNovaCarteira` inteira por:

```js
// Valida o corpo do POST (já passado por normalizarEntradaEquipe). `tecnicos` = Map<pessoa, grupo>
// do PCM; `veiculos` = frota cadastrada. Devolve lista de erros (vazia = ok).
export function validarNovaCarteira(dados, tecnicos, veiculos = []) {
  const erros = [];
  if (!dados || typeof dados !== "object") return ["Corpo da requisição inválido"];

  if (!dados.loja || !String(dados.loja).trim()) erros.push("Loja é obrigatória");

  const equipe = Array.isArray(dados.equipe) ? dados.equipe : [];
  if (equipe.length === 0) erros.push("Escolha ao menos um técnico");
  const vistosEquipe = new Set();
  for (const pessoa of equipe) {
    if (vistosEquipe.has(pessoa)) erros.push(`Técnico ${pessoa} repetido na equipe`);
    vistosEquipe.add(pessoa);
    if (!tecnicos.get(pessoa)) erros.push(`Técnico "${pessoa}" não existe no PCM ou não tem grupo definido`);
  }
  if (equipe.length > 0 && !equipe.includes(dados.responsavel)) erros.push("O responsável precisa fazer parte da equipe");

  if (dados.veiculoId) {
    const veiculo = veiculos.find((v) => v.id === dados.veiculoId);
    if (!veiculo) erros.push(`Veículo ${dados.veiculoId} não encontrado`);
    else if (!veiculo.ativo) erros.push(`Veículo ${dados.veiculoId} está inativo`);
  }

  if (!dados.dataVisita || !/^\d{4}-\d{2}-\d{2}$/.test(dados.dataVisita)) erros.push("Data da visita inválida");

  const itens = Array.isArray(dados.itens) ? dados.itens : [];
  if (itens.length === 0) erros.push("Selecione ao menos uma atividade");

  const vistos = new Set();
  for (const item of itens) {
    if (!item?.codChamado) {
      erros.push("Item sem código de chamado");
      continue;
    }
    if (vistos.has(item.codChamado)) erros.push(`Chamado ${item.codChamado} repetido na carteira`);
    vistos.add(item.codChamado);
    if (!URGENCIAS_CARTEIRA.includes(item.urgencia)) erros.push(`Urgência inválida no chamado ${item.codChamado}`);
    if (item.prazo && !/^\d{4}-\d{2}-\d{2}$/.test(item.prazo)) erros.push(`Prazo inválido no chamado ${item.codChamado}`);
  }

  return erros;
}
```

3d. Substituir `montarCarteira` inteira por:

```js
// Monta o objeto da carteira (sem I/O). `chamadoPorCodigo` = Map<codChamado, chamado enriquecido>;
// `veiculo` = registro da frota (guardamos só o snapshot id/placa/modelo).
export function montarCarteira(dados, { id, grupo, chamadoPorCodigo, veiculo = null, agoraIso = new Date().toISOString() }) {
  return {
    id,
    loja: dados.loja,
    uf: dados.uf ?? null,
    equipe: [...dados.equipe],
    responsavel: dados.responsavel,
    tecnico: dados.responsavel,
    grupo,
    veiculo: veiculo ? { id: veiculo.id, placa: veiculo.placa, modelo: veiculo.modelo } : null,
    dataVisita: dados.dataVisita,
    orientacoes: (dados.orientacoes ?? "").trim(),
    situacao: "Emitida",
    emCampo: false,
    criadaEm: agoraIso,
    baixadaEm: null,
    itens: dados.itens.map((item) => {
      const chamado = chamadoPorCodigo.get(item.codChamado);
      return {
        codChamado: item.codChamado,
        chave: chamado?.Chave ?? null,
        assunto: chamado?.Assunto ?? "",
        especialidade: chamado?.especialidade ?? null,
        statusNaEmissao: chamado?.NomeStatus ?? null,
        urgencia: item.urgencia,
        prazo: item.prazo || dados.dataVisita,
        observacao: (item.observacao ?? "").trim(),
        resultado: null,
        motivo: "",
        devolvidoEm: null,
      };
    }),
  };
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `cd backend && npm test`
Expected: PASS (todos; os testes antigos de `chamadosEmCarteiraAberta`/`aplicarBaixa` continuam passando nesta task).

- [ ] **Step 5: Rotas**

Em `backend/src/routes/carteiras.js`:

5a. Imports: adicionar `import { formatarPlaca, lerVeiculos, veiculoPorId } from "../services/frota.js";` e, no import de `../services/carteiras.js`, acrescentar `normalizarEntradaEquipe`, `textoObservacaoItem`, `usoDosVeiculos`.

5b. Logo após a função `chamadosAbertos`, adicionar:

```js
// CodChamado de todo chamado ainda aberto no Desk (não finalizado, não cancelado). Chamado que
// sumiu da base também conta como não aberto.
function codigosAbertos(chamados) {
  return new Set(chamadosAbertos(chamados).map((c) => c.CodChamado));
}
```

5c. Logo **antes** de `carteirasRouter.get("/carteiras", ...)` (precisa vir antes de `/carteiras/:id`), adicionar:

```js
carteirasRouter.get("/carteiras/veiculos", async (req, res) => {
  try {
    const { dataVisita } = req.query;
    if (dataVisita && !/^\d{4}-\d{2}-\d{2}$/.test(dataVisita)) {
      res.status(400).json({ erro: "dataVisita inválida (use AAAA-MM-DD)" });
      return;
    }
    const { chamados } = await carregarChamadosEnriquecidos({});
    const uso = dataVisita ? usoDosVeiculos(lerCarteiras(), dataVisita, codigosAbertos(chamados)) : new Map();
    const veiculos = [...lerVeiculos()]
      .sort((a, b) => a.placa.localeCompare(b.placa))
      .map((v) => ({ ...v, placaFormatada: formatarPlaca(v.placa), uso: uso.get(v.id) ?? [] }));
    res.json({ dataVisita: dataVisita ?? null, veiculos });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});
```

5d. No `POST /carteiras`, substituir o começo do `try` até a validação:

```js
    const dados = normalizarEntradaEquipe(req.body);
    const tecnicos = listarPessoasGrupo();
    const erros = validarNovaCarteira(dados, tecnicos, lerVeiculos());
```

5e. Dentro do `comTrava` do POST, substituir as linhas de `const grupo = ...` até `const carteira = montarCarteira(...)` por:

```js
      const id = proximoNumero(lerCarteiras(), new Date().getFullYear());
      const grupo = tecnicos.get(dados.responsavel);
      const uf = porCodigo.get(dados.itens[0].codChamado)?.uf ?? null;
      const veiculo = dados.veiculoId ? veiculoPorId(dados.veiculoId) : null;
      const carteira = montarCarteira({ ...dados, uf }, { id, grupo, chamadoPorCodigo: porCodigo, veiculo });
```

(remover a antiga linha `const id = proximoNumero(...)` duplicada, se houver).

5f. No laço que grava no PCM, substituir o `salvarAtribuicao(...)` por:

```js
        await salvarAtribuicao(item.codChamado, {
          pessoa: carteira.responsavel,
          grupo,
          urgencia: item.urgencia,
          dataPrevistaSolucao: item.prazo,
          observacao: mesclarObservacao(efetiva.observacao, id, textoObservacaoItem(carteira.equipe, item.observacao)),
        });
```

5g. No 409 do POST, a mensagem continua usando `d.tecnico` (que agora é o responsável) — sem mudança.

- [ ] **Step 6: Verificar**

Run: `cd backend && npm test && node --check src/routes/carteiras.js`
Expected: PASS. Conferir no arquivo que `carteirasRouter.get("/carteiras/veiculos"` aparece **antes** de `carteirasRouter.get("/carteiras/:id"`.

- [ ] **Step 7: Commit**

```bash
git add backend/src/services/carteiras.js backend/src/services/carteiras.test.js backend/src/routes/carteiras.js
git commit -m "feat: carteira com equipe, responsável e veículo; uso do veículo por data"
```

---

### Task 5: Configurações → Frota (frontend)

**Files:**
- Modify: `frontend/src/api.js` (após `excluirCarteira`)
- Create: `frontend/src/pages/ConfiguracaoFrota.jsx`
- Modify: `frontend/src/pages/Configuracoes.jsx`
- Modify: `frontend/src/styles.css` (fim do bloco da carteira, antes de `/* A folha é sempre "papel"`)

**Interfaces:**
- Consumes (Tasks 3–4): `GET/POST/PUT/DELETE /api/frota`, `GET /api/carteiras/veiculos?dataVisita=`.
- Produces (em `api.js`): `fetchFrota()`, `criarVeiculo(dados)`, `atualizarVeiculo(id, dados)`, `excluirVeiculo(id)`, `fetchCarteiraVeiculos(dataVisita)`.

- [ ] **Step 1: Funções de API**

Em `frontend/src/api.js`, após `excluirCarteira`:

```js
export function fetchCarteiraVeiculos(dataVisita) {
  return getJson("/api/carteiras/veiculos", { dataVisita });
}

// Frota (Configurações → Frota)
export function fetchFrota() {
  return getJson("/api/frota", {});
}

export async function criarVeiculo(dados) {
  return enviarJson("/api/frota", "POST", dados, "Falha ao cadastrar veículo");
}

export async function atualizarVeiculo(id, dados) {
  return enviarJson(`/api/frota/${encodeURIComponent(id)}`, "PUT", dados, "Falha ao atualizar veículo");
}

export async function excluirVeiculo(id) {
  return enviarJson(`/api/frota/${encodeURIComponent(id)}`, "DELETE", undefined, "Falha ao excluir veículo");
}
```

- [ ] **Step 2: Página da frota**

`frontend/src/pages/ConfiguracaoFrota.jsx`:

```jsx
// frontend/src/pages/ConfiguracaoFrota.jsx
// Configurações → Frota: cadastro dos veículos da área (placa, modelo, área, ativo) que podem ser
// escolhidos na programação da Carteira de Trabalho. Mostra também onde cada carro está hoje.
import { useEffect, useState } from "react";
import { atualizarVeiculo, criarVeiculo, excluirVeiculo, fetchCarteiraVeiculos, fetchFrota } from "../api.js";
import { formatISO } from "../lib/datas.js";

const NOVO = { placa: "", modelo: "", area: "Manutenção" };

export default function ConfiguracaoFrota() {
  const [state, setState] = useState({ status: "loading", veiculos: [], areas: [], error: null });
  const [usoHoje, setUsoHoje] = useState(new Map());
  const [novo, setNovo] = useState(NOVO);
  const [edicao, setEdicao] = useState(null); // { id, placa, modelo, area, ativo }
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(null);

  async function carregar() {
    try {
      const [{ veiculos, areas }, uso] = await Promise.all([
        fetchFrota(),
        fetchCarteiraVeiculos(formatISO(new Date())).catch(() => ({ veiculos: [] })),
      ]);
      setState({ status: "ready", veiculos, areas, error: null });
      setUsoHoje(new Map(uso.veiculos.map((v) => [v.id, v.uso])));
    } catch (error) {
      setState({ status: "error", veiculos: [], areas: [], error: error.message });
    }
  }

  useEffect(() => {
    carregar();
  }, []);

  async function executar(fn) {
    setErro(null);
    setOcupado(true);
    try {
      await fn();
      await carregar();
      return true;
    } catch (error) {
      setErro(error.message);
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function adicionar(e) {
    e.preventDefault();
    const ok = await executar(() => criarVeiculo(novo));
    if (ok) setNovo(NOVO);
  }

  async function salvarEdicao() {
    const { id, ...dados } = edicao;
    const ok = await executar(() => atualizarVeiculo(id, dados));
    if (ok) setEdicao(null);
  }

  const alternarAtivo = (v) =>
    executar(() => atualizarVeiculo(v.id, { placa: v.placa, modelo: v.modelo, area: v.area, ativo: !v.ativo }));

  async function excluir(id) {
    const ok = await executar(() => excluirVeiculo(id));
    if (ok) setConfirmandoExclusao(null);
  }

  const areas = state.areas.length > 0 ? state.areas : ["Manutenção", "Engenharia", "Ambas"];
  const ativos = state.veiculos.filter((v) => v.ativo).length;

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Frota</h2>
          <p className="subtitle">
            Veículos disponíveis para a programação das carteiras. {ativos} ativo(s) de {state.veiculos.length}.
          </p>
        </div>
      </div>

      <form className="filter-bar frota-form" onSubmit={adicionar}>
        <input
          className="search-input"
          placeholder="Placa (ABC-1234 ou ABC1D23)"
          value={novo.placa}
          onChange={(e) => setNovo({ ...novo, placa: e.target.value })}
        />
        <input
          className="search-input"
          placeholder="Modelo (ex.: Fiat Strada)"
          value={novo.modelo}
          onChange={(e) => setNovo({ ...novo, modelo: e.target.value })}
        />
        <select value={novo.area} onChange={(e) => setNovo({ ...novo, area: e.target.value })}>
          {areas.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <button type="submit" className="carteira-btn-primario" disabled={ocupado || !novo.placa.trim() || !novo.modelo.trim()}>
          Adicionar veículo
        </button>
      </form>

      {erro && <div className="state-banner error">{erro}</div>}
      {state.status === "error" && <div className="state-banner error">Erro ao carregar a frota: {state.error}</div>}
      {state.status === "loading" && <p className="subtitle">Carregando frota...</p>}

      {state.status === "ready" && (
        <div className="panel full-width">
          <table>
            <thead>
              <tr>
                <th>Placa</th>
                <th>Modelo</th>
                <th>Área</th>
                <th>Ativo</th>
                <th>Hoje</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {state.veiculos.map((v) => {
                const editando = edicao?.id === v.id;
                const uso = usoHoje.get(v.id) ?? [];
                return (
                  <tr key={v.id} className={v.ativo ? "" : "carteira-linha-bloqueada"}>
                    <td>
                      {editando ? (
                        <input className="search-input" value={edicao.placa} onChange={(e) => setEdicao({ ...edicao, placa: e.target.value })} />
                      ) : (
                        <strong>{v.placaFormatada}</strong>
                      )}
                    </td>
                    <td>
                      {editando ? (
                        <input className="search-input" value={edicao.modelo} onChange={(e) => setEdicao({ ...edicao, modelo: e.target.value })} />
                      ) : (
                        v.modelo
                      )}
                    </td>
                    <td>
                      {editando ? (
                        <select value={edicao.area} onChange={(e) => setEdicao({ ...edicao, area: e.target.value })}>
                          {areas.map((a) => (
                            <option key={a} value={a}>
                              {a}
                            </option>
                          ))}
                        </select>
                      ) : (
                        v.area
                      )}
                    </td>
                    <td>
                      <input type="checkbox" checked={v.ativo} disabled={ocupado || editando} onChange={() => alternarAtivo(v)} />
                    </td>
                    <td>{uso.length > 0 ? uso.map((u) => `${u.id} · ${u.loja}`).join(", ") : <span className="meta">livre</span>}</td>
                    <td className="carteira-acoes">
                      {editando ? (
                        <>
                          <button type="button" className="carteira-btn-primario" onClick={salvarEdicao} disabled={ocupado}>
                            Salvar
                          </button>
                          <button type="button" className="refresh-btn" onClick={() => setEdicao(null)}>
                            Cancelar
                          </button>
                        </>
                      ) : confirmandoExclusao === v.id ? (
                        <>
                          <span className="meta">Excluir {v.placaFormatada}?</span>
                          <button type="button" className="carteira-btn-perigo" onClick={() => excluir(v.id)} disabled={ocupado}>
                            Sim, excluir
                          </button>
                          <button type="button" className="refresh-btn" onClick={() => setConfirmandoExclusao(null)}>
                            Não
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="refresh-btn"
                            onClick={() => setEdicao({ id: v.id, placa: v.placaFormatada, modelo: v.modelo, area: v.area, ativo: v.ativo })}
                          >
                            Editar
                          </button>
                          <button type="button" className="carteira-btn-perigo" onClick={() => setConfirmandoExclusao(v.id)}>
                            Excluir
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {state.veiculos.length === 0 && (
                <tr>
                  <td colSpan={6} className="meta">
                    Nenhum veículo cadastrado ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="meta">Veículo já usado em carteira não pode ser excluído — desmarque "Ativo" para tirá-lo da programação.</p>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Aba em Configurações**

`frontend/src/pages/Configuracoes.jsx` — substituir o arquivo:

```jsx
import { useState } from "react";
import { SubTabs } from "../components/SubTabs.jsx";
import ConfiguracaoStatus from "./ConfiguracaoStatus.jsx";
import ConfiguracaoEquipamentos from "./ConfiguracaoEquipamentos.jsx";
import ConfiguracaoFrota from "./ConfiguracaoFrota.jsx";

const ABAS = [
  { value: "status", label: "Status" },
  { value: "equipamentos", label: "Equipamentos" },
  { value: "frota", label: "Frota" },
];

export default function Configuracoes() {
  const [aba, setAba] = useState("status");

  return (
    <div>
      <SubTabs options={ABAS} active={aba} onChange={setAba} />
      {aba === "status" && <ConfiguracaoStatus />}
      {aba === "equipamentos" && <ConfiguracaoEquipamentos />}
      {aba === "frota" && <ConfiguracaoFrota />}
    </div>
  );
}
```

- [ ] **Step 4: CSS**

Em `frontend/src/styles.css`, antes do comentário `/* A folha é sempre "papel"`:

```css
.frota-form { flex-wrap: wrap; }
.frota-form .search-input { min-width: 200px; }
```

- [ ] **Step 5: Verificar**

Run: `cd frontend && npm test && npm run build`
Expected: OK. Manual: Configurações → Frota → cadastrar "abc-1234 / Strada" aparece como `ABC-1234`; cadastrar a mesma placa de novo mostra "já cadastrada"; desmarcar Ativo deixa a linha esmaecida.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/api.js frontend/src/pages/ConfiguracaoFrota.jsx frontend/src/pages/Configuracoes.jsx frontend/src/styles.css
git commit -m "feat: aba Frota em Configurações para cadastrar os veículos da área"
```

---

### Task 6: Nova carteira com equipe e veículo + cabeçalho da impressão

**Files:**
- Create: `frontend/src/lib/carteiraProgramacao.js`
- Create: `frontend/src/lib/carteiraProgramacao.test.js`
- Create: `frontend/src/components/carteira/SeletorEquipe.jsx`
- Create: `frontend/src/components/carteira/SeletorVeiculo.jsx`
- Modify: `frontend/src/components/carteira/NovaCarteira.jsx`
- Modify: `frontend/src/components/CarteiraImpressao.jsx`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- Consumes: `fetchCarteiraVeiculos(dataVisita)` (Task 5) → `{ veiculos: [{ id, placa, placaFormatada, modelo, area, ativo, uso: [{id, loja}] }] }`; `POST /api/carteiras` com `{ loja, equipe, responsavel, veiculoId, dataVisita, orientacoes, itens }` (Task 4); `normalizarTexto` (Task 1).
- Produces (em `lib/carteiraProgramacao.js`): `alternarMembro({equipe, responsavel}, pessoa) → {equipe, responsavel}`, `definirResponsavel({equipe, responsavel}, pessoa) → {equipe, responsavel}`, `formatarPlaca(placa) → string`, `rotuloVeiculo(v) → string`, `equipeDaCarteira(carteira) → { equipe: string[], responsavel: string|null }`.

- [ ] **Step 1: Testes que falham**

`frontend/src/lib/carteiraProgramacao.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { alternarMembro, definirResponsavel, equipeDaCarteira, formatarPlaca, rotuloVeiculo } from "./carteiraProgramacao.js";

test("alternarMembro: o primeiro marcado vira responsável", () => {
  assert.deepEqual(alternarMembro({ equipe: [], responsavel: "" }, "Ana"), { equipe: ["Ana"], responsavel: "Ana" });
});

test("alternarMembro: adicionar mais não troca o responsável", () => {
  assert.deepEqual(alternarMembro({ equipe: ["Ana"], responsavel: "Ana" }, "João"), { equipe: ["Ana", "João"], responsavel: "Ana" });
});

test("alternarMembro: tirar o responsável passa para o próximo (ou vazio)", () => {
  assert.deepEqual(alternarMembro({ equipe: ["Ana", "João"], responsavel: "Ana" }, "Ana"), { equipe: ["João"], responsavel: "João" });
  assert.deepEqual(alternarMembro({ equipe: ["Ana"], responsavel: "Ana" }, "Ana"), { equipe: [], responsavel: "" });
});

test("definirResponsavel inclui a pessoa na equipe se faltava", () => {
  assert.deepEqual(definirResponsavel({ equipe: ["Ana"], responsavel: "Ana" }, "João"), { equipe: ["Ana", "João"], responsavel: "João" });
  assert.deepEqual(definirResponsavel({ equipe: ["Ana", "João"], responsavel: "Ana" }, "João"), { equipe: ["Ana", "João"], responsavel: "João" });
});

test("formatarPlaca: hífen só no padrão antigo; vazio vira vazio", () => {
  assert.equal(formatarPlaca("ABC1234"), "ABC-1234");
  assert.equal(formatarPlaca("ABC1D23"), "ABC1D23");
  assert.equal(formatarPlaca(null), "");
});

test("rotuloVeiculo mostra livre ou onde está em uso", () => {
  assert.equal(rotuloVeiculo({ placaFormatada: "ABC-1234", modelo: "Strada", uso: [] }), "ABC-1234 · Strada — livre");
  assert.equal(
    rotuloVeiculo({ placaFormatada: "ABC1D23", modelo: "Saveiro", uso: [{ id: "CT-2026-0011", loja: "Loja Y" }] }),
    "ABC1D23 · Saveiro — em uso: CT-2026-0011 (Loja Y)"
  );
});

test("equipeDaCarteira lida com carteira antiga (só tecnico)", () => {
  assert.deepEqual(equipeDaCarteira({ tecnico: "Ana" }), { equipe: ["Ana"], responsavel: "Ana" });
  assert.deepEqual(equipeDaCarteira({ equipe: ["Ana", "João"], responsavel: "João", tecnico: "João" }), { equipe: ["Ana", "João"], responsavel: "João" });
  assert.deepEqual(equipeDaCarteira({}), { equipe: [], responsavel: null });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `cd frontend && npm test`
Expected: FAIL — `carteiraProgramacao.js` não existe.

- [ ] **Step 3: Implementar**

`frontend/src/lib/carteiraProgramacao.js`:

```js
// frontend/src/lib/carteiraProgramacao.js
// Regras puras da programação da carteira: equipe com responsável e rótulos do veículo.

export function alternarMembro({ equipe, responsavel }, pessoa) {
  const novaEquipe = equipe.includes(pessoa) ? equipe.filter((p) => p !== pessoa) : [...equipe, pessoa];
  const novoResponsavel = novaEquipe.includes(responsavel) ? responsavel : novaEquipe[0] ?? "";
  return { equipe: novaEquipe, responsavel: novoResponsavel };
}

export function definirResponsavel({ equipe }, pessoa) {
  return { equipe: equipe.includes(pessoa) ? equipe : [...equipe, pessoa], responsavel: pessoa };
}

export function formatarPlaca(placa) {
  if (!placa) return "";
  return /^[A-Z]{3}\d{4}$/.test(placa) ? `${placa.slice(0, 3)}-${placa.slice(3)}` : placa;
}

export function rotuloVeiculo(veiculo) {
  const base = `${veiculo.placaFormatada} · ${veiculo.modelo}`;
  if (!veiculo.uso || veiculo.uso.length === 0) return `${base} — livre`;
  return `${base} — em uso: ${veiculo.uso.map((u) => `${u.id} (${u.loja})`).join(", ")}`;
}

// Carteiras antigas só têm `tecnico`.
export function equipeDaCarteira(carteira) {
  const equipe = carteira.equipe?.length ? carteira.equipe : carteira.tecnico ? [carteira.tecnico] : [];
  return { equipe, responsavel: carteira.responsavel ?? carteira.tecnico ?? equipe[0] ?? null };
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `cd frontend && npm test`
Expected: PASS.

- [ ] **Step 5: `SeletorEquipe.jsx`**

```jsx
// frontend/src/components/carteira/SeletorEquipe.jsx
// Escolha dos técnicos da carteira (1 ou mais) com ★ para o responsável — quem vai para o PCM.
import { useState } from "react";
import { normalizarTexto } from "../../lib/carteiraBusca.js";
import { alternarMembro, definirResponsavel } from "../../lib/carteiraProgramacao.js";

export function SeletorEquipe({ tecnicos, valor, onChange }) {
  const [filtro, setFiltro] = useState("");
  const { equipe, responsavel } = valor;
  const termo = normalizarTexto(filtro).trim();
  const visiveis = tecnicos.filter((t) => !termo || equipe.includes(t.pessoa) || normalizarTexto(t.pessoa).includes(termo));

  return (
    <div className="carteira-equipe">
      <input type="search" className="search-input" placeholder="Filtrar técnico..." value={filtro} onChange={(e) => setFiltro(e.target.value)} />
      <div className="carteira-equipe-lista">
        {visiveis.map((t) => {
          const marcado = equipe.includes(t.pessoa);
          const ehResponsavel = responsavel === t.pessoa;
          return (
            <div key={t.pessoa} className={`carteira-equipe-item ${marcado ? "marcado" : ""}`}>
              <label>
                <input type="checkbox" checked={marcado} onChange={() => onChange(alternarMembro(valor, t.pessoa))} />
                {t.pessoa} <span className="meta">({t.grupo})</span>
              </label>
              <button
                type="button"
                className={`carteira-btn-estrela ${ehResponsavel ? "ativa" : ""}`}
                title={ehResponsavel ? "Responsável" : "Marcar como responsável"}
                aria-pressed={ehResponsavel}
                onClick={() => onChange(definirResponsavel(valor, t.pessoa))}
              >
                {ehResponsavel ? "★" : "☆"}
              </button>
            </div>
          );
        })}
        {visiveis.length === 0 && <span className="meta">Nenhum técnico encontrado.</span>}
      </div>
      {equipe.length > 0 && (
        <span className="meta">
          {equipe.length} técnico(s) · responsável: <strong>{responsavel}</strong>
        </span>
      )}
    </div>
  );
}
```

- [ ] **Step 6: `SeletorVeiculo.jsx`**

```jsx
// frontend/src/components/carteira/SeletorVeiculo.jsx
// Escolha do veículo da carteira, mostrando se o carro está livre ou em uso na data da visita.
// Carro em uso só gera aviso (rota com mais de uma loja no mesmo dia é permitida).
import { rotuloVeiculo } from "../../lib/carteiraProgramacao.js";

export function SeletorVeiculo({ veiculos, valor, onChange, carregando }) {
  const ativos = veiculos.filter((v) => v.ativo);
  const selecionado = veiculos.find((v) => v.id === valor);

  return (
    <>
      <select value={valor} onChange={(e) => onChange(e.target.value)} disabled={carregando}>
        <option value="">{carregando ? "Carregando frota..." : "Sem veículo"}</option>
        {ativos.map((v) => (
          <option key={v.id} value={v.id}>
            {rotuloVeiculo(v)}
          </option>
        ))}
      </select>
      {!carregando && ativos.length === 0 && <span className="meta">Nenhum veículo ativo — cadastre em Configurações → Frota.</span>}
      {selecionado?.uso?.length > 0 && (
        <div className="state-banner carteira-aviso-veiculo">
          Este carro já está na {selecionado.uso.map((u) => `${u.id} (${u.loja})`).join(", ")} nesta data. Dá para salvar mesmo assim
          (rota com mais de uma loja).
        </div>
      )}
    </>
  );
}
```

- [ ] **Step 7: Integrar em `NovaCarteira.jsx`**

7a. Imports: adicionar `fetchCarteiraVeiculos` ao import de `../../api.js`, e:

```js
import { SeletorEquipe } from "./SeletorEquipe.jsx";
import { SeletorVeiculo } from "./SeletorVeiculo.jsx";
```

7b. Substituir `const [tecnico, setTecnico] = useState("");` por:

```js
  const [equipeEstado, setEquipeEstado] = useState({ equipe: [], responsavel: "" });
  const [veiculos, setVeiculos] = useState({ status: "loading", lista: [] });
  const [veiculoId, setVeiculoId] = useState("");
```

7c. Após o `useEffect` inicial (o que carrega lojas e técnicos), adicionar:

```js
  async function carregarVeiculos(data) {
    if (!data) {
      setVeiculos({ status: "ready", lista: [] });
      return;
    }
    setVeiculos((s) => ({ ...s, status: "loading" }));
    try {
      const resposta = await fetchCarteiraVeiculos(data);
      setVeiculos({ status: "ready", lista: resposta.veiculos });
    } catch (error) {
      setVeiculos({ status: "ready", lista: [] });
      setErro(`Falha ao carregar a frota: ${error.message}`);
    }
  }

  useEffect(() => {
    carregarVeiculos(dataVisita);
  }, [dataVisita]);
```

7d. Substituir `const tecnicoSelecionado = tecnicos.find((t) => t.pessoa === tecnico);` por:

```js
  const responsavelSelecionado = tecnicos.find((t) => t.pessoa === equipeEstado.responsavel);
  const veiculoSelecionado = veiculos.lista.find((v) => v.id === veiculoId) ?? null;
```

7e. Em `validar()`, trocar `if (!tecnico) problemas.push("escolha o técnico");` por:

```js
    if (equipeEstado.equipe.length === 0) problemas.push("escolha ao menos um técnico");
```

7f. Em `preVisualizar()`, no objeto `carteira`, trocar as linhas `tecnico,` e `grupo: tecnicoSelecionado?.grupo ?? null,` por:

```js
        tecnico: equipeEstado.responsavel,
        equipe: equipeEstado.equipe,
        responsavel: equipeEstado.responsavel,
        grupo: responsavelSelecionado?.grupo ?? null,
        veiculo: veiculoSelecionado
          ? { id: veiculoSelecionado.id, placa: veiculoSelecionado.placa, modelo: veiculoSelecionado.modelo }
          : null,
```

7g. Em `salvarEImprimir()`, trocar a chamada de criação por:

```js
      const criada = await criarCarteira({
        loja,
        equipe: equipeEstado.equipe,
        responsavel: equipeEstado.responsavel,
        veiculoId: veiculoId || null,
        dataVisita,
        orientacoes,
        itens: montarItens(),
      });
```

e, logo após `await carregarChamados(loja, { manterSelecao: true });` (no caminho de sucesso), adicionar `await carregarVeiculos(dataVisita);` para o carro aparecer "em uso".

7h. No `<aside>`, substituir o `<label className="carteira-campo">` de **Técnico** (o `<select>` de técnico inteiro) por:

```jsx
        <div className="carteira-campo">
          <span>Equipe (★ = responsável, vai para o PCM)</span>
          <SeletorEquipe tecnicos={tecnicos} valor={equipeEstado} onChange={setEquipeEstado} />
        </div>
        <label className="carteira-campo">
          <span>Veículo</span>
          <SeletorVeiculo
            veiculos={veiculos.lista}
            valor={veiculoId}
            onChange={setVeiculoId}
            carregando={veiculos.status === "loading"}
          />
        </label>
```

e mover o `<label>` de **Data da visita** para **antes** da Equipe (o uso do veículo depende da data).

7i. Trocar o texto `<p className="meta">Ao salvar, técnico, urgência e prazo são gravados no PCM.</p>` por:

```jsx
        <p className="meta">Ao salvar, o responsável, a urgência e o prazo são gravados no PCM (a equipe vai na observação).</p>
```

7j. Garantir que nenhuma referência à variável antiga sobrou (o build do Vite **não** acusa variável indefinida — vira erro só em tempo de execução):
- `grep -n "setTecnico\|tecnicoSelecionado" frontend/src/components/carteira/NovaCarteira.jsx` → vazio.
- `grep -nw "tecnico" frontend/src/components/carteira/NovaCarteira.jsx` → só a linha `tecnico: equipeEstado.responsavel,` do `preVisualizar`.

- [ ] **Step 8: Cabeçalho e assinaturas da impressão**

Em `frontend/src/components/CarteiraImpressao.jsx`:

8a. Import: `import { equipeDaCarteira, formatarPlaca } from "../lib/carteiraProgramacao.js";`

8b. Após `const itens = carteira.itens ?? [];` adicionar:

```js
  const { equipe, responsavel } = equipeDaCarteira(carteira);
```

8c. Substituir o bloco `<div className="carteira-folha-grade"> ... </div>` por:

```jsx
        <div className="carteira-folha-grade">
          <div>
            <span>Loja</span>
            <strong>
              {carteira.loja}
              {carteira.uf ? ` · ${carteira.uf}` : ""}
            </strong>
          </div>
          <div>
            <span>Equipe</span>
            <strong>{equipe.length > 0 ? equipe.map((p) => (p === responsavel ? `★ ${p}` : p)).join(", ") : "—"}</strong>
            {carteira.grupo && <em>{carteira.grupo} · ★ responsável</em>}
          </div>
          <div>
            <span>Veículo</span>
            {carteira.veiculo ? (
              <>
                <strong>{formatarPlaca(carteira.veiculo.placa)}</strong>
                <em>{carteira.veiculo.modelo}</em>
                <em>KM saída ________ · KM chegada ________</em>
              </>
            ) : (
              <strong>Sem veículo</strong>
            )}
          </div>
          <div>
            <span>Data da visita</span>
            <strong>{carteira.dataVisita ? formatBR(carteira.dataVisita) : "—"}</strong>
          </div>
          <div>
            <span>Atividades</span>
            <strong>{itens.length}</strong>
          </div>
        </div>
```

8d. Substituir o bloco `<div className="carteira-folha-assinaturas"> ... </div>` por:

```jsx
        <div className="carteira-folha-assinaturas">
          {(equipe.length > 0 ? equipe : ["Técnico"]).map((pessoa) => (
            <div key={pessoa}>
              <div className="carteira-linha-assinatura" />
              {pessoa}
              {pessoa === responsavel ? " (responsável)" : ""}
            </div>
          ))}
          <div>
            <div className="carteira-linha-assinatura" />
            Responsável da loja
          </div>
          <div>
            <div className="carteira-linha-assinatura" />
            Data/hora de saída
          </div>
        </div>
```

- [ ] **Step 9: CSS**

Em `frontend/src/styles.css`:
- Em `.carteira-folha-grade`, trocar `grid-template-columns: 2fr 2fr 1fr 1fr;` por `grid-template-columns: 2fr 2.2fr 1.6fr 1fr 0.7fr;`
- Em `.carteira-folha-assinaturas`, trocar `grid-template-columns: repeat(3, 1fr);` por `grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));`
- Antes do comentário `/* A folha é sempre "papel"`, adicionar:

```css
.carteira-equipe { display: flex; flex-direction: column; gap: 6px; }
.carteira-equipe-lista {
  max-height: 180px;
  overflow-y: auto;
  border: 1px solid var(--border, #d0d7de);
  border-radius: 6px;
  padding: 4px;
}
.carteira-equipe-item { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 2px 4px; border-radius: 4px; }
.carteira-equipe-item.marcado { background: rgba(42, 120, 214, 0.08); }
.carteira-equipe-item label { display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px; color: var(--text-primary, inherit); }
.carteira-btn-estrela { background: none; border: none; cursor: pointer; font-size: 16px; color: var(--text-muted); line-height: 1; }
.carteira-btn-estrela.ativa { color: #e0a000; }
.carteira-aviso-veiculo { background: rgba(250, 178, 25, 0.16); color: #7a5300; border: 1px solid rgba(250, 178, 25, 0.6); font-size: 12px; }
```

- [ ] **Step 10: Verificar**

Run: `cd frontend && npm test && npm run build` e `cd backend && npm test`
Expected: tudo PASS/OK. Manual: montar carteira com 2 técnicos (★ no segundo) e um carro; a pré-visualização mostra "Ana, ★ João", a placa/modelo e linhas de KM; salvar outra carteira no mesmo dia com o mesmo carro mostra o aviso amarelo e permite salvar.

- [ ] **Step 11: Commit**

```bash
git add frontend/src/lib/carteiraProgramacao.js frontend/src/lib/carteiraProgramacao.test.js frontend/src/components/carteira frontend/src/components/CarteiraImpressao.jsx frontend/src/styles.css
git commit -m "feat: carteira com equipe (responsável) e veículo; folha mostra equipe, placa e KM"
```

---

### Task 7: Backend — situação derivada do Desk e item devolvido

**Files:**
- Modify: `backend/src/services/carteiras.js`
- Modify: `backend/src/services/carteiras.test.js`
- Modify: `backend/src/routes/carteiras.js`

**Interfaces:**
- Consumes (Task 4): `ehDevolvido`, `normalizarCarteira`, `codigosAbertos` (rotas).
- Produces (em `services/carteiras.js`): `SITUACOES_CARTEIRA = ["Pendente", "Em andamento", "Concluída"]`; `derivarSituacao(carteira, abertos: Set) → { situacao, progresso: { total, ativos, resolvidos, devolvidos } }`; `chamadosEmCarteiraAberta(carteiras, abertos: Set) → Map<cod, {id, tecnico}>`; `detectarDuplicidade(carteiras, codigos, abertos)`; `aplicarBaixa(carteira, resultados, agoraIso?)` (não mexe mais em `situacao`; controla `devolvidoEm`); `itensRecemDevolvidos(antes, depois) → item[]`; `itensReativadosEmConflito(carteira, resultados, outrasCarteiras, abertos) → {codChamado, id, tecnico}[]`.
- Rotas: `GET /api/carteiras?situacao=&dataVisita=` → `{ carteiras: Resumo[], totais: { Pendente, "Em andamento", Concluída } }` onde `Resumo = { ...cabecalho, situacao, progresso, contagem }`; `GET /api/carteiras/:id` → carteira + `situacao`, `progresso`, e por item `resolvido: boolean`, `devolvido: boolean`; `PUT /:id/situacao` com `{ situacao: "Em campo" }` só em Pendente; `PUT /:id/baixa` → 409 em conflito de reativação; `DELETE /:id` só em Pendente.

- [ ] **Step 1: Ajustar/escrever os testes (falham)**

Em `backend/src/services/carteiras.test.js`:

1a. No import, acrescentar `derivarSituacao`, `itensReativadosEmConflito`, `itensRecemDevolvidos`.

1b. Substituir os testes `"chamadosEmCarteiraAberta ignora carteiras baixadas"` e `"detectarDuplicidade lista só os códigos que já estão em carteira não baixada"` por:

```js
test("chamadosEmCarteiraAberta: só itens ativos (não devolvidos) com chamado aberto", () => {
  const abertos = new Set(["X", "Y", "Z", "W"]);
  const carteiras = [
    normalizarCarteira({ id: "CT-2026-0001", tecnico: "Ana", itens: [item("X")] }),
    normalizarCarteira({ id: "CT-2026-0002", tecnico: "Bia", itens: [item("Y", { resultado: "Pendente" })] }),
    normalizarCarteira({ id: "CT-2026-0003", tecnico: "Caio", itens: [item("Z", { resultado: "Concluído" })] }),
    normalizarCarteira({ id: "CT-2026-0004", tecnico: "Davi", itens: [item("F")] }),
  ];
  const mapa = chamadosEmCarteiraAberta(carteiras, abertos);
  assert.deepEqual(mapa.get("X"), { id: "CT-2026-0001", tecnico: "Ana" });
  assert.equal(mapa.has("Y"), false, "devolvido fica livre");
  assert.deepEqual(mapa.get("Z"), { id: "CT-2026-0003", tecnico: "Caio" }, "baixa Concluído sem fechar no Desk ainda prende");
  assert.equal(mapa.has("F"), false, "chamado já fechado no Desk");
});

test("detectarDuplicidade lista só os códigos presos em outra carteira", () => {
  const abertos = new Set(["X", "W"]);
  const carteiras = [normalizarCarteira({ id: "CT-2026-0001", tecnico: "Ana", itens: [item("X")] })];
  assert.deepEqual(detectarDuplicidade(carteiras, ["X", "W"], abertos), [{ codChamado: "X", id: "CT-2026-0001", tecnico: "Ana" }]);
  assert.deepEqual(detectarDuplicidade(carteiras, ["W"], abertos), []);
});
```

1c. Substituir o teste `"aplicarBaixa parcial mantém a situação; completa vira Baixada com baixadaEm"` por:

```js
test("aplicarBaixa grava resultado/motivo, marca devolvidoEm e não mexe na situação", () => {
  const carteira = { id: "CT-2026-0001", situacao: "Emitida", emCampo: true, itens: [item("A"), item("B")] };

  const depois = aplicarBaixa(
    carteira,
    [
      { codChamado: "A", resultado: "Concluído", motivo: "ignorado" },
      { codChamado: "B", resultado: "Pendente", motivo: " Sem peça " },
    ],
    "2026-12-14T11:00:00.000Z"
  );
  assert.equal(depois.situacao, "Emitida");
  assert.equal(depois.emCampo, true);
  assert.equal(depois.itens[0].resultado, "Concluído");
  assert.equal(depois.itens[0].motivo, "", "concluído não guarda motivo");
  assert.equal(depois.itens[0].devolvidoEm, null);
  assert.equal(depois.itens[1].motivo, "Sem peça");
  assert.equal(depois.itens[1].devolvidoEm, "2026-12-14T11:00:00.000Z");
  assert.equal(carteira.itens[1].resultado, null, "não muta a carteira original");

  const denovo = aplicarBaixa(depois, [{ codChamado: "B", resultado: "Não executado", motivo: "Outro" }], "2026-12-15T00:00:00.000Z");
  assert.equal(denovo.itens[1].devolvidoEm, "2026-12-14T11:00:00.000Z", "continua devolvido: mantém a data original");

  const reativado = aplicarBaixa(denovo, [{ codChamado: "B", resultado: "Concluído" }]);
  assert.equal(reativado.itens[1].devolvidoEm, null);
});
```

1d. Substituir o teste `"aplicarBaixa descarta resultado inválido"` por:

```js
test("aplicarBaixa descarta resultado inválido", () => {
  const carteira = { id: "X", itens: [item("A")] };
  const depois = aplicarBaixa(carteira, [{ codChamado: "A", resultado: "Talvez" }]);
  assert.equal(depois.itens[0].resultado, null);
  assert.equal(depois.itens[0].devolvidoEm, null);
});
```

1e. No teste de `montarCarteira` com veículo (Task 4), trocar `assert.equal(carteira.situacao, "Emitida");` por `assert.equal("situacao" in carteira, false);`.

1f. Adicionar ao fim:

```js
test("derivarSituacao: Pendente → Em andamento → Concluída", () => {
  const base = { id: "CT-1", emCampo: false, itens: [item("A"), item("B")] };
  const todosAbertos = new Set(["A", "B"]);

  assert.deepEqual(derivarSituacao(base, todosAbertos), {
    situacao: "Pendente",
    progresso: { total: 2, ativos: 2, resolvidos: 0, devolvidos: 0 },
  });
  assert.equal(derivarSituacao({ ...base, emCampo: true }, todosAbertos).situacao, "Em andamento");
  assert.equal(derivarSituacao(base, new Set(["B"])).situacao, "Em andamento", "um resolvido no Desk");
  assert.equal(
    derivarSituacao({ ...base, itens: [item("A", { resultado: "Concluído" }), item("B")] }, todosAbertos).situacao,
    "Em andamento",
    "baixa registrada, ainda aberto no Desk"
  );
  assert.deepEqual(derivarSituacao(base, new Set()), {
    situacao: "Concluída",
    progresso: { total: 2, ativos: 2, resolvidos: 2, devolvidos: 0 },
  });
});

test("derivarSituacao: devolvidos não seguram a conclusão; todos devolvidos = Concluída", () => {
  const umDevolvido = { id: "CT-1", emCampo: false, itens: [item("A"), item("B", { resultado: "Pendente" })] };
  assert.deepEqual(derivarSituacao(umDevolvido, new Set(["B"])), {
    situacao: "Concluída",
    progresso: { total: 2, ativos: 1, resolvidos: 1, devolvidos: 1 },
  });
  assert.equal(derivarSituacao(umDevolvido, new Set(["A", "B"])).situacao, "Em andamento");

  const todosDevolvidos = { id: "CT-2", emCampo: true, itens: [item("A", { resultado: "Pendente" }), item("B", { resultado: "Não executado" })] };
  assert.deepEqual(derivarSituacao(todosDevolvidos, new Set(["A", "B"])), {
    situacao: "Concluída",
    progresso: { total: 2, ativos: 0, resolvidos: 0, devolvidos: 2 },
  });
});

test("derivarSituacao: carteira sem itens fica Pendente", () => {
  assert.equal(derivarSituacao({ id: "CT-1", emCampo: false, itens: [] }, new Set()).situacao, "Pendente");
});

test("itensRecemDevolvidos: só os que passaram a devolvido nesta baixa", () => {
  const antes = { itens: [item("A"), item("B", { resultado: "Pendente" }), item("C")] };
  const depois = {
    itens: [item("A", { resultado: "Não executado" }), item("B", { resultado: "Pendente" }), item("C", { resultado: "Concluído" })],
  };
  assert.deepEqual(itensRecemDevolvidos(antes, depois).map((i) => i.codChamado), ["A"]);
});

test("itensReativadosEmConflito: devolvido → Concluído recusado se o chamado já está em outra carteira", () => {
  const abertos = new Set(["A", "B"]);
  const carteira = normalizarCarteira({ id: "CT-1", tecnico: "Ana", itens: [item("A", { resultado: "Pendente" }), item("B", { resultado: "Pendente" })] });
  const outras = [normalizarCarteira({ id: "CT-2", tecnico: "Bia", itens: [item("A")] })];

  assert.deepEqual(
    itensReativadosEmConflito(carteira, [{ codChamado: "A", resultado: "Concluído" }, { codChamado: "B", resultado: "Concluído" }], outras, abertos),
    [{ codChamado: "A", id: "CT-2", tecnico: "Bia" }]
  );
  assert.deepEqual(
    itensReativadosEmConflito(carteira, [{ codChamado: "A", resultado: "Não executado" }], outras, abertos),
    [],
    "continuar devolvido não é reativação"
  );
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `cd backend && npm test`
Expected: FAIL — `derivarSituacao`, `itensRecemDevolvidos`, `itensReativadosEmConflito` não exportados; testes de `chamadosEmCarteiraAberta`/`aplicarBaixa` falham.

- [ ] **Step 3: Implementar no serviço**

Em `backend/src/services/carteiras.js`:

3a. Trocar `export const SITUACOES_CARTEIRA = ["Emitida", "Em campo", "Baixada"];` por:

```js
export const SITUACOES_CARTEIRA = ["Pendente", "Em andamento", "Concluída"];
```

3b. Substituir `chamadosEmCarteiraAberta` e `detectarDuplicidade` por:

```js
// codChamado -> { id, tecnico } para todo chamado preso em carteira: item ativo (não devolvido)
// cujo chamado ainda está aberto no Desk. `abertos` = Set de CodChamado abertos.
export function chamadosEmCarteiraAberta(carteiras, abertos) {
  const mapa = new Map();
  for (const carteira of carteiras) {
    for (const item of carteira.itens) {
      if (ehDevolvido(item) || !abertos.has(item.codChamado)) continue;
      if (!mapa.has(item.codChamado)) mapa.set(item.codChamado, { id: carteira.id, tecnico: carteira.tecnico });
    }
  }
  return mapa;
}

// Quais dos códigos pedidos já estão presos em outra carteira — [{ codChamado, id, tecnico }].
export function detectarDuplicidade(carteiras, codigos, abertos) {
  const presos = chamadosEmCarteiraAberta(carteiras, abertos);
  return codigos.filter((cod) => presos.has(cod)).map((cod) => ({ codChamado: cod, ...presos.get(cod) }));
}
```

3c. Substituir `aplicarBaixa` inteira por:

```js
// Registra os resultados informados (itens não citados ficam como estão). Item que passa a
// devolvido (Pendente/Não executado) ganha devolvidoEm; se voltar a "Concluído", perde. A
// situação da carteira não é mais gravada — é derivada do Desk (derivarSituacao).
export function aplicarBaixa(carteira, resultados, agoraIso = new Date().toISOString()) {
  const porCodigo = new Map(resultados.map((r) => [r.codChamado, r]));

  const itens = carteira.itens.map((item) => {
    const r = porCodigo.get(item.codChamado);
    if (!r) return item;
    const resultado = RESULTADOS_ITEM.includes(r.resultado) ? r.resultado : null;
    const atualizado = { ...item, resultado, motivo: resultado && resultado !== "Concluído" ? (r.motivo ?? "").trim() : "" };
    atualizado.devolvidoEm = ehDevolvido(atualizado) ? item.devolvidoEm ?? agoraIso : null;
    return atualizado;
  });

  return { ...carteira, itens };
}

// Situação a partir do Desk. Itens ativos = não devolvidos. Concluída quando nenhum item ativo
// continua aberto (inclui o caso de todos devolvidos). `abertos` = Set de CodChamado abertos.
export function derivarSituacao(carteira, abertos) {
  const total = carteira.itens.length;
  const ativos = carteira.itens.filter((i) => !ehDevolvido(i));
  const resolvidos = ativos.filter((i) => !abertos.has(i.codChamado)).length;
  const progresso = { total, ativos: ativos.length, resolvidos, devolvidos: total - ativos.length };

  if (total > 0 && resolvidos === ativos.length) return { situacao: "Concluída", progresso };
  const comBaixa = carteira.itens.some((i) => i.resultado);
  if (carteira.emCampo || resolvidos > 0 || comBaixa) return { situacao: "Em andamento", progresso };
  return { situacao: "Pendente", progresso };
}

// Itens que viraram devolvidos nesta baixa (para registrar no PCM).
export function itensRecemDevolvidos(antes, depois) {
  const eraDevolvido = new Map(antes.itens.map((i) => [i.codChamado, ehDevolvido(i)]));
  return depois.itens.filter((i) => ehDevolvido(i) && !eraDevolvido.get(i.codChamado));
}

// Proteção: um item devolvido não pode voltar a "Concluído" se o chamado já entrou em outra
// carteira (senão ficaria em duas). Devolve os conflitos [{ codChamado, id, tecnico }].
export function itensReativadosEmConflito(carteira, resultados, outrasCarteiras, abertos) {
  const presos = chamadosEmCarteiraAberta(outrasCarteiras, abertos);
  const devolvidos = new Set(carteira.itens.filter(ehDevolvido).map((i) => i.codChamado));
  return resultados
    .filter((r) => devolvidos.has(r.codChamado) && r.resultado === "Concluído" && presos.has(r.codChamado))
    .map((r) => ({ codChamado: r.codChamado, ...presos.get(r.codChamado) }));
}
```

3d. Em `montarCarteira`, remover as linhas `situacao: "Emitida",` e `baixadaEm: null,`.

- [ ] **Step 4: Rodar e ver passar**

Run: `cd backend && npm test`
Expected: PASS (todos).

- [ ] **Step 5: Rotas**

Em `backend/src/routes/carteiras.js`:

5a. No import de `../services/carteiras.js`: adicionar `derivarSituacao`, `ehDevolvido`, `itensReativadosEmConflito`, `itensRecemDevolvidos`, `SITUACOES_CARTEIRA`.

5b. Substituir a função `resumo` por:

```js
// Cabeçalho da carteira + situação/progresso derivados do Desk. O campo `situacao` antigo
// (gravado nas carteiras legadas) é sobrescrito pelo derivado.
function resumo(carteira, abertos) {
  const { itens, orientacoes, ...cabecalho } = carteira;
  const { situacao, progresso } = derivarSituacao(carteira, abertos);
  return { ...cabecalho, situacao, progresso, contagem: contarResultados(itens) };
}
```

5c. Em `GET /carteiras/chamados-abertos`, trocar `const emCarteira = chamadosEmCarteiraAberta(lerCarteiras());` por:

```js
    const emCarteira = chamadosEmCarteiraAberta(lerCarteiras(), codigosAbertos(chamados));
```

5d. Substituir a rota `GET /carteiras` inteira por:

```js
carteirasRouter.get("/carteiras", async (req, res) => {
  try {
    const { situacao, dataVisita } = req.query;
    if (situacao && !SITUACOES_CARTEIRA.includes(situacao)) {
      res.status(400).json({ erro: `Situação "${situacao}" inválida — use ${SITUACOES_CARTEIRA.join(", ")}` });
      return;
    }
    const { chamados } = await carregarChamadosEnriquecidos({});
    const abertos = codigosAbertos(chamados);

    let resumos = lerCarteiras()
      .filter((c) => !dataVisita || c.dataVisita === dataVisita)
      .map((c) => resumo(c, abertos));

    const totais = Object.fromEntries(SITUACOES_CARTEIRA.map((s) => [s, 0]));
    for (const r of resumos) totais[r.situacao] += 1;

    if (situacao) resumos = resumos.filter((r) => r.situacao === situacao);
    resumos.sort((a, b) => (b.criadaEm ?? "").localeCompare(a.criadaEm ?? ""));
    res.json({ carteiras: resumos, totais });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});
```

5e. Em `GET /carteiras/:id`, depois de `const porCodigo = ...`, adicionar `const abertos = codigosAbertos(chamados);`; no `.map` dos itens, acrescentar ao objeto retornado:

```js
        resolvido: !abertos.has(item.codChamado),
        devolvido: ehDevolvido(item),
```

e trocar o `res.json(...)` final por:

```js
    const { situacao, progresso } = derivarSituacao(carteira, abertos);
    res.json({ ...carteira, situacao, progresso, itens: ordenarItensCarteira(itens), contagem: contarResultados(carteira.itens) });
```

5f. No `POST /carteiras`, dentro do `comTrava`, trocar a chamada de duplicidade por:

```js
      const duplicados = detectarDuplicidade(
        lerCarteiras(),
        dados.itens.map((i) => i.codChamado),
        codigosAbertos(chamados)
      );
```

5g. Substituir a rota `PUT /carteiras/:id/situacao` inteira por:

```js
carteirasRouter.put("/carteiras/:id/situacao", async (req, res) => {
  try {
    const { situacao } = req.body ?? {};
    if (situacao !== "Em campo") {
      res.status(400).json({ erro: `Situação "${situacao}" inválida — só é possível marcar "Em campo"` });
      return;
    }
    const { chamados } = await carregarChamadosEnriquecidos({});
    const abertos = codigosAbertos(chamados);

    const resultado = await comTrava(async () => {
      const carteira = carteiraPorId(req.params.id);
      if (!carteira) return { status: 404, erro: `Carteira ${req.params.id} não encontrada` };
      const atual = derivarSituacao(carteira, abertos).situacao;
      if (atual !== "Pendente") return { status: 400, erro: `Só carteira Pendente pode ir para campo (esta está "${atual}")` };
      return { carteira: await substituirCarteira({ ...carteira, emCampo: true }) };
    });

    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json(resumo(resultado.carteira, abertos));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});
```

5h. Substituir a rota `PUT /carteiras/:id/baixa` inteira por:

```js
carteirasRouter.put("/carteiras/:id/baixa", async (req, res) => {
  try {
    const itens = req.body?.itens;
    if (!Array.isArray(itens) || itens.length === 0) {
      res.status(400).json({ erro: "Informe os resultados dos itens" });
      return;
    }
    const { chamados } = await carregarChamadosEnriquecidos({});
    const abertos = codigosAbertos(chamados);
    const porCodigo = new Map(chamados.map((c) => [c.CodChamado, c]));

    const resultado = await comTrava(async () => {
      const carteira = carteiraPorId(req.params.id);
      if (!carteira) return { status: 404, erro: `Carteira ${req.params.id} não encontrada` };

      const outras = lerCarteiras().filter((c) => c.id !== carteira.id);
      const conflitos = itensReativadosEmConflito(carteira, itens, outras, abertos);
      if (conflitos.length > 0) {
        const lista = conflitos.map((d) => `${d.codChamado} (${d.id} · ${d.tecnico})`).join(", ");
        return { status: 409, erro: `Não dá para marcar como Concluído — o chamado já está em outra carteira: ${lista}` };
      }

      const nova = aplicarBaixa(carteira, itens);
      await substituirCarteira(nova);

      // Registra a devolução no PCM, preservando a atribuição (só quando há atribuição manual,
      // que é o caso de todo item emitido em carteira).
      for (const item of itensRecemDevolvidos(carteira, nova)) {
        const chamado = porCodigo.get(item.codChamado);
        if (!chamado || !abertos.has(item.codChamado)) continue;
        const efetiva = resolverAtribuicaoEfetiva(chamado, atribuicaoDoChamado(item.codChamado), grupoDaPessoa);
        if (efetiva.origem !== "pcm") continue;
        await salvarAtribuicao(item.codChamado, {
          pessoa: efetiva.pessoa,
          grupo: efetiva.grupo,
          urgencia: efetiva.urgencia,
          dataPrevistaSolucao: efetiva.dataPrevistaSolucao,
          observacao: mesclarObservacao(efetiva.observacao, carteira.id, `devolvido: ${item.motivo || "sem motivo"}`),
        });
      }
      return { carteira: nova };
    });

    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json(resumo(resultado.carteira, abertos));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});
```

5i. Substituir a rota `DELETE /carteiras/:id` inteira por:

```js
carteirasRouter.delete("/carteiras/:id", async (req, res) => {
  try {
    const { chamados } = await carregarChamadosEnriquecidos({});
    const abertos = codigosAbertos(chamados);

    const resultado = await comTrava(async () => {
      const carteira = carteiraPorId(req.params.id);
      if (!carteira) return { status: 404, erro: `Carteira ${req.params.id} não encontrada` };
      const atual = derivarSituacao(carteira, abertos).situacao;
      if (atual !== "Pendente") {
        return { status: 400, erro: `Só é possível excluir carteira Pendente (esta está "${atual}")` };
      }
      await removerCarteira(carteira.id);
      return { ok: true };
    });

    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});
```

5j. `carteiraPorId` em `services/carteiras.js` já usa `lerCarteiras()` (normalizado) — conferir que é `lerCarteiras().find(...)`; nada a mudar.

- [ ] **Step 6: Verificar**

Run: `cd backend && npm test && node --check src/routes/carteiras.js`
Expected: PASS. Conferir com `grep -n "situacao === \"Baixada\"\|\"Emitida\"" backend/src/services/carteiras.js backend/src/routes/carteiras.js` → só pode sobrar `normalizarCarteira` lendo `c.situacao === "Em campo"`.

- [ ] **Step 7: Commit**

```bash
git add backend/src/services/carteiras.js backend/src/services/carteiras.test.js backend/src/routes/carteiras.js
git commit -m "feat: situação da carteira derivada do Desk e item devolvido liberado para nova carteira"
```

---

### Task 8: Frontend — abas Pendentes / Em andamento / Concluídas

**Files:**
- Modify: `frontend/src/components/carteira/constantes.js`
- Rename+Modify: `frontend/src/components/carteira/CarteirasEmitidas.jsx` → `frontend/src/components/carteira/CarteirasLista.jsx`
- Modify: `frontend/src/components/carteira/BaixaModal.jsx`
- Modify: `frontend/src/pages/CarteiraTrabalho.jsx`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- Consumes (Task 7): `GET /api/carteiras?situacao=&dataVisita=` → `{ carteiras, totais }`; `GET /api/carteiras/:id` com `situacao`, `progresso`, `itens[].resolvido`, `itens[].devolvido`; `atualizarSituacaoCarteira(id, "Em campo")`; `equipeDaCarteira`, `formatarPlaca` (Task 6).
- Produces: `CarteirasLista({ situacao, onImprimir, onTotais })`.

- [ ] **Step 1: Constantes**

Em `constantes.js`, substituir `SITUACOES` e `CLASSE_SITUACAO` por:

```js
export const SITUACOES = ["Pendente", "Em andamento", "Concluída"];

export const CLASSE_SITUACAO = {
  Pendente: "carteira-selo-emitida",
  "Em andamento": "carteira-selo-campo",
  Concluída: "carteira-selo-baixada",
};
```

- [ ] **Step 2: `CarteirasLista.jsx`**

Executar `git mv frontend/src/components/carteira/CarteirasEmitidas.jsx frontend/src/components/carteira/CarteirasLista.jsx` e substituir o conteúdo por:

```jsx
// frontend/src/components/carteira/CarteirasLista.jsx
// Carteiras de uma situação (Pendente / Em andamento / Concluída — derivada do Desk). Mostra
// equipe, veículo e progresso; filtra por data da visita para ver quais carros saem no dia.
import { useEffect, useState } from "react";
import { atualizarSituacaoCarteira, excluirCarteira, fetchCarteira, fetchCarteiras } from "../../api.js";
import { formatBR } from "../../lib/datas.js";
import { equipeDaCarteira, formatarPlaca } from "../../lib/carteiraProgramacao.js";
import { CLASSE_SITUACAO } from "./constantes.js";
import { BaixaModal } from "./BaixaModal.jsx";

function textoProgresso(p) {
  if (!p) return "—";
  const partes = [`${p.resolvidos}/${p.ativos} resolvido${p.ativos === 1 ? "" : "s"}`];
  if (p.devolvidos > 0) partes.push(`${p.devolvidos} devolvido${p.devolvidos === 1 ? "" : "s"}`);
  return partes.join(" · ");
}

export function CarteirasLista({ situacao, onImprimir, onTotais }) {
  const [dataVisita, setDataVisita] = useState("");
  const [state, setState] = useState({ status: "loading", lista: [], error: null });
  const [acaoErro, setAcaoErro] = useState(null);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(null);
  const [baixa, setBaixa] = useState(null);
  const [ocupado, setOcupado] = useState(null);

  async function carregar() {
    setState((s) => ({ ...s, status: "loading" }));
    try {
      const { carteiras, totais } = await fetchCarteiras({ situacao, dataVisita });
      setState({ status: "ready", lista: carteiras, error: null });
      onTotais?.(totais);
    } catch (error) {
      setState({ status: "error", lista: [], error: error.message });
    }
  }

  useEffect(() => {
    setConfirmandoExclusao(null);
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [situacao, dataVisita]);

  async function executar(id, fn) {
    setAcaoErro(null);
    setOcupado(id);
    try {
      await fn();
    } catch (error) {
      setAcaoErro(error.message);
    } finally {
      setOcupado(null);
    }
  }

  const reimprimir = (id) => executar(id, async () => onImprimir({ preVisualizacao: false, carteira: await fetchCarteira(id) }));

  const marcarEmCampo = (id) =>
    executar(id, async () => {
      await atualizarSituacaoCarteira(id, "Em campo");
      await carregar();
    });

  const abrirBaixa = (id) => executar(id, async () => setBaixa(await fetchCarteira(id)));

  const excluir = (id) =>
    executar(id, async () => {
      await excluirCarteira(id);
      setConfirmandoExclusao(null);
      await carregar();
    });

  return (
    <div>
      <div className="filter-bar">
        <label className="carteira-filtro-data">
          Data da visita
          <input type="date" value={dataVisita} onChange={(e) => setDataVisita(e.target.value)} />
        </label>
        {dataVisita && (
          <button type="button" className="refresh-btn" onClick={() => setDataVisita("")}>
            Todas as datas
          </button>
        )}
        <span className="meta">{state.lista.length} carteira(s)</span>
      </div>

      {acaoErro && <div className="state-banner error">{acaoErro}</div>}
      {state.status === "error" && <div className="state-banner error">Erro ao carregar carteiras: {state.error}</div>}
      {state.status === "loading" && state.lista.length === 0 && <p className="subtitle">Carregando carteiras...</p>}

      {state.status !== "error" && (
        <div className="panel full-width">
          <table>
            <thead>
              <tr>
                <th>Número</th>
                <th>Loja</th>
                <th>Equipe</th>
                <th>Veículo</th>
                <th>Data visita</th>
                <th>Situação</th>
                <th>Progresso</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {state.lista.map((c) => {
                const { equipe, responsavel } = equipeDaCarteira(c);
                return (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.id}</strong>
                    </td>
                    <td>{c.loja}</td>
                    <td>
                      {equipe.map((p, i) => (
                        <span key={p}>
                          {i > 0 && ", "}
                          {p === responsavel ? <strong>★ {p}</strong> : p}
                        </span>
                      ))}
                    </td>
                    <td>
                      {c.veiculo ? (
                        <>
                          <strong>{formatarPlaca(c.veiculo.placa)}</strong> · {c.veiculo.modelo}
                        </>
                      ) : (
                        <span className="meta">—</span>
                      )}
                    </td>
                    <td>{formatBR(c.dataVisita)}</td>
                    <td>
                      <span className={`carteira-selo ${CLASSE_SITUACAO[c.situacao] ?? ""}`}>{c.situacao}</span>
                    </td>
                    <td>{textoProgresso(c.progresso)}</td>
                    <td className="carteira-acoes">
                      {confirmandoExclusao === c.id ? (
                        <>
                          <span className="meta">Excluir {c.id}?</span>
                          <button type="button" className="carteira-btn-perigo" onClick={() => excluir(c.id)} disabled={ocupado === c.id}>
                            Sim, excluir
                          </button>
                          <button type="button" className="refresh-btn" onClick={() => setConfirmandoExclusao(null)}>
                            Não
                          </button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="refresh-btn" onClick={() => reimprimir(c.id)} disabled={ocupado === c.id}>
                            Reimprimir
                          </button>
                          {c.situacao === "Pendente" && (
                            <button type="button" className="refresh-btn" onClick={() => marcarEmCampo(c.id)} disabled={ocupado === c.id}>
                              Em campo
                            </button>
                          )}
                          <button type="button" className="refresh-btn" onClick={() => abrirBaixa(c.id)} disabled={ocupado === c.id}>
                            {c.situacao === "Concluída" ? "Ver baixa" : "Dar baixa"}
                          </button>
                          {c.situacao === "Pendente" && (
                            <button type="button" className="carteira-btn-perigo" onClick={() => setConfirmandoExclusao(c.id)}>
                              Excluir
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {state.status === "ready" && state.lista.length === 0 && (
                <tr>
                  <td colSpan={8} className="meta">
                    Nenhuma carteira {situacao.toLowerCase()}
                    {dataVisita ? ` em ${formatBR(dataVisita)}` : ""}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {baixa && (
        <BaixaModal
          carteira={baixa}
          onFechar={() => setBaixa(null)}
          onSalvo={async () => {
            setBaixa(null);
            await carregar();
          }}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 3: Shell com as novas abas**

Em `frontend/src/pages/CarteiraTrabalho.jsx`:

3a. Imports: trocar o import de `CarteirasEmitidas` por:

```js
import { useEffect, useState } from "react";
import { fetchCarteiras } from "../api.js";
import { CarteirasLista } from "../components/carteira/CarteirasLista.jsx";
```

(o `useState` antigo vira esse import combinado com `useEffect`.)

3b. Após `const [impressao, setImpressao] = useState(null);`:

```js
  const [totais, setTotais] = useState(null);

  // Contadores das abas. Atualiza ao trocar de aba (depois de salvar uma carteira nova, por ex.).
  useEffect(() => {
    fetchCarteiras({})
      .then((r) => setTotais(r.totais))
      .catch(() => {});
  }, [aba]);
```

3c. Substituir o `<SubTabs ... />` e o bloco `{aba === "nova" ? (...) : (...)}` por:

```jsx
      <SubTabs
        options={[
          { value: "nova", label: "Nova carteira" },
          { value: "Pendente", label: "Pendentes", count: totais?.Pendente },
          { value: "Em andamento", label: "Em andamento", count: totais?.["Em andamento"] },
          { value: "Concluída", label: "Concluídas", count: totais?.["Concluída"] },
        ]}
        active={aba}
        onChange={setAba}
      />

      {aba === "nova" ? (
        <NovaCarteira
          lojaInicial={searchParams.get("loja") ?? ""}
          preMarcarPecaEnviada={searchParams.get("pre") === "pecaEnviada"}
          onImprimir={setImpressao}
        />
      ) : (
        <CarteirasLista key={aba} situacao={aba} onImprimir={setImpressao} />
      )}
```

Observação: não passar `onTotais` aqui — os contadores das abas são sempre de **todas as datas** (vêm do `useEffect` 3b); o filtro de data da lista não deve mudar os números das abas.

3d. Trocar o subtítulo por: `Monte a carteira de uma equipe para uma loja, programe o veículo, imprima em A4 e acompanhe até a conclusão no Desk.`

- [ ] **Step 4: Baixa mostra o estado no Desk**

Em `BaixaModal.jsx`:

4a. Trocar o parágrafo `<p className="meta">{respondidos} de ... </p>` por:

```jsx
      <p className="meta">
        {respondidos} de {carteira.itens.length} itens com resultado. A carteira conclui sozinha quando os chamados forem resolvidos no
        Desk. Itens marcados Pendente ou Não executado são <strong>devolvidos</strong>: saem da carteira e podem entrar numa nova.
      </p>
```

4b. Na célula do chamado (`<td><strong>{item.codChamado}</strong> · {item.assunto}</td>`), substituir por:

```jsx
                <td>
                  <strong>{item.codChamado}</strong> · {item.assunto}
                  {item.resolvido && <span className="carteira-selo carteira-selo-baixada carteira-selo-inline">resolvido no Desk</span>}
                  {!item.resolvido && item.devolvido && <span className="carteira-selo carteira-selo-campo carteira-selo-inline">devolvido</span>}
                  {!item.resolvido && item.resultado === "Concluído" && (
                    <span className="carteira-selo carteira-selo-emitida carteira-selo-inline">aguardando fechamento no Desk</span>
                  )}
                </td>
```

4c. Título do modal: trocar `` `Baixa da carteira ${carteira.id} — ${carteira.loja} · ${carteira.tecnico}` `` por `` `Baixa da carteira ${carteira.id} — ${carteira.loja} · ${carteira.responsavel ?? carteira.tecnico}` ``.

- [ ] **Step 5: CSS**

Antes do comentário `/* A folha é sempre "papel"`:

```css
.carteira-filtro-data { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); }
```

- [ ] **Step 6: Verificar**

Run: `cd frontend && npm test && npm run build` e `cd backend && npm test`
Expected: tudo PASS/OK. `grep -rn "CarteirasEmitidas\|\"Baixada\"\|\"Emitida\"" frontend/src` → vazio.

Manual: abas mostram contadores; carteira recém-salva aparece em Pendentes; "Em campo" move para Em andamento; baixa com "Pendente" num item → ele aparece como devolvido, e o chamado volta a ser selecionável em "Nova carteira" (sem o selo "Na CT-...").

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/carteira frontend/src/pages/CarteiraTrabalho.jsx frontend/src/styles.css
git commit -m "feat: abas Pendentes, Em andamento e Concluídas com equipe, veículo e progresso do Desk"
```

---

## Verificação final (após a Task 8)

- [ ] `cd backend && npm test` — PASS.
- [ ] `cd frontend && npm test && npm run build` — PASS/OK.
- [ ] Fluxo ponta a ponta no navegador (`npm run dev` no backend e no frontend, ou o script do projeto): cadastrar 2 carros → montar carteira com busca/descrição, 2 técnicos e carro → imprimir (paisagem) → segunda carteira no mesmo dia com o mesmo carro mostra aviso → Em campo → baixa com um devolvido → chamado devolvido livre em Nova carteira → carteira antiga (pré-existente) abre, reimprime e aparece na aba certa.
