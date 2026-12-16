import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchAguardandoPeca } from "../api.js";
import { StatTile } from "../components/StatTile.jsx";
import { Modal } from "../components/Modal.jsx";
import { DrillDownContent } from "../components/DrillDownContent.jsx";
import { useDrillDown } from "../lib/useDrillDown.js";
import { SortableTh } from "../components/SortableTh.jsx";
import { useSort } from "../lib/useSort.js";
import { exportarLinhas } from "../lib/exportExcel.js";
import { assuntoSemPrefixo } from "../lib/assunto.js";

const STATUS_ESTOQUE = "Aguardando Peça do Estoque";
const STATUS_ENVIADA = "Peça Enviada para Loja";

// Mesmo limite do backend (indicadoresPorTaxonomia.js#LIMITE_PECA_NA_LOJA_DIAS): peça que chegou
// na loja e segue sem instalação há mais que isso vira alerta.
const LIMITE_PECA_NA_LOJA_DIAS = 7;

// Faixas de idade (por dias parado) do painel por loja — intensidade de cor crescente. Cores
// fixas com texto escuro/claro escolhido pra manter contraste >= 4.5:1 nos 2 temas.
const FAIXAS_IDADE = [
  { chave: "0-7", campo: "faixa0a7", titulo: "0–7d", fundo: "transparent", texto: "inherit" },
  { chave: "8-15", campo: "faixa8a15", titulo: "8–15d", fundo: "#fde68a", texto: "#422006" },
  { chave: "16-30", campo: "faixa16a30", titulo: "16–30d", fundo: "#fdba74", texto: "#431407" },
  { chave: "30+", campo: "faixa30mais", titulo: "30+d", fundo: "#b91c1c", texto: "#ffffff" },
];

const ESTILO_ALERTA = { background: "#b91c1c", color: "#ffffff", fontWeight: 600 };

const COLUNAS_EXPORT_LOJA = [
  { chave: "loja", titulo: "Loja" },
  { chave: "uf", titulo: "UF" },
  { chave: "aguardandoEstoque", titulo: "Aguardando estoque" },
  { chave: "enviadaParaLoja", titulo: "Enviada p/ loja" },
  { chave: "pecaNaLojaAtrasada", titulo: `Peça na loja +${LIMITE_PECA_NA_LOJA_DIAS}d` },
  { chave: "total", titulo: "Total" },
  { chave: "diasMaisAntigo", titulo: "Mais antigo (dias)" },
  ...FAIXAS_IDADE.map((f) => ({ chave: f.campo, titulo: `Parado ${f.titulo}` })),
];

function estiloFaixa(faixa, valor) {
  if (!valor) return { color: "var(--text-secondary)" };
  return { background: faixa.fundo, color: faixa.texto, fontWeight: faixa.fundo === "transparent" ? 400 : 600 };
}

function pecaNaLojaAtrasada(item) {
  return item.status === STATUS_ENVIADA && (item.diasNoStatus ?? 0) > LIMITE_PECA_NA_LOJA_DIAS;
}

// Sem filtro de período/UF — igual Condenados: o objetivo é nunca perder de vista peça
// pendente antiga. Some da lista sozinho quando o status do chamado muda no Desk.
export default function ChamadosAguardandoPeca() {
  const [state, setState] = useState({ status: "loading", payload: null, error: null });
  const [busca, setBusca] = useState("");
  // Loja escolhida no painel "Por loja" — filtra a lista detalhada; clicar de novo desfaz.
  const [lojaSelecionada, setLojaSelecionada] = useState(null);
  // Filtro do StatTile de alerta: só "peça na loja há +7 dias sem instalação".
  const [soPecaNaLojaAtrasada, setSoPecaNaLojaAtrasada] = useState(false);
  const drill = useDrillDown();
  const navigate = useNavigate();

  async function carregar(forceRefresh = false) {
    setState((s) => ({ ...s, status: "loading" }));
    try {
      const payload = await fetchAguardandoPeca({ forceRefresh });
      setState({ status: "ready", payload, error: null });
    } catch (error) {
      setState({ status: "error", payload: null, error: error.message });
    }
  }

  useEffect(() => {
    carregar();
  }, []);

  const payload = state.payload;
  const itens = payload?.itens ?? [];
  const maisAntigo = itens[0];
  const porStatus = payload?.porStatus ?? {};
  const totalPecaNaLojaAtrasada = payload?.pecaNaLojaAtrasada ?? 0;

  // Achata as faixas em campos simples pra ordenação (useSort) e exportação Excel.
  const porLoja = useMemo(
    () =>
      (payload?.porLoja ?? []).map((l) => ({
        ...l,
        pecaNaLojaAtrasada: l.pecaNaLojaAtrasada ?? 0,
        ...Object.fromEntries(FAIXAS_IDADE.map((f) => [f.campo, l.faixas?.[f.chave] ?? 0])),
      })),
    [payload]
  );

  const totaisLoja = porLoja.reduce(
    (acc, l) => ({
      aguardandoEstoque: acc.aguardandoEstoque + l.aguardandoEstoque,
      enviadaParaLoja: acc.enviadaParaLoja + l.enviadaParaLoja,
      pecaNaLojaAtrasada: acc.pecaNaLojaAtrasada + l.pecaNaLojaAtrasada,
      total: acc.total + l.total,
      diasMaisAntigo: Math.max(acc.diasMaisAntigo ?? -Infinity, l.diasMaisAntigo ?? -Infinity),
      ...Object.fromEntries(FAIXAS_IDADE.map((f) => [f.campo, acc[f.campo] + l[f.campo]])),
    }),
    {
      aguardandoEstoque: 0,
      enviadaParaLoja: 0,
      pecaNaLojaAtrasada: 0,
      total: 0,
      diasMaisAntigo: null,
      ...Object.fromEntries(FAIXAS_IDADE.map((f) => [f.campo, 0])),
    }
  );
  const diasMaisAntigoGeral = Number.isFinite(totaisLoja.diasMaisAntigo) ? totaisLoja.diasMaisAntigo : null;

  const lojaOrdenacao = useSort(porLoja, "total", "desc");

  function alternarLoja(loja) {
    setLojaSelecionada((atual) => (atual === loja ? null : loja));
  }

  const filtrados = itens.filter((c) => {
    if (lojaSelecionada !== null && (c.cliente ?? "Sem loja") !== lojaSelecionada) return false;
    if (soPecaNaLojaAtrasada && !pecaNaLojaAtrasada(c)) return false;
    const termo = busca.trim().toLowerCase();
    if (!termo) return true;
    return (
      c.assunto.toLowerCase().includes(termo) ||
      c.codChamado.toLowerCase().includes(termo) ||
      (c.cliente ?? "").toLowerCase().includes(termo)
    );
  });

  const { sorted, sortKey, sortDir, toggleSort } = useSort(filtrados, "diasParado", "desc");

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Aguardando Peça</h2>
          <p className="subtitle">
            Todo chamado com status "Aguardando Peça do Estoque" ou "Peça Enviada para Loja" agora, de
            qualquer período — sai da lista sozinho quando o status muda no Desk.
          </p>
        </div>
        <button className="refresh-btn" onClick={() => carregar(true)} disabled={state.status === "loading"}>
          {state.status === "loading" ? "Atualizando..." : "Atualizar agora"}
        </button>
      </div>

      {state.status === "error" && <div className="state-banner error">Erro ao carregar aguardando peça: {state.error}</div>}
      {state.status === "loading" && !payload && <p className="subtitle">Carregando...</p>}

      {payload && (
        <>
          <section className="stat-grid">
            <StatTile
              label="Total pendente"
              value={payload.total}
              statusClass={payload.total > 0 ? "status-warning" : undefined}
            />
            <StatTile
              label="Parado há mais tempo"
              value={payload.diasParadoMaisAntigo !== null ? `${payload.diasParadoMaisAntigo} dias` : "—"}
              meta={maisAntigo ? `${maisAntigo.codChamado} — ${maisAntigo.cliente ?? "—"}` : undefined}
              statusClass={payload.diasParadoMaisAntigo > 0 ? "status-warning" : undefined}
            />
            <StatTile label={STATUS_ESTOQUE} value={porStatus[STATUS_ESTOQUE] ?? 0} />
            <StatTile label={STATUS_ENVIADA} value={porStatus[STATUS_ENVIADA] ?? 0} />
            <StatTile
              label={`Peça na loja há +${LIMITE_PECA_NA_LOJA_DIAS} dias (não instalada)`}
              value={totalPecaNaLojaAtrasada}
              statusClass={totalPecaNaLojaAtrasada > 0 ? "status-critical" : undefined}
              meta={
                soPecaNaLojaAtrasada
                  ? "Filtro ativo na lista — clique pra desfazer"
                  : totalPecaNaLojaAtrasada > 0
                    ? "Clique pra filtrar a lista abaixo"
                    : undefined
              }
              onClick={
                totalPecaNaLojaAtrasada > 0 || soPecaNaLojaAtrasada ? () => setSoPecaNaLojaAtrasada((v) => !v) : undefined
              }
            />
          </section>

          {drill.pilha !== null && (
            <Modal
              title={drill.topo?.titulo ?? ""}
              onClose={drill.fechar}
              onBack={drill.pilha.length > 1 ? drill.voltar : undefined}
            >
              <DrillDownContent topo={drill.topo} onAtualizarTopo={drill.atualizarTopo} onAbrirChamado={drill.abrirChamado} onAbrirLista={drill.abrirListaEmpilhada} />
            </Modal>
          )}

          {porLoja.length > 0 && (
            <div className="panel full-width">
              <div className="panel-header-row">
                <div>
                  <h2>Por loja</h2>
                  <p className="subtitle">Clique numa loja pra filtrar a lista abaixo — clique de novo pra desfazer</p>
                </div>
                <button
                  className="refresh-btn"
                  onClick={() => exportarLinhas(lojaOrdenacao.sorted, COLUNAS_EXPORT_LOJA, "aguardando-peca-por-loja").catch((erro) => console.error("Falha ao exportar Excel:", erro))}
                >
                  Exportar Excel
                </button>
              </div>
              <table className="aguardando-peca-lojas">
                <thead>
                  <tr>
                    <SortableTh label="Loja" sortKeyName="loja" sortKey={lojaOrdenacao.sortKey} sortDir={lojaOrdenacao.sortDir} onSort={lojaOrdenacao.toggleSort} />
                    <SortableTh label="UF" sortKeyName="uf" sortKey={lojaOrdenacao.sortKey} sortDir={lojaOrdenacao.sortDir} onSort={lojaOrdenacao.toggleSort} />
                    <SortableTh
                      label="Aguardando estoque"
                      sortKeyName="aguardandoEstoque"
                      sortKey={lojaOrdenacao.sortKey}
                      sortDir={lojaOrdenacao.sortDir}
                      onSort={lojaOrdenacao.toggleSort}
                      className="num"
                    />
                    <SortableTh
                      label="Enviada p/ loja"
                      sortKeyName="enviadaParaLoja"
                      sortKey={lojaOrdenacao.sortKey}
                      sortDir={lojaOrdenacao.sortDir}
                      onSort={lojaOrdenacao.toggleSort}
                      className="num"
                    />
                    <SortableTh
                      label={`Peça na loja +${LIMITE_PECA_NA_LOJA_DIAS}d`}
                      sortKeyName="pecaNaLojaAtrasada"
                      sortKey={lojaOrdenacao.sortKey}
                      sortDir={lojaOrdenacao.sortDir}
                      onSort={lojaOrdenacao.toggleSort}
                      className="num"
                    />
                    <SortableTh
                      label="Total"
                      sortKeyName="total"
                      sortKey={lojaOrdenacao.sortKey}
                      sortDir={lojaOrdenacao.sortDir}
                      onSort={lojaOrdenacao.toggleSort}
                      className="num"
                    />
                    <SortableTh
                      label="Mais antigo (dias)"
                      sortKeyName="diasMaisAntigo"
                      sortKey={lojaOrdenacao.sortKey}
                      sortDir={lojaOrdenacao.sortDir}
                      onSort={lojaOrdenacao.toggleSort}
                      className="num"
                    />
                    {FAIXAS_IDADE.map((f) => (
                      <SortableTh
                        key={f.chave}
                        label={f.titulo}
                        sortKeyName={f.campo}
                        sortKey={lojaOrdenacao.sortKey}
                        sortDir={lojaOrdenacao.sortDir}
                        onSort={lojaOrdenacao.toggleSort}
                        className="num"
                      />
                    ))}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lojaOrdenacao.sorted.map((l) => (
                    <tr
                      key={l.loja}
                      className={`clickable-row${lojaSelecionada === l.loja ? " linha-selecionada" : ""}`}
                      onClick={() => alternarLoja(l.loja)}
                    >
                      <td>{l.loja}</td>
                      <td>{l.uf ?? "—"}</td>
                      <td className="num">{l.aguardandoEstoque}</td>
                      <td className="num">{l.enviadaParaLoja}</td>
                      <td className="num" style={l.pecaNaLojaAtrasada > 0 ? ESTILO_ALERTA : { color: "var(--text-secondary)" }}>
                        {l.pecaNaLojaAtrasada}
                      </td>
                      <td className="num">
                        <strong>{l.total}</strong>
                      </td>
                      <td className="num">{l.diasMaisAntigo ?? "—"}</td>
                      {FAIXAS_IDADE.map((f) => (
                        <td key={f.chave} className="num" style={estiloFaixa(f, l[f.campo])}>
                          {l[f.campo]}
                        </td>
                      ))}
                      <td>
                        {l.loja !== "Sem loja" && (
                          <button
                            type="button"
                            className="refresh-btn"
                            style={{ padding: "2px 8px", fontSize: 12, whiteSpace: "nowrap" }}
                            title={`Gerar carteira de trabalho da loja ${l.loja}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/carteira?loja=${encodeURIComponent(l.loja)}&pre=pecaEnviada`);
                            }}
                          >
                            Gerar carteira
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="linha-total">
                    <td>TOTAL ({porLoja.length} {porLoja.length === 1 ? "loja" : "lojas"})</td>
                    <td />
                    <td className="num">{totaisLoja.aguardandoEstoque}</td>
                    <td className="num">{totaisLoja.enviadaParaLoja}</td>
                    <td className="num" style={totaisLoja.pecaNaLojaAtrasada > 0 ? ESTILO_ALERTA : undefined}>
                      {totaisLoja.pecaNaLojaAtrasada}
                    </td>
                    <td className="num">{totaisLoja.total}</td>
                    <td className="num">{diasMaisAntigoGeral ?? "—"}</td>
                    {FAIXAS_IDADE.map((f) => (
                      <td key={f.chave} className="num">
                        {totaisLoja[f.campo]}
                      </td>
                    ))}
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          <div className="panel full-width">
            {itens.length === 0 ? (
              <p className="subtitle">Nenhum chamado aguardando peça no momento.</p>
            ) : (
              <>
                <div className="filter-bar">
                  <input
                    type="text"
                    className="search-input"
                    placeholder="Buscar por assunto, código ou cliente..."
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                  />
                  <span className="meta">
                    {filtrados.length} de {itens.length}
                  </span>
                </div>

                {(lojaSelecionada !== null || soPecaNaLojaAtrasada) && (
                  <div className="filtro-chips">
                    {lojaSelecionada !== null && (
                      <span className="filtro-chip">
                        <strong>Loja:</strong> {lojaSelecionada}
                        <button type="button" title="Limpar filtro de loja" onClick={() => setLojaSelecionada(null)}>
                          ×
                        </button>
                      </span>
                    )}
                    {soPecaNaLojaAtrasada && (
                      <span className="filtro-chip">
                        <strong>Peça na loja há +{LIMITE_PECA_NA_LOJA_DIAS} dias</strong>
                        <button type="button" title="Limpar filtro de peça na loja" onClick={() => setSoPecaNaLojaAtrasada(false)}>
                          ×
                        </button>
                      </span>
                    )}
                    <button
                      type="button"
                      className="filtro-limpar"
                      onClick={() => {
                        setLojaSelecionada(null);
                        setSoPecaNaLojaAtrasada(false);
                      }}
                    >
                      Limpar filtros
                    </button>
                  </div>
                )}

                {sorted.length === 0 ? (
                  <p className="subtitle">Nenhum chamado corresponde a esse filtro.</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <SortableTh label="Código" sortKeyName="codChamado" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                        <SortableTh label="Assunto" sortKeyName="assunto" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                        <SortableTh label="Cliente" sortKeyName="cliente" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                        <SortableTh label="Área" sortKeyName="especialidade" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                        <SortableTh label="Status" sortKeyName="status" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                        <th>Equipamento (Ic)</th>
                        <SortableTh label="Causa" sortKeyName="causa" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                        <SortableTh
                          label="Dias parado"
                          sortKeyName="diasParado"
                          sortKey={sortKey}
                          sortDir={sortDir}
                          onSort={toggleSort}
                          className="num"
                        />
                        <SortableTh label="Operador" sortKeyName="operador" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map((c) => (
                        <tr
                          key={c.chave}
                          className="clickable-row"
                          onClick={() => drill.abrirChamado({ chave: c.chave, codChamado: c.codChamado })}
                        >
                          <td>{c.codChamado}</td>
                          <td title={c.assunto}>{assuntoSemPrefixo(c.assunto)}</td>
                          <td>{c.cliente ?? "—"}</td>
                          <td>{c.especialidade ?? "—"}</td>
                          <td>
                            {c.status ?? "—"}
                            {c.status === STATUS_ENVIADA && c.diasNoStatus != null && (
                              <div style={{ marginTop: 4 }}>
                                <span
                                  className="badge-nivel"
                                  style={
                                    pecaNaLojaAtrasada(c)
                                      ? ESTILO_ALERTA
                                      : { background: "#fde68a", color: "#422006" }
                                  }
                                  title="Dias desde que o chamado entrou em “Peça Enviada para Loja”"
                                >
                                  PEÇA NA LOJA há {c.diasNoStatus} {c.diasNoStatus === 1 ? "dia" : "dias"}
                                </span>
                              </div>
                            )}
                          </td>
                          <td>{c.ics.length > 0 ? c.ics.join(", ") : "—"}</td>
                          <td>{c.causa ?? "—"}</td>
                          <td className="num">{c.diasParado ?? "—"}</td>
                          <td>{c.operador}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
