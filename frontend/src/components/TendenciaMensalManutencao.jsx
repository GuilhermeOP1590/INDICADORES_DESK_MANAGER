import { useEffect, useRef, useState } from "react";
import { fetchTendenciaMensalManutencao } from "../api.js";
import { MonthlyBarChart } from "./MonthlyBarChart.jsx";
import { DateFilterBar } from "./DateFilterBar.jsx";
import { Modal } from "./Modal.jsx";
import { DrillDownContent } from "./DrillDownContent.jsx";
import { useDrillDown } from "../lib/useDrillDown.js";
import { periodoMesFiscal, periodoDoPontoDaSerie } from "../lib/datas.js";

const formatBRL = (valor) => valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const formatDias = (valor) => `${valor}d`;

const TIPO_POR_SERIE = { valorPreventiva: "Preventiva", valorCorretiva: "Corretiva" };

// `cliente`/`uf`/`q` (opcionais) vêm dos filtros da página de Manutenção: o cálculo e o drill
// respeitam os três. Mudar um filtro (ou o período daqui) descarta o resultado anterior e
// invalida um cálculo em andamento (seq) — a resposta velha nunca aparece sob o filtro novo.
export function TendenciaMensalManutencao({ cliente, uf, q }) {
  const [periodo, setPeriodo] = useState(periodoMesFiscal());
  const [state, setState] = useState({ status: "idle", payload: null, error: null });
  const drill = useDrillDown();
  const seqCalculo = useRef(0);

  useEffect(() => {
    seqCalculo.current += 1;
    setState({ status: "idle", payload: null, error: null });
  }, [cliente, uf, q, periodo.dataInicio, periodo.dataFim]);

  // Clique numa barra de despesa filtra também pelo tipo da série (Preventiva/Corretiva); no
  // gráfico de tempo aguardando peça (série única, sem tipo em TIPO_POR_SERIE) abre o mês inteiro.
  function abrirMes(mes, dataKey) {
    const tipo = TIPO_POR_SERIE[dataKey];
    const { dataInicio, dataFim, titulo } = periodoDoPontoDaSerie(mes, "mes");
    drill.abrirLista(
      { especialidade: "Manutenção", ...(tipo ? { tipo } : {}), dataInicio, dataFim, uf, cliente, q },
      tipo ? `${titulo} — ${tipo}` : titulo
    );
  }

  async function calcular() {
    const seq = ++seqCalculo.current;
    setState((s) => ({ ...s, status: "loading" }));
    try {
      const payload = await fetchTendenciaMensalManutencao({ ...periodo, uf, cliente, q });
      if (seq !== seqCalculo.current) return;
      setState({ status: "ready", payload, error: null });
    } catch (error) {
      if (seq !== seqCalculo.current) return;
      setState({ status: "error", payload: null, error: error.message });
    }
  }

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Tendência mensal</h2>
          <p className="subtitle">
            Despesas Preventiva x Corretiva e tempo aguardando peça, mês a mês — busca o histórico
            de cada chamado do período, pode levar um tempo (quanto maior o período, mais demora).
          </p>
        </div>
        <DateFilterBar periodo={periodo} onChange={setPeriodo} />
        <button className="refresh-btn" onClick={calcular} disabled={state.status === "loading"}>
          {state.status === "loading" ? "Calculando..." : "Calcular"}
        </button>
      </div>

      {state.status === "error" && <div className="state-banner error">Erro ao calcular: {state.error}</div>}

      {state.payload &&
        (state.payload.tendencia.length === 0 ? (
          <p className="subtitle">Nenhum chamado de Manutenção nesse período.</p>
        ) : (
          <>
            <div className="panel full-width">
              <h2>Despesas por mês</h2>
              <p className="subtitle">Preventiva x Corretiva, somando o valor aprovado de cada chamado</p>
              <MonthlyBarChart
                data={state.payload.tendencia}
                series={[
                  { dataKey: "valorPreventiva", name: "Preventiva", color: "var(--series-3)" },
                  { dataKey: "valorCorretiva", name: "Corretiva", color: "var(--series-2)" },
                ]}
                formatValue={formatBRL}
                onBarClick={abrirMes}
              />
            </div>

            <div className="panel full-width">
              <h2>Tempo aguardando peça por mês</h2>
              <p className="subtitle">Dias acumulados em "Aguardando Peça do Estoque" + "Peça Enviada para Loja"</p>
              <MonthlyBarChart
                data={state.payload.tendencia}
                series={[{ dataKey: "tempoAguardandoPecaDias", name: "Dias aguardando peça", color: "var(--series-5)" }]}
                formatValue={formatDias}
                onBarClick={abrirMes}
              />
            </div>
          </>
        ))}

      {drill.pilha !== null && (
        <Modal title={drill.topo?.titulo ?? ""} onClose={drill.fechar} onBack={drill.pilha.length > 1 ? drill.voltar : undefined}>
          <DrillDownContent topo={drill.topo} onAtualizarTopo={drill.atualizarTopo} onAbrirChamado={drill.abrirChamado} onAbrirLista={drill.abrirListaEmpilhada} />
        </Modal>
      )}
    </div>
  );
}
