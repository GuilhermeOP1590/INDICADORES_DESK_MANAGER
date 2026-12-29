// frontend/src/components/preventivaClima/Calendario.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import {
  MESES_CURTOS, SEMANA, contarItens, dataBr, diaDaSemana, faixaDeMeses, gradeDoMes, itensDoDia, lojasPausadas,
  lojasSemData, mesMais, mesPorExtenso, pendentesAnteriores, plural, somarDias, somarMeses, textoPeriodo,
} from "../../lib/preventivaClima.js";
import { ItemCalendario, Ponto, descreverItem, quemDoItem } from "./Comuns.jsx";

const VISIVEIS_NO_DIA = 2;
const CHIPS = 3; // vencidas; "sem data" e "pausadas" dividem uma linha só e mostram menos
const CHIPS_JUNTOS = 2;
const PASSO_FAIXA = 3;
const DIAS_CABECALHO = [1, 2, 3, 4, 5, 6, 0]; // segunda a domingo
const PASSO_TECLA = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const maiuscula = (s) => s[0].toUpperCase() + s.slice(1);
const nomeCurto = (mes) => MESES_CURTOS[Number(mes.slice(5)) - 1];

export function textoDia(data) {
  return `${SEMANA[diaDaSemana(data)]}, ${Number(data.slice(8))} de ${mesPorExtenso(data.slice(0, 7))}`;
}

export function passaNaSituacao(item, situacao) {
  if (!situacao) return true;
  if (situacao === "conferir") return item.conferir;
  if (situacao === "parcial") return item.parcial;
  return item.situacao === situacao;
}

function FaixaDeMeses({ itens, inicio, mes, hoje, destacar, onMes, onInicio }) {
  const faixa = useRef(null);
  const mesAtual = hoje.slice(0, 7);
  const meses = useMemo(() => faixaDeMeses(itens, inicio), [itens, inicio]);

  // No celular a faixa rola: mantém o mês aberto à vista, sem mexer na rolagem da página.
  useEffect(() => {
    const el = faixa.current;
    const atual = el?.querySelector('[aria-current="true"]');
    if (atual && el.scrollWidth > el.clientWidth) el.scrollLeft = atual.offsetLeft - el.offsetLeft - el.clientWidth / 2 + 42;
  }, [mes, inicio]);

  return (
    <div className="pvc-faixa-meses">
      <button type="button" className="pvc-btn" onClick={() => onInicio(mesMais(inicio, -PASSO_FAIXA))} aria-label={`Mostrar ${PASSO_FAIXA} meses antes`}>‹</button>
      <div className="pvc-faixa" ref={faixa} role="group" aria-label="Ir para o mês">
        {meses.map((m, i) => {
          const ehAtual = m.mes === mesAtual;
          const algum = m.realizadas + m.aFazer + m.previstas + m.pausadas;
          const classes = [ehAtual ? "pvc-hoje" : m.mes < mesAtual ? "pvc-passado" : "", destacar && algum ? "pvc-tem" : ""];
          const partes = [
            plural(m.realizadas, "feita", "feitas"),
            `${m.aFazer} a fazer`,
            m.vencidas && plural(m.vencidas, "vencida", "vencidas"),
            m.previstas && plural(m.previstas, "prevista", "previstas"),
            m.continuam && plural(m.continuam, "continua de outro mês", "continuam de outro mês"),
          ].filter(Boolean);
          return (
            <button
              key={m.mes}
              type="button"
              className={classes.join(" ")}
              aria-current={m.mes === mes}
              aria-label={`${mesPorExtenso(m.mes)}${ehAtual ? ", mês atual" : ""}: ${partes.join(", ")}`}
              onClick={() => onMes(m.mes)}
            >
              <b>{nomeCurto(m.mes)}<small>{ehAtual ? "hoje" : i === 0 || m.mes.endsWith("-01") ? m.mes.slice(0, 4) : ""}</small></b>
              {m.realizadas > 0 && <span className="pvc-f-ok">✓ {plural(m.realizadas, "feita", "feitas")}</span>}
              {m.aFazer > 0 && <span className={m.vencidas ? "pvc-f-venc" : "pvc-f-fazer"}>{m.vencidas ? "! " : ""}{m.aFazer} a fazer</span>}
              {m.previstas > 0 && <span>{plural(m.previstas, "prevista", "previstas")}</span>}
              {!algum && <span>{m.continuam ? plural(m.continuam, "continua", "continuam") : "nada"}</span>}
              {algum > 0 && algum === m.pausadas && <span>só pausada</span>}
            </button>
          );
        })}
      </div>
      <button type="button" className="pvc-btn" onClick={() => onInicio(mesMais(inicio, PASSO_FAIXA))} aria-label={`Mostrar ${PASSO_FAIXA} meses depois`}>›</button>
    </div>
  );
}

function ResumoDoMes({ itens, situacao, onSituacao }) {
  const n = contarItens(itens);
  const opcoes = [
    ["realizada", n.realizadas, plural(n.realizadas, "realizada", "realizadas"), true],
    ["programada", n.programadas, plural(n.programadas, "programada", "programadas"), true],
    ["prevista", n.aProgramar, `${n.aProgramar} a programar`, true],
    ["vencida", n.vencidas, plural(n.vencidas, "vencida", "vencidas"), true],
    ["projecao", n.previstas, plural(n.previstas, "prevista", "previstas")],
    ["conferir", n.conferir, `${n.conferir} a conferir`],
    ["parcial", n.parciais, plural(n.parciais, "parcial", "parciais")],
    ["pausada", n.pausadas, `${n.pausadas} de loja pausada`],
  ];
  return (
    <div className="pvc-resumo" role="group" aria-label="Resumo do mês, clique para filtrar">
      {opcoes.map(([valor, total, texto, sempre]) => {
        const conteudo = <><Ponto situacao={valor === "parcial" ? "conferir" : valor} />{texto}</>;
        if (total || situacao === valor) {
          return (
            <button key={valor} type="button" aria-pressed={situacao === valor} onClick={() => onSituacao(situacao === valor ? "" : valor)}>
              {conteudo}
            </button>
          );
        }
        return sempre ? <span key={valor}>{conteudo}</span> : null;
      })}
    </div>
  );
}

function GrupoPendente({ titulo, critico, lista, chips = CHIPS_JUNTOS, children, onVerTodas }) {
  if (!lista.length) return null;
  return (
    <div role="group" aria-label={titulo}>
      <b className={critico ? "pvc-critico" : ""}>{titulo} ({lista.length})</b>
      {lista.slice(0, chips).map(children)}
      {lista.length > chips && (
        <button type="button" onClick={onVerTodas} aria-label={`${titulo}: ver todas as ${lista.length}`}>+{lista.length - chips}</button>
      )}
    </div>
  );
}

// O que ficou para trás ou não tem data não some quando o mês muda.
function Pendentes({ ctx, itens, filtros, mes, semMaquinas, acoes, onVerNoMapa }) {
  const semData = useMemo(() => lojasSemData(ctx, filtros), [ctx, filtros]);
  const pausadas = useMemo(() => lojasPausadas(ctx, filtros), [ctx, filtros]);
  const vencidas = pendentesAnteriores(itens, mes);
  if (mes < ctx.hoje.slice(0, 7) || !(vencidas.length || semData.length || pausadas.length || semMaquinas)) return null;
  return (
    <div className="pvc-pend">
      <GrupoPendente titulo="Vencidas de meses anteriores" critico chips={CHIPS} lista={vencidas} onVerTodas={acoes.abrirPendentes}>
        {(item) => (
          <button key={item.chave} type="button" className="pvc-venc" onClick={() => acoes.abrirItem(item)} aria-label={`${item.loja.nome}. ${descreverItem(ctx, item)}`}>
            <Ponto situacao="vencida" /><span>{textoPeriodo(item.inicio, item.fim, { curto: true })}</span>
            <span className="pvc-nome">{item.loja.nome}{item.letra && ` (${item.letra})`}</span><span className="pvc-so-largo">{quemDoItem(item)}</span>
          </button>
        )}
      </GrupoPendente>
      <GrupoPendente titulo="Sem data" lista={semData} onVerTodas={() => onVerNoMapa("sem-data")}>
        {({ loja, tipos }) => (
          <button key={loja.id} type="button" className="pvc-roxo" onClick={() => acoes.abrirJanela({ tipo: "nova", lojaId: loja.id, tipos })}>
            <span className="pvc-nome">{loja.nome}</span> programar
          </button>
        )}
      </GrupoPendente>
      <GrupoPendente titulo="Pausadas" lista={pausadas} onVerTodas={() => onVerNoMapa("pausada")}>
        {(loja) => (
          <button key={loja.id} type="button" onClick={() => acoes.abrirFicha(loja.id)}>
            <span className="pvc-nome">{loja.nome}</span>{loja.pausa.retorno && ` volta ${dataBr(loja.pausa.retorno).slice(0, 5)}`}
          </button>
        )}
      </GrupoPendente>
      {semMaquinas > 0 && (
        <div>
          <button type="button" onClick={() => acoes.abrirJanela({ tipo: "cadastro" })}>
            <b>{plural(semMaquinas, "loja", "lojas")} sem máquinas no cadastro</b> completar
          </button>
        </div>
      )}
    </div>
  );
}

export function Calendario({ ctx, itens, filtros, filtrado, mes, inicio, situacao, alvo, semMaquinas, lojaUnica, acoes, onMes, onInicio, onSituacao, onVerNoMapa }) {
  const { hoje } = ctx;
  const mesAtual = hoje.slice(0, 7);
  const topo = useRef(null);
  const tabela = useRef(null);
  const [diaFoco, setDiaFoco] = useState(null);

  // Período que atravessa o mês aparece nos dois; nos totais, conta só no mês da sua data.
  const doMes = useMemo(() => itens.filter((i) => i.inicio.slice(0, 7) <= mes && i.fim.slice(0, 7) >= mes), [itens, mes]);
  const contados = useMemo(() => doMes.filter((i) => i.data.startsWith(mes)), [doMes, mes]);
  const deOutroMes = doMes.filter((i) => !i.data.startsWith(mes));
  const visiveis = useMemo(() => doMes.filter((i) => passaNaSituacao(i, situacao)), [doMes, situacao]);

  // `alvo` = pedido de ir a um dia ({ data }) ou só à grade ({}); objeto novo a cada pedido.
  useEffect(() => {
    if (!alvo) return;
    const suave = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (alvo.data) {
      setDiaFoco(alvo.data);
      const dia = tabela.current?.querySelector(`[data-dia="${alvo.data}"]`);
      dia?.focus({ preventScroll: true });
      dia?.closest("td").scrollIntoView({ block: "nearest", behavior: suave });
    } else topo.current?.scrollIntoView({ block: "start", behavior: suave });
  }, [alvo]);

  const diaComTab = diaFoco?.startsWith(mes) ? diaFoco : mes === mesAtual ? hoje : `${mes}-01`;

  function aoTeclar(e) {
    const dia = e.target.closest("td")?.querySelector("[data-dia]")?.dataset.dia;
    if (!dia) return;
    let novo = null;
    if (PASSO_TECLA[e.key]) novo = somarDias(dia, PASSO_TECLA[e.key]);
    else if (e.key === "PageUp" || e.key === "PageDown") novo = somarMeses(dia, e.key === "PageUp" ? -1 : 1);
    if (!novo) return;
    e.preventDefault();
    if (!novo.startsWith(mes)) {
      onMes(novo.slice(0, 7), { data: novo });
      return;
    }
    setDiaFoco(novo);
    tabela.current.querySelector(`[data-dia="${novo}"]`).focus();
  }

  function abrirDia(data, temItens) {
    if (temItens) acoes.abrirDia(data);
    else if (data >= hoje) acoes.abrirJanela({ tipo: "nova", data, ...(lojaUnica ? { lojaId: lojaUnica.id } : {}) });
  }

  function celula(data, i) {
    if (!data) return <td key={`fora-${i}`} className="pvc-fora" />;
    const doDia = itensDoDia(visiveis, data);
    const livre = !doDia.length && data >= hoje;
    const corte = doDia.length > VISIVEIS_NO_DIA ? VISIVEIS_NO_DIA : doDia.length;
    const classes = [data < hoje && "pvc-passado", data === hoje && "pvc-hoje", !doDia.length && "pvc-sem", livre && "pvc-livre"];
    const efeito = doDia.length
      ? `${plural(doDia.length, "preventiva", "preventivas")}. Abrir lista do dia`
      : livre ? "Livre. Programar neste dia" : "Nada neste dia";
    return (
      <td key={data} className={classes.filter(Boolean).join(" ")} onClick={livre ? () => abrirDia(data, false) : undefined}>
        <button
          type="button"
          className="pvc-dia"
          data-dia={data}
          tabIndex={data === diaComTab ? 0 : -1}
          aria-disabled={!doDia.length && !livre}
          aria-label={`${textoDia(data)}${data === hoje ? ", hoje" : ""}. ${efeito}`}
          onClick={(e) => {
            e.stopPropagation();
            abrirDia(data, doDia.length > 0);
          }}
        >
          <span className="pvc-so-celular">{SEMANA[diaDaSemana(data)].slice(0, 3)}</span>
          {Number(data.slice(8))}{data === hoje && <small>hoje</small>}
        </button>
        {doDia.map((item, j) => (
          <ItemCalendario key={item.chave} ctx={ctx} item={item} dia={data.endsWith("-01") ? null : data} extra={j >= corte} onClick={() => acoes.abrirItem(item)} />
        ))}
        {doDia.length > corte && (
          <button type="button" className="pvc-btn-link pvc-mais" onClick={() => acoes.abrirDia(data)} aria-label={`Ver as ${doDia.length} preventivas de ${textoDia(data)}`}>
            +{doDia.length - corte} no dia
          </button>
        )}
        {!doDia.length && data === hoje && <span className="pvc-so-celular pvc-meta">Nada para hoje.</span>}
      </td>
    );
  }

  return (
    <section className="pvc-painel pvc-cal-painel" aria-labelledby="pvc-titulo">
      <FaixaDeMeses itens={itens} inicio={inicio} mes={mes} hoje={hoje} destacar={!!lojaUnica} onMes={(m) => onMes(m, {})} onInicio={onInicio} />
      <div className="pvc-cal-topo" ref={topo}>
        <h2 id="pvc-titulo" tabIndex={-1}>{maiuscula(mesPorExtenso(mes))}</h2>
        <div className="pvc-nav">
          <button type="button" className="pvc-btn" onClick={() => onMes(mesMais(mes, -1))} aria-label={`Mês anterior, ${mesPorExtenso(mesMais(mes, -1))}`}>← {nomeCurto(mesMais(mes, -1))}</button>
          <button type="button" className="pvc-btn" onClick={() => onMes(mesAtual, null, true)}>Hoje</button>
          <button type="button" className="pvc-btn" onClick={() => onMes(mesMais(mes, 1))} aria-label={`Próximo mês, ${mesPorExtenso(mesMais(mes, 1))}`}>{nomeCurto(mesMais(mes, 1))} →</button>
        </div>
        <ResumoDoMes itens={contados} situacao={situacao} onSituacao={onSituacao} />
        {deOutroMes.length > 0 && (
          <span className="pvc-meta">
            Mais {plural(deOutroMes.length, "que passa por este mês, já contada", "que passam por este mês, já contadas")} em{" "}
            {[...new Set(deOutroMes.map((i) => i.data.slice(0, 7)))].sort().map((m) => mesPorExtenso(m).split(" ")[0]).join(" e ")}.
          </span>
        )}
      </div>
      <Pendentes ctx={ctx} itens={itens} filtros={filtros} mes={mes} semMaquinas={filtrado ? 0 : semMaquinas} acoes={acoes} onVerNoMapa={onVerNoMapa} />
      {!visiveis.length && (
        <p className="pvc-meta" style={{ margin: "0 0 6px" }}>
          Nenhuma preventiva em {mesPorExtenso(mes)}{(filtrado || situacao) && " com esses filtros"}.
          {mes >= mesAtual && <span className="pvc-so-largo"> Clique num dia para programar.</span>}
        </p>
      )}
      <table className="pvc-cal" ref={tabela} aria-label={`Preventivas de ${mesPorExtenso(mes)}`} onKeyDown={aoTeclar}>
        <thead>
          <tr>{DIAS_CABECALHO.map((d) => <th key={d} scope="col" aria-label={SEMANA[d]}>{SEMANA[d].slice(0, 3)}</th>)}</tr>
        </thead>
        <tbody>
          {gradeDoMes(mes).map((semana, i) => <tr key={i}>{semana.map(celula)}</tr>)}
        </tbody>
      </table>
      <p className="pvc-meta" style={{ margin: "8px 0 0" }}>
        (C) só climatizador, (A) só ar-condicionado. Sem letra: a loja toda.
        {filtros.resp && !lojaUnica && " As que ainda não têm responsável ficam fora deste filtro."}
        <span className="pvc-so-largo"> No teclado, setas mudam o dia e Page Up ou Page Down muda o mês.</span>
      </p>
    </section>
  );
}
