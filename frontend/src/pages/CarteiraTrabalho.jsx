// frontend/src/pages/CarteiraTrabalho.jsx
// Carteira de Trabalho (loja a loja): escolhe a loja, marca os chamados abertos, define urgência
// e prazo por atividade, escolhe o técnico do PCM, salva (gravando no PCM) e imprime em A4. Na aba
// "Carteiras emitidas" acompanha a situação e registra a baixa no retorno do técnico.
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  atualizarSituacaoCarteira,
  criarCarteira,
  darBaixaCarteira,
  excluirCarteira,
  fetchCarteira,
  fetchCarteiraChamadosAbertos,
  fetchCarteiraLojas,
  fetchCarteiras,
  fetchCarteiraTecnicos,
} from "../api.js";
import { SubTabs } from "../components/SubTabs.jsx";
import { SortableTh } from "../components/SortableTh.jsx";
import { Modal } from "../components/Modal.jsx";
import { CarteiraImpressao } from "../components/CarteiraImpressao.jsx";
import { useSort } from "../lib/useSort.js";
import { formatBR, formatISO } from "../lib/datas.js";

const URGENCIAS = ["Crítica", "Alta", "Média", "Baixa"];
const STATUS_PECA_NA_LOJA = "Peça Enviada para Loja";
const SITUACOES = ["Emitida", "Em campo", "Baixada"];
const RESULTADOS = ["Concluído", "Pendente", "Não executado"];
const MOTIVOS = ["Sem peça", "Loja fechada/sem acesso", "Precisa de terceiro", "Falta de tempo", "Outro"];

const CLASSE_SITUACAO = {
  Emitida: "carteira-selo-emitida",
  "Em campo": "carteira-selo-campo",
  Baixada: "carteira-selo-baixada",
};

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

export default function CarteiraTrabalho() {
  const [searchParams] = useSearchParams();
  const [aba, setAba] = useState("nova");
  const [impressao, setImpressao] = useState(null); // { carteira, preVisualizacao }

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Carteira de Trabalho</h2>
          <p className="subtitle">
            Monte a carteira de atividades de um técnico para uma loja, imprima em A4 e dê baixa no retorno.
          </p>
        </div>
      </div>

      <SubTabs
        options={[
          { value: "nova", label: "Nova carteira" },
          { value: "emitidas", label: "Carteiras emitidas" },
        ]}
        active={aba}
        onChange={setAba}
      />

      {aba === "nova" ? (
        <NovaCarteira
          lojaInicial={searchParams.get("loja") ?? ""}
          preMarcarPecaEnviada={searchParams.get("pre") === "pecaEnviada"}
          onImprimir={setImpressao}
        />
      ) : (
        <CarteirasEmitidas onImprimir={setImpressao} />
      )}

      {impressao && (
        <CarteiraImpressao
          carteira={impressao.carteira}
          preVisualizacao={impressao.preVisualizacao}
          onFechar={() => setImpressao(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Nova carteira
// ---------------------------------------------------------------------------------------------

function NovaCarteira({ lojaInicial, preMarcarPecaEnviada, onImprimir }) {
  const [lojas, setLojas] = useState({ status: "loading", lista: [], error: null });
  const [tecnicos, setTecnicos] = useState([]);
  const [loja, setLoja] = useState(lojaInicial);
  const [chamados, setChamados] = useState({ status: "idle", lista: [], uf: null, error: null });
  const [filtroArea, setFiltroArea] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("");
  const [selecionados, setSelecionados] = useState(() => new Set());
  const [edicoes, setEdicoes] = useState({}); // codChamado -> { urgencia?, prazo? }
  const [tecnico, setTecnico] = useState("");
  const [dataVisita, setDataVisita] = useState(() => formatISO(new Date()));
  const [orientacoes, setOrientacoes] = useState("");
  const [erro, setErro] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const preMarcacaoFeita = useRef(false);

  useEffect(() => {
    fetchCarteiraLojas()
      .then(({ lojas: lista }) => setLojas({ status: "ready", lista, error: null }))
      .catch((error) => setLojas({ status: "error", lista: [], error: error.message }));
    fetchCarteiraTecnicos()
      .then(({ tecnicos: lista }) => setTecnicos(lista))
      .catch((error) => setErro(`Falha ao carregar técnicos: ${error.message}`));
  }, []);

  async function carregarChamados(lojaAlvo, { manterSelecao = false } = {}) {
    if (!lojaAlvo) {
      setChamados({ status: "idle", lista: [], uf: null, error: null });
      return;
    }
    setChamados((s) => ({ ...s, status: "loading" }));
    try {
      const resposta = await fetchCarteiraChamadosAbertos(lojaAlvo);
      setChamados({ status: "ready", lista: resposta.chamados, uf: resposta.uf, error: null });
      if (!manterSelecao) {
        setSelecionados(new Set());
        setEdicoes({});
      }
    } catch (error) {
      setChamados({ status: "error", lista: [], uf: null, error: error.message });
    }
  }

  useEffect(() => {
    carregarChamados(loja);
    setFiltroArea("");
    setFiltroStatus("");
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
        (c) => (!filtroArea || c.especialidade === filtroArea) && (!filtroStatus || c.status === filtroStatus)
      ),
    [chamados.lista, filtroArea, filtroStatus]
  );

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

  const tecnicoSelecionado = tecnicos.find((t) => t.pessoa === tecnico);

  function validar() {
    const problemas = [];
    if (!loja) problemas.push("escolha a loja");
    if (!tecnico) problemas.push("escolha o técnico");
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
        tecnico,
        grupo: tecnicoSelecionado?.grupo ?? null,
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
      const criada = await criarCarteira({ loja, tecnico, dataVisita, orientacoes, itens: montarItens() });
      const completa = await fetchCarteira(criada.id);
      onImprimir({ preVisualizacao: false, carteira: completa });
      setAviso(`Carteira ${criada.id} salva — técnico, urgência e prazo gravados no PCM.`);
      setSelecionados(new Set());
      setEdicoes({});
      setOrientacoes("");
      await carregarChamados(loja, { manterSelecao: true });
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
            <table className="carteira-tabela-selecao">
              <thead>
                <tr>
                  <th />
                  <SortableTh label="Código" sortKeyName="codChamado" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="Assunto" sortKeyName="assunto" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="Área" sortKeyName="especialidade" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="Status" sortKeyName="status" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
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
                  return (
                    <tr key={c.codChamado} className={`${marcado ? "carteira-linha-marcada" : ""} ${bloqueado ? "carteira-linha-bloqueada" : ""}`}>
                      <td>
                        <input type="checkbox" checked={marcado} disabled={bloqueado} onChange={() => alternar(c.codChamado)} />
                      </td>
                      <td>{c.codChamado}</td>
                      <td>
                        {c.assunto}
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
                  );
                })}
                {sorted.length === 0 && (
                  <tr>
                    <td colSpan={8} className="meta">
                      Nenhum chamado aberto com esse filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <aside className="carteira-painel">
        <h3>Dados da carteira</h3>
        <label className="carteira-campo">
          <span>Técnico</span>
          <select value={tecnico} onChange={(e) => setTecnico(e.target.value)}>
            <option value="">Escolha o técnico...</option>
            {tecnicos.map((t) => (
              <option key={t.pessoa} value={t.pessoa}>
                {t.pessoa} ({t.grupo})
              </option>
            ))}
          </select>
        </label>
        <label className="carteira-campo">
          <span>Data da visita</span>
          <input type="date" value={dataVisita} onChange={(e) => setDataVisita(e.target.value)} />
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
        <p className="meta">Ao salvar, técnico, urgência e prazo são gravados no PCM.</p>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Carteiras emitidas
// ---------------------------------------------------------------------------------------------

function CarteirasEmitidas({ onImprimir }) {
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

// Separa o motivo salvo (texto livre) em opção do select + complemento — "Outro" guarda o texto.
function motivoInicial(motivo) {
  if (!motivo) return { opcao: "", texto: "" };
  if (MOTIVOS.includes(motivo) && motivo !== "Outro") return { opcao: motivo, texto: "" };
  return { opcao: "Outro", texto: motivo.replace(/^Outro:\s*/, "") };
}

function BaixaModal({ carteira, onFechar, onSalvo }) {
  const [respostas, setRespostas] = useState(() =>
    Object.fromEntries(
      carteira.itens.map((i) => [i.codChamado, { resultado: i.resultado ?? "", ...motivoInicial(i.motivo) }])
    )
  );
  const [erro, setErro] = useState(null);
  const [salvando, setSalvando] = useState(false);

  function atualizar(codChamado, campo, valor) {
    setRespostas((r) => ({ ...r, [codChamado]: { ...r[codChamado], [campo]: valor } }));
  }

  async function salvar() {
    const itens = Object.entries(respostas)
      .filter(([, r]) => r.resultado)
      .map(([codChamado, r]) => ({
        codChamado,
        resultado: r.resultado,
        motivo: r.resultado === "Concluído" ? "" : r.opcao === "Outro" ? r.texto.trim() || "Outro" : r.opcao,
      }));
    if (itens.length === 0) {
      setErro("Marque o resultado de ao menos um item.");
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      await darBaixaCarteira(carteira.id, itens);
      await onSalvo();
    } catch (error) {
      setErro(error.message);
      setSalvando(false);
    }
  }

  const respondidos = Object.values(respostas).filter((r) => r.resultado).length;

  return (
    <Modal title={`Baixa da carteira ${carteira.id} — ${carteira.loja} · ${carteira.tecnico}`} onClose={onFechar}>
      <p className="meta">
        {respondidos} de {carteira.itens.length} itens com resultado. A carteira fica "Baixada" quando todos tiverem resultado.
      </p>
      <table className="carteira-tabela-baixa">
        <thead>
          <tr>
            <th>Chamado</th>
            <th>Urgência</th>
            <th>Resultado</th>
            <th>Motivo</th>
          </tr>
        </thead>
        <tbody>
          {carteira.itens.map((item) => {
            const r = respostas[item.codChamado];
            return (
              <tr key={item.codChamado}>
                <td>
                  <strong>{item.codChamado}</strong> · {item.assunto}
                </td>
                <td>{item.urgencia}</td>
                <td>
                  <div className="carteira-opcoes-resultado">
                    {RESULTADOS.map((res) => (
                      <label key={res}>
                        <input
                          type="radio"
                          name={`resultado-${item.codChamado}`}
                          checked={r.resultado === res}
                          onChange={() => atualizar(item.codChamado, "resultado", res)}
                        />
                        {res}
                      </label>
                    ))}
                  </div>
                </td>
                <td>
                  {r.resultado && r.resultado !== "Concluído" && (
                    <div className="carteira-motivo">
                      <select value={r.opcao} onChange={(e) => atualizar(item.codChamado, "opcao", e.target.value)}>
                        <option value="">Motivo...</option>
                        {MOTIVOS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      {r.opcao === "Outro" && (
                        <input
                          type="text"
                          className="search-input"
                          placeholder="Descreva o motivo"
                          value={r.texto}
                          onChange={(e) => atualizar(item.codChamado, "texto", e.target.value)}
                        />
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {erro && <div className="state-banner error">{erro}</div>}
      <div className="carteira-modal-acoes">
        <button type="button" className="refresh-btn" onClick={onFechar}>
          Cancelar
        </button>
        <button type="button" className="carteira-btn-primario" onClick={salvar} disabled={salvando}>
          {salvando ? "Salvando..." : "Salvar baixa"}
        </button>
      </div>
    </Modal>
  );
}
