import { useEffect, useState } from "react";
import { fetchConfiguracaoPreventivas, salvarConfiguracaoPreventivas } from "../api.js";
import { errosConfiguracaoPreventivas } from "../lib/planoPreventivas.js";

function normalizarChave(texto) {
  return texto.trim().toLowerCase().replace(/\s+/g, " ");
}

// Campo de meses: vazio = sem periodicidade.
function MesesInput({ value, onChange, ariaLabel }) {
  return (
    <input
      type="number"
      min="1"
      step="1"
      className="search-input"
      style={{ maxWidth: 110 }}
      placeholder="sem"
      aria-label={ariaLabel}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}

export default function ConfiguracaoPreventivas() {
  const [state, setState] = useState({ status: "loading", config: null, grupos: [], error: null });
  const [novoEquipamento, setNovoEquipamento] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [salvo, setSalvo] = useState(false);

  useEffect(() => {
    fetchConfiguracaoPreventivas()
      .then(({ config, grupos }) => setState({ status: "ready", config, grupos: grupos ?? [], error: null }))
      .catch((error) => setState({ status: "error", config: null, grupos: [], error: error.message }));
  }, []);

  function alterar(mudanca) {
    setState((s) => ({ ...s, config: mudanca(s.config) }));
    setSalvo(false);
  }

  function setGrupo(grupo, meses) {
    alterar((c) => {
      const porGrupo = { ...c.porGrupo };
      // Valor inválido (0, negativo, fracionado) fica no estado para aparecer como erro — não some.
      if (meses === null) delete porGrupo[grupo];
      else porGrupo[grupo] = meses;
      return { ...c, porGrupo };
    });
  }

  function setEquipamento(chave, meses) {
    alterar((c) => ({ ...c, porEquipamento: { ...c.porEquipamento, [chave]: meses ?? null } }));
  }

  function removerEquipamento(chave) {
    alterar((c) => {
      const porEquipamento = { ...c.porEquipamento };
      delete porEquipamento[chave];
      return { ...c, porEquipamento };
    });
  }

  function adicionarEquipamento() {
    const chave = normalizarChave(novoEquipamento);
    if (!chave || Object.prototype.hasOwnProperty.call(state.config.porEquipamento, chave)) return;
    setEquipamento(chave, 1);
    setNovoEquipamento("");
  }

  const erros = errosConfiguracaoPreventivas(state.config);

  async function handleSalvar() {
    if (erros.length > 0) return;
    setSalvando(true);
    try {
      const { config } = await salvarConfiguracaoPreventivas(state.config);
      setState((s) => ({ ...s, config, error: null }));
      setSalvo(true);
    } catch (error) {
      setState((s) => ({ ...s, error: error.message }));
      setSalvo(false);
    } finally {
      setSalvando(false);
    }
  }

  if (state.status === "loading") return <p className="subtitle">Carregando configuração...</p>;
  if (state.status === "error") return <div className="state-banner error">Erro ao carregar configuração: {state.error}</div>;

  const { config } = state;
  const grupos = [...new Set([...state.grupos, ...Object.keys(config.porGrupo)])];
  const equipamentos = Object.entries(config.porEquipamento).sort(([a], [b]) => a.localeCompare(b, "pt-BR"));

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Plano de preventivas</h2>
          <p className="subtitle">
            De quantos em quantos meses cada equipamento deve receber preventiva. A regra por equipamento vale mais que a do
            grupo; campo vazio = sem periodicidade (não entra no cálculo de vencidas).
          </p>
        </div>
        <button className="refresh-btn" onClick={handleSalvar} disabled={salvando || erros.length > 0}>
          {salvando ? "Salvando..." : salvo ? "Salvo ✓" : "Salvar alterações"}
        </button>
      </div>

      {state.error && <div className="state-banner error">Erro ao salvar: {state.error}</div>}
      {erros.length > 0 && (
        <div className="state-banner warning">
          Corrija antes de salvar:
          <ul style={{ margin: "4px 0 0" }}>
            {erros.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel full-width">
        <h2>Janela de aviso</h2>
        <div className="filter-bar">
          <input
            type="number"
            min="0"
            step="1"
            className="search-input"
            style={{ maxWidth: 110 }}
            aria-label="Janela de aviso em dias"
            value={config.janelaAvisoDias ?? ""}
            onChange={(e) => alterar((c) => ({ ...c, janelaAvisoDias: e.target.value === "" ? null : Number(e.target.value) }))}
          />
          <span className="meta">dias antes da data prevista a preventiva aparece como "vence em breve".</span>
        </div>
      </div>

      <div className="panel full-width">
        <h2>Por grupo de equipamento</h2>
        <table>
          <thead>
            <tr>
              <th>Grupo</th>
              <th>Periodicidade (meses)</th>
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => (
              <tr key={g}>
                <td>{g}</td>
                <td>
                  <MesesInput value={config.porGrupo[g]} onChange={(meses) => setGrupo(g, meses)} ariaLabel={`Periodicidade do grupo ${g}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="panel full-width">
        <h2>Por equipamento (exceções)</h2>
        <p className="subtitle">
          Vale para o nome exato e para variações com sufixo (ex.: "gerador" cobre "Gerador - quinzenal").
        </p>
        <table>
          <thead>
            <tr>
              <th>Equipamento</th>
              <th>Periodicidade (meses)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {equipamentos.map(([chave, meses]) => (
              <tr key={chave}>
                <td>{chave}</td>
                <td>
                  <MesesInput value={meses} onChange={(m) => setEquipamento(chave, m)} ariaLabel={`Periodicidade de ${chave}`} />
                  {meses === null && <span className="meta"> sem periodicidade</span>}
                </td>
                <td>
                  <button type="button" className="link-btn" onClick={() => removerEquipamento(chave)}>
                    Remover
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="filter-bar">
          <input
            type="text"
            className="search-input"
            style={{ maxWidth: 260 }}
            placeholder="Nome do equipamento..."
            value={novoEquipamento}
            onChange={(e) => setNovoEquipamento(e.target.value)}
          />
          <button className="refresh-btn" onClick={adicionarEquipamento} disabled={!novoEquipamento.trim()}>
            + Adicionar exceção
          </button>
        </div>
      </div>
    </div>
  );
}
