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
