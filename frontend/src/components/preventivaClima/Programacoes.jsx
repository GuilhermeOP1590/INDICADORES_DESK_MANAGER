// frontend/src/components/preventivaClima/Programacoes.jsx
import { useMemo } from "react";
import {
  NOME_TIPO, custoDoRegistro, formatarReais, listaProgramacoes, notaDoPrazo, pedeConferencia, plural,
  textoPendencia, textoPeriodo, textoQuando, totalizarCustos,
} from "../../lib/preventivaClima.js";
import { AvisoConferir, Chamado, Custo, Link, Maquinas, Remarcada, Responsavel, Selo, Vazio, textoConferido } from "./Comuns.jsx";

const COLUNAS = ["Loja", "Equipamento", "Data", "Responsável", "Máquinas", "Chamado", "Custo estimado", "Situação", "Ações"];

function AcoesDaLinha({ item, quem, onAbrir }) {
  const { registro, loja } = item;
  if (item.situacao === "pausada") return <Link sobre={loja.nome} onClick={() => onAbrir({ tipo: "reativar", lojaId: loja.id })}>Reativar</Link>;
  if (!registro) return <Link sobre={quem} onClick={() => onAbrir({ tipo: "nova", lojaId: loja.id, tipos: item.tipos })}>Programar</Link>;
  return [["concluir", "Concluir"], ["remarcar", "Remarcar"], ["editar", "Editar"], ["cancelar", "Cancelar"]].map(([tipo, rotulo]) => (
    <Link key={tipo} sobre={quem} onClick={() => onAbrir({ tipo, id: registro.id })}>{rotulo}</Link>
  ));
}

function Linha({ ctx, item, acoes }) {
  const { registro, loja } = item;
  const datas = textoPeriodo(item.inicio, item.fim);
  const quem = `${loja.nome}, ${datas}`;
  const parcial = item.parcial ? textoPendencia(ctx, loja.id, item.tipos) : "";
  const prazo = notaDoPrazo(item, ctx.hoje);
  const conferir = pedeConferencia(ctx, registro);
  const temNota = !!registro && (conferir || registro.obs || registro.mud?.length > 0 || textoConferido(registro));
  const semRegistro = <span className="pvc-meta">falta definir</span>;
  return (
    <tbody>
      <tr className={temNota ? "pvc-segue" : ""}>
        <td className="pvc-cheio">
          <Link className="pvc-btn-loja" onClick={() => acoes.abrirFicha(loja.id)}>{loja.nome}</Link> <span className="pvc-meta">{loja.uf}</span>
        </td>
        <td data-r="Equipamento">{item.tipos.map((t) => <div key={t} className="pvc-nb">{NOME_TIPO[t]}</div>)}</td>
        <td data-r="Data">
          <b className="pvc-nb">{datas}</b>
          {item.situacao !== "pausada" && (
            <div className={`pvc-meta ${item.situacao === "vencida" ? "pvc-critico" : ""}`}>{textoQuando(ctx.hoje, item.inicio, item.fim)}</div>
          )}
        </td>
        <td data-r="Responsável">{registro ? <Responsavel registro={registro} /> : semRegistro}</td>
        <td data-r="Máquinas">
          {registro && <Maquinas registro={registro} />}
          {parcial && <div className="pvc-parcial">{parcial}</div>}
        </td>
        <td data-r="Chamado">{registro ? <Chamado registro={registro} sobre={quem} onAbrir={acoes.abrirJanela} /> : <span className="pvc-meta">sem programação</span>}</td>
        <td data-r="Custo estimado" className="pvc-num">{registro && <Custo registro={registro} />}</td>
        <td data-r="Situação"><Selo situacao={item.situacao} />{prazo && <div className="pvc-critico pvc-meta">{prazo}</div>}</td>
        <td className="pvc-cheio"><div className="pvc-links"><AcoesDaLinha item={item} quem={quem} onAbrir={acoes.abrirJanela} /></div></td>
      </tr>
      {temNota && (
        <tr className="pvc-nota">
          <td colSpan={COLUNAS.length}>
            <AvisoConferir ctx={ctx} registro={registro} onAbrir={acoes.abrirJanela} />
            <div className="pvc-obs">
              <Remarcada registro={registro} onAbrir={acoes.abrirRemarcacoes} /> <b>{textoConferido(registro)}</b> {registro.obs && <><b>Obs.:</b> {registro.obs}</>}
            </div>
          </td>
        </tr>
      )}
    </tbody>
  );
}

export function Programacoes({ ctx, filtros, situacao, acoes, onLimpar }) {
  const itens = useMemo(() => listaProgramacoes(ctx, { ...filtros, situacao }), [ctx, filtros, situacao]);
  const registros = itens.map((i) => i.registro).filter(Boolean);
  const custos = totalizarCustos(registros);
  const parciais = registros.filter((r) => custoDoRegistro(r).parcial).length;
  const faltas = [custos.semCusto && `${custos.semCusto} sem custo`, parciais && `${parciais} com custo parcial`].filter(Boolean);

  return (
    <section className="pvc-painel" aria-labelledby="pvc-titulo">
      <div className="pvc-painel-topo">
        <h2 id="pvc-titulo" tabIndex={-1}>{plural(itens.length, "preventiva", "preventivas")}</h2>
        {registros.length > 0 && (
          <span className="pvc-meta">Custo estimado: <b>{custos.comCusto ? formatarReais(custos.total) : "não informado"}</b>{faltas.length > 0 && `. ${faltas.join(", ")}.`}</span>
        )}
      </div>
      {!itens.length ? <Vazio onLimpar={onLimpar}>Nenhuma programação com esses filtros.</Vazio> : (
        <div className="pvc-rolagem">
          <table className="pvc-tabela pvc-lista">
            <thead><tr>{COLUNAS.map((c) => <th key={c} scope="col" className={c === "Custo estimado" ? "pvc-num" : ""}>{c}</th>)}</tr></thead>
            {itens.map((item) => <Linha key={item.chave} ctx={ctx} item={item} acoes={acoes} />)}
          </table>
        </div>
      )}
    </section>
  );
}
