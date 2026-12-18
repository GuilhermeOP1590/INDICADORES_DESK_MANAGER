import { useCallback, useEffect, useId, useRef, useState } from "react";
import { fetchFechamentoSemanal, fetchFechamentoSemanalChamados } from "../api.js";
import { StatTile } from "../components/StatTile.jsx";
import { SubTabs } from "../components/SubTabs.jsx";
import { UfSelect } from "../components/UfSelect.jsx";
import { DrillFechamento } from "../components/fechamento/DrillFechamento.jsx";
import { useUfsDisponiveis } from "../lib/useUfsDisponiveis.js";
import { useClientesDisponiveis } from "../lib/useClientesDisponiveis.js";
import { useFiltroCliente } from "../lib/FiltroClienteContext.jsx";
import { useDebouncedValue } from "../lib/useDebouncedValue.js";
import { deslocarSemana, diasDaSemana } from "../lib/carteiraSemana.js";
import { clientesDaUf, clienteForaDaUf } from "../lib/clientesFiltro.js";
import { formatBR, formatHoras, formatISO } from "../lib/datas.js";
import {
  TIPOS_FECHAMENTO,
  COR_TIPO_FECHAMENTO,
  DIAS_CURTOS,
  SEM_UF,
  segundaDaSemana,
  semanaIso,
  rotuloIntervalo,
  diaDoMes,
  variacao,
  baseComparacao,
  valorDoDia,
  acumulado,
  situacaoDia,
  abertosFechados,
  maximoRedondo,
  rankingLojas,
} from "../lib/fechamentoSemanal.js";

const ESPECIALIDADES = [
  { value: "todas", label: "Todas" },
  { value: "Manutenção", label: "Manutenção" },
  { value: "Engenharia", label: "Engenharia" },
];

function segundaAtual() {
  return segundaDaSemana(formatISO(new Date()));
}

// Variação de um card contra a semana anterior (mais fechados = verde).
function Variacao({ atual, anterior, rotulo }) {
  if (anterior === null || anterior === undefined) return null;
  const v = variacao(atual, anterior);
  if (!v) return <span className="fs-delta fs-delta-igual">— sem base {rotulo}</span>;
  if (v.direcao === "igual")
    return (
      <span>
        <span className="fs-delta fs-delta-igual">= 0%</span> {rotulo}
      </span>
    );
  return (
    <span>
      <span className={`fs-delta ${v.direcao === "alta" ? "fs-delta-alta" : "fs-delta-queda"}`}>
        {v.direcao === "alta" ? `▲ +${v.pct}%` : `▼ ${v.pct}%`}
      </span>{" "}
      {rotulo}
    </span>
  );
}

// Seletor de loja próprio da página, com busca (input + datalist nativo). Componente local:
// o ClienteSelect compartilhado é um <select> simples ligado ao filtro global.
function LojaSelect({ value, onChange, clientes, uf }) {
  const idLista = useId();
  const [texto, setTexto] = useState(value);
  useEffect(() => setTexto(value), [value]);
  const opcoes = clientesDaUf(clientes, uf, value);
  const nomes = new Set(opcoes.map((c) => c.cliente));

  // Só aplica nomes que existem na lista (ou vazio = limpar); texto parcial não filtra nada.
  function confirmar(v) {
    const t = v.trim();
    if (!t) onChange("");
    else if (nomes.has(t)) onChange(t);
  }

  return (
    <>
      <input
        type="search"
        className="fs-loja-input"
        list={idLista}
        placeholder="Loja (digite para buscar)"
        aria-label="Filtrar por loja"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          // Escolher uma opção do datalist chega aqui com o nome exato: aplica na hora.
          if (e.target.value === "" || nomes.has(e.target.value)) confirmar(e.target.value);
        }}
        onBlur={() => {
          if (texto.trim() && !nomes.has(texto.trim())) setTexto(value);
          else confirmar(texto);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") confirmar(texto);
        }}
      />
      <datalist id={idLista}>
        {opcoes.map((c) => (
          <option key={c.cliente} value={c.cliente} />
        ))}
      </datalist>
    </>
  );
}

// Barras empilhadas por dia + tracejado da média das 4 semanas anteriores.
function BarrasPorDia({ dias, media, tipo, hoje, diaSelecionado, onSelecionarDia }) {
  const [hover, setHover] = useState(null);
  const W = 700;
  const H = 280;
  const ml = 36;
  const mr = 8;
  const mt = 22;
  const mb = 44;
  const pw = W - ml - mr;
  const ph = H - mt - mb;
  const tipos = tipo ? [tipo] : TIPOS_FECHAMENTO;
  // A média de 4 semanas vem só do total: com um tipo escolhido ela não se aplica.
  const mostrarMedia = !tipo && Array.isArray(media) && media.length === 7;
  const valores = dias.map((d) => valorDoDia(d, tipo));
  const ymax = maximoRedondo(Math.max(0, ...valores, ...(mostrarMedia ? media : [])) * 1.12);
  const y = (v) => mt + ph - (v / ymax) * ph;
  const banda = pw / 7;
  const bw = Math.min(54, banda * 0.56);
  const diaHover = hover !== null ? dias[hover] : null;
  const sitHover = diaHover ? situacaoDia(diaHover.data, hoje) : null;

  return (
    <div className="fs-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Chamados fechados por dia da semana">
        {[0, 1, 2, 3, 4].map((i) => {
          const v = (ymax * i) / 4;
          return (
            <g key={i}>
              <line x1={ml} x2={W - mr} y1={y(v)} y2={y(v)} stroke={i ? "var(--gridline)" : "var(--baseline)"} />
              <text x={ml - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)">
                {Math.round(v)}
              </text>
            </g>
          );
        })}
        {dias.map((d, i) => {
          const sit = situacaoDia(d.data, hoje);
          const futuro = sit === "futuro";
          const selecionado = diaSelecionado === d.data;
          const esmaecido = futuro || (diaSelecionado && !selecionado);
          const cx = ml + banda * i + banda / 2;
          const x0 = cx - bw / 2;
          let base = mt + ph;
          const visiveis = tipos.filter((t) => (d[t] ?? 0) > 0);
          return (
            <g key={d.data}>
              {sit === "hoje" && <rect x={ml + banda * i + 2} y={mt - 16} width={banda - 4} height={ph + 16} rx="6" className="fs-hoje-fundo" />}
              {selecionado && (
                <rect x={ml + banda * i + 2} y={mt - 16} width={banda - 4} height={ph + 16} rx="6" fill="none" stroke="var(--text-primary)" strokeWidth="1.5" />
              )}
              <g opacity={esmaecido ? 0.35 : 1}>
                {!futuro &&
                  visiveis.map((t) => {
                    const h = ((d[t] ?? 0) / ymax) * ph;
                    base -= h;
                    return <rect key={t} x={x0} y={base} width={bw} height={Math.max(h - 1, 0.5)} fill={COR_TIPO_FECHAMENTO[t]} />;
                  })}
                {!futuro && (
                  <text x={cx} y={y(valores[i]) - 6} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--text-secondary)">
                    {valores[i]}
                    {sit === "hoje" ? "*" : ""}
                  </text>
                )}
              </g>
              {mostrarMedia && media[i] > 0 && (
                <line
                  x1={x0 - 6}
                  x2={x0 + bw + 6}
                  y1={y(media[i])}
                  y2={y(media[i])}
                  stroke="var(--text-muted)"
                  strokeWidth="2"
                  strokeDasharray="4 3"
                  opacity={esmaecido ? 0.5 : 1}
                />
              )}
              <text
                x={cx}
                y={H - mb + 18}
                textAnchor="middle"
                fontSize="12"
                fontWeight={sit === "hoje" ? 700 : 400}
                fill={futuro ? "var(--text-muted)" : "var(--text-primary)"}
              >
                {DIAS_CURTOS[i]} {diaDoMes(d.data)}
              </text>
              {sit === "hoje" && (
                <text x={cx} y={H - mb + 34} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--status-good)">
                  hoje (parcial)
                </text>
              )}
              <rect
                x={ml + banda * i}
                y={mt - 16}
                width={banda}
                height={H - mt + 16}
                fill="transparent"
                className={futuro ? "fs-alvo-futuro" : "fs-alvo"}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover((h) => (h === i ? null : h))}
                onClick={futuro ? undefined : () => onSelecionarDia(d.data)}
              />
            </g>
          );
        })}
      </svg>
      {diaHover && (
        <div className="fs-tooltip" style={{ left: `${((ml + banda * hover + banda / 2) / W) * 100}%` }}>
          <div className="fs-tooltip-titulo">
            {DIAS_CURTOS[hover]}, {formatBR(diaHover.data)}
            {sitHover === "hoje" ? " · parcial" : ""}
            {sitHover === "futuro" ? " · futuro" : ""}
          </div>
          {sitHover !== "futuro" && (
            <>
              {tipos.map((t) => (
                <div key={t} className="fs-tooltip-linha">
                  <span>
                    <i className="fs-dot" style={{ background: COR_TIPO_FECHAMENTO[t] }} />
                    {t}
                  </span>
                  <b>{diaHover[t] ?? 0}</b>
                </div>
              ))}
              {!tipo && (
                <div className="fs-tooltip-linha fs-tooltip-total">
                  <span>Total fechados</span>
                  <b>{diaHover.total ?? 0}</b>
                </div>
              )}
              <div className="fs-tooltip-linha">
                <span>Abertos no dia</span>
                <b>{diaHover.abertos ?? 0}</b>
              </div>
            </>
          )}
          {mostrarMedia && (
            <div className="fs-tooltip-linha">
              <span>Média 4 sem.</span>
              <b>{Number(media[hover]).toFixed(1)}</b>
            </div>
          )}
          {sitHover !== "futuro" && <div className="fs-tooltip-dica">Clique para filtrar</div>}
        </div>
      )}
    </div>
  );
}

// Acumulado da semana (até hoje, se em andamento) contra o acumulado da média de 4 semanas.
function GraficoAcumulado({ dias, media, tipo, hoje }) {
  const W = 360;
  const H = 280;
  const ml = 34;
  const mr = 64;
  const mt = 14;
  const mb = 30;
  const pw = W - ml - mr;
  const ph = H - mt - mb;
  const mostrarMedia = !tipo && Array.isArray(media) && media.length === 7;
  const idxFuturo = dias.findIndex((d) => situacaoDia(d.data, hoje) === "futuro");
  const ultimo = idxFuturo === -1 ? dias.length - 1 : idxFuturo - 1;
  const atual = acumulado(dias.map((d) => valorDoDia(d, tipo))).slice(0, ultimo + 1);
  const cMedia = mostrarMedia ? acumulado(media) : null;
  const ymax = maximoRedondo(Math.max(atual[atual.length - 1] ?? 0, cMedia ? cMedia[6] : 0) * 1.05);
  const x = (i) => ml + (pw * i) / 6;
  const y = (v) => mt + ph - (v / ymax) * ph;
  const caminho = (arr) => arr.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const cor = tipo ? COR_TIPO_FECHAMENTO[tipo] : "var(--text-primary)";

  const rotulos = [];
  if (atual.length) rotulos.push({ v: atual[atual.length - 1], x: x(ultimo), t: `Semana ${atual[atual.length - 1]}`, forte: true });
  if (cMedia) rotulos.push({ v: cMedia[6], x: x(6), t: `Média ${Math.round(cMedia[6])}` });
  rotulos.sort((a, b) => y(a.v) - y(b.v));
  let ultimoY = -99;
  const posRotulos = rotulos.map((r) => {
    const yy = Math.max(y(r.v) + 4, ultimoY + 13);
    ultimoY = yy;
    return { ...r, yy };
  });

  return (
    <div className="fs-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Acumulado de chamados fechados na semana">
        {[0, 1, 2, 3, 4].map((i) => {
          const v = (ymax * i) / 4;
          return (
            <g key={i}>
              <line x1={ml} x2={ml + pw} y1={y(v)} y2={y(v)} stroke={i ? "var(--gridline)" : "var(--baseline)"} />
              <text x={ml - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)">
                {Math.round(v)}
              </text>
            </g>
          );
        })}
        {dias.map((d, i) => {
          const sit = situacaoDia(d.data, hoje);
          return (
            <text
              key={d.data}
              x={x(i)}
              y={H - mb + 18}
              textAnchor="middle"
              fontSize="11"
              fontWeight={sit === "hoje" ? 700 : 400}
              fill={sit === "futuro" ? "var(--text-muted)" : "var(--text-secondary)"}
            >
              {DIAS_CURTOS[i]}
            </text>
          );
        })}
        {cMedia && <path d={caminho(cMedia)} fill="none" stroke="var(--text-muted)" strokeWidth="2" strokeDasharray="5 4" />}
        {atual.length > 0 && <path d={caminho(atual)} fill="none" stroke={cor} strokeWidth="2.5" strokeLinejoin="round" />}
        {atual.map((v, i) => (
          <circle key={i} cx={x(i)} cy={y(v)} r={i === ultimo ? 5 : 3} fill={cor} stroke="var(--surface-1)" strokeWidth="2">
            <title>{`Até ${DIAS_CURTOS[i]}: ${v}${cMedia ? ` · média ${Math.round(cMedia[i])}` : ""}`}</title>
          </circle>
        ))}
        {posRotulos.map((r) => (
          <text
            key={r.t}
            x={r.x + 8}
            y={r.yy}
            fontSize="11"
            fontWeight={r.forte ? 700 : 500}
            fill={r.forte ? "var(--text-primary)" : "var(--text-secondary)"}
          >
            {r.t}
          </text>
        ))}
      </svg>
    </div>
  );
}

// Barras horizontais "Fechados por estado", empilhadas por tipo. Clicar numa UF filtra a página.
function BarrasPorUf({ porUf, tipo, ufSelecionada, onSelecionarUf }) {
  const tipos = tipo ? [tipo] : TIPOS_FECHAMENTO;
  const linhas = (porUf ?? []).map((l) => ({ ...l, valor: tipo ? l[tipo] ?? 0 : l.total ?? 0 })).filter((l) => l.valor > 0);
  if (linhas.length === 0) return <p className="subtitle">Sem dados por estado para esta semana.</p>;
  const max = Math.max(...linhas.map((l) => l.valor));

  return (
    <div className="fs-uf-lista">
      {linhas.map((l) => {
        const rotulo = l.uf || SEM_UF;
        const clicavel = rotulo !== SEM_UF;
        const selecionada = !!ufSelecionada && ufSelecionada === l.uf;
        const esmaecida = !!ufSelecionada && !selecionada;
        return (
          <button
            key={rotulo}
            type="button"
            className={`fs-uf-linha${selecionada ? " fs-uf-selecionada" : ""}${esmaecida ? " fs-uf-esmaecida" : ""}`}
            disabled={!clicavel}
            aria-pressed={selecionada}
            onClick={() => onSelecionarUf(selecionada ? "" : l.uf)}
            title={clicavel ? (selecionada ? "Clique para remover o filtro de UF" : `Filtrar a página por ${rotulo}`) : "Chamados sem UF cadastrada"}
          >
            <span className="fs-uf-nome">{rotulo}</span>
            <span className="fs-uf-trilho">
              {tipos.map((t) =>
                (l[t] ?? 0) > 0 ? (
                  <span
                    key={t}
                    className="fs-uf-segmento"
                    title={`${t}: ${l[t]}`}
                    style={{ width: `${((l[t] ?? 0) / max) * 100}%`, background: COR_TIPO_FECHAMENTO[t] }}
                  />
                ) : null
              )}
            </span>
            <span className="fs-uf-valor">{l.valor}</span>
          </button>
        );
      })}
    </div>
  );
}

const LIMITE_RANKING = 10;

// Ranking das lojas que mais fecharam no dia escolhido (ou na semana). Usa a mesma lista do
// drill, então o ranking sempre bate com o que se vê ao clicar na barra do dia.
function RankingLojas({ filtros, tipo, dias, hoje, diaRanking, onMudarDia, onAbrirLoja }) {
  const [state, setState] = useState({ status: "loading", lojas: [], error: null });
  const [verTodas, setVerTodas] = useState(false);
  const chave = JSON.stringify({ ...filtros, ...(diaRanking ? { dia: diaRanking } : {}), ...(tipo ? { tipo } : {}) });

  useEffect(() => {
    let ativo = true;
    setState((s) => ({ ...s, status: "loading", error: null }));
    fetchFechamentoSemanalChamados(JSON.parse(chave))
      .then((r) => ativo && setState({ status: "ready", lojas: rankingLojas(r?.chamados), error: null }))
      .catch((e) => ativo && setState({ status: "error", lojas: [], error: e.message }));
    return () => {
      ativo = false;
    };
  }, [chave]);

  useEffect(() => setVerTodas(false), [chave]);

  const tipos = tipo ? [tipo] : TIPOS_FECHAMENTO;
  const lojas = state.lojas;
  const visiveis = verTodas ? lojas : lojas.slice(0, LIMITE_RANKING);
  const max = lojas[0]?.total ?? 0;
  const totalFechados = lojas.reduce((s, l) => s + l.total, 0);

  return (
    <div className="panel fs-ranking">
      <div className="fs-panel-topo">
        <h2>Ranking de lojas{tipo ? ` · ${tipo}` : ""}</h2>
        <div className="fs-ranking-dias" role="group" aria-label="Período do ranking">
          <button type="button" className={`fs-ranking-dia${!diaRanking ? " ativo" : ""}`} aria-pressed={!diaRanking} onClick={() => onMudarDia(null)}>
            Semana
          </button>
          {dias.map((d, i) => {
            const futuro = hoje && d.data > hoje;
            return (
              <button
                key={d.data}
                type="button"
                className={`fs-ranking-dia${diaRanking === d.data ? " ativo" : ""}`}
                aria-pressed={diaRanking === d.data}
                disabled={futuro}
                onClick={() => onMudarDia(d.data)}
                title={formatBR(d.data)}
              >
                {DIAS_CURTOS[i]} {diaDoMes(d.data)}
                {d.data === hoje ? "*" : ""}
              </button>
            );
          })}
        </div>
      </div>
      <p className="subtitle">
        {state.status === "ready"
          ? `${totalFechados} ${totalFechados === 1 ? "chamado fechado" : "chamados fechados"} em ${lojas.length} ${lojas.length === 1 ? "loja" : "lojas"}${
              diaRanking ? ` em ${formatBR(diaRanking)}${diaRanking === hoje ? " (parcial)" : ""}` : " na semana"
            }.`
          : " "}
      </p>
      {state.status === "error" && <div className="state-banner error">Erro ao carregar o ranking: {state.error}</div>}
      {state.status === "loading" && lojas.length === 0 && <p className="subtitle">Carregando...</p>}
      {state.status === "ready" && lojas.length === 0 && <p className="subtitle">Nenhum chamado fechado neste período com esses filtros.</p>}
      {lojas.length > 0 && (
        <ol className={`fs-ranking-lista${state.status === "loading" ? " fs-carregando" : ""}`}>
          {visiveis.map((l, i) => (
            <li key={l.cliente}>
              <button type="button" className="fs-ranking-linha" onClick={() => onAbrirLoja(l.cliente, diaRanking)} title={`Ver os chamados fechados por ${l.cliente}`}>
                <span className="fs-ranking-pos">{i + 1}º</span>
                <span className="fs-ranking-nome">
                  {l.cliente}
                  {l.uf && <span className="meta"> · {l.uf}</span>}
                </span>
                <span className="fs-uf-trilho">
                  {tipos.map((t) =>
                    l[t] > 0 ? (
                      <span key={t} className="fs-uf-segmento" title={`${t}: ${l[t]}`} style={{ width: `${(l[t] / max) * 100}%`, background: COR_TIPO_FECHAMENTO[t] }} />
                    ) : null
                  )}
                </span>
                <span className="fs-uf-valor">{l.total}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {lojas.length > LIMITE_RANKING && (
        <button type="button" className="refresh-btn fs-ranking-mais" onClick={() => setVerTodas((v) => !v)}>
          {verTodas ? `Mostrar só as ${LIMITE_RANKING} primeiras` : `Ver todas as ${lojas.length} lojas`}
        </button>
      )}
      <p className="fs-dica">Clique numa loja para ver os chamados que ela fechou. O asterisco (*) marca hoje, ainda parcial.</p>
    </div>
  );
}

function ChipRemovivel({ rotulo, valor, onRemover }) {
  return (
    <span className="filtro-chip">
      {rotulo}: <strong>{valor}</strong>
      <button type="button" onClick={onRemover} aria-label={`Remover filtro de ${rotulo.toLowerCase()}`} title={`Remover filtro de ${rotulo.toLowerCase()}`}>
        ✕
      </button>
    </span>
  );
}

export default function FechamentoSemanal() {
  const [semana, setSemana] = useState(segundaAtual);
  const [especialidade, setEspecialidade] = useState("todas");
  const [tipo, setTipo] = useState(null); // null = total
  const [dia, setDia] = useState(null);
  const [buscaInput, setBuscaInput] = useState("");
  const busca = useDebouncedValue(buscaInput);
  const [uf, setUf] = useState("");
  const [loja, setLoja] = useState(""); // seletor próprio: tem prioridade sobre o filtro global
  const { cliente: clienteGlobal } = useFiltroCliente();
  const cliente = loja || clienteGlobal;
  const ufsDisponiveis = useUfsDisponiveis();
  const clientesDisponiveis = useClientesDisponiveis();
  const [drill, setDrill] = useState(null); // { filtros, rotulo } do drill hierárquico aberto
  // Dia do ranking de lojas: começa em hoje (semana atual) ou na semana inteira (semanas passadas).
  const [rankingDia, setRankingDia] = useState(() => formatISO(new Date()));
  const [state, setState] = useState({ status: "loading", payload: null, error: null });
  const seqLoad = useRef(0);

  const semanaMaxima = segundaAtual();
  const ehSemanaAtual = semana === semanaMaxima;
  const fimSemana = diasDaSemana(semana)[6];

  const filtrosBase = {
    semana,
    especialidade: especialidade === "todas" ? undefined : especialidade,
    cliente: cliente || undefined,
    uf: uf || undefined,
    q: busca || undefined,
  };

  async function carregar(forceRefresh = false) {
    const seq = ++seqLoad.current;
    setState((s) => ({ ...s, status: "loading", error: null }));
    try {
      const payload = await fetchFechamentoSemanal({ forceRefresh, ...filtrosBase });
      if (seq !== seqLoad.current) return;
      setState({ status: "ready", payload, error: null });
    } catch (error) {
      if (seq !== seqLoad.current) return;
      setState({ status: "error", payload: null, error: error.message });
    }
  }

  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semana, especialidade, cliente, uf, busca]);

  const irParaSemana = useCallback(
    (nova) => {
      if (nova > semanaMaxima) return;
      setSemana(nova);
      setDia(null);
      setRankingDia(nova === semanaMaxima ? formatISO(new Date()) : null);
    },
    [semanaMaxima]
  );

  // Setas do teclado navegam entre semanas (fora de campos de formulário e com o modal fechado).
  const modalAberto = drill !== null;
  useEffect(() => {
    function onKeyDown(e) {
      if (modalAberto) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowLeft") irParaSemana(deslocarSemana(semana, -1));
      if (e.key === "ArrowRight") irParaSemana(deslocarSemana(semana, 1));
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [semana, irParaSemana, modalAberto]);

  const payload = state.payload;
  const emAndamento = !!payload?.semana?.emAndamento;
  const hoje = emAndamento ? payload.semana.hoje : null;
  const dias = payload?.dias ?? [];
  const totais = payload?.totais ?? {};
  const porUf = Array.isArray(payload?.porUf) ? payload.porUf : [];
  const idxHoje = hoje ? dias.findIndex((d) => d.data === hoje) : -1;
  const nAnterior = payload?.semanaAnterior?.inicio ? semanaIso(payload.semanaAnterior.inicio) : null;
  const rotuloComparacao = nAnterior
    ? `vs sem ${nAnterior}${emAndamento ? ` (até ${idxHoje >= 0 ? DIAS_CURTOS[idxHoje].toLowerCase() : "hoje"})` : ""}`
    : "";
  const af = abertosFechados(totais);
  const atualizadoEm = payload?.atualizadoEm ? new Date(payload.atualizadoEm) : null;
  const horaAtualizacao =
    atualizadoEm && !Number.isNaN(atualizadoEm.getTime())
      ? atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
      : null;

  // Drill hierárquico (lojas → chamados → detalhe) com todos os filtros ativos da página.
  function abrirDrill(diaDrill) {
    const idx = dias.findIndex((d) => d.data === diaDrill);
    const quando = diaDrill ? `${idx >= 0 ? `${DIAS_CURTOS[idx]} ` : ""}${formatBR(diaDrill).slice(0, 5)}` : `Semana ${rotuloIntervalo(semana, fimSemana)}`;
    setDrill({
      filtros: { ...filtrosBase, ...(diaDrill ? { dia: diaDrill } : {}), ...(tipo ? { tipo } : {}) },
      rotulo: `${quando} · ${tipo ?? "Todos os tipos"}`,
    });
  }

  // Clique numa barra: marca o dia (filtra o painel da lista) e abre o drill daquele dia.
  function abrirDia(data) {
    setDia(data);
    setRankingDia(data);
    abrirDrill(data);
  }

  // Clique numa loja do ranking: drill já filtrado por ela, no mesmo dia/tipo do ranking.
  function abrirLoja(nome, diaLoja) {
    const idx = dias.findIndex((d) => d.data === diaLoja);
    const quando = diaLoja ? `${idx >= 0 ? `${DIAS_CURTOS[idx]} ` : ""}${formatBR(diaLoja).slice(0, 5)}` : `Semana ${rotuloIntervalo(semana, fimSemana)}`;
    setDrill({
      filtros: { ...filtrosBase, cliente: nome, ...(diaLoja ? { dia: diaLoja } : {}), ...(tipo ? { tipo } : {}) },
      rotulo: `${quando} · ${tipo ?? "Todos os tipos"} · ${nome}`,
    });
  }

  // UF mudou (seletor ou gráfico): a loja escolhida aqui que não é dessa UF deixa de valer.
  function selecionarUf(novaUf) {
    setUf(novaUf);
    if (clienteForaDaUf(clientesDisponiveis, novaUf, loja)) setLoja("");
  }

  const totalLista = dia ? valorDoDia(dias.find((d) => d.data === dia), tipo) : tipo ? totais[tipo] ?? 0 : totais.total ?? 0;
  const cards = [{ chave: "total", label: "Total fechados", tipoCard: null }, ...TIPOS_FECHAMENTO.map((t) => ({ chave: t, label: t, tipoCard: t }))];

  return (
    <div className={state.status === "loading" && payload ? "fs-carregando" : ""}>
      <div className="page-toolbar fs-topo">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Fechados na semana</h2>
          <p className="subtitle" style={{ margin: "4px 0 0" }}>
            Chamados fechados de segunda a domingo, pela data de conclusão. Clique nos cards, nas barras ou num estado para filtrar.
          </p>
          {(cliente || uf) && (
            <div className="filtro-chips fs-chips-topo">
              {cliente &&
                (loja ? (
                  <ChipRemovivel rotulo="Loja" valor={loja} onRemover={() => setLoja("")} />
                ) : (
                  <span className="filtro-chip" title="Filtro global de cliente (altere em Manutenção/Engenharia ou escolha uma loja aqui)">
                    Loja: <strong>{cliente}</strong> <span className="meta">(filtro global)</span>
                  </span>
                ))}
              {uf && <ChipRemovivel rotulo="UF" valor={uf} onRemover={() => setUf("")} />}
            </div>
          )}
        </div>
        <div className="fs-semana-nav">
          <button className="refresh-btn" onClick={() => irParaSemana(deslocarSemana(semana, -1))} title="Semana anterior (←)">
            ← Anterior
          </button>
          <div className="fs-semana-rotulo">
            <span>
              Sem {semanaIso(semana)} · {rotuloIntervalo(semana, fimSemana)}
              {ehSemanaAtual && <span className="fs-pill-andamento">em andamento</span>}
            </span>
            <small>{ehSemanaAtual ? (horaAtualizacao ? `atualizado às ${horaAtualizacao}` : "semana atual") : "semana fechada"}</small>
          </div>
          <button
            className="refresh-btn"
            onClick={() => irParaSemana(deslocarSemana(semana, 1))}
            disabled={semana >= semanaMaxima}
            title="Próxima semana (→)"
          >
            Próxima →
          </button>
          <button className="refresh-btn" onClick={() => irParaSemana(semanaMaxima)} disabled={ehSemanaAtual}>
            Semana atual
          </button>
          <button className="refresh-btn" onClick={() => carregar(true)} disabled={state.status === "loading"}>
            {state.status === "loading" ? "Atualizando..." : "Atualizar agora"}
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <input
          type="text"
          className="search-input"
          placeholder="Buscar por assunto, equipamento ou código do chamado..."
          value={buscaInput}
          onChange={(e) => setBuscaInput(e.target.value)}
        />
        <UfSelect value={uf} onChange={selecionarUf} ufs={ufsDisponiveis} />
        <LojaSelect value={loja} onChange={setLoja} clientes={clientesDisponiveis} uf={uf} />
      </div>

      <SubTabs options={ESPECIALIDADES} active={especialidade} onChange={setEspecialidade} />

      <p className="fs-aviso">Chamados reabertos podem reduzir semanas passadas.</p>

      {state.status === "error" && <div className="state-banner error">Erro ao carregar o fechamento semanal: {state.error}</div>}
      {state.status === "loading" && !payload && <p className="subtitle">Carregando...</p>}

      {payload && (
        <>
          <section className="stat-grid fs-cards">
            {cards.map((c) => {
              const ativo = tipo === c.tipoCard;
              return (
                <StatTile
                  key={c.chave}
                  className={`fs-card${ativo ? " fs-card-ativo" : ""}`}
                  label={
                    <span className="fs-card-label">
                      {c.tipoCard && <i className="fs-dot" style={{ background: COR_TIPO_FECHAMENTO[c.tipoCard] }} />}
                      {c.label}
                    </span>
                  }
                  value={totais[c.chave] ?? 0}
                  meta={
                    <>
                      <Variacao atual={totais[c.chave] ?? 0} anterior={baseComparacao(payload, c.chave)} rotulo={rotuloComparacao} />
                      {c.chave === "total" && <div>TMR {formatHoras(totais.tmrHoras)}</div>}
                    </>
                  }
                  onClick={() => setTipo(ativo ? null : c.tipoCard)}
                />
              );
            })}
          </section>

          {(totais.total ?? 0) === 0 && <div className="state-banner warning">Nenhum chamado fechado nesta semana com esses filtros.</div>}

          <div className="fs-grid">
            <div className="panel">
              <div className="fs-panel-topo">
                <h2>Fechados por dia{tipo ? ` · ${tipo}` : ""}</h2>
                <div className="fs-legenda">
                  {(tipo ? [tipo] : TIPOS_FECHAMENTO).map((t) => (
                    <span key={t}>
                      <i className="fs-dot" style={{ background: COR_TIPO_FECHAMENTO[t] }} />
                      {t}
                    </span>
                  ))}
                  {!tipo && (
                    <span>
                      <i className="fs-traco" />
                      Média 4 sem.
                    </span>
                  )}
                </div>
              </div>
              <BarrasPorDia dias={dias} media={payload.mediaQuatroSemanas} tipo={tipo} hoje={hoje} diaSelecionado={dia} onSelecionarDia={abrirDia} />
              <p className="fs-dica">
                Clique num dia para ver as lojas e os chamados fechados nele. Dias futuros ficam esmaecidos; o dia de hoje é parcial (*).
                {tipo ? " A média de 4 semanas aparece só no total." : ""}
              </p>
            </div>

            <div className="panel">
              <div className="fs-panel-topo">
                <h2>Acumulado da semana</h2>
                <div className="fs-legenda">
                  <span>
                    <i className="fs-linha" style={tipo ? { borderTopColor: COR_TIPO_FECHAMENTO[tipo] } : undefined} />
                    Semana
                  </span>
                  {!tipo && (
                    <span>
                      <i className="fs-traco" />
                      Média 4 sem.
                    </span>
                  )}
                </div>
              </div>
              <GraficoAcumulado dias={dias} media={payload.mediaQuatroSemanas} tipo={tipo} hoje={hoje} />
            </div>
          </div>

          <RankingLojas
            filtros={filtrosBase}
            tipo={tipo}
            dias={dias}
            hoje={hoje}
            diaRanking={dias.some((d) => d.data === rankingDia) ? rankingDia : null}
            onMudarDia={setRankingDia}
            onAbrirLoja={abrirLoja}
          />

          <div className="fs-grid">
            <div className="panel">
              <div className="fs-panel-topo">
                <h2>Fechados por estado{tipo ? ` · ${tipo}` : ""}</h2>
                {uf && <ChipRemovivel rotulo="UF" valor={uf} onRemover={() => setUf("")} />}
              </div>
              <BarrasPorUf porUf={porUf} tipo={tipo} ufSelecionada={uf} onSelecionarUf={selecionarUf} />
              <p className="fs-dica">Clique num estado para filtrar a página inteira; clique de novo para remover.</p>
            </div>

            <div className="fs-coluna">
              <div className="panel">
                <h2>Abertos × Fechados</h2>
                <p className="subtitle">Todos os tipos, na semana{emAndamento ? " até agora" : ""}.</p>
                <div className="fs-af-valor">{af.taxa === null ? "—" : `${af.taxa}%`}</div>
                <div className="meta">taxa de fechamento (fechados ÷ abertos)</div>
                <div className="fs-af-linha">
                  {af.abertos} abertos · {af.fechados} fechados
                </div>
                <div className="fs-af-linha">
                  Backlog{" "}
                  {af.variacaoBacklog > 0 ? (
                    <span className="fs-delta fs-delta-queda">▲ +{af.variacaoBacklog} chamados</span>
                  ) : af.variacaoBacklog < 0 ? (
                    <span className="fs-delta fs-delta-alta">▼ {Math.abs(af.variacaoBacklog)} chamados</span>
                  ) : (
                    <span className="fs-delta fs-delta-igual">= estável</span>
                  )}
                </div>
              </div>

              <div className="panel">
                <div className="fs-panel-topo">
                  <h2>Chamados fechados</h2>
                  <div className="filtro-chips">
                    {!tipo && !dia && <span className="meta">Semana inteira, todos os tipos</span>}
                    {tipo && <ChipRemovivel rotulo="Tipo" valor={tipo} onRemover={() => setTipo(null)} />}
                    {dia && <ChipRemovivel rotulo="Dia" valor={formatBR(dia)} onRemover={() => setDia(null)} />}
                  </div>
                </div>
                <p className="subtitle">
                  {totalLista} {totalLista === 1 ? "chamado fechado" : "chamados fechados"} com os filtros atuais.
                </p>
                <button className="refresh-btn" onClick={() => abrirDrill(dia)} disabled={totalLista === 0}>
                  Ver lista de chamados ({totalLista})
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {drill && <DrillFechamento filtros={drill.filtros} rotulo={drill.rotulo} onClose={() => setDrill(null)} />}
    </div>
  );
}
