import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fetchManutencao, fetchManutencaoCausas, fetchPlanoPreventivas, fetchSlaNivelDetalhe } from "../api.js";
import { StatTile } from "../components/StatTile.jsx";
import { SlaNiveisPanel } from "../components/SlaNiveisPanel.jsx";
import { TeamPerformanceCards } from "../components/TeamPerformanceCards.jsx";
import { MaximizableChart } from "../components/MaximizableChart.jsx";
import { CausaPanel } from "../components/CausaPanel.jsx";
import { OperadoresTable } from "../components/OperadoresTable.jsx";
import { SubTabs } from "../components/SubTabs.jsx";
import { DateFilterBar } from "../components/DateFilterBar.jsx";
import { UfSelect } from "../components/UfSelect.jsx";
import { Modal } from "../components/Modal.jsx";
import { DrillDownContent } from "../components/DrillDownContent.jsx";
import { useDrillDown } from "../lib/useDrillDown.js";
import { useUfsDisponiveis } from "../lib/useUfsDisponiveis.js";
import { useClientesDisponiveis } from "../lib/useClientesDisponiveis.js";
import { useFiltroCliente } from "../lib/FiltroClienteContext.jsx";
import { ClienteSelect } from "../components/ClienteSelect.jsx";
import { useDebouncedValue } from "../lib/useDebouncedValue.js";
import { periodoMesFiscal } from "../lib/datas.js";
import { TendenciaMensalManutencao } from "../components/TendenciaMensalManutencao.jsx";

const GERAL = "__geral__";
const TIPOS = ["Preventiva", "Corretiva", "Rotina", "Segurança", "Outros/Não classificado"];
// Status real do Desk pra equipamento avaliado e reprovado pra uso, com laudo técnico anexado
// — precisa de filtro fácil e direto, não só aparecer misturado em "Chamados por status".
const STATUS_CONDENADO = "Condenado e Laudo Anexo (Atenção)";
// Os 2 status do Desk que significam "chamado parado esperando peça" — igual usado no backend
// pra medir tempo parado (historicoChamado.js), aqui só conta quantos estão nesse status agora.
const STATUS_AGUARDANDO_PECA = ["Aguardando Peça do Estoque", "Peça Enviada para Loja"];
const formatBRL = (valor) => valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const COR_POR_TIPO = {
  [GERAL]: "var(--series-1)",
  Preventiva: "var(--series-3)",
  Corretiva: "var(--series-2)",
  Rotina: "var(--series-1)",
  Segurança: "var(--series-8)",
  "Outros/Não classificado": "var(--series-4)",
};

export default function Manutencao() {
  const [state, setState] = useState({ status: "loading", payload: null, error: null });
  const [periodo, setPeriodo] = useState(periodoMesFiscal());
  const [tipoAtivo, setTipoAtivo] = useState(GERAL);
  const [buscaInput, setBuscaInput] = useState("");
  const busca = useDebouncedValue(buscaInput);
  const [uf, setUf] = useState("");
  const [detalhesAprovacao, setDetalhesAprovacao] = useState(null);
  const drill = useDrillDown();
  const ufsDisponiveis = useUfsDisponiveis();
  const clientesDisponiveis = useClientesDisponiveis();
  const { cliente, setCliente } = useFiltroCliente();
  // Só a resposta da carga mais recente vale: trocar filtros rápido não pode deixar na tela o
  // resultado de uma requisição antiga que terminou depois.
  const seqLoad = useRef(0);

  async function load(forceRefresh = false) {
    const seq = ++seqLoad.current;
    setState((s) => ({ ...s, status: "loading" }));
    try {
      const payload = await fetchManutencao({ forceRefresh, ...periodo, q: busca || undefined, uf: uf || undefined, cliente: cliente || undefined });
      if (seq !== seqLoad.current) return;
      setState({ status: "ready", payload, error: null });
    } catch (error) {
      if (seq !== seqLoad.current) return;
      setState({ status: "error", payload: null, error: error.message });
    }
  }

  useEffect(() => {
    load();
    setDetalhesAprovacao(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodo.dataInicio, periodo.dataFim, busca, uf, cliente]);

  // Sub-aba Preventiva: quantas preventivas estão vencidas no plano (histórico inteiro, mesmos
  // filtros de UF/cliente) — só um aviso com atalho para a página do plano.
  const [vencidasPlano, setVencidasPlano] = useState(null);
  useEffect(() => {
    if (tipoAtivo !== "Preventiva") return undefined;
    let ativo = true;
    setVencidasPlano(null);
    fetchPlanoPreventivas({ uf: uf || undefined, cliente: cliente || undefined })
      .then((plano) => ativo && setVencidasPlano(plano.totais.vencida))
      .catch(() => ativo && setVencidasPlano(null));
    return () => {
      ativo = false;
    };
  }, [tipoAtivo, uf, cliente]);

  const contagemPorTipo = Object.fromEntries((state.payload?.porTipo ?? []).map((t) => [t.label, t.total]));
  const detalhe = tipoAtivo === GERAL ? state.payload?.geral : state.payload?.porTipoDetalhe?.[tipoAtivo];

  const filtroBase = {
    especialidade: "Manutenção",
    ...(tipoAtivo === GERAL ? {} : { tipo: tipoAtivo }),
    ...periodo,
    q: busca || undefined,
    uf: uf || undefined,
    cliente: cliente || undefined,
  };

  return (
    <div>
      <div className="page-toolbar">
        <DateFilterBar periodo={periodo} onChange={setPeriodo} />
        <button className="refresh-btn" onClick={() => load(true)} disabled={state.status === "loading"}>
          {state.status === "loading" ? "Atualizando..." : "Atualizar agora"}
        </button>
      </div>

      <div className="filter-bar">
        <input
          type="text"
          className="search-input"
          placeholder="Buscar por assunto, equipamento ou código do chamado..."
          value={buscaInput}
          onChange={(e) => setBuscaInput(e.target.value)}
        />
        <UfSelect value={uf} onChange={setUf} ufs={ufsDisponiveis} />
        <ClienteSelect value={cliente} onChange={setCliente} clientes={clientesDisponiveis} uf={uf} />
      </div>

      {state.status === "error" && <div className="state-banner error">Erro ao carregar indicadores de Manutenção: {state.error}</div>}

      {state.payload && (
        <>
          <div className="meta" style={{ marginBottom: 12 }}>
            {state.payload.total} chamados de Manutenção no período
          </div>

          <SubTabs
            options={[
              { value: GERAL, label: "Geral", count: state.payload.total },
              ...TIPOS.map((tipo) => ({ value: tipo, label: tipo, count: contagemPorTipo[tipo] ?? 0 })),
            ]}
            active={tipoAtivo}
            onChange={setTipoAtivo}
          />

          {tipoAtivo === "Preventiva" && vencidasPlano > 0 && (
            <div className="state-banner warning">
              <strong>{vencidasPlano}</strong> {vencidasPlano === 1 ? "preventiva vencida" : "preventivas vencidas"} no plano de
              preventivas{cliente ? ` de ${cliente}` : ""} — <Link to={uf ? `/equipamentos-ic?uf=${encodeURIComponent(uf)}` : "/equipamentos-ic"}>abrir plano →</Link>
            </div>
          )}

          {tipoAtivo === "Outros/Não classificado" && (
            <div className="state-banner warning">
              Chamados de "Manutenção - Equipamentos" que não são claramente um equipamento (Sesmt, Transporte, testes) — revisar
              depois se algum desses precisa de classificação própria.
            </div>
          )}

          {detalhe && (
            <>
              <section className="stat-grid">
                <StatTile
                  label={`Chamados${tipoAtivo === GERAL ? "" : ` (${tipoAtivo})`}`}
                  value={detalhe.total}
                  onClick={() => drill.abrirLista(filtroBase, `Chamados${tipoAtivo === GERAL ? "" : ` — ${tipoAtivo}`}`)}
                />
                <StatTile
                  label="Aguardando Aprovação"
                  value={detalhe.aguardandoAprovacao.aguardando}
                  statusClass="status-warning"
                  meta={tipoAtivo === GERAL && detalhesAprovacao ? formatBRL(detalhesAprovacao.valorAguardando) : undefined}
                  onClick={() => drill.abrirLista({ ...filtroBase, statusAprovacao: "aguardando" }, "Aguardando Aprovação")}
                />
                <StatTile
                  label="Aguardando Peça"
                  value={detalhe.aguardandoPeca}
                  statusClass={detalhe.aguardandoPeca > 0 ? "status-warning" : undefined}
                  meta={
                    <Link to="/aguardando-peca" onClick={(e) => e.stopPropagation()}>
                      Ver todos pendentes →
                    </Link>
                  }
                  onClick={() =>
                    drill.abrirLista({ ...filtroBase, status: STATUS_AGUARDANDO_PECA.join(",") }, "Aguardando Peça")
                  }
                />
                <StatTile
                  label="Condenado (laudo)"
                  value={detalhe.condenado}
                  statusClass={detalhe.condenado > 0 ? "status-critical" : undefined}
                  meta={
                    <Link to="/condenados" onClick={(e) => e.stopPropagation()}>
                      Ver todos pendentes →
                    </Link>
                  }
                  onClick={() => drill.abrirLista({ ...filtroBase, status: STATUS_CONDENADO }, "Condenado (laudo)")}
                />
                {tipoAtivo === GERAL && detalhesAprovacao && (
                  <StatTile
                    label="Aprovados"
                    value={detalhesAprovacao.jaAvaliados}
                    meta={formatBRL(detalhesAprovacao.valorAvaliado)}
                    onClick={() => drill.abrirLista({ ...filtroBase, statusAprovacao: "avaliado" }, "Aprovados")}
                  />
                )}
                {tipoAtivo === GERAL && detalhesAprovacao && detalhesAprovacao.jaReprovados > 0 && (
                  <StatTile
                    label="Reprovados"
                    value={detalhesAprovacao.jaReprovados}
                    statusClass="status-critical"
                    meta={formatBRL(detalhesAprovacao.valorReprovado)}
                    onClick={() => drill.abrirLista({ ...filtroBase, statusAprovacao: "reprovado" }, "Reprovados")}
                  />
                )}
              </section>

              <TeamPerformanceCards operadores={detalhe.operadores} />

              {tipoAtivo === "Corretiva" && (
                <SlaNiveisPanel
                  porNivel={detalhe.porNivel}
                  onSelecionarNivel={(nivel, label) =>
                    drill.abrirNivelDetalhe({ ...filtroBase, nivel }, `SLA nível ${nivel} — ${label}`, fetchSlaNivelDetalhe)
                  }
                />
              )}

              {drill.pilha !== null && (
                <Modal title={drill.trilha ?? drill.topo?.titulo ?? ""} onClose={drill.fechar} onBack={drill.pilha.length > 1 ? drill.voltar : undefined}>
                  <DrillDownContent topo={drill.topo} onAtualizarTopo={drill.atualizarTopo} onAbrirChamado={drill.abrirChamado} onAbrirLista={drill.abrirListaEmpilhada} />
                </Modal>
              )}

              {tipoAtivo === GERAL && (
                <section className="panel-grid">
                  <MaximizableChart
                    title="Por tipo"
                    subtitle="Preventiva x Corretiva x Rotina x Segurança x Outros, no período — clique numa barra pra ver os chamados"
                    data={state.payload.porTipo}
                    color="var(--series-1)"
                    limit={5}
                    filtroBase={{ especialidade: "Manutenção", ...periodo, q: busca || undefined, uf: uf || undefined, cliente: cliente || undefined }}
                    dimensaoFiltro="tipo"
                  />
                  <CausaPanel
                    key={`${periodo.dataInicio}|${periodo.dataFim}|${busca}|${uf}|${cliente}`}
                    carregar={() => fetchManutencaoCausas({ ...periodo, q: busca || undefined, uf: uf || undefined, cliente: cliente || undefined })}
                    filtroBase={{ especialidade: "Manutenção", ...periodo, q: busca || undefined, uf: uf || undefined, cliente: cliente || undefined }}
                    onCarregado={setDetalhesAprovacao}
                  />
                </section>
              )}

              <section className="panel-grid">
                <MaximizableChart
                  title="Por tipo de equipamento"
                  subtitle={`Agrupado por categoria${tipoAtivo !== GERAL ? ` — ${tipoAtivo}` : ""} — clique numa barra pra ver os equipamentos do grupo`}
                  data={detalhe.porGrupoEquipamento}
                  color={COR_POR_TIPO[tipoAtivo]}
                  limit={10}
                  filtroBase={filtroBase}
                  dimensaoFiltro="grupoEquipamento"
                />

                {cliente ? (
                  // Com o filtro global de cliente o ranking por cliente teria uma barra só.
                  <div className="panel">
                    <h2>Por cliente</h2>
                    <p className="meta">Filtrado por {cliente} — o ranking por cliente fica oculto enquanto o filtro estiver ativo.</p>
                  </div>
                ) : (
                  <MaximizableChart
                    title="Por cliente"
                    subtitle={`Ranking de lojas/unidades${tipoAtivo !== GERAL ? ` — ${tipoAtivo}` : ""} — clique numa barra`}
                    data={detalhe.porCliente}
                    color={COR_POR_TIPO[tipoAtivo]}
                    limit={10}
                    filtroBase={filtroBase}
                    dimensaoFiltro="cliente"
                    resumoPorCliente
                  />
                )}

                <div className="panel full-width">
                  <h2>Por operador</h2>
                  <p className="subtitle">Todos os operadores que atenderam esses chamados no período — clique numa linha</p>
                  <OperadoresTable data={detalhe.operadores} filtroBase={filtroBase} />
                </div>
              </section>

              {tipoAtivo === GERAL && <TendenciaMensalManutencao cliente={cliente || undefined} uf={uf || undefined} q={busca || undefined} />}
            </>
          )}
        </>
      )}
    </div>
  );
}
