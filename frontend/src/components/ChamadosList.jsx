import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { fetchChamadosFiltrados } from "../api.js";
import { formatBR, formatHoras } from "../lib/datas.js";
import { contagemPorCampo } from "../lib/contagem.js";
import { SortableTh } from "./SortableTh.jsx";
import { useSort } from "../lib/useSort.js";
import { exportarLinhas } from "../lib/exportExcel.js";
import { assuntoSemPrefixo } from "../lib/assunto.js";
import {
  agruparChamados,
  agrupamentoPadrao,
  cortarGrupos,
  expandidosPadrao,
  LIMITE_LINHAS,
  opcoesPorQuantidade,
  SEM_AGRUPAMENTO,
} from "../lib/agrupamentoChamados.js";

const formatBRL = (valor) => valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Espelha a classificação feita em Configurações (backend/configuracaoIndicadores.js) —
// filtra pelo "balde" (aberto/concluído/aguardando aprovação), não pelo status bruto do Desk.
const SITUACAO_LABELS = {
  concluido: "Concluído",
  aberto: "Em aberto",
  aguardandoAprovacao: "Aguardando Aprovação",
  outro: "Outro",
};

const AGRUPAMENTOS = [
  { valor: "cliente", rotulo: "Cliente" },
  { valor: "equipamento", rotulo: "Equipamento" },
  { valor: "status", rotulo: "Status" },
  { valor: SEM_AGRUPAMENTO, rotulo: "Sem agrupamento" },
];

// Grupo único usado quando a lista não está agrupada (mesmo corte de linhas do agrupado).
const CHAVE_SEM_GRUPO = "__todos";

// `estado`/`onEstadoChange` e `dadosCache`/`onDados` (opcionais) vêm do topo da pilha do drill:
// a lista guarda lá filtros, agrupamento, grupos abertos, ordenação e os chamados já carregados
// antes de abrir um chamado — ao voltar do detalhe ela reabre igual, sem nova requisição.
export function ChamadosList({ filtros, onAbrirChamado, fetcher, estado, onEstadoChange, dadosCache, onDados }) {
  const inicial = estado ?? {};
  const [state, setState] = useState(() =>
    dadosCache ? { status: "ready", chamados: dadosCache, error: null } : { status: "loading", chamados: [], error: null }
  );
  const [status, setStatus] = useState(inicial.status ?? "");
  const [situacao, setSituacao] = useState(inicial.situacao ?? "");
  const [area, setArea] = useState(inicial.area ?? "");
  const [tipo, setTipo] = useState(inicial.tipo ?? "");
  const [cliente, setCliente] = useState(inicial.cliente ?? "");
  const [busca, setBusca] = useState(inicial.busca ?? "");
  // null = automático (agrupamentoPadrao / expandidosPadrao) até o usuário mexer.
  const [agrupamento, setAgrupamento] = useState(inicial.agrupamento ?? null);
  const [expandidos, setExpandidos] = useState(() => (inicial.expandidos ? new Set(inicial.expandidos) : null));
  // Teto global de linhas desenhadas (somando todos os grupos abertos); "Mostrar mais" soma +200.
  const [limite, setLimite] = useState(inicial.limite ?? LIMITE_LINHAS);
  const buscaAdiada = useDeferredValue(busca);
  const buscar = fetcher ?? fetchChamadosFiltrados;
  // Filtros cujos chamados já estão em `state` (vindos do cache da pilha ou de uma carga concluída).
  // Comparar a chave — e não um "já usei o cache" de uma vez só — mantém o comportamento certo
  // também no StrictMode, que roda o efeito duas vezes na montagem.
  const chaveCarregada = useRef(dadosCache ? JSON.stringify(filtros) : null);

  useEffect(() => {
    // Remontagem ao voltar do detalhe: os dados já estão no topo da pilha.
    const chave = JSON.stringify(filtros);
    if (chaveCarregada.current === chave) return undefined;
    let cancelado = false;
    setState({ status: "loading", chamados: [], error: null });
    setStatus("");
    setSituacao("");
    setArea("");
    setTipo("");
    setCliente("");
    setBusca("");
    setAgrupamento(null);
    setExpandidos(null);
    setLimite(LIMITE_LINHAS);

    buscar(filtros)
      .then((resultado) => {
        if (cancelado) return;
        chaveCarregada.current = chave;
        setState({ status: "ready", chamados: resultado.chamados, error: null });
        onDados?.(resultado.chamados);
      })
      .catch((error) => {
        if (!cancelado) setState({ status: "error", chamados: [], error: error.message });
      });

    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(filtros)]);

  const clienteFixo = filtros?.cliente || null; // filtro de cliente que veio de fora (drill)
  const statusDisponiveis = useMemo(() => [...new Set(state.chamados.map((c) => c.status))].sort(), [state.chamados]);
  const areasDisponiveis = useMemo(() => [...new Set(state.chamados.map((c) => c.area).filter(Boolean))].sort(), [state.chamados]);
  const tiposDisponiveis = useMemo(() => [...new Set(state.chamados.map((c) => c.tipo).filter(Boolean))].sort(), [state.chamados]);
  const opcoesCliente = useMemo(() => opcoesPorQuantidade(state.chamados, "cliente"), [state.chamados]);
  const contagemStatus = useMemo(() => contagemPorCampo(state.chamados, "status"), [state.chamados]);
  const contagemSituacao = useMemo(() => contagemPorCampo(state.chamados, "situacao"), [state.chamados]);
  const contagemArea = useMemo(() => contagemPorCampo(state.chamados, "area"), [state.chamados]);
  const contagemTipo = useMemo(() => contagemPorCampo(state.chamados, "tipo"), [state.chamados]);
  const temValor = state.chamados.some((c) => c.valorAprovacao !== undefined);
  const temTempoResolucao = state.chamados.some((c) => c.tempoResolucaoHoras !== undefined);
  const temArea = state.chamados.some((c) => c.area !== undefined);
  // Tipo só aparece se diferenciar algo: some com um único valor (ex.: Engenharia, tudo
  // "Corretiva") ou quando o drill já fixou o tipo.
  const temTipo = tiposDisponiveis.length > 1 && !filtros?.tipo;
  const temPrioridade = state.chamados.some((c) => c.prioridade !== undefined);
  const temSolicitante = state.chamados.some((c) => c.solicitante !== undefined);
  const temEmpresa = state.chamados.some((c) => c.empresa !== undefined);
  const temDiasEmAberto = state.chamados.some((c) => c.diasEmAberto !== undefined);
  const temEquipamento = state.chamados.some((c) => c.equipamento !== undefined);

  const chamadosFiltrados = useMemo(() => {
    const termo = buscaAdiada.trim().toLowerCase();
    return state.chamados
      .filter((c) => {
        if (status && c.status !== status) return false;
        if (situacao && c.situacao !== situacao) return false;
        if (area && c.area !== area) return false;
        if (tipo && c.tipo !== tipo) return false;
        if (cliente && c.cliente !== cliente) return false;
        if (
          termo &&
          !c.assunto.toLowerCase().includes(termo) &&
          !c.codChamado.toLowerCase().includes(termo) &&
          !(c.solicitante ?? "").toLowerCase().includes(termo) &&
          !(c.cliente ?? "").toLowerCase().includes(termo)
        )
          return false;
        return true;
      })
      .map((c) => ({
        ...c,
        dataHora: `${c.dataCriacao} ${c.horaCriacao}`,
        dataHoraFinalizacao: c.dataFinalizacao ? `${c.dataFinalizacao} ${c.horaFinalizacao}` : "",
      }));
  }, [state.chamados, status, situacao, area, tipo, cliente, buscaAdiada]);

  const { sorted, sortKey, sortDir, toggleSort } = useSort(chamadosFiltrados, inicial.sortKey ?? null, inicial.sortDir ?? "desc");

  const agrupamentosDisponiveis = AGRUPAMENTOS.filter((a) => a.valor !== "equipamento" || temEquipamento);
  const agrupamentoAtivo =
    agrupamento && agrupamentosDisponiveis.some((a) => a.valor === agrupamento)
      ? agrupamento
      : agrupamentoPadrao({ ...filtros, cliente: cliente || filtros?.cliente }, state.chamados.length, temEquipamento);
  const agrupado = agrupamentoAtivo !== SEM_AGRUPAMENTO;

  const grupos = useMemo(() => (agrupado ? agruparChamados(sorted, agrupamentoAtivo) : []), [agrupado, sorted, agrupamentoAtivo]);
  const expandidosAtivos = useMemo(() => expandidos ?? expandidosPadrao(grupos), [expandidos, grupos]);
  const todosExpandidos = grupos.length > 0 && grupos.every((g) => expandidosAtivos.has(g.chave));
  const gruposCortados = useMemo(
    () =>
      agrupado
        ? cortarGrupos(grupos, expandidosAtivos, limite)
        : cortarGrupos([{ chave: CHAVE_SEM_GRUPO, itens: sorted }], new Set([CHAVE_SEM_GRUPO]), limite),
    [agrupado, grupos, expandidosAtivos, sorted, limite]
  );

  // Trocar o cliente no select muda o agrupamento automático e os grupos — recomeça a expansão.
  function escolherCliente(valor) {
    setCliente(valor);
    setExpandidos(null);
    setLimite(LIMITE_LINHAS);
  }

  function escolherAgrupamento(valor) {
    setAgrupamento(valor);
    setExpandidos(null);
    setLimite(LIMITE_LINHAS);
  }

  function alternarGrupo(chave) {
    const novo = new Set(expandidosAtivos);
    if (novo.has(chave)) novo.delete(chave);
    else novo.add(chave);
    setExpandidos(novo);
  }

  function alternarTodos() {
    setExpandidos(todosExpandidos ? new Set() : new Set(grupos.map((g) => g.chave)));
  }

  function mostrarMais() {
    setLimite((l) => l + LIMITE_LINHAS);
  }

  function abrirChamado(c) {
    // Guarda o estado no topo da pilha antes de empilhar o detalhe (ver useDrillDown.atualizarTopo).
    onEstadoChange?.({
      status,
      situacao,
      area,
      tipo,
      cliente,
      busca,
      agrupamento,
      expandidos: expandidos ? [...expandidos] : null,
      limite,
      sortKey,
      sortDir,
    });
    onAbrirChamado(c);
  }

  // Coluna redundante some: a do campo agrupado e a de cliente/equipamento já fixados pelo drill.
  const sortTh = (titulo, chave, className) => (
    <SortableTh key={chave} label={titulo} sortKeyName={chave} sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} className={className} />
  );
  const colunas = [
    { chave: "codChamado", titulo: "Código", visivel: true, render: (c) => c.codChamado },
    { chave: "assunto", titulo: "Assunto", visivel: true, render: (c) => assuntoSemPrefixo(c.assunto), title: (c) => c.assunto },
    { chave: "status", titulo: "Status", visivel: agrupamentoAtivo !== "status", render: (c) => c.status },
    {
      chave: "prioridade",
      titulo: "Prioridade",
      visivel: temPrioridade,
      render: (c) =>
        c.prioridade ? <span className={`badge-nivel${c.slaNivel ? ` sla-nivel-${c.slaNivel}` : ""}`}>{c.prioridade}</span> : "—",
    },
    { chave: "dataHora", titulo: "Data de criação", visivel: true, render: (c) => `${formatBR(c.dataCriacao)} ${c.horaCriacao}` },
    {
      chave: "dataHoraFinalizacao",
      titulo: "Data de finalização",
      visivel: true,
      render: (c) => (c.dataFinalizacao ? `${formatBR(c.dataFinalizacao)} ${c.horaFinalizacao}` : "—"),
    },
    { chave: "diasEmAberto", titulo: "Aberto há (dias)", visivel: temDiasEmAberto, className: "num", render: (c) => c.diasEmAberto ?? "—" },
    { chave: "cliente", titulo: "Cliente", visivel: !clienteFixo && !cliente && agrupamentoAtivo !== "cliente", render: (c) => c.cliente ?? "—" },
    {
      chave: "equipamento",
      titulo: "Equipamento",
      visivel: temEquipamento && !filtros?.equipamento && agrupamentoAtivo !== "equipamento",
      render: (c) => c.equipamento ?? "—",
    },
    { chave: "empresa", titulo: "Empresa", visivel: temEmpresa, render: (c) => c.empresa ?? "—" },
    { chave: "solicitante", titulo: "Solicitante", visivel: temSolicitante, render: (c) => c.solicitante ?? "—" },
    { chave: "area", titulo: "Área", visivel: temArea, render: (c) => c.area ?? "—" },
    { chave: "tipo", titulo: "Tipo", visivel: temTipo, render: (c) => c.tipo ?? "—" },
    { chave: "operador", titulo: "Operador", visivel: true, render: (c) => c.operador },
    {
      chave: "tempoResolucaoHoras",
      titulo: "Tempo de resolução",
      visivel: temTempoResolucao,
      className: "num",
      render: (c) => formatHoras(c.tempoResolucaoHoras),
    },
    {
      chave: "valorAprovacao",
      titulo: "Valor",
      visivel: temValor,
      className: "num",
      render: (c) => (c.valorAprovacao ? formatBRL(c.valorAprovacao) : "—"),
    },
  ].filter((col) => col.visivel);

  const colunasExport = [
    { chave: "codChamado", titulo: "Código" },
    { chave: "assunto", titulo: "Assunto" },
    { chave: "status", titulo: "Status" },
    { chave: "prioridade", titulo: "Prioridade" },
    { chave: "dataHora", titulo: "Data de criação" },
    { chave: "dataHoraFinalizacao", titulo: "Data de finalização" },
    { chave: "diasEmAberto", titulo: "Aberto há (dias)" },
    { chave: "cliente", titulo: "Cliente" },
    ...(temEquipamento ? [{ chave: "equipamento", titulo: "Equipamento" }] : []),
    { chave: "empresa", titulo: "Empresa" },
    { chave: "solicitante", titulo: "Solicitante" },
    { chave: "operador", titulo: "Operador" },
  ];

  // Um único "Mostrar mais" no fim da tabela (soma dos ocultos de todos os grupos abertos).
  const totalOcultos = gruposCortados.reduce((soma, g) => soma + (g.ocultos ?? 0), 0);

  function renderLinhas({ visiveis }) {
    return (
      <>
        {visiveis.map((c) => (
          <tr key={c.chave} className="clickable-row" onClick={() => abrirChamado(c)}>
            {colunas.map((col) => (
              <td key={col.chave} className={col.className} title={col.title ? col.title(c) : undefined}>
                {col.render(c)}
              </td>
            ))}
          </tr>
        ))}
      </>
    );
  }

  if (state.status === "loading") return <p className="subtitle">Carregando chamados...</p>;
  if (state.status === "error") return <div className="state-banner error">Erro ao carregar chamados: {state.error}</div>;
  if (state.chamados.length === 0) return <p className="subtitle">Nenhum chamado encontrado com esse filtro.</p>;

  return (
    <div>
      <div className="filter-bar">
        <input
          type="text"
          placeholder="Buscar por assunto, código, solicitante ou cliente..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="search-input"
        />
        {clienteFixo ? (
          <span className="filtro-chip">
            Cliente: <strong>{clienteFixo}</strong>
          </span>
        ) : (
          opcoesCliente.length > 1 && (
            <select value={cliente} onChange={(e) => escolherCliente(e.target.value)}>
              <option value="">Todos os clientes ({state.chamados.length})</option>
              {opcoesCliente.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.valor} ({o.qtd})
                </option>
              ))}
            </select>
          )
        )}
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Todos os status ({state.chamados.length})</option>
          {statusDisponiveis.map((s) => (
            <option key={s} value={s}>
              {s} ({contagemStatus.get(s) ?? 0})
            </option>
          ))}
        </select>
        <select value={situacao} onChange={(e) => setSituacao(e.target.value)}>
          <option value="">Todas as situações ({state.chamados.length})</option>
          {Object.entries(SITUACAO_LABELS).map(([valor, label]) => (
            <option key={valor} value={valor}>
              {label} ({contagemSituacao.get(valor) ?? 0})
            </option>
          ))}
        </select>
        {temArea && (
          <select value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">Todas as áreas ({state.chamados.length})</option>
            {areasDisponiveis.map((a) => (
              <option key={a} value={a}>
                {a} ({contagemArea.get(a) ?? 0})
              </option>
            ))}
          </select>
        )}
        {temTipo && (
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos os tipos ({state.chamados.length})</option>
            {tiposDisponiveis.map((t) => (
              <option key={t} value={t}>
                {t} ({contagemTipo.get(t) ?? 0})
              </option>
            ))}
          </select>
        )}
        <button className="refresh-btn" onClick={() => exportarLinhas(sorted, colunasExport, "chamados").catch((erro) => console.error("Falha ao exportar Excel:", erro))}>
          Exportar Excel
        </button>
        <span className="meta">
          {chamadosFiltrados.length} de {state.chamados.length}
        </span>
      </div>

      <div className="filter-bar lista-agrupamento">
        <span className="meta">Agrupar por:</span>
        <div className="granularidade-toggle" role="group" aria-label="Agrupar chamados por">
          {agrupamentosDisponiveis.map((a) => (
            <button
              key={a.valor}
              type="button"
              className={agrupamentoAtivo === a.valor ? "active" : ""}
              aria-pressed={agrupamentoAtivo === a.valor}
              onClick={() => escolherAgrupamento(a.valor)}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
        {agrupado && grupos.length > 1 && (
          <button type="button" className="refresh-btn" onClick={alternarTodos}>
            {todosExpandidos ? "Recolher todos" : "Expandir todos"}
          </button>
        )}
      </div>

      {chamadosFiltrados.length === 0 ? (
        <p className="subtitle">Nenhum chamado corresponde a esse filtro.</p>
      ) : (
        <table>
          <thead>
            <tr>{colunas.map((col) => sortTh(col.titulo, col.chave, col.className))}</tr>
          </thead>
          {agrupado ? (
            gruposCortados.map((g) => {
              const { aberto } = g;
              return (
                <tbody key={g.chave || "—"}>
                  <tr className="grupo-cabecalho" onClick={() => alternarGrupo(g.chave)}>
                    <td colSpan={colunas.length}>
                      <button type="button" className="grupo-cabecalho-botao" aria-expanded={aberto}>
                        <span aria-hidden="true">{aberto ? "▾" : "▸"}</span> <strong>{g.rotulo}</strong>
                        <span className="grupo-contagem">
                          {" "}
                          · {g.total} chamado{g.total === 1 ? "" : "s"} · {g.emAberto} em aberto
                          {aberto && g.visiveis.length === 0 && g.ocultos > 0 && ` (${g.ocultos} ocultos — use "Mostrar mais" no fim)`}
                        </span>
                      </button>
                    </td>
                  </tr>
                  {aberto && renderLinhas(g)}
                </tbody>
              );
            })
          ) : (
            <tbody>{renderLinhas(gruposCortados[0])}</tbody>
          )}
          {totalOcultos > 0 && (
            <tbody>
              <tr className="linha-mostrar-mais">
                <td colSpan={colunas.length}>
                  <span className="meta">
                    {totalOcultos} chamado{totalOcultos === 1 ? "" : "s"} além do limite de linhas na tela{" "}
                  </span>
                  <button type="button" className="refresh-btn" onClick={mostrarMais}>
                    Mostrar mais {LIMITE_LINHAS}
                  </button>
                </td>
              </tr>
            </tbody>
          )}
        </table>
      )}
    </div>
  );
}
