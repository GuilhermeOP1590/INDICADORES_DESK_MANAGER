import { useEffect, useMemo, useState } from "react";
import { fetchFechamentoSemanalChamados } from "../../api.js";
import { Modal } from "../Modal.jsx";
import { ChamadoDetalhe } from "../ChamadoDetalhe.jsx";
import { agruparChamados } from "../../lib/agrupamentoChamados.js";
import { formatBR, formatHoras } from "../../lib/datas.js";
import { TIPOS_FECHAMENTO, COR_TIPO_FECHAMENTO } from "../../lib/fechamentoSemanal.js";
import { exportarLinhas } from "../../lib/exportExcel.js";

const COLUNAS_EXPORT = [
  { chave: "codChamado", titulo: "Código" },
  { chave: "cliente", titulo: "Loja" },
  { chave: "uf", titulo: "UF" },
  { chave: "tipo", titulo: "Tipo" },
  { chave: "area", titulo: "Especialidade" },
  { chave: "assunto", titulo: "Assunto" },
  { chave: "operador", titulo: "Técnico" },
  { chave: "dataCriacao", titulo: "Aberto em" },
  { chave: "dataFinalizacao", titulo: "Fechado em" },
  { chave: "tempoResolucaoHoras", titulo: "Resolução (h)" },
];

function BotaoExportar({ itens, nome }) {
  return (
    <button type="button" className="refresh-btn" disabled={!itens.length}
      onClick={() => exportarLinhas(itens, COLUNAS_EXPORT, nome).catch((erro) => console.error("Falha ao exportar Excel:", erro))}>
      Exportar Excel
    </button>
  );
}

// Drill hierárquico do Fechamento Semanal: lojas → chamados da loja → detalhe do chamado.
// Uma única requisição (a mesma lista do drill-down, com todos os filtros da página); os níveis 1
// e 2 são derivados no cliente, então a soma das lojas é sempre igual ao total devolvido.
// `filtros` = filtros da página (+ dia/tipo); `rotulo` = primeiro elo da trilha ("Qui 17/12 · Corretiva").
export function DrillFechamento({ filtros, rotulo, onClose }) {
  const [state, setState] = useState({ status: "loading", chamados: [], error: null });
  const [loja, setLoja] = useState(null); // chave do grupo (nome do cliente) ou null
  const [chamado, setChamado] = useState(null);
  const chaveFiltros = JSON.stringify(filtros);

  useEffect(() => {
    let cancelado = false;
    setState({ status: "loading", chamados: [], error: null });
    setLoja(null);
    setChamado(null);
    fetchFechamentoSemanalChamados(JSON.parse(chaveFiltros))
      .then((r) => {
        if (!cancelado) setState({ status: "ready", chamados: r?.chamados ?? [], error: null });
      })
      .catch((error) => {
        if (!cancelado) setState({ status: "error", chamados: [], error: error.message });
      });
    return () => {
      cancelado = true;
    };
  }, [chaveFiltros]);

  const grupos = useMemo(() => agruparChamados(state.chamados, "cliente"), [state.chamados]);
  const grupoAtual = loja === null ? null : grupos.find((g) => g.chave === loja) ?? null;

  function voltar() {
    if (chamado) setChamado(null);
    else if (loja !== null) setLoja(null);
  }

  const nivel = chamado ? 3 : loja !== null ? 2 : 1;
  const trilha = (
    <span className="fsd-trilha">
      {nivel > 1 ? (
        <button type="button" className="fsd-elo" onClick={() => { setChamado(null); setLoja(null); }}>
          {rotulo}
        </button>
      ) : (
        <span>{rotulo}</span>
      )}
      {loja !== null && (
        <>
          <span className="fsd-sep">›</span>
          {nivel > 2 ? (
            <button type="button" className="fsd-elo" onClick={() => setChamado(null)}>
              {grupoAtual?.rotulo ?? loja}
            </button>
          ) : (
            <span>{grupoAtual?.rotulo ?? (loja || "—")}</span>
          )}
        </>
      )}
      {chamado && (
        <>
          <span className="fsd-sep">›</span>
          <span>#{chamado.codChamado}</span>
        </>
      )}
    </span>
  );

  return (
    <Modal title={trilha} onClose={onClose} onBack={nivel > 1 ? voltar : undefined}>
      {state.status === "loading" && <p className="subtitle">Carregando chamados...</p>}
      {state.status === "error" && <div className="state-banner error">Erro ao carregar chamados: {state.error}</div>}
      {state.status === "ready" && nivel === 1 && (
        <NivelLojas grupos={grupos} total={state.chamados.length} tipoFiltrado={filtros.tipo} onAbrirLoja={setLoja} />
      )}
      {state.status === "ready" && nivel === 2 && (
        <NivelChamados itens={grupoAtual?.itens ?? []} onAbrirChamado={setChamado} />
      )}
      {nivel === 3 && <ChamadoDetalhe chave={chamado.chave} codChamado={chamado.codChamado} />}
    </Modal>
  );
}

function contarPorTipo(itens) {
  const c = {};
  for (const i of itens) c[i.tipo] = (c[i.tipo] ?? 0) + 1;
  return c;
}

function NivelLojas({ grupos, total, tipoFiltrado, onAbrirLoja }) {
  if (total === 0) return <p className="subtitle">Nenhum chamado fechado com esses filtros.</p>;
  const tipos = tipoFiltrado ? [] : TIPOS_FECHAMENTO;
  const max = grupos[0]?.total ?? 1;
  const totaisTipo = contarPorTipo(grupos.flatMap((g) => g.itens));
  return (
    <>
      <div className="fsd-topo">
        <BotaoExportar itens={grupos.flatMap((g) => g.itens)} nome="fechamento-semanal" />
      </div>
      <p className="subtitle" style={{ marginTop: 0 }}>
        {grupos.length} {grupos.length === 1 ? "loja" : "lojas"} · {total} {total === 1 ? "chamado fechado" : "chamados fechados"}. Clique numa loja para ver os chamados.
      </p>
      <div className="tabela-rolavel">
        <table className="fsd-tabela">
          <thead>
            <tr>
              <th>Loja</th>
              <th>UF</th>
              {tipos.map((t) => (
                <th key={t} className="num">
                  {t}
                </th>
              ))}
              <th className="num">Fechados</th>
              <th style={{ width: "28%" }} aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => {
              const porTipo = tipos.length ? contarPorTipo(g.itens) : {};
              return (
                <tr key={g.chave || "—"} className="fsd-linha" onClick={() => onAbrirLoja(g.chave)} tabIndex={0}
                  onKeyDown={(e) => { if (e.key === "Enter") onAbrirLoja(g.chave); }}>
                  <td>{g.rotulo}</td>
                  <td>{g.itens[0]?.uf ?? "—"}</td>
                  {tipos.map((t) => (
                    <td key={t} className="num">
                      {porTipo[t] ?? 0}
                    </td>
                  ))}
                  <td className="num">
                    <b>{g.total}</b>
                  </td>
                  <td>
                    <span className="fsd-barra" style={{ width: `${(g.total / max) * 100}%` }} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>
                <b>Total</b>
              </td>
              {tipos.map((t) => (
                <td key={t} className="num">
                  <i className="fs-dot" style={{ background: COR_TIPO_FECHAMENTO[t] }} />
                  {totaisTipo[t] ?? 0}
                </td>
              ))}
              <td className="num">
                <b>{total}</b>
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}

function quando(data, hora) {
  return data ? `${formatBR(data)}${hora ? ` ${hora.slice(0, 5)}` : ""}` : "—";
}

function NivelChamados({ itens, onAbrirChamado }) {
  return (
    <>
      <div className="fsd-topo">
        <BotaoExportar itens={itens} nome="fechamento-semanal-loja" />
      </div>
      <p className="subtitle" style={{ marginTop: 0 }}>
        {itens.length} {itens.length === 1 ? "chamado fechado" : "chamados fechados"}. Clique num chamado para ver assunto, descrição e interações.
      </p>
      <div className="tabela-rolavel">
        <table className="fsd-tabela">
          <thead>
            <tr>
              <th>Nº</th>
              <th>Assunto</th>
              <th>Tipo</th>
              <th>Técnico</th>
              <th>Aberto em</th>
              <th>Fechado em</th>
              <th className="num">Resolução</th>
            </tr>
          </thead>
          <tbody>
            {itens.map((c) => (
              <tr key={c.chave} className="fsd-linha" onClick={() => onAbrirChamado(c)} tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter") onAbrirChamado(c); }}>
                <td>{c.codChamado}</td>
                <td>{c.assunto}</td>
                <td>
                  <i className="fs-dot" style={{ background: COR_TIPO_FECHAMENTO[c.tipo] }} />
                  {c.tipo}
                </td>
                <td>{c.operador || "—"}</td>
                <td>{quando(c.dataCriacao, c.horaCriacao)}</td>
                <td>{quando(c.dataFinalizacao, c.horaFinalizacao)}</td>
                <td className="num">{c.tempoResolucaoHoras == null ? "—" : formatHoras(c.tempoResolucaoHoras)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
