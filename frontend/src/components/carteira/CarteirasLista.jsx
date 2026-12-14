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
