// Plano de preventivas por loja × equipamento (aba padrão da página Equipamentos). Usa o
// histórico inteiro em cache (sem período): última preventiva concluída, próxima prevista
// (última + periodicidade configurada) e situação. Filtros de UF/cliente/grupo vão pro
// backend; situação e busca são aplicados aqui.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fetchPlanoPreventivas } from "../api.js";
import { StatTile } from "./StatTile.jsx";
import { UfSelect } from "./UfSelect.jsx";
import { Modal } from "./Modal.jsx";
import { DrillDownContent } from "./DrillDownContent.jsx";
import { useDrillDown } from "../lib/useDrillDown.js";
import { formatBR } from "../lib/datas.js";
import {
  SITUACOES_PLANO,
  agruparPorLoja,
  filtrarLinhasPlano,
  infoSituacao,
  resumoPeriodicidades,
  rotuloPeriodicidade,
  rotuloPrazo,
} from "../lib/planoPreventivas.js";

const COLUNAS = 8;

export function PlanoPreventivas({ cliente, onClienteChange, uf, onUfChange, ufs }) {
  const [grupo, setGrupo] = useState("");
  const [situacao, setSituacao] = useState("");
  const [busca, setBusca] = useState("");
  const [recolhidas, setRecolhidas] = useState(new Set());
  const [state, setState] = useState({ status: "loading", payload: null, error: null });
  const drill = useDrillDown();
  const seq = useRef(0);

  useEffect(() => {
    const atual = ++seq.current;
    setState((s) => ({ ...s, status: "loading" }));
    fetchPlanoPreventivas({ uf: uf || undefined, cliente: cliente || undefined, grupo: grupo || undefined })
      .then((payload) => {
        if (atual === seq.current) setState({ status: "ready", payload, error: null });
      })
      .catch((error) => {
        if (atual === seq.current) setState({ status: "error", payload: null, error: error.message });
      });
  }, [uf, cliente, grupo]);

  const payload = state.payload;
  const linhasFiltradas = useMemo(
    () => filtrarLinhasPlano(payload?.linhas ?? [], { situacao, busca }),
    [payload, situacao, busca]
  );
  const lojas = useMemo(() => agruparPorLoja(linhasFiltradas), [linhasFiltradas]);

  // Mesmo recorte do indicador: UF, cliente e grupo de equipamento (grupo efetivo no backend).
  const filtroAbertasBase = {
    tipo: "Preventiva",
    situacaoVolume: "aberto",
    uf: uf || undefined,
    cliente: cliente || undefined,
    grupoEquipamento: grupo || undefined,
  };

  function alternarSituacao(valor) {
    setSituacao((atual) => (atual === valor ? "" : valor));
  }

  function alternarLoja(nome) {
    setRecolhidas((atual) => {
      const novo = new Set(atual);
      if (novo.has(nome)) novo.delete(nome);
      else novo.add(nome);
      return novo;
    });
  }

  function abrirAbertas(linha) {
    drill.abrirLista(
      { tipo: "Preventiva", situacaoVolume: "aberto", cliente: linha.cliente, equipamento: linha.equipamento },
      `Preventivas abertas — ${linha.equipamento} — ${linha.cliente}`
    );
  }

  if (state.status === "error") return <div className="state-banner error">Erro ao carregar o plano: {state.error}</div>;
  if (!payload) return <p className="subtitle">Calculando plano de preventivas...</p>;

  const { totais, ranking, config, grupos, historicoDesde } = payload;

  return (
    <div>
      <section className="stat-grid">
        <StatTile
          label="Vencidas"
          value={totais.vencida}
          statusClass={totais.vencida > 0 ? "status-critical" : undefined}
          meta={situacao === "vencida" ? "Filtrando — clique para limpar" : "Clique para filtrar"}
          className={situacao === "vencida" ? "ativo" : undefined}
          onClick={() => alternarSituacao("vencida")}
        />
        <StatTile
          label={`Vencem em até ${config.janelaAvisoDias} dias`}
          value={totais.vence}
          statusClass={totais.vence > 0 ? "status-warning" : undefined}
          meta={situacao === "vence" ? "Filtrando — clique para limpar" : "Clique para filtrar"}
          className={situacao === "vence" ? "ativo" : undefined}
          onClick={() => alternarSituacao("vence")}
        />
        <StatTile
          label="Em dia"
          value={totais["em-dia"]}
          statusClass="status-good"
          meta={situacao === "em-dia" ? "Filtrando — clique para limpar" : "Clique para filtrar"}
          className={situacao === "em-dia" ? "ativo" : undefined}
          onClick={() => alternarSituacao("em-dia")}
        />
        <StatTile
          label="Sem execução"
          value={totais["sem-execucao"]}
          meta={situacao === "sem-execucao" ? "Filtrando — clique para limpar" : "Só preventivas abertas, nenhuma concluída"}
          className={situacao === "sem-execucao" ? "ativo" : undefined}
          onClick={() => alternarSituacao("sem-execucao")}
        />
        <StatTile
          label="Preventivas abertas"
          value={totais.abertas}
          meta="Clique para ver a lista"
          onClick={() =>
            drill.abrirLista(filtroAbertasBase, `Preventivas abertas${grupo ? ` — ${grupo}` : ""}${cliente ? ` — ${cliente}` : ""}`)
          }
        />
      </section>

      <p className="meta plano-periodicidades">
        Periodicidades: {resumoPeriodicidades(config)} · aviso {config.janelaAvisoDias} dias antes —{" "}
        <Link to="/configuracoes?aba=preventivas">alterar em Configurações</Link>
      </p>

      <div className="filter-bar">
        <UfSelect value={uf} onChange={onUfChange} ufs={ufs} />
        <select value={grupo} onChange={(e) => setGrupo(e.target.value)} aria-label="Grupo de equipamento">
          <option value="">Todos os grupos</option>
          {[...new Set([...(grupos ?? []), ...(grupo ? [grupo] : [])])].map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <select value={situacao} onChange={(e) => setSituacao(e.target.value)} aria-label="Situação">
          <option value="">Todas as situações</option>
          {SITUACOES_PLANO.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <input
          type="text"
          className="search-input"
          placeholder="Buscar loja ou equipamento..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        {state.status === "loading" && <span className="meta">Atualizando...</span>}
      </div>

      <div className="plano-layout">
        <div className="panel full-width">
          <h2>
            Equipamentos por loja ({linhasFiltradas.length} de {payload.linhas.length})
          </h2>
          {lojas.length === 0 ? (
            <p className="subtitle">Nenhum equipamento com preventiva para esses filtros.</p>
          ) : (
            <div className="tabela-rolavel">
              <table>
                <thead>
                  <tr>
                    <th>Equipamento</th>
                    <th>Grupo</th>
                    <th>Periodicidade</th>
                    <th>Última concluída</th>
                    <th>Próxima prevista</th>
                    <th>Situação</th>
                    <th className="num">Abertas</th>
                    <th />
                  </tr>
                </thead>
                {lojas.map((loja) => {
                  const aberta = !recolhidas.has(loja.cliente);
                  return (
                    <tbody key={loja.cliente}>
                      <tr className="grupo-cabecalho">
                        <td colSpan={COLUNAS}>
                          <button
                            type="button"
                            className="grupo-cabecalho-botao"
                            aria-expanded={aberta}
                            onClick={() => alternarLoja(loja.cliente)}
                          >
                            {aberta ? "▾" : "▸"} <strong>{loja.cliente}</strong>
                            {loja.uf ? ` (${loja.uf})` : ""}{" "}
                            <span className="grupo-contagem">
                              — {loja.linhas.length} equipamento(s)
                              {loja.vencidas > 0 ? ` · ${loja.vencidas} vencida(s)` : ""}
                              {loja.vencem > 0 ? ` · ${loja.vencem} vence(m) em breve` : ""}
                            </span>
                          </button>
                        </td>
                      </tr>
                      {aberta &&
                        loja.linhas.map((l) => {
                          const info = infoSituacao(l.situacao);
                          const programar = l.situacao === "vencida" || l.situacao === "vence";
                          return (
                            <tr key={`${l.cliente}|${l.chaveEquipamento}`}>
                              <td>{l.equipamento}</td>
                              <td>{l.grupo}</td>
                              <td>{rotuloPeriodicidade(l.periodicidadeMeses)}</td>
                              <td>
                                {l.ultima ? (
                                  <button
                                    type="button"
                                    className="link-btn"
                                    title={`Abrir chamado ${l.ultima.codChamado}`}
                                    onClick={() => drill.abrirChamado({ chave: l.ultima.chave, codChamado: l.ultima.codChamado })}
                                  >
                                    {formatBR(l.ultima.data)}
                                  </button>
                                ) : (
                                  "—"
                                )}
                                {l.coberturaPor && (
                                  <div className="meta" title="A preventiva geral do grupo nesta loja é mais recente que a do próprio item">
                                    via preventiva geral de {l.coberturaPor}
                                  </div>
                                )}
                              </td>
                              <td>
                                {l.proxima ? (
                                  <>
                                    {formatBR(l.proxima)} <span className="meta">{rotuloPrazo(l.diasParaVencer)}</span>
                                  </>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td>
                                <span className={`selo-plano ${info.selo}`}>{info.label}</span>
                              </td>
                              <td className="num">
                                {l.abertas.length > 0 ? (
                                  <button type="button" className="link-btn" onClick={() => abrirAbertas(l)}>
                                    {l.abertas.length}
                                  </button>
                                ) : (
                                  "0"
                                )}
                              </td>
                              <td>
                                {programar && (
                                  <Link to={`/carteira?loja=${encodeURIComponent(l.cliente)}`} title="Montar carteira de trabalho para esta loja">
                                    Programar →
                                  </Link>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  );
                })}
              </table>
            </div>
          )}
          <p className="plano-aviso">
            Só aparecem pares loja × equipamento que já tiveram ao menos uma preventiva registrada no Desk
            {historicoDesde ? `; histórico desde ${formatBR(historicoDesde)}` : ""}. Equipamento que nunca teve preventiva não
            entra no plano.
          </p>
        </div>

        <aside className="panel plano-ranking">
          <h2>Lojas com mais vencidas</h2>
          {ranking.length === 0 ? (
            <p className="subtitle">Nenhuma loja com preventiva vencida.</p>
          ) : (
            <>
              <p className="meta">Clique numa loja para filtrar a página por ela.</p>
              <table>
                <thead>
                  <tr>
                    <th>Loja</th>
                    <th className="num">Vencidas</th>
                  </tr>
                </thead>
                <tbody>
                  {ranking.map((loja) => (
                    <tr
                      key={loja.cliente}
                      className={loja.cliente === cliente ? "linha-selecionada" : undefined}
                      onClick={() => onClienteChange(loja.cliente === cliente ? "" : loja.cliente)}
                      title={loja.cliente === cliente ? "Remover filtro de cliente" : `Filtrar por ${loja.cliente}`}
                    >
                      <td>
                        {loja.cliente}
                        {loja.uf ? <span className="meta"> ({loja.uf})</span> : null}
                      </td>
                      <td className="num">{loja.vencidas}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </aside>
      </div>

      {drill.pilha !== null && (
        <Modal title={drill.trilha ?? drill.topo?.titulo ?? ""} onClose={drill.fechar} onBack={drill.pilha.length > 1 ? drill.voltar : undefined}>
          <DrillDownContent
            topo={drill.topo}
            onAtualizarTopo={drill.atualizarTopo}
            onAbrirChamado={drill.abrirChamado}
            onAbrirLista={drill.abrirListaEmpilhada}
          />
        </Modal>
      )}
    </div>
  );
}
