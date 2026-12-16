// frontend/src/components/carteira/NovaCarteira.jsx
// Montagem da carteira: loja, seleção de chamados (com busca e detalhe), urgência/prazo,
// equipe (com responsável), veículo e data. Salva (gravando no PCM) e abre a impressão.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  criarCarteira,
  fetchCarteira,
  fetchCarteiraChamadosAbertos,
  fetchCarteiraLojas,
  fetchCarteiraTecnicos,
  fetchCarteiraVeiculos,
} from "../../api.js";
import { SeletorEquipe } from "./SeletorEquipe.jsx";
import { SeletorVeiculo } from "./SeletorVeiculo.jsx";
import { SemanaProgramacao } from "./SemanaProgramacao.jsx";
import { SortableTh } from "../SortableTh.jsx";
import { useSort } from "../../lib/useSort.js";
import { formatBR, formatISO } from "../../lib/datas.js";
import { chamadoCombinaBusca, chamadoNoPeriodo, nivelSlaCombina, urgenciaCombina } from "../../lib/carteiraBusca.js";
import { STATUS_PECA_NA_LOJA, URGENCIAS } from "./constantes.js";
import { assuntoSemPrefixo } from "../../lib/assunto.js";

// Mesma ordem da folha gerada pelo backend (GET /carteiras/:id) — usada só na pré-visualização,
// que é montada aqui no navegador sem salvar.
function ordenarParaImpressao(itens) {
  const peso = (u) => (URGENCIAS.includes(u) ? URGENCIAS.indexOf(u) : URGENCIAS.length);
  return [...itens].sort((a, b) => {
    const porUrgencia = peso(a.urgencia) - peso(b.urgencia);
    if (porUrgencia !== 0) return porUrgencia;
    const pecaA = a.statusNaEmissao === STATUS_PECA_NA_LOJA ? 0 : 1;
    const pecaB = b.statusNaEmissao === STATUS_PECA_NA_LOJA ? 0 : 1;
    if (pecaA !== pecaB) return pecaA - pecaB;
    return (b.diasEmAberto ?? 0) - (a.diasEmAberto ?? 0);
  });
}

// ---------------------------------------------------------------------------------------------
// Nova carteira
// ---------------------------------------------------------------------------------------------

// Nomes padrão do Desk (usados quando a loja não tem chamado naquele nível).
const NOMES_NIVEL_SLA = { 1: "Muito Alta", 2: "Alta", 3: "Moderada", 4: "Baixa", 5: "Planejada" };

export function NovaCarteira({ lojaInicial, preMarcarPecaEnviada, onImprimir }) {
  const [lojas, setLojas] = useState({ status: "loading", lista: [], error: null });
  const [tecnicos, setTecnicos] = useState([]);
  const [loja, setLoja] = useState(lojaInicial);
  const [chamados, setChamados] = useState({ status: "idle", lista: [], uf: null, error: null });
  const [filtroArea, setFiltroArea] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("");
  const [busca, setBusca] = useState("");
  const [filtroUrgencia, setFiltroUrgencia] = useState("");
  const [abertoDe, setAbertoDe] = useState("");
  const [abertoAte, setAbertoAte] = useState("");
  const [niveisSla, setNiveisSla] = useState(() => new Set()); // níveis de SLA marcados (vazio = todos)
  const [expandidos, setExpandidos] = useState(() => new Set());
  const [selecionados, setSelecionados] = useState(() => new Set());
  const [edicoes, setEdicoes] = useState({}); // codChamado -> { urgencia?, prazo? }
  const [equipeEstado, setEquipeEstado] = useState({ equipe: [], responsavel: "" });
  const [veiculos, setVeiculos] = useState({ status: "loading", lista: [] });
  const [veiculoId, setVeiculoId] = useState("");
  const [dataVisita, setDataVisita] = useState(() => formatISO(new Date()));
  const [orientacoes, setOrientacoes] = useState("");
  const [erro, setErro] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [versaoProgramacao, setVersaoProgramacao] = useState(0); // recarrega o calendário após salvar
  const preMarcacaoFeita = useRef(false);
  // Proteção contra respostas fora de ordem: cada carga recebe um número de sequência e só a mais
  // recente — e só se ainda for da loja/data corrente — atualiza o estado. Sem isso, trocar de
  // loja rápido podia deixar na tela (e na carteira salva) os chamados da loja anterior.
  const seqChamados = useRef(0);
  const lojaCorrente = useRef(lojaInicial);
  const seqVeiculos = useRef(0);
  const dataCorrente = useRef(dataVisita);
  const veiculoIdCorrente = useRef("");
  veiculoIdCorrente.current = veiculoId; // lido no fim da carga de veículos (que roda fora do render)

  useEffect(() => {
    fetchCarteiraLojas()
      .then(({ lojas: lista }) => setLojas({ status: "ready", lista, error: null }))
      .catch((error) => setLojas({ status: "error", lista: [], error: error.message }));
    fetchCarteiraTecnicos()
      .then(({ tecnicos: lista }) => setTecnicos(lista))
      .catch((error) => setErro(`Falha ao carregar técnicos: ${error.message}`));
  }, []);

  async function carregarVeiculos(data) {
    // Recarga de uma data que já não é a da tela (ex.: depois de salvar) não deve atropelar a atual.
    if (data !== dataCorrente.current) return;
    const seq = ++seqVeiculos.current;
    const obsoleta = () => seq !== seqVeiculos.current || data !== dataCorrente.current;
    if (!data) {
      setVeiculos({ status: "ready", lista: [] });
      setVeiculoId("");
      return;
    }
    setVeiculos((s) => ({ ...s, status: "loading" }));
    try {
      const resposta = await fetchCarteiraVeiculos(data);
      if (obsoleta()) return;
      setVeiculos({ status: "ready", lista: resposta.veiculos });
      // Veículo escolhido que não existe mais na lista desta data deixa de valer — e avisa.
      const atual = veiculoIdCorrente.current;
      if (atual && !resposta.veiculos.some((v) => v.id === atual)) {
        setVeiculoId("");
        setAviso("O veículo escolhido não está disponível na nova data — escolha outro.");
      }
    } catch (error) {
      if (obsoleta()) return;
      setVeiculos({ status: "ready", lista: [] });
      setErro(`Falha ao carregar a frota: ${error.message}`);
    }
  }

  useEffect(() => {
    dataCorrente.current = dataVisita;
    carregarVeiculos(dataVisita);
  }, [dataVisita]);

  async function carregarChamados(lojaAlvo, { manterSelecao = false } = {}) {
    // Recarga de uma loja que já não é a da tela (ex.: depois de salvar) não deve atropelar a atual.
    if (lojaAlvo !== lojaCorrente.current) return;
    const seq = ++seqChamados.current;
    const obsoleta = () => seq !== seqChamados.current || lojaAlvo !== lojaCorrente.current;
    if (!lojaAlvo) {
      setChamados({ status: "idle", lista: [], uf: null, error: null });
      return;
    }
    // Trocando de loja, a lista anterior sai de cena já (nada da loja velha pode ser marcado e salvo).
    setChamados((s) =>
      manterSelecao ? { ...s, status: "loading" } : { status: "loading", lista: [], uf: null, error: null }
    );
    try {
      const resposta = await fetchCarteiraChamadosAbertos(lojaAlvo);
      if (obsoleta()) return;
      setChamados({ status: "ready", lista: resposta.chamados, uf: resposta.uf, error: null });
      if (!manterSelecao) {
        setSelecionados(new Set());
        setEdicoes({});
      }
    } catch (error) {
      if (obsoleta()) return;
      setChamados({ status: "error", lista: [], uf: null, error: error.message });
    }
  }

  useEffect(() => {
    lojaCorrente.current = loja;
    setSelecionados(new Set());
    setEdicoes({});
    carregarChamados(loja);
    setFiltroArea("");
    setFiltroStatus("");
    setBusca("");
    setFiltroUrgencia("");
    setAbertoDe("");
    setAbertoAte("");
    setNiveisSla(new Set());
    setExpandidos(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loja]);

  // Contrato com a tela "Aguardando Peça": ?loja=X&pre=pecaEnviada já chega com os chamados de
  // peça enviada marcados. Só na primeira carga da loja vinda da URL.
  useEffect(() => {
    if (!preMarcarPecaEnviada || preMarcacaoFeita.current) return;
    if (chamados.status !== "ready" || loja !== lojaInicial) return;
    preMarcacaoFeita.current = true;
    const codigos = chamados.lista
      .filter((c) => c.status === STATUS_PECA_NA_LOJA && !c.emCarteira)
      .map((c) => c.codChamado);
    setSelecionados(new Set(codigos));
  }, [chamados, loja, lojaInicial, preMarcarPecaEnviada]);

  const areas = useMemo(
    () => [...new Set(chamados.lista.map((c) => c.especialidade).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [chamados.lista]
  );
  const statusDisponiveis = useMemo(
    () => [...new Set(chamados.lista.map((c) => c.status).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [chamados.lista]
  );

  const filtrados = useMemo(
    () =>
      chamados.lista.filter(
        (c) =>
          (!filtroArea || c.especialidade === filtroArea) &&
          (!filtroStatus || c.status === filtroStatus) &&
          urgenciaCombina(edicoes[c.codChamado]?.urgencia ?? c.urgencia, filtroUrgencia) &&
          chamadoNoPeriodo(c, abertoDe, abertoAte) &&
          nivelSlaCombina(c.slaNivel, niveisSla) &&
          chamadoCombinaBusca(c, busca)
      ),
    [chamados.lista, filtroArea, filtroStatus, filtroUrgencia, abertoDe, abertoAte, niveisSla, edicoes, busca]
  );

  // Contagem por nível de SLA da loja (sem os outros filtros), para os chips.
  const contagemNiveis = useMemo(() => {
    const mapa = new Map();
    for (const c of chamados.lista) {
      const chave = c.slaNivel ?? "sem";
      const atual = mapa.get(chave) || { nivel: chave, label: c.slaNivelLabel ?? null, qtd: 0 };
      atual.qtd += 1;
      if (!atual.label && c.slaNivelLabel) atual.label = c.slaNivelLabel;
      mapa.set(chave, atual);
    }
    return mapa;
  }, [chamados.lista]);

  function alternarNivelSla(nivel) {
    setNiveisSla((atual) => {
      const novo = new Set(atual);
      if (novo.has(nivel)) novo.delete(nivel);
      else novo.add(nivel);
      return novo;
    });
  }

  const { sorted, sortKey, sortDir, toggleSort } = useSort(filtrados, "diasEmAberto", "desc");

  function urgenciaDe(c) {
    return edicoes[c.codChamado]?.urgencia ?? c.urgencia ?? "";
  }

  function prazoDe(c) {
    return edicoes[c.codChamado]?.prazo || dataVisita;
  }

  function editar(codChamado, campo, valor) {
    setEdicoes((e) => ({ ...e, [codChamado]: { ...e[codChamado], [campo]: valor } }));
  }

  function alternar(codChamado) {
    setSelecionados((s) => {
      const novo = new Set(s);
      if (novo.has(codChamado)) novo.delete(codChamado);
      else novo.add(codChamado);
      return novo;
    });
  }

  function alternarExpandido(codChamado) {
    setExpandidos((s) => {
      const novo = new Set(s);
      if (novo.has(codChamado)) novo.delete(codChamado);
      else novo.add(codChamado);
      return novo;
    });
  }

  function selecionarTodos() {
    setSelecionados((s) => {
      const novo = new Set(s);
      for (const c of filtrados) if (!c.emCarteira) novo.add(c.codChamado);
      return novo;
    });
  }

  const escolhidos = useMemo(
    () => chamados.lista.filter((c) => selecionados.has(c.codChamado) && !c.emCarteira),
    [chamados.lista, selecionados]
  );

  const resumo = useMemo(() => {
    let criticasAltas = 0;
    let maisAntiga = null;
    for (const c of escolhidos) {
      const u = edicoes[c.codChamado]?.urgencia ?? c.urgencia;
      if (u === "Crítica" || u === "Alta") criticasAltas += 1;
      if (maisAntiga === null || (c.diasEmAberto ?? 0) > maisAntiga) maisAntiga = c.diasEmAberto ?? 0;
    }
    return { total: escolhidos.length, criticasAltas, maisAntiga };
  }, [escolhidos, edicoes]);

  const responsavelSelecionado = tecnicos.find((t) => t.pessoa === equipeEstado.responsavel);
  const veiculoSelecionado = veiculos.lista.find((v) => v.id === veiculoId) ?? null;

  function validar() {
    const problemas = [];
    if (!loja) problemas.push("escolha a loja");
    if (equipeEstado.equipe.length === 0) problemas.push("escolha ao menos um técnico");
    if (!dataVisita) problemas.push("informe a data da visita");
    if (escolhidos.length === 0) problemas.push("selecione ao menos uma atividade");
    const semUrgencia = escolhidos.filter((c) => !urgenciaDe(c)).map((c) => c.codChamado);
    if (semUrgencia.length > 0) problemas.push(`defina a urgência de ${semUrgencia.join(", ")}`);
    return problemas;
  }

  function montarItens() {
    return escolhidos.map((c) => ({ codChamado: c.codChamado, urgencia: urgenciaDe(c), prazo: prazoDe(c) }));
  }

  function preVisualizar() {
    setAviso(null);
    const itens = escolhidos.map((c) => ({
      codChamado: c.codChamado,
      assunto: c.assunto,
      especialidade: c.especialidade,
      statusNaEmissao: c.status,
      urgencia: urgenciaDe(c) || "—",
      prazo: prazoDe(c),
      solicitante: c.solicitante,
      ics: c.ics,
      descricaoAbertura: c.descricaoAbertura,
      diasEmAberto: c.diasEmAberto,
    }));
    onImprimir({
      preVisualizacao: true,
      carteira: {
        id: null,
        loja,
        uf: chamados.uf,
        tecnico: equipeEstado.responsavel,
        equipe: equipeEstado.equipe,
        responsavel: equipeEstado.responsavel,
        grupo: responsavelSelecionado?.grupo ?? null,
        veiculo: veiculoSelecionado
          ? { id: veiculoSelecionado.id, placa: veiculoSelecionado.placa, modelo: veiculoSelecionado.modelo }
          : null,
        dataVisita,
        orientacoes: orientacoes.trim(),
        itens: ordenarParaImpressao(itens),
      },
    });
  }

  async function salvarEImprimir() {
    setAviso(null);
    const problemas = validar();
    if (problemas.length > 0) {
      setErro(`Antes de salvar: ${problemas.join("; ")}.`);
      return;
    }
    setErro(null);
    setSalvando(true);
    try {
      const criada = await criarCarteira({
        loja,
        equipe: equipeEstado.equipe,
        responsavel: equipeEstado.responsavel,
        veiculoId: veiculoId || null,
        dataVisita,
        orientacoes,
        itens: montarItens(),
      });
      const completa = await fetchCarteira(criada.id);
      onImprimir({ preVisualizacao: false, carteira: completa });
      setAviso(`Carteira ${criada.id} salva — responsável, urgência e prazo gravados no PCM.`);
      setSelecionados(new Set());
      setEdicoes({});
      setOrientacoes("");
      await carregarChamados(loja, { manterSelecao: true });
      await carregarVeiculos(dataVisita);
      setVersaoProgramacao((v) => v + 1);
    } catch (error) {
      setErro(error.message);
      // Em conflito (409) outro usuário pode ter emitido carteira com esses chamados — recarrega
      // pra mostrar os selos "Na CT-xxxx".
      carregarChamados(loja, { manterSelecao: true });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div>
      <SemanaProgramacao
        dataVisita={dataVisita}
        onEscolherDia={setDataVisita}
        versao={versaoProgramacao}
        rascunho={{
          loja,
          equipe: equipeEstado.equipe,
          responsavel: equipeEstado.responsavel,
          veiculoId,
          veiculoPlaca: veiculoSelecionado?.placaFormatada ?? null,
          qtd: escolhidos.length,
        }}
      />
    <div className="carteira-layout">
      <div className="carteira-principal">
        <div className="filter-bar">
          <select value={loja} onChange={(e) => setLoja(e.target.value)} disabled={lojas.status === "loading"}>
            <option value="">{lojas.status === "loading" ? "Carregando lojas..." : "Escolha a loja..."}</option>
            {lojas.lista.map((l) => (
              <option key={l.loja} value={l.loja}>
                {l.loja} ({l.abertos} aberto{l.abertos === 1 ? "" : "s"})
              </option>
            ))}
            {loja && !lojas.lista.some((l) => l.loja === loja) && lojas.status === "ready" && (
              <option value={loja}>{loja} (sem abertos)</option>
            )}
          </select>
          <select value={filtroArea} onChange={(e) => setFiltroArea(e.target.value)} disabled={!loja}>
            <option value="">Todas as áreas</option>
            {areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)} disabled={!loja}>
            <option value="">Todos os status</option>
            {statusDisponiveis.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select value={filtroUrgencia} onChange={(e) => setFiltroUrgencia(e.target.value)} disabled={!loja} title="Prioridade (urgência)">
            <option value="">Todas as prioridades</option>
            <option value="urgentes">Críticas e Altas</option>
            {URGENCIAS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
            <option value="sem">Sem urgência definida</option>
          </select>
          <label className="carteira-filtro-periodo" title="Data de abertura do chamado">
            Aberto de
            <input type="date" value={abertoDe} max={abertoAte || undefined} onChange={(e) => setAbertoDe(e.target.value)} disabled={!loja} />
            até
            <input type="date" value={abertoAte} min={abertoDe || undefined} onChange={(e) => setAbertoAte(e.target.value)} disabled={!loja} />
          </label>
          {(filtroArea || filtroStatus || filtroUrgencia || abertoDe || abertoAte || niveisSla.size > 0 || busca) && (
            <button
              type="button"
              className="refresh-btn"
              onClick={() => {
                setFiltroArea("");
                setFiltroStatus("");
                setFiltroUrgencia("");
                setAbertoDe("");
                setAbertoAte("");
                setNiveisSla(new Set());
                setBusca("");
              }}
            >
              Limpar filtros
            </button>
          )}
          <input
            type="search"
            className="search-input"
            placeholder="Buscar código, assunto, descrição, IC..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            disabled={!loja}
          />
          {loja && (
            <>
              <button type="button" className="refresh-btn" onClick={selecionarTodos} disabled={filtrados.length === 0}>
                Selecionar todos
              </button>
              <button type="button" className="refresh-btn" onClick={() => setSelecionados(new Set())} disabled={selecionados.size === 0}>
                Limpar
              </button>
            </>
          )}
        </div>

        {lojas.status === "error" && <div className="state-banner error">Erro ao carregar lojas: {lojas.error}</div>}
        {chamados.status === "error" && <div className="state-banner error">Erro ao carregar chamados: {chamados.error}</div>}

        {!loja && <p className="subtitle">Escolha uma loja para ver os chamados abertos.</p>}
        {loja && chamados.status === "loading" && <p className="subtitle">Carregando chamados abertos da loja...</p>}

        {loja && chamados.status === "ready" && (
          <div className="panel full-width">
            <div className="carteira-niveis-sla" role="group" aria-label="Filtrar por nível de SLA">
              <span className="carteira-niveis-sla-titulo">Nível de SLA:</span>
              {[1, 2, 3, 4, 5, "sem"].map((nivel) => {
                const dados = contagemNiveis.get(nivel);
                if (nivel === "sem" && !dados) return null;
                const ativo = niveisSla.has(nivel);
                const nome = dados?.label ?? NOMES_NIVEL_SLA[nivel];
                const rotulo = nivel === "sem" ? "Sem nível" : `Nível ${nivel} — ${nome}`;
                return (
                  <button
                    key={nivel}
                    type="button"
                    className={`carteira-chip-sla ${nivel === "sem" ? "" : `sla-nivel-${nivel}`} ${ativo ? "ativo" : ""}`}
                    aria-pressed={ativo}
                    disabled={!dados}
                    onClick={() => alternarNivelSla(nivel)}
                    title={ativo ? "Clique para tirar do filtro" : "Clique para filtrar (dá para marcar vários)"}
                  >
                    {rotulo} <strong>{dados?.qtd ?? 0}</strong>
                  </button>
                );
              })}
            </div>
            <p className="carteira-contagem-filtro">
              Mostrando <strong>{filtrados.length}</strong> de {chamados.lista.length} chamado(s) abertos
              {filtrados.length < chamados.lista.length ? " (filtrados)" : ""}
            </p>
            <div className="tabela-rolavel">
            <table className="carteira-tabela-selecao">
              <thead>
                <tr>
                  <th />
                  <SortableTh label="Código" sortKeyName="codChamado" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="Assunto" sortKeyName="assunto" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="Área" sortKeyName="especialidade" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="Status" sortKeyName="status" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="SLA" sortKeyName="slaNivel" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                  <th>Urgência</th>
                  <th>Prazo</th>
                  <SortableTh label="Dias" sortKeyName="diasEmAberto" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} className="num" />
                </tr>
              </thead>
              <tbody>
                {sorted.map((c) => {
                  const bloqueado = Boolean(c.emCarteira);
                  const marcado = !bloqueado && selecionados.has(c.codChamado);
                  const faltaUrgencia = marcado && !urgenciaDe(c);
                  const aberto = expandidos.has(c.codChamado);
                  return (
                    <Fragment key={c.codChamado}>
                      <tr className={`${marcado ? "carteira-linha-marcada" : ""} ${bloqueado ? "carteira-linha-bloqueada" : ""}`}>
                        <td className="carteira-celula-controles">
                          <button
                            type="button"
                            className="carteira-btn-expandir"
                            aria-expanded={aberto}
                            aria-label={aberto ? "Esconder descrição" : "Ver descrição"}
                            title={aberto ? "Esconder descrição" : "Ver descrição"}
                            onClick={() => alternarExpandido(c.codChamado)}
                          >
                            {aberto ? "▾" : "▸"}
                          </button>
                          <input type="checkbox" checked={marcado} disabled={bloqueado} onChange={() => alternar(c.codChamado)} />
                        </td>
                        <td>{c.codChamado}</td>
                        <td className="carteira-assunto-clicavel" title={c.assunto} onClick={() => alternarExpandido(c.codChamado)}>
                          {assuntoSemPrefixo(c.assunto)}
                          {bloqueado && (
                            <span className="carteira-selo carteira-selo-emitida carteira-selo-inline">
                              Na {c.emCarteira.id} · {c.emCarteira.tecnico}
                            </span>
                          )}
                        </td>
                        <td>{c.especialidade ?? "—"}</td>
                        <td>
                          {c.status}
                          {c.status === STATUS_PECA_NA_LOJA && <span className="carteira-selo carteira-selo-peca carteira-selo-inline">peça na loja</span>}
                        </td>
                        <td>
                          {c.slaNivel ? (
                            <span className={`badge-nivel sla-nivel-${c.slaNivel}`} title={c.slaNivelLabel ?? ""}>
                              N{c.slaNivel}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          <select
                            className={faltaUrgencia ? "carteira-campo-invalido" : ""}
                            value={urgenciaDe(c)}
                            disabled={bloqueado}
                            onChange={(e) => editar(c.codChamado, "urgencia", e.target.value)}
                          >
                            <option value="">—</option>
                            {URGENCIAS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="date"
                            value={prazoDe(c)}
                            disabled={bloqueado}
                            onChange={(e) => editar(c.codChamado, "prazo", e.target.value)}
                          />
                        </td>
                        <td className="num">{c.diasEmAberto ?? "—"}</td>
                      </tr>
                      {aberto && (
                        <tr className="carteira-linha-detalhe">
                          <td colSpan={9}>
                            <div className="carteira-detalhe">
                              <div className="carteira-detalhe-meta">
                                {c.dataCriacao && (
                                  <span>
                                    <strong>Aberto em:</strong> {formatBR(c.dataCriacao)}
                                  </span>
                                )}
                                {c.solicitante && (
                                  <span>
                                    <strong>Solicitante:</strong> {c.solicitante}
                                  </span>
                                )}
                                {c.ics?.length > 0 && (
                                  <span>
                                    <strong>Equipamento/IC:</strong> {c.ics.join(", ")}
                                  </span>
                                )}
                                {c.pessoaAtual && (
                                  <span>
                                    <strong>Com:</strong> {c.pessoaAtual}
                                  </span>
                                )}
                              </div>
                              <p className="carteira-detalhe-descricao">
                                {c.descricaoAbertura?.trim() || "Sem descrição de abertura."}
                              </p>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {sorted.length === 0 && (
                  <tr>
                    <td colSpan={9} className="meta">
                      Nenhum chamado aberto com esse filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
        )}
      </div>

      <aside className="carteira-painel">
        <h3>Dados da carteira</h3>
        <label className="carteira-campo">
          <span>Data da visita</span>
          <input type="date" value={dataVisita} onChange={(e) => setDataVisita(e.target.value)} />
        </label>
        <div className="carteira-campo">
          <span>Equipe (★ = responsável, vai para o PCM)</span>
          <SeletorEquipe tecnicos={tecnicos} valor={equipeEstado} onChange={setEquipeEstado} />
        </div>
        <label className="carteira-campo">
          <span>Veículo</span>
          <SeletorVeiculo
            veiculos={veiculos.lista}
            valor={veiculoId}
            onChange={setVeiculoId}
            carregando={veiculos.status === "loading"}
          />
        </label>
        <label className="carteira-campo">
          <span>Orientações gerais</span>
          <textarea rows={3} value={orientacoes} onChange={(e) => setOrientacoes(e.target.value)} placeholder="Ex.: procurar o gerente ao chegar" />
        </label>

        <div className="carteira-resumo">
          <div>
            <strong>{resumo.total}</strong>
            <span>atividades</span>
          </div>
          <div>
            <strong className={resumo.criticasAltas > 0 ? "carteira-texto-critico" : ""}>{resumo.criticasAltas}</strong>
            <span>Críticas/Altas</span>
          </div>
          <div>
            <strong>{resumo.maisAntiga !== null ? `${resumo.maisAntiga} d` : "—"}</strong>
            <span>mais antiga</span>
          </div>
        </div>

        {erro && <div className="state-banner error">{erro}</div>}
        {aviso && <div className="state-banner carteira-aviso">{aviso}</div>}

        <button type="button" className="carteira-btn-primario carteira-btn-bloco" onClick={salvarEImprimir} disabled={salvando}>
          {salvando ? "Salvando..." : "Salvar e imprimir carteira"}
        </button>
        <button type="button" className="refresh-btn carteira-btn-bloco" onClick={preVisualizar} disabled={escolhidos.length === 0}>
          Só pré-visualizar
        </button>
        <p className="meta">Ao salvar, o responsável, a urgência e o prazo são gravados no PCM (a equipe vai na observação).</p>
      </aside>
    </div>
    </div>
  );
}
