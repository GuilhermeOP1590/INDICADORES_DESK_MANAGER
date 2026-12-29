// frontend/src/components/preventivaClima/RespostaBusca.jsx
import { estadosDaLoja, lojaAtiva, normalizar, plural, textoPeriodo, totalMaquinas } from "../../lib/preventivaClima.js";
import { CartaoEstado, Link } from "./Comuns.jsx";
import { LinhaTempo } from "./LinhaTempo.jsx";

const MAXIMO = 6;

function resumoCurto(ctx, loja) {
  if (loja.pausa) return "pausada";
  const proximo = estadosDaLoja(ctx, loja)
    .filter((e) => e.proxima)
    .sort((a, b) => a.proxima.localeCompare(b.proxima))[0];
  if (!proximo) return "sem data";
  return `${textoPeriodo(proximo.proxima, proximo.fim)}, ${proximo.prog ? proximo.prog.resp || "não informado" : "falta definir quem atende"}`;
}

function NenhumaLoja({ ctx, filtros, onAbrir, onVerTodas }) {
  const termo = normalizar(filtros.busca);
  const foraDaPreventiva = ctx.lojas
    .filter((l) => !lojaAtiva(l) && normalizar(l.nome).includes(termo) && (!filtros.uf || l.uf === filtros.uf))
    .slice(0, 3);
  return (
    <section className="pvc-painel pvc-resposta">
      <div className="pvc-painel-topo">
        <h2>Nenhuma loja encontrada</h2>
        <button type="button" className="pvc-btn" onClick={onVerTodas}>Ver todas as lojas</button>
      </div>
      <p className="pvc-meta" style={{ margin: 0 }}>
        Não há loja na preventiva com “{filtros.busca.trim()}”{filtros.uf && ` em ${filtros.uf}`}.
      </p>
      {foraDaPreventiva.map((l) => (
        <div key={l.id}>
          <b>{l.nome}</b> {l.incluida ? "ainda não tem máquinas cadastradas." : "está fora da preventiva."}{" "}
          <Link sobre={l.nome} onClick={() => onAbrir({ tipo: "cadastro", lojaId: l.id })}>Abrir cadastro</Link>
        </div>
      ))}
    </section>
  );
}

// Uma loja: situação e linha do tempo. Várias: lista com a próxima data de cada uma.
export function RespostaBusca({ ctx, filtros, lojas, acoes, onEscolher, onVerTodas }) {
  if (!lojas.length) return <NenhumaLoja ctx={ctx} filtros={filtros} onAbrir={acoes.abrirJanela} onVerTodas={onVerTodas} />;

  if (lojas.length > 1) {
    return (
      <section className="pvc-painel pvc-resposta">
        <h2 style={{ margin: 0, fontSize: 15 }}>{lojas.length} lojas encontradas</h2>
        <ul className="pvc-achadas">
          {lojas.slice(0, MAXIMO).map((l) => (
            <li key={l.id}>
              <button type="button" onClick={() => onEscolher(l)}>
                <b>{l.nome}</b><span className="pvc-meta">{resumoCurto(ctx, l)}</span>
              </button>
            </li>
          ))}
        </ul>
        {lojas.length > MAXIMO && <p className="pvc-meta" style={{ margin: "6px 0 0" }}>E mais {lojas.length - MAXIMO}. Continue digitando.</p>}
      </section>
    );
  }

  const [loja] = lojas;
  const estados = estadosDaLoja(ctx, loja);
  return (
    <section className="pvc-painel pvc-resposta" aria-labelledby="pvc-resposta-titulo">
      <div className="pvc-painel-topo">
        <h2 id="pvc-resposta-titulo" tabIndex={-1}>
          {loja.nome} <span className="pvc-meta">{loja.uf}, {plural(totalMaquinas(loja.maq), "máquina", "máquinas")}</span>
        </h2>
        <div className="pvc-acoes">
          <button type="button" className="pvc-btn" onClick={() => acoes.abrirFicha(loja.id)}>Ficha da loja</button>
          <button type="button" className="pvc-btn" onClick={onVerTodas}>Ver todas as lojas</button>
        </div>
      </div>
      <div className="pvc-resposta-corpo">
        <div>
          {estados.map((e) => (
            <CartaoEstado key={e.tipos.join("")} ctx={ctx} loja={loja} estado={e} comTipos={estados.length > 1} onAbrir={acoes.abrirJanela} />
          ))}
        </div>
        <div>
          <LinhaTempo ctx={ctx} lojaId={loja.id} onData={(data) => acoes.irParaData(data, loja)} onRemarcacoes={acoes.abrirRemarcacoes} />
        </div>
      </div>
    </section>
  );
}
