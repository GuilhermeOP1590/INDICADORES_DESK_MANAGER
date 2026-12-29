// frontend/src/components/preventivaClima/Mapa.jsx
import { useMemo, useState } from "react";
import {
  MESES_CURTOS, NOME_TIPO, inicioDaJanela, linhasMapa, lojaAtiva, mesMais, pedeConferencia, plural, textoPeriodo,
  textoQuando, totalMaquinas,
} from "../../lib/preventivaClima.js";
import {
  AcoesEstado, Icone, Link, Mantidas, Pendencia, Selo, TextoPausa, Vazio, descreverItem, notaPrazoDoEstado,
} from "./Comuns.jsx";

const LEGENDA = [
  ["realizada", "Realizada"], ["programada", "Programada"], ["prevista", "Falta programar"],
  ["vencida", "Vencida"], ["projecao", "Prevista, ciclos seguintes"],
];
const PEDEM_ACAO = ["vencida", "vence", "sem-execucao", "parcial"];

function CelulaProxima({ ctx, loja, estados, onAbrir }) {
  return estados.map((e) => {
    if (e.sit === "pausada") {
      return (
        <div className="pvc-um" key="pausada">
          <div className="pvc-prox"><Selo situacao="pausada" /><Link sobre={loja.nome} onClick={() => onAbrir({ tipo: "reativar", lojaId: loja.id })}>Reativar</Link></div>
          <div className="pvc-meta"><TextoPausa pausa={loja.pausa} /><Mantidas registros={e.mantidas} /></div>
        </div>
      );
    }
    const classe = e.sit === "vencida" ? "pvc-critico" : "";
    const nota = notaPrazoDoEstado(e, ctx.hoje);
    return (
      <div className="pvc-um" key={e.tipos.join("")}>
        <div className="pvc-prox">
          <span className={`pvc-prox-data ${classe}`}>{e.proxima ? textoPeriodo(e.proxima, e.fim) : "Sem data"}</span>
          {e.proxima && <span className={`pvc-nb ${classe}`}>{textoQuando(ctx.hoje, e.proxima, e.fim)}</span>}
        </div>
        <div className="pvc-prox">
          <Selo situacao={e.sit} />
          {estados.length > 1 && <b title={NOME_TIPO[e.tipos[0]]}>{e.tipos[0]}<span className="pvc-sr">, {NOME_TIPO[e.tipos[0]]}</span></b>}
          {nota && <span className="pvc-critico">{nota}</span>}
          {(PEDEM_ACAO.includes(e.sit) || pedeConferencia(ctx, e.prog)) && <AcoesEstado ctx={ctx} loja={loja} estado={e} onAbrir={onAbrir} />}
        </div>
        <Pendencia estado={e} />
      </div>
    );
  });
}

// Setas percorrem os botões da linha e as linhas; só o nome e as ações entram no Tab.
function aoTeclar(e) {
  const linha = e.target.closest("tbody tr");
  if (!linha || !e.key.startsWith("Arrow")) return;
  const botoes = (tr) => [...tr.querySelectorAll("button")];
  const i = botoes(linha).indexOf(e.target);
  if (i < 0) return;
  let alvo;
  if (e.key === "ArrowRight") alvo = botoes(linha)[i + 1];
  else if (e.key === "ArrowLeft") alvo = botoes(linha)[i - 1];
  else {
    const outra = e.key === "ArrowDown" ? linha.nextElementSibling : linha.previousElementSibling;
    if (outra) alvo = botoes(outra)[Math.min(i, botoes(outra).length - 1)];
  }
  if (!alvo) return;
  e.preventDefault();
  alvo.focus();
}

export function Mapa({ ctx, filtros, situacao, acoes, onLimpar }) {
  const [deslocamento, setDeslocamento] = useState(0);
  const linhas = useMemo(() => linhasMapa(ctx, { ...filtros, situacao }), [ctx, filtros, situacao]);
  const total = useMemo(() => ctx.lojas.filter(lojaAtiva).length, [ctx.lojas]);
  const inicio = inicioDaJanela(ctx, deslocamento);
  const meses = Array.from({ length: 12 }, (_, i) => mesMais(inicio, i));
  const atual = ctx.hoje.slice(0, 7);
  const fora = linhas.filter(({ estados }) =>
    estados.some((e) => e.proxima && (e.proxima.slice(0, 7) > meses[11] || e.proxima.slice(0, 7) < meses[0]))
  ).length;
  const curto = (m) => MESES_CURTOS[Number(m.slice(5)) - 1];

  return (
    <section className="pvc-painel" aria-labelledby="pvc-titulo">
      <div className="pvc-painel-topo">
        <h2 id="pvc-titulo" tabIndex={-1}>Mapa de preventiva: {linhas.length} de {plural(total, "loja", "lojas")}</h2>
        <div className="pvc-nav">
          {fora > 0 && <span className="pvc-meta">{plural(fora, "loja tem", "lojas têm")} próxima data fora destes meses.</span>}
          <button type="button" className="pvc-btn" onClick={() => setDeslocamento(deslocamento - 3)} aria-label="Voltar 3 meses">← 3 meses</button>
          <button type="button" className="pvc-btn" onClick={() => setDeslocamento(0)}>Hoje</button>
          <button type="button" className="pvc-btn" onClick={() => setDeslocamento(deslocamento + 3)} aria-label="Avançar 3 meses">3 meses →</button>
        </div>
      </div>
      <ul className="pvc-legenda" aria-label="Legenda">
        {LEGENDA.map(([s, rotulo]) => (
          <li key={s}><span className={`pvc-marca pvc-m-${s}`}><Icone situacao={s} />12</span>{rotulo}</li>
        ))}
        <li>O número é o dia. Dois números são o início e o fim.</li>
        <li><b>C</b> climatizador, <b>A</b> ar-condicionado. Sem letra: a loja toda.</li>
      </ul>
      {!linhas.length ? <Vazio onLimpar={onLimpar} /> : (
        <>
          <div className="pvc-rolagem">
            <table className="pvc-tabela pvc-mapa" onKeyDown={aoTeclar}>
              <thead>
                <tr>
                  <th scope="col" className="pvc-c-loja">Loja</th>
                  <th scope="col" className="pvc-c-uf">UF</th>
                  <th scope="col" className="pvc-c-maq">Máquinas</th>
                  <th scope="col" className="pvc-c-prox">Próxima data</th>
                  {meses.map((m, i) => (
                    <th key={m} scope="col" className={`pvc-c-mes${m === atual ? " pvc-atual" : ""}`}>
                      {m === atual && <small>hoje</small>}{curto(m)}{(i === 0 || m.endsWith("-01")) && <small>{m.slice(0, 4)}</small>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map(({ loja, estados, itens }) => (
                  <tr key={loja.id}>
                    <td className="pvc-c-loja"><Link className="pvc-btn-loja" onClick={() => acoes.abrirFicha(loja.id)}>{loja.nome}</Link></td>
                    <td className="pvc-c-uf">{loja.uf}</td>
                    <td className="pvc-c-maq">
                      <b>{totalMaquinas(loja.maq)}</b><span className="pvc-so-celular"> máq.</span>
                      <div className="pvc-meta">{["C", "A"].filter((t) => loja.maq[t]).map((t) => `${loja.maq[t]} ${t}`).join(" + ")}</div>
                    </td>
                    <td className="pvc-c-prox"><CelulaProxima ctx={ctx} loja={loja} estados={estados} onAbrir={acoes.abrirJanela} /></td>
                    {meses.map((m) => {
                      const doMes = itens.filter((i) => i.data.startsWith(m));
                      return (
                        <td key={m} data-mes={`${curto(m)}/${m.slice(2, 4)}`} className={`pvc-c-mes${m === atual ? " pvc-atual" : ""}${doMes.length ? "" : " pvc-sem"}`}>
                          <div className="pvc-marcas">
                            {doMes.map((item) => (
                              <button
                                key={item.chave}
                                type="button"
                                tabIndex={-1}
                                className={`pvc-marca pvc-m-${item.situacao}`}
                                title={descreverItem(ctx, item)}
                                aria-label={`${loja.nome}. ${descreverItem(ctx, item)}`}
                                onClick={() =>
                                  item.situacao === "prevista"
                                    ? acoes.abrirJanela({ tipo: "nova", lojaId: loja.id, tipos: item.tipos })
                                    : acoes.abrirItem(item)
                                }
                              >
                                <Icone situacao={item.situacao} />{item.inicio.slice(8)}{item.fim > item.inicio && `–${item.fim.slice(8)}`}{item.letra && <small>{item.letra}</small>}
                              </button>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="pvc-meta" style={{ margin: "10px 0 0" }}>
            Mais urgentes primeiro. Clique na loja para abrir a ficha ou numa marca para ver os detalhes.
            <span className="pvc-so-largo"> No teclado, use as setas para percorrer as marcas.</span>
          </p>
        </>
      )}
    </section>
  );
}
