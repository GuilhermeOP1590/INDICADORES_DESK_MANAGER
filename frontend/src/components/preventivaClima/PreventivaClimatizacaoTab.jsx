// frontend/src/components/preventivaClima/PreventivaClimatizacaoTab.jsx
// Sub-aba "Preventiva Climatização" do PCM. Guarda os dados (ctx), filtros, visão e janela aberta;
// as regras ficam em lib/preventivaClima.js. Contrato:
// docs/superpowers/specs/2026-12-29-preventiva-climatizacao-contrato.md
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { fetchPreventivaClima, salvarPreventivaClima } from "../../api.js";
import {
  NOME_TIPO, SITUACOES_LISTA, SITUACOES_MAPA, aplicarSalvos, dataBr, estadosDaLoja, formatarReais, inicioDaJanela, itensCalendario,
  itensDaLoja, itensDoDia, lojaAtiva, lojaPorId, mesMais, pendentesAnteriores, periodoHistorico, plural, realizadasDaLoja,
  registroPorId, resolverFiltros, responsaveis, resumoGeral,
} from "../../lib/preventivaClima.js";
import { Calendario, passaNaSituacao, textoDia } from "./Calendario.jsx";
import { Comeco } from "./Comeco.jsx";
import { IconeAlerta } from "./Comuns.jsx";
import { DetalheItem, ListaItens, Remarcacoes } from "./Detalhes.jsx";
import { FichaLoja } from "./FichaLoja.jsx";
import { Historico } from "./Historico.jsx";
import { JanelaPreventiva } from "./Janelas.jsx";
import { Mapa } from "./Mapa.jsx";
import { Programacoes } from "./Programacoes.jsx";
import { RespostaBusca } from "./RespostaBusca.jsx";
import "./preventivaClima.css";

const SEM_FILTRO = { busca: "", uf: "", tipo: "", resp: "" };
const SEM_PERIODO = { de: "", ate: "" };

const COMO_LER = [
  ["Próxima data", "é a data programada. Sem programação, é a última realizada mais a periodicidade do tipo."],
  ["A programar", "tem prazo calculado, mas ninguém marcou a data. Previstas são os ciclos seguintes, até 12 meses à frente, e não contam em “a fazer”."],
  ["Período", "a preventiva de vários dias aparece do início ao fim e conta uma vez só. A próxima conta a partir do fim."],
  ["Vencida", "o prazo ou o último dia programado passou sem conclusão. Com nova data marcada, conta só na data nova."],
  ["Chamado fechado no Desk", "não conclui a preventiva. O sistema avisa e uma pessoa confere."],
  ["Parcial", "parte das máquinas foi feita. O restante continua pendente até ser feito ou encerrado com motivo."],
  ["Loja pausada", "mantém o histórico e sai das vencidas, dos alertas e das previsões até ser reativada."],
  ["Climatizador e ar-condicionado", "têm datas próprias. Marca sem letra vale para todas as máquinas da loja."],
  ["Custo", "em branco é não informado, diferente de R$ 0,00. Com parte dos campos preenchida, o total é parcial."],
];

function Cartoes({ resumo, ativo, onEscolher }) {
  const { vencidas, vencem, semData, abertas, custoAno } = resumo;
  const cartoes = [
    ["vencida", "Lojas com preventiva vencida", vencidas.lojas, vencidas.lojas ? "falta concluir ou remarcar" : "tudo no prazo", vencidas.lojas ? "pvc-critico" : ""],
    ["vence", "Lojas que vencem em breve", vencem.lojas, semData.lojas ? `e mais ${plural(semData.lojas, "loja", "lojas")} sem data` : "falta programar", ""],
    ["abertas", "Programações abertas", abertas.itens, abertas.itens ? `${abertas.semChamado} sem chamado do Desk` : "nenhuma por enquanto", ""],
    ["custo", `Custo realizado em ${custoAno.ano}`, formatarReais(custoAno.total), custoAno.semCusto ? `${custoAno.semCusto} sem custo` : "ver no histórico", ""],
  ];
  return (
    <section className="pvc-cartoes" aria-label="Resumo de toda a rede">
      {cartoes.map(([chave, rotulo, valor, nota, classe]) => (
        <button key={chave} type="button" className="pvc-cartao" aria-pressed={ativo === chave} onClick={() => onEscolher(chave)}>
          <span className="pvc-meta">{rotulo}</span><span className={`pvc-valor ${classe}`}>{valor}</span><span className="pvc-meta">{nota}</span>
        </button>
      ))}
    </section>
  );
}

function Seletor({ rotulo, valor, opcoes, onMudar }) {
  return (
    <select className="pvc-campo" aria-label={rotulo} value={valor} onChange={(e) => onMudar(e.target.value)}>
      {opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
    </select>
  );
}

// `onAtualizar` rejeita em caso de erro (a janela aberta mostra a falha); `onTentar` mostra o erro na tela.
function Tela({ ctx, janela, setJanela, salvar, onAtualizar, onTentar }) {
  const mesAtual = ctx.hoje.slice(0, 7);
  const [aba, setAba] = useState("calendario");
  const [filtros, setFiltros] = useState(SEM_FILTRO);
  const [sitMapa, setSitMapa] = useState("");
  const [sitLista, setSitLista] = useState("abertas");
  const [periodo, setPeriodo] = useState(SEM_PERIODO);
  const [mes, setMes] = useState(mesAtual);
  const [inicioFaixa, setInicioFaixa] = useState(() => inicioDaJanela(ctx));
  const [sitMes, setSitMes] = useState("");
  const [alvo, setAlvo] = useState(null);
  const [pilha, setPilha] = useState([]); // janelas de leitura abertas, a última por cima
  const mesAntesDaBusca = useRef(null);
  const origemFoco = useRef(null);

  // Digitar continua fluido: as visões recalculam com os filtros "atrasados".
  const filtrosVisao = useDeferredValue(filtros);

  // O elemento a focar pode só existir depois que as visões alcançarem os filtros novos.
  const [focoPedido, setFocoPedido] = useState(null);
  const focar = (id) => setFocoPedido({ id });
  useEffect(() => {
    if (!focoPedido || filtrosVisao !== filtros) return;
    document.getElementById(focoPedido.id)?.focus();
    setFocoPedido(null);
  }, [focoPedido, filtrosVisao, filtros]);

  const resumo = useMemo(() => resumoGeral(ctx), [ctx]);
  const itens = useMemo(() => itensCalendario(ctx, filtrosVisao), [ctx, filtrosVisao]);
  const resolvidos = useMemo(() => resolverFiltros(ctx, filtrosVisao), [ctx, filtrosVisao]);
  const listaResp = useMemo(() => responsaveis(ctx), [ctx]);
  const totalRealizadas = useMemo(() => ctx.registros.filter((r) => r.status === "realizada").length, [ctx.registros]);
  const lojasVisiveis = useMemo(() => {
    const comRegistro = new Set(ctx.registros.map((r) => String(r.lojaId)));
    return ctx.lojas.filter((l) => lojaAtiva(l) || comRegistro.has(String(l.id)));
  }, [ctx.lojas, ctx.registros]);
  const semCadastro = !ctx.lojas.some(lojaAtiva);
  const semMaquinas = ctx.lojas.filter((l) => l.incluida && !lojaAtiva(l)).length;
  const filtrado = Object.values(filtrosVisao).some(Boolean);

  /* ── foco: volta para quem abriu a janela ── */
  const temJanela = !!janela || pilha.length > 0;
  const guardarFoco = () => {
    if (!temJanela) origemFoco.current = document.activeElement;
  };
  useEffect(() => {
    if (temJanela || !origemFoco.current) return;
    const alvoFoco = origemFoco.current;
    origemFoco.current = null;
    const destino = alvoFoco.isConnected && alvoFoco !== document.body ? alvoFoco : document.getElementById("pvc-titulo");
    destino?.focus({ preventScroll: true });
  }, [temJanela]);

  const abrirJanela = (nova) => {
    guardarFoco();
    setJanela(nova);
  };
  const empilhar = (painel) => {
    guardarFoco();
    setPilha((p) => [...p, painel]);
  };

  /* ── navegação ── */
  // `pedido`: {} rola até a grade, { data } leva o foco ao dia, null não rola.
  function irParaMes(novo, pedido = null, reiniciarFaixa = false) {
    setMes(novo);
    setSitMes("");
    setInicioFaixa((inicio) => {
      if (reiniciarFaixa) return inicioDaJanela(ctx);
      if (novo < inicio) return novo;
      return novo > mesMais(inicio, 11) ? mesMais(novo, -11) : inicio;
    });
    setAlvo(pedido);
  }

  function mudarFiltros(mudanca) {
    const novos = { ...filtros, ...mudanca };
    if (novos.tipo === "C" && !lojasVisiveis.some((l) => l.aceitaC && (!novos.uf || l.uf === novos.uf))) novos.tipo = "";
    const antes = resolverFiltros(ctx, filtros).lojaUnica;
    const { lojaUnica } = resolverFiltros(ctx, novos);
    setFiltros(novos);
    if (lojaUnica && lojaUnica.id !== antes?.id) {
      // Busca chegou a uma loja: abre no mês da próxima preventiva dela.
      mesAntesDaBusca.current ??= mes;
      const proxima = estadosDaLoja(ctx, lojaUnica).map((e) => e.proxima).filter(Boolean).sort()[0] ?? realizadasDaLoja(ctx, lojaUnica.id)[0]?.data;
      if (proxima) irParaMes(proxima.slice(0, 7));
    } else if (!novos.busca.trim() && mesAntesDaBusca.current) {
      irParaMes(mesAntesDaBusca.current);
      mesAntesDaBusca.current = null;
    }
  }

  function limparTudo() {
    mudarFiltros(SEM_FILTRO);
    setSitMapa("");
    setSitLista("abertas");
    setPeriodo(SEM_PERIODO);
    setSitMes("");
  }

  function limpar() {
    limparTudo();
    focar("pvc-busca");
  }

  function irParaData(data, loja) {
    setPilha([]);
    origemFoco.current = null;
    setAba("calendario");
    if (resolverFiltros(ctx, filtros).lojaUnica?.id !== loja.id || filtros.tipo) {
      mesAntesDaBusca.current ??= mes;
      setFiltros({ ...SEM_FILTRO, busca: loja.nome });
    }
    irParaMes(data.slice(0, 7), { data });
  }

  function irParaMesDaJanela(novo) {
    setJanela(null);
    setPilha([]);
    origemFoco.current = null;
    limparTudo();
    mesAntesDaBusca.current = null;
    setAba("calendario");
    irParaMes(novo, {});
  }

  function verNoMapa(situacao) {
    setAba("mapa");
    setSitMapa(situacao);
    focar("pvc-titulo");
  }

  function escolherCartao(chave) {
    const jaAtivo = cartaoAtivo === chave;
    limparTudo();
    if (chave === "vencida" || chave === "vence") {
      setAba("mapa");
      setSitMapa(jaAtivo ? "" : chave);
    } else if (chave === "abertas") setAba("lista");
    else {
      setAba("historico");
      setPeriodo(periodoHistorico("ano", ctx.hoje));
    }
  }

  const vendoConferir = aba === "lista" && sitLista === "conferir";
  function alternarConferir() {
    limparTudo();
    setAba("lista");
    setSitLista(vendoConferir ? "abertas" : "conferir");
  }

  const cartaoAtivo = aba === "mapa" ? sitMapa : aba === "lista" && sitLista === "abertas" ? "abertas" : "";

  const acoes = {
    abrirJanela,
    irParaData,
    abrirFicha: (lojaId) => empilhar({ tipo: "ficha", lojaId }),
    abrirItem: (item) => empilhar({ tipo: "item", lojaId: item.lojaId, chave: item.chave, registroId: item.registro?.id ?? null }),
    abrirDia: (data) => empilhar({ tipo: "dia", data }),
    abrirPendentes: () => empilhar({ tipo: "pendentes" }),
    abrirRemarcacoes: (id) => empilhar({ tipo: "remarcacoes", id }),
  };

  /* ── janela de leitura do topo da pilha ── */
  const topo = pilha.at(-1);
  // O item é relido a cada mudança: depois de concluir ou programar, ele muda de situação ou some.
  let conteudoTopo = null;
  if (topo?.tipo === "ficha") conteudoTopo = lojaPorId(ctx, topo.lojaId);
  else if (topo?.tipo === "remarcacoes") conteudoTopo = registroPorId(ctx, topo.id);
  else if (topo?.tipo === "dia") conteudoTopo = itensDoDia(itens.filter((i) => passaNaSituacao(i, sitMes)), topo.data);
  else if (topo?.tipo === "pendentes") conteudoTopo = pendentesAnteriores(itens, mes);
  else if (topo?.tipo === "item") {
    const loja = lojaPorId(ctx, topo.lojaId);
    conteudoTopo = (loja ? itensDaLoja(ctx, loja) : []).find((i) => (topo.registroId ? i.registro?.id === topo.registroId : i.chave === topo.chave)) ?? null;
  }
  const topoSumiu = !!topo && !conteudoTopo;
  useEffect(() => {
    if (topoSumiu) setPilha((p) => p.slice(0, -1));
  }, [topoSumiu, pilha]);

  const saida = {
    onFechar: () => setPilha([]),
    onVoltar: pilha.length > 1 ? () => setPilha((p) => p.slice(0, -1)) : undefined,
  };

  function painel() {
    if (!topo || !conteudoTopo || janela) return null;
    const chave = `${pilha.length}-${topo.tipo}`;
    if (topo.tipo === "ficha") return <FichaLoja key={chave} ctx={ctx} lojaId={topo.lojaId} acoes={acoes} {...saida} />;
    if (topo.tipo === "remarcacoes") return <Remarcacoes key={chave} registro={conteudoTopo} {...saida} />;
    if (topo.tipo === "item") return <DetalheItem key={chave} ctx={ctx} item={conteudoTopo} acoes={acoes} {...saida} />;
    const doDia = topo.tipo === "dia";
    const titulo = doDia ? textoDia(topo.data) : "Vencidas de meses anteriores";
    const programar = () => abrirJanela({ tipo: "nova", data: topo.data, ...(resolvidos.lojaUnica ? { lojaId: resolvidos.lojaUnica.id } : {}) });
    return (
      <ListaItens
        key={chave} ctx={ctx} titulo={titulo[0].toUpperCase() + titulo.slice(1)} itens={conteudoTopo} comData={!doDia} acoes={acoes}
        onProgramar={doDia && topo.data >= ctx.hoje ? programar : undefined} {...saida}
      />
    );
  }

  const abas = [
    ["calendario", "Calendário"],
    ["mapa", "Mapa", resumo.totalLojas, "lojas"],
    ["lista", "Programações", resumo.abertas.itens, "abertas"],
    ["historico", "Histórico", totalRealizadas, "realizadas"],
  ];
  const ufs = [...new Set(lojasVisiveis.map((l) => l.uf).filter(Boolean))].sort();
  const temClimatizador = lojasVisiveis.some((l) => l.aceitaC && (!filtros.uf || l.uf === filtros.uf));
  const buscando = aba === "calendario" && !!filtrosVisao.busca.trim();
  const { lojas: achadas, lojaUnica, responsavelIgnorado } = resolvidos;
  const statusBusca = !buscando ? "" : lojaUnica ? `Loja encontrada: ${lojaUnica.nome}` : achadas.length ? `${achadas.length} lojas encontradas` : "Nenhuma loja encontrada";
  const inicioVazio = semCadastro && !ctx.registros.length;

  function teclaNaBusca(e) {
    if (aba !== "calendario" || (e.key !== "Enter" && e.key !== "ArrowDown")) return;
    const primeira = document.querySelector(".pvc-achadas button");
    if (e.key === "Enter") {
      e.preventDefault();
      if (primeira) primeira.click();
      else document.getElementById("pvc-resposta-titulo")?.focus();
    } else if (primeira) {
      e.preventDefault();
      primeira.focus();
    }
  }

  function conteudo() {
    if (semCadastro && aba !== "historico") return <Comeco ctx={ctx} onAbrir={abrirJanela} onAtualizar={onTentar} />;
    if (aba === "mapa") return <Mapa ctx={ctx} filtros={filtrosVisao} situacao={sitMapa} acoes={acoes} onLimpar={limpar} />;
    if (aba === "lista") return <Programacoes ctx={ctx} filtros={filtrosVisao} situacao={sitLista} acoes={acoes} onLimpar={limpar} />;
    if (aba === "historico") {
      return <Historico ctx={ctx} filtros={filtrosVisao} periodo={periodo} acoes={acoes} onPeriodo={setPeriodo} onLimpar={limpar} />;
    }
    return (
      <>
        {buscando && (
          <RespostaBusca
            ctx={ctx} filtros={filtrosVisao} lojas={achadas} acoes={acoes}
            onEscolher={(loja) => {
              mudarFiltros({ busca: loja.nome });
              focar("pvc-resposta-titulo");
            }}
            onVerTodas={() => {
              mudarFiltros({ busca: "" });
              focar("pvc-busca");
            }}
          />
        )}
        <Calendario
          ctx={ctx} itens={itens} filtros={filtrosVisao} filtrado={filtrado} mes={mes} inicio={inicioFaixa} situacao={sitMes} alvo={alvo}
          semMaquinas={semMaquinas} lojaUnica={lojaUnica} acoes={acoes} onMes={irParaMes} onInicio={setInicioFaixa} onSituacao={setSitMes} onVerNoMapa={verNoMapa}
        />
      </>
    );
  }

  return (
    <>
      {!inicioVazio && (
        <>
          <div className="pvc-barra">
            <div className="pvc-abas" role="group" aria-label="Visão">
              {abas.map(([valor, rotulo, n, unidade]) => (
                <button key={valor} type="button" aria-pressed={aba === valor} onClick={() => setAba(valor)}>
                  {rotulo}{n !== undefined && <small>{n}<span className="pvc-sr"> {unidade}</span></small>}
                </button>
              ))}
            </div>
            <div className="pvc-acoes">
              <button type="button" className="pvc-btn" onClick={() => abrirJanela({ tipo: "lote" })}>Programar várias lojas</button>
              <button type="button" className="pvc-btn" onClick={() => abrirJanela({ tipo: "cadastro" })}>Cadastro de lojas</button>
              <button type="button" className="pvc-btn" onClick={() => abrirJanela({ tipo: "dias" })}>Configurar dias</button>
              <button type="button" className="pvc-btn-primario" onClick={() => abrirJanela({ tipo: "nova" })}>+ Nova programação</button>
            </div>
          </div>
          {!semCadastro && (aba === "mapa" || aba === "lista") && <Cartoes resumo={resumo} ativo={cartaoAtivo} onEscolher={escolherCartao} />}
          <div className="pvc-filtros" role="search">
            <input
              id="pvc-busca" type="search" className="pvc-campo pvc-busca" autoComplete="off" placeholder="Buscar loja por nome ou número"
              aria-label="Buscar loja" value={filtros.busca} onChange={(e) => mudarFiltros({ busca: e.target.value })} onKeyDown={teclaNaBusca}
            />
            <Seletor rotulo="UF" valor={filtros.uf} onMudar={(uf) => mudarFiltros({ uf })} opcoes={[["", "Todas as UFs"], ...ufs.map((u) => [u, u])]} />
            <Seletor
              rotulo="Tipo de equipamento" valor={filtros.tipo} onMudar={(tipo) => mudarFiltros({ tipo })}
              opcoes={[["", "Todos os tipos"], ...(temClimatizador ? [["C", NOME_TIPO.C]] : []), ["A", NOME_TIPO.A]]}
            />
            {aba === "mapa" && <Seletor rotulo="Situação" valor={sitMapa} onMudar={setSitMapa} opcoes={SITUACOES_MAPA} />}
            {aba === "lista" && <Seletor rotulo="Situação" valor={sitLista} onMudar={setSitLista} opcoes={SITUACOES_LISTA} />}
            <Seletor
              rotulo="Responsável" valor={filtros.resp} onMudar={(resp) => mudarFiltros({ resp })}
              opcoes={[["", "Todos os responsáveis"], ...listaResp.map((p) => [p.nome, p.nome])]}
            />
            <button type="button" className="pvc-btn" onClick={limpar}>Limpar filtros</button>
            {(resumo.conferir > 0 || vendoConferir) && (
              <button type="button" className="pvc-conferir" aria-pressed={vendoConferir} onClick={alternarConferir}>
                <IconeAlerta />{plural(resumo.conferir, "chamado fechado", "chamados fechados")}: conferir
              </button>
            )}
          </div>
          {responsavelIgnorado && aba !== "historico" && (
            <p className="pvc-meta" style={{ margin: "0 0 8px" }}>Buscando uma loja só: o filtro de responsável não foi aplicado.</p>
          )}
        </>
      )}

      {conteudo()}

      {!semCadastro && (
        <details className="pvc-painel pvc-como-ler">
          <summary>Como ler</summary>
          <ul>{COMO_LER.map(([termo, texto]) => <li key={termo}><b>{termo}</b>: {texto}</li>)}</ul>
        </details>
      )}
      <div className="pvc-sr" role="status">{statusBusca}</div>

      {painel()}
      <JanelaPreventiva
        janela={janela}
        ctx={ctx}
        salvar={salvar}
        onFechar={() => setJanela(null)}
        onAbrir={abrirJanela}
        onAtualizar={onAtualizar}
        onIrParaMes={irParaMesDaJanela}
      />
    </>
  );
}

export function PreventivaClimatizacaoTab() {
  const [ctx, setCtx] = useState(null);
  const [erro, setErro] = useState("");
  const [janela, setJanela] = useState(null);
  const [aviso, setAviso] = useState("");
  const [atualizando, setAtualizando] = useState(false);
  const gravacoes = useRef(0);
  const salvou = useRef(false);

  // Uma leitura que começou antes de uma gravação traria a versão velha por cima: lê de novo.
  const carregar = useCallback(async (opcoes) => {
    let dados;
    let antes;
    do {
      antes = gravacoes.current;
      dados = await fetchPreventivaClima(opcoes);
    } while (antes !== gravacoes.current);
    setCtx(dados);
    setErro("");
  }, []);

  const tentar = useCallback(async (opcoes) => {
    setAtualizando(true);
    try {
      await carregar(opcoes);
    } catch (e) {
      setErro(e.message || "Não foi possível carregar a preventiva.");
    } finally {
      setAtualizando(false);
    }
  }, [carregar]);

  useEffect(() => {
    tentar();
  }, [tentar]);

  const atualizar = useCallback(() => carregar({ forceRefresh: true }), [carregar]);

  async function salvar(corpo) {
    const resposta = await salvarPreventivaClima(corpo);
    gravacoes.current += 1;
    salvou.current = true;
    setCtx((atual) => aplicarSalvos(atual, resposta));
    // A situação do chamado vem do Desk: chamado novo só é conhecido relendo.
    const novos = (resposta.registros ?? []).some((r) => r.chamado && r.status !== "cancelada" && !ctx.chamados?.[r.chamado]);
    if (novos) atualizar().catch(() => {});
    return resposta;
  }

  function mudarJanela(nova) {
    setJanela(nova);
    if (nova) setAviso("");
    else if (salvou.current) {
      salvou.current = false;
      setAviso("Alterações salvas.");
    }
  }

  useEffect(() => {
    if (!aviso) return undefined;
    const relogio = setTimeout(() => setAviso(""), 6000);
    return () => clearTimeout(relogio);
  }, [aviso]);

  const tentarDeNovo = (
    <button type="button" className="pvc-btn" disabled={atualizando} onClick={() => tentar({ forceRefresh: true })}>
      {atualizando ? "Tentando..." : "Tentar de novo"}
    </button>
  );

  return (
    <div className="pvc-raiz">
      {erro && (
        <div className="pvc-aviso-erro pvc-faixa-aviso" role="alert">
          <IconeAlerta /><span>{erro}{ctx && ` Mostrando os dados carregados antes (${dataBr(ctx.hoje)}).`}</span>{tentarDeNovo}
        </div>
      )}
      {!ctx && !erro && <p className="pvc-vazio" role="status">Carregando a preventiva...</p>}
      {ctx?.avisoDesk && (
        <div className="pvc-aviso pvc-faixa-aviso" role="status"><IconeAlerta /><span>{ctx.avisoDesk}</span>{!erro && tentarDeNovo}</div>
      )}
      {ctx && <Tela ctx={ctx} janela={janela} setJanela={mudarJanela} salvar={salvar} onAtualizar={atualizar} onTentar={() => tentar({ forceRefresh: true })} />}
      {aviso && (
        <div className="pvc-toast" role="status">{aviso}<button type="button" onClick={() => setAviso("")} aria-label="Fechar aviso">✕</button></div>
      )}
    </div>
  );
}
