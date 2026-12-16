// frontend/src/components/EquipamentoPorCliente.jsx
// Passo "por loja" do drill de um equipamento: indicadores no topo; à esquerda as lojas com
// chamado desse equipamento (mais "Todas as lojas"); à direita a lista da loja escolhida.
// Uma única requisição (/chamados com o equipamento) — trocar de loja só filtra no navegador.
// Loja escolhida, dados e estado da lista ficam no topo da pilha (onAtualizarTopo), então
// "← Voltar" do detalhe de um chamado reabre na mesma loja, sem buscar de novo.
import { useEffect, useMemo, useState } from "react";
import { fetchChamadosFiltrados } from "../api.js";
import { StatTile } from "./StatTile.jsx";
import { ChamadosList } from "./ChamadosList.jsx";
import { lojaInicial, resumirPorCliente } from "../lib/equipamentoPorCliente.js";

const TODAS = "";

export function EquipamentoPorCliente({ topo, onAtualizarTopo, onAbrirChamado }) {
  const { filtros, fetcher } = topo;
  const [state, setState] = useState(() =>
    topo.dadosCache ? { status: "ready", chamados: topo.dadosCache, error: null } : { status: "loading", chamados: [], error: null }
  );
  // undefined = ainda não escolhida (abre na loja com mais chamados).
  const [lojaEscolhida, setLojaEscolhida] = useState(topo.lojaSelecionada);

  useEffect(() => {
    if (topo.dadosCache) return undefined;
    let cancelado = false;
    (fetcher ?? fetchChamadosFiltrados)(filtros)
      .then((resultado) => {
        if (cancelado) return;
        setState({ status: "ready", chamados: resultado.chamados, error: null });
        onAtualizarTopo?.({ dadosCache: resultado.chamados });
      })
      .catch((error) => {
        if (!cancelado) setState({ status: "error", chamados: [], error: error.message });
      });
    return () => {
      cancelado = true;
    };
    // Componente é remontado (key) quando os filtros mudam; o cache só vale na montagem.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resumo = useMemo(() => resumirPorCliente(state.chamados), [state.chamados]);
  const loja = lojaInicial(resumo.lojas, lojaEscolhida);

  const chamadosDaLoja = useMemo(
    () => (loja === TODAS ? state.chamados : state.chamados.filter((c) => c.cliente === loja)),
    [state.chamados, loja]
  );

  function escolherLoja(valor) {
    setLojaEscolhida(valor);
    // O estado da lista (filtros, ordenação) era da loja anterior — não vale para a nova.
    onAtualizarTopo?.({ lojaSelecionada: valor, estadoLista: undefined });
  }

  if (state.status === "loading") return <p className="subtitle">Carregando chamados...</p>;
  if (state.status === "error") return <div className="state-banner error">Erro ao carregar chamados: {state.error}</div>;
  if (state.chamados.length === 0) return <p className="subtitle">Nenhum chamado encontrado com esse filtro.</p>;

  const filtrosLista = loja === TODAS ? filtros : { ...filtros, cliente: loja };
  const rotuloLoja = (l) => l.cliente ?? "—";

  return (
    <div>
      <div className="stat-grid">
        <StatTile label="Chamados" value={resumo.total} />
        <StatTile label="Lojas com chamado" value={resumo.lojasComChamado} />
        {/* Com o tipo já fixado pela aba (ex.: só Corretiva) a divisão não diz nada. Na aba Geral o
            total inclui Rotina/Segurança/Outros, por isso o "de N". */}
        {!filtros?.tipo && (
          <StatTile label={`Corretiva / Preventiva (de ${resumo.total})`} value={`${resumo.corretiva} / ${resumo.preventiva}`} />
        )}
        <StatTile label="Em aberto" value={resumo.emAberto} meta="sem data de finalização" />
      </div>

      <div className="drill-mestre-detalhe">
        <div className="drill-mestre">
          {/* Telas estreitas: a tabela de lojas vira um select (ver CSS). */}
          <select
            className="drill-mestre-select"
            value={loja}
            onChange={(e) => escolherLoja(e.target.value)}
            aria-label="Loja"
          >
            <option value={TODAS}>Todas as lojas ({resumo.total})</option>
            {resumo.lojas
              .filter((l) => l.cliente)
              .map((l) => (
                <option key={l.cliente} value={l.cliente}>
                  {l.cliente} ({l.total})
                </option>
              ))}
          </select>
          <table className="drill-mestre-tabela">
            <thead>
              <tr>
                <th>Cliente</th>
                <th className="num">Chamados</th>
                <th className="num">Em aberto</th>
              </tr>
            </thead>
            <tbody>
              <tr
                className={`clickable-row${loja === TODAS ? " linha-selecionada" : ""}`}
                onClick={() => escolherLoja(TODAS)}
                aria-selected={loja === TODAS}
              >
                <td>
                  <strong>Todas as lojas</strong>
                </td>
                <td className="num">{resumo.total}</td>
                <td className="num">{resumo.emAberto}</td>
              </tr>
              {resumo.lojas.map((l) => {
                const selecionavel = Boolean(l.cliente);
                const ativa = selecionavel && loja === l.cliente;
                return (
                  <tr
                    key={l.cliente ?? "—"}
                    className={`${selecionavel ? "clickable-row" : ""}${ativa ? " linha-selecionada" : ""}`}
                    onClick={selecionavel ? () => escolherLoja(l.cliente) : undefined}
                    aria-selected={ativa}
                    title={selecionavel ? undefined : "Chamados sem loja identificada — aparecem em Todas as lojas"}
                  >
                    <td>{rotuloLoja(l)}</td>
                    <td className="num">{l.total}</td>
                    <td className="num">{l.emAberto}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="drill-detalhe">
          <ChamadosList
            key={loja}
            filtros={filtrosLista}
            onAbrirChamado={onAbrirChamado}
            dadosCache={chamadosDaLoja}
            estado={topo.lojaSelecionada === lojaEscolhida ? topo.estadoLista : undefined}
            onEstadoChange={onAtualizarTopo ? (estado) => onAtualizarTopo({ estadoLista: estado, lojaSelecionada: loja }) : undefined}
          />
        </div>
      </div>
    </div>
  );
}
