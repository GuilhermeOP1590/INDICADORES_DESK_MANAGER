import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { fetchEquipamentosPorIc } from "../api.js";
import { StatTile } from "../components/StatTile.jsx";
import { DonutChart } from "../components/DonutChart.jsx";
import { HorizontalBarChart } from "../components/HorizontalBarChart.jsx";
import { RankingTable } from "../components/RankingTable.jsx";
import { Modal } from "../components/Modal.jsx";
import { DrillDownContent } from "../components/DrillDownContent.jsx";
import { DateFilterBar } from "../components/DateFilterBar.jsx";
import { SubTabs } from "../components/SubTabs.jsx";
import { useDrillDown } from "../lib/useDrillDown.js";
import { useClientesDisponiveis } from "../lib/useClientesDisponiveis.js";
import { useFiltroCliente } from "../lib/FiltroClienteContext.jsx";
import { ClienteSelect } from "../components/ClienteSelect.jsx";
import { PlanoPreventivas } from "../components/PlanoPreventivas.jsx";
import { useUfsDisponiveis } from "../lib/useUfsDisponiveis.js";
import { periodoMesFiscal, formatBR } from "../lib/datas.js";

const formatBRL = (valor) => valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Rotina não é manutenção de fato (inspeção/checklist programado), então não entra como opção de
// filtro aqui — só Preventiva x Corretiva importam pra análise de custo/recorrência por equipamento.
const ABAS = [
  { value: "plano", label: "Plano de preventivas" },
  { value: "ic", label: "Por Ic (custo e MTTR)" },
];

const TIPOS_FILTRO = [
  { value: "", label: "Todos" },
  { value: "Preventiva", label: "Preventiva" },
  { value: "Corretiva", label: "Corretiva" },
];

// Modal de perfil de um Ic específico — mantém seu PRÓPRIO useDrillDown/Modal aninhado pra abrir
// o detalhe de um chamado (mesmo padrão já usado em OperadoresTable.jsx), sem precisar estender
// DrillDownContent.jsx com um tipo novo.
function PerfilIc({ ic, onClose }) {
  const drill = useDrillDown();

  const donutData = [
    { label: "Preventiva", total: ic.preventiva },
    { label: "Corretiva", total: ic.corretiva },
  ];

  return (
    <Modal title={ic.ic} onClose={onClose}>
      <section className="stat-grid">
        <StatTile label="Total de chamados" value={ic.total} />
        <StatTile label="Cliente" value={ic.cliente ?? "Não identificado"} />
        <StatTile
          label="Custo aprovado"
          value={formatBRL(ic.custoAprovado)}
          statusClass="status-good"
          meta="Gasto real — reprovado não conta aqui"
        />
        <StatTile
          label="Pendente de aprovação"
          value={formatBRL(ic.custoPendente)}
          statusClass={ic.custoPendente > 0 ? "status-warning" : undefined}
        />
        <StatTile
          label="Reprovado"
          value={formatBRL(ic.custoReprovado)}
          statusClass={ic.custoReprovado > 0 ? "status-critical" : undefined}
          meta="Pedido e negado — não é gasto"
        />
        <StatTile
          label="Recorrência média"
          value={ic.recorrenciaDias !== null ? `a cada ${ic.recorrenciaDias}d` : "poucos dados"}
        />
        <StatTile label="MTTF" value={ic.mttfHoras !== null ? `${ic.mttfHoras}h` : "poucos dados"} />
        <StatTile label="MTTR" value={ic.mttrHoras !== null ? `${ic.mttrHoras}h` : "poucos dados"} />
        <StatTile label="Tempo aguardando peça" value={`${ic.tempoAguardandoPecaDiasTotal} dias`} />
      </section>

      <div className="panel">
        <h2>Preventiva x Corretiva</h2>
        <DonutChart data={donutData} height={200} />
      </div>

      {ic.mttrHoras !== null ? (
        <div className="panel">
          <h2>Composição do MTTR</h2>
          <DonutChart
            data={[
              { label: "Espera de peça", total: ic.mttrAguardandoPecaHoras },
              { label: "Reparo", total: ic.mttrReparoHoras },
            ]}
            height={200}
          />
        </div>
      ) : (
        <div className="panel">
          <h2>Composição do MTTR</h2>
          <p className="subtitle">Poucos dados nesse período.</p>
        </div>
      )}

      <div className="panel full-width">
        <h2>Histórico</h2>
        <table>
          <thead>
            <tr>
              <th>Código</th>
              <th>Data</th>
              <th>Tipo</th>
              <th>Causa</th>
              <th>Status</th>
              <th>Valor</th>
              <th>Horímetro</th>
            </tr>
          </thead>
          <tbody>
            {ic.chamados.map((c) => (
              <tr
                key={c.chave}
                className="clickable-row"
                onClick={() => drill.abrirChamado({ chave: c.chave, codChamado: c.codChamado })}
              >
                <td>{c.codChamado}</td>
                <td>{formatBR(c.dataCriacao)}</td>
                <td>{c.tipo ?? "—"}</td>
                <td>{c.causa ?? "—"}</td>
                <td>{c.status ?? "—"}</td>
                <td className="num">{c.valorAprovacao ? formatBRL(c.valorAprovacao) : "—"}</td>
                <td className="num">{c.horimetro ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {drill.pilha !== null && (
        <Modal title={drill.topo?.titulo ?? ""} onClose={drill.fechar} onBack={drill.pilha.length > 1 ? drill.voltar : undefined}>
          <DrillDownContent topo={drill.topo} onAtualizarTopo={drill.atualizarTopo} onAbrirChamado={drill.abrirChamado} onAbrirLista={drill.abrirListaEmpilhada} />
        </Modal>
      )}
    </Modal>
  );
}

export default function EquipamentosPorIc() {
  const [searchParams, setSearchParams] = useSearchParams();
  const aba = searchParams.get("aba") === "ic" ? "ic" : "plano";
  // ?uf= vem do atalho "abrir plano →" da Manutenção (mantém a UF que estava filtrada lá).
  const [uf, setUf] = useState(() => searchParams.get("uf") ?? "");
  const ufsDisponiveis = useUfsDisponiveis();
  const [periodo, setPeriodo] = useState(periodoMesFiscal());
  const [tipo, setTipo] = useState("");
  const [state, setState] = useState({ status: "idle", payload: null, error: null });
  const [icSelecionado, setIcSelecionado] = useState(null);
  const [graficoAberto, setGraficoAberto] = useState(false);
  const clientesDisponiveis = useClientesDisponiveis();
  const { cliente, setCliente } = useFiltroCliente();
  // Cálculo é sob demanda (botão), então só descartamos respostas antigas quando outro cálculo
  // começou depois (ex.: trocar tipo/cliente no meio de um cálculo demorado).
  const seqCalculo = useRef(0);
  const clienteCalculado = useRef(null);

  async function calcular(tipoAtivo = tipo) {
    const seq = ++seqCalculo.current;
    clienteCalculado.current = cliente;
    setState((s) => ({ ...s, status: "loading" }));
    try {
      const payload = await fetchEquipamentosPorIc({ ...periodo, tipo: tipoAtivo, cliente: cliente || undefined });
      if (seq !== seqCalculo.current) return;
      setState({ status: "ready", payload, error: null });
    } catch (error) {
      if (seq !== seqCalculo.current) return;
      setState({ status: "error", payload: null, error: error.message });
    }
  }

  // Filtro global de cliente trocado (aqui, no ranking do plano ou em outra página) depois de já
  // ter calculado — ou no meio do 1º cálculo: invalida o cálculo em andamento (seq), limpa o
  // resultado do cliente anterior e, se estiver na aba Ic, recalcula; fora dela volta a "idle"
  // (o usuário clica em Calcular quando voltar). Nunca mostra números de outro cliente.
  useEffect(() => {
    if (clienteCalculado.current === null || clienteCalculado.current === cliente) return;
    seqCalculo.current += 1;
    clienteCalculado.current = null;
    setState({ status: "idle", payload: null, error: null });
    if (aba === "ic") calcular();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente]);

  function mudarAba(nova) {
    setSearchParams(nova === "plano" ? {} : { aba: nova }, { replace: true });
  }

  function mudarTipo(novoTipo) {
    setTipo(novoTipo);
    if (state.payload) calcular(novoTipo);
  }

  const selecionarIc = (label, agregado, entry) => setIcSelecionado(entry);

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Equipamentos</h2>
          <p className="subtitle">
            {aba === "plano"
              ? "Plano de preventivas por loja e equipamento: última preventiva concluída, próxima prevista e o que está vencido."
              : "Custo e recorrência por equipamento específico (Ic do DeskManager) — só chamados de Manutenção com Ic identificado na interação."}
          </p>
        </div>
        {aba === "ic" && <DateFilterBar periodo={periodo} onChange={setPeriodo} />}
        <ClienteSelect value={cliente} onChange={setCliente} clientes={clientesDisponiveis} uf={aba === "plano" ? uf : undefined} />
        {aba === "ic" && (
          <button className="refresh-btn" onClick={() => calcular()} disabled={state.status === "loading"}>
            {state.status === "loading" ? "Calculando..." : "Calcular"}
          </button>
        )}
      </div>

      <SubTabs options={ABAS} active={aba} onChange={mudarAba} />

      {aba === "plano" && (
        <PlanoPreventivas cliente={cliente} onClienteChange={setCliente} uf={uf} onUfChange={setUf} ufs={ufsDisponiveis} />
      )}

      {aba === "ic" && (
      <>
      <SubTabs options={TIPOS_FILTRO} active={tipo} onChange={mudarTipo} />

      {state.status === "loading" && (
        <p className="subtitle">Buscando histórico de cada chamado do período — pode levar até 1 minuto...</p>
      )}

      {state.status === "error" && <div className="state-banner error">Erro ao calcular: {state.error}</div>}

      {state.payload && (
        <>
          <section className="stat-grid">
            <StatTile
              label="Custo aprovado do período"
              value={formatBRL(state.payload.ics.reduce((soma, ic) => soma + ic.custoAprovado, 0))}
              meta="Gasto real — reprovado não conta aqui"
            />
            <StatTile
              label="Pendente de aprovação"
              value={formatBRL(state.payload.ics.reduce((soma, ic) => soma + ic.custoPendente, 0))}
              statusClass="status-warning"
            />
            <StatTile
              label="Reprovado no período"
              value={formatBRL(state.payload.ics.reduce((soma, ic) => soma + ic.custoReprovado, 0))}
              statusClass="status-critical"
              meta="Pedido e negado — não é gasto"
            />
            <StatTile label="Equipamentos com Ic identificado" value={state.payload.ics.length} />
            <StatTile label="Chamados com Ic" value={state.payload.totalComIc} />
            <StatTile label="Chamados sem Ic" value={state.payload.totalSemIc} />
          </section>

          {state.payload.ics.length === 0 ? (
            <p className="subtitle">Nenhum chamado com Ic identificado nesse período.</p>
          ) : (
            <>
              <div className="panel full-width">
                <div className="panel-header-row">
                  <div>
                    <h2>Top equipamentos por volume de chamados</h2>
                    <p className="subtitle">Clique numa barra pra abrir o perfil do equipamento</p>
                  </div>
                  <span className="expand-hint" onClick={() => setGraficoAberto(true)}>
                    ⤢
                  </span>
                </div>
                <HorizontalBarChart
                  data={state.payload.ics.map((ic) => ({ ...ic, label: ic.ic }))}
                  limit={15}
                  agregarOutros={false}
                  height={Math.min(state.payload.ics.length, 15) * 34 + 20}
                  yAxisWidth={190}
                  onBarClick={selecionarIc}
                />
              </div>

              {graficoAberto && (
                <Modal title="Top equipamentos por volume de chamados" onClose={() => setGraficoAberto(false)}>
                  <HorizontalBarChart
                    data={state.payload.ics.map((ic) => ({ ...ic, label: ic.ic }))}
                    limit={state.payload.ics.length}
                    agregarOutros={false}
                    height={Math.max(320, state.payload.ics.length * 40)}
                    yAxisWidth={240}
                    onBarClick={selecionarIc}
                  />
                </Modal>
              )}

              <div className="panel full-width">
                <h2>Todos os equipamentos ({state.payload.ics.length})</h2>
                <RankingTable
                  data={state.payload.ics.map((ic) => ({ ...ic, label: ic.ic }))}
                  nomeColuna="Equipamento (Ic)"
                  onSelecionar={selecionarIc}
                  colunasExtras={[
                    {
                      header: "Cliente",
                      render: (d) => d.cliente ?? "—",
                      valorBusca: (d) => d.cliente ?? "",
                      sortKeyName: "cliente",
                    },
                    { header: "Custo aprovado", render: (d) => formatBRL(d.custoAprovado), sortKeyName: "custoAprovado" },
                    { header: "Pendente", render: (d) => formatBRL(d.custoPendente), sortKeyName: "custoPendente" },
                    {
                      header: "Reprovado",
                      render: (d) => (d.custoReprovado > 0 ? formatBRL(d.custoReprovado) : "—"),
                      sortKeyName: "custoReprovado",
                    },
                  ]}
                />
              </div>
            </>
          )}
        </>
      )}

      {icSelecionado && <PerfilIc ic={icSelecionado} onClose={() => setIcSelecionado(null)} />}
      </>
      )}
    </div>
  );
}
