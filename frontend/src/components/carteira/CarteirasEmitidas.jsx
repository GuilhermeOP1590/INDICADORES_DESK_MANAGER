// frontend/src/components/carteira/CarteirasEmitidas.jsx
// Lista das carteiras emitidas: reimpressão, "Em campo", baixa e exclusão.
import { useEffect, useState } from "react";
import { atualizarSituacaoCarteira, excluirCarteira, fetchCarteira, fetchCarteiras } from "../../api.js";
import { formatBR } from "../../lib/datas.js";
import { CLASSE_SITUACAO, SITUACOES } from "./constantes.js";
import { BaixaModal } from "./BaixaModal.jsx";

// ---------------------------------------------------------------------------------------------
// Carteiras emitidas
// ---------------------------------------------------------------------------------------------

export function CarteirasEmitidas({ onImprimir }) {
  const [situacao, setSituacao] = useState("");
  const [state, setState] = useState({ status: "loading", lista: [], error: null });
  const [acaoErro, setAcaoErro] = useState(null);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(null);
  const [baixa, setBaixa] = useState(null); // carteira completa em baixa
  const [ocupado, setOcupado] = useState(null); // id em processamento

  async function carregar() {
    setState((s) => ({ ...s, status: "loading" }));
    try {
      const { carteiras } = await fetchCarteiras({ situacao });
      setState({ status: "ready", lista: carteiras, error: null });
    } catch (error) {
      setState({ status: "error", lista: [], error: error.message });
    }
  }

  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [situacao]);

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

  const reimprimir = (id) =>
    executar(id, async () => onImprimir({ preVisualizacao: false, carteira: await fetchCarteira(id) }));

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
        <select value={situacao} onChange={(e) => setSituacao(e.target.value)}>
          <option value="">Todas as situações</option>
          {SITUACOES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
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
                <th>Técnico</th>
                <th>Data visita</th>
                <th>Situação</th>
                <th className="num">Itens</th>
                <th>Concluídos / Pendentes</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {state.lista.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.id}</strong>
                  </td>
                  <td>{c.loja}</td>
                  <td>{c.tecnico}</td>
                  <td>{formatBR(c.dataVisita)}</td>
                  <td>
                    <span className={`carteira-selo ${CLASSE_SITUACAO[c.situacao] ?? ""}`}>{c.situacao}</span>
                  </td>
                  <td className="num">{c.contagem.total}</td>
                  <td>
                    {c.contagem.concluidos} / {c.contagem.pendentes + c.contagem.naoExecutados}
                    {c.contagem.semResultado > 0 && <span className="meta"> · {c.contagem.semResultado} sem baixa</span>}
                  </td>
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
                        {c.situacao === "Emitida" && (
                          <button type="button" className="refresh-btn" onClick={() => marcarEmCampo(c.id)} disabled={ocupado === c.id}>
                            Em campo
                          </button>
                        )}
                        <button type="button" className="refresh-btn" onClick={() => abrirBaixa(c.id)} disabled={ocupado === c.id}>
                          {c.situacao === "Baixada" ? "Ver baixa" : "Dar baixa"}
                        </button>
                        {c.situacao === "Emitida" && (
                          <button type="button" className="carteira-btn-perigo" onClick={() => setConfirmandoExclusao(c.id)}>
                            Excluir
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {state.status === "ready" && state.lista.length === 0 && (
                <tr>
                  <td colSpan={8} className="meta">
                    Nenhuma carteira {situacao ? `com situação "${situacao}"` : "emitida ainda"}.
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
