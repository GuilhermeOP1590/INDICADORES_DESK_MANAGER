// frontend/src/components/preventivaClima/FichaLoja.jsx
import { useState } from "react";
import {
  custoDoRegistro, dataBr, estadosDaLoja, formatarReais, lojaAtiva, lojaPorId, nomesTipos, notasDoCiclo, periodoBr, plural, realizadasDaLoja,
  somarMeses, totalMaquinas, totalizarCustos,
} from "../../lib/preventivaClima.js";
import { AcoesRealizada, CartaoEstado, Chamado, Custo, Link, Maquinas, Remarcada, Responsavel, textoConferido } from "./Comuns.jsx";
import { Dialogo } from "./Dialogo.jsx";
import { LinhaTempo } from "./LinhaTempo.jsx";

const PRIMEIRAS = 10;
const COLUNAS = ["Data", "Equipamento", "Máquinas", "Responsável", "Chamado", "Custo", "Observação", "Ações"];

function textoCadastro(loja) {
  const climatizador = !loja.aceitaC ? "climatizador não se aplica" : loja.maq.C ? plural(loja.maq.C, "climatizador", "climatizadores") : "sem climatizador";
  return `${climatizador}, ${loja.maq.A ? `${loja.maq.A} ar-condicionado` : "sem ar-condicionado"}`;
}

function DadosDaProgramacao({ registro, acoes }) {
  return (
    <>
      <div>Chamado: <Chamado registro={registro} onAbrir={acoes.abrirJanela} /> {textoConferido(registro)}</div>
      <div>{custoDoRegistro(registro).nada ? "Custo estimado: não informado" : <>Custo estimado: <Custo registro={registro} /></>}</div>
      {registro.obs && <p className="pvc-obs"><b>Obs.:</b> {registro.obs}</p>}
      <Remarcada registro={registro} onAbrir={acoes.abrirRemarcacoes} />
    </>
  );
}

function TabelaHistorico({ ctx, realizadas, acoes }) {
  const [todas, setTodas] = useState(false);
  if (!realizadas.length) return <p className="pvc-meta">Nenhuma preventiva realizada até agora.</p>;
  return (
    <>
      <table className="pvc-tabela pvc-lista">
        <thead><tr>{COLUNAS.map((c) => <th key={c} scope="col" className={c === "Custo" ? "pvc-num" : ""}>{c}</th>)}</tr></thead>
        <tbody>
          {(todas ? realizadas : realizadas.slice(0, PRIMEIRAS)).map((r) => (
            <tr key={r.id}>
              <td data-r="Data"><b className="pvc-nb">{periodoBr(r)}</b></td>
              <td data-r="Equipamento">{nomesTipos(r.tipos)}</td>
              <td data-r="Máquinas"><Maquinas registro={r} /></td>
              <td data-r="Responsável"><Responsavel registro={r} /></td>
              <td data-r="Chamado"><Chamado registro={r} sobre={periodoBr(r)} onAbrir={acoes.abrirJanela} /></td>
              <td data-r="Custo" className="pvc-num"><Custo registro={r} /></td>
              <td data-r="Observação" className="pvc-cheio">
                {notasDoCiclo(ctx, r).map((n) => <div key={n} className="pvc-parcial">{n}</div>)}
                <span className="pvc-obs">{r.obs || "Sem observação"}</span>
                {r.mud?.length > 0 && <div><Remarcada registro={r} onAbrir={acoes.abrirRemarcacoes} /></div>}
              </td>
              <td data-r="Ações" className="pvc-cheio"><AcoesRealizada registro={r} sobre={periodoBr(r)} onAbrir={acoes.abrirJanela} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {!todas && realizadas.length > PRIMEIRAS && <Link onClick={() => setTodas(true)}>Mostrar todas as {realizadas.length}</Link>}
    </>
  );
}

export function FichaLoja({ ctx, lojaId, acoes, onFechar, onVoltar }) {
  const loja = lojaPorId(ctx, lojaId);
  const estados = lojaAtiva(loja) ? estadosDaLoja(ctx, loja) : [];
  const realizadas = realizadasDaLoja(ctx, loja.id);
  const ultima = realizadas[0];
  const tiposDaUltima = [...new Set(realizadas.filter((r) => r.data === ultima.data).flatMap((r) => r.tipos))];
  const em12Meses = realizadas.filter((r) => r.data > somarMeses(ctx.hoje, -12));
  const custos = totalizarCustos(em12Meses);
  const maquinas = totalMaquinas(loja.maq);
  const faltas = [custos.semCusto && `${custos.semCusto} sem custo`, custos.custoParcial && `${custos.custoParcial} com custo parcial`].filter(Boolean);
  const cadastro = () => acoes.abrirJanela({ tipo: "cadastro", lojaId: loja.id });

  return (
    <Dialogo titulo={<>{loja.nome} <span className="pvc-meta">{loja.uf}</span></>} largura={1040} onFechar={onFechar} onVoltar={onVoltar}>
      {estados.length ? (
        <div className="pvc-proximas">
          {estados.map((e) => (
            <CartaoEstado key={e.tipos.join("")} ctx={ctx} loja={loja} estado={e} comTipos onAbrir={acoes.abrirJanela}>
              {e.prog && <DadosDaProgramacao registro={e.prog} acoes={acoes} />}
            </CartaoEstado>
          ))}
        </div>
      ) : (
        <div className="pvc-aviso-info pvc-faixa-aviso">
          <span>{loja.incluida ? "Loja sem máquinas cadastradas: ainda não entra no calendário." : "Loja fora da preventiva."}</span>
          <button type="button" className="pvc-btn" onClick={cadastro}>Abrir cadastro</button>
        </div>
      )}

      <div className="pvc-cartoes">
        <div className="pvc-cartao">
          <span className="pvc-meta">Máquinas</span><span className="pvc-valor">{maquinas}</span>
          <span className="pvc-meta">{textoCadastro(loja)}</span>
          <Link onClick={cadastro}>Corrigir cadastro</Link>
        </div>
        <div className="pvc-cartao">
          <span className="pvc-meta">Última realizada</span><span className="pvc-valor">{ultima ? periodoBr(ultima) : "Nenhuma"}</span>
          <span className="pvc-meta">{ultima ? nomesTipos(tiposDaUltima) : "sem histórico"}</span>
        </div>
        <div className="pvc-cartao">
          <span className="pvc-meta">Custo em 12 meses</span><span className="pvc-valor">{custos.comCusto ? formatarReais(custos.total) : "Sem dados"}</span>
          {custos.comCusto > 0 && <span className="pvc-meta">Mão de obra {formatarReais(custos.mo)}<br />Material {formatarReais(custos.mat)}</span>}
          {faltas.length > 0 && <span className="pvc-meta">{faltas.join(", ")}</span>}
        </div>
        <div className="pvc-cartao">
          <span className="pvc-meta">Custo por máquina</span>
          <span className="pvc-valor">{custos.comCusto && maquinas ? formatarReais(custos.total / maquinas) : "Sem dados"}</span>
          <span className="pvc-meta">12 meses ÷ {plural(maquinas, "máquina", "máquinas")}</span>
        </div>
      </div>

      {estados.length > 0 && (
        <LinhaTempo ctx={ctx} lojaId={loja.id} onData={(data) => acoes.irParaData(data, loja)} onRemarcacoes={acoes.abrirRemarcacoes} />
      )}

      <div className="pvc-bloco">
        <div className="pvc-painel-topo">
          <h3>Histórico</h3>
          {estados.length > 0 && <button type="button" className="pvc-btn" onClick={() => acoes.abrirJanela({ tipo: "registrar", lojaId: loja.id })}>Registrar preventiva já feita</button>}
        </div>
        <TabelaHistorico ctx={ctx} realizadas={realizadas} acoes={acoes} />
        {loja.pausas?.length > 0 && (
          <ul className="pvc-meta">
            {loja.pausas.map((p, i) => <li key={i}>Pausada de {dataBr(p.em)} a {dataBr(p.fim)}. Motivo: {p.motivo}</li>)}
          </ul>
        )}
      </div>

      {estados.length > 0 && !loja.pausa && (
        <div className="pvc-bloco">
          <h3>Loja fechada ou em reforma?</h3>
          <button type="button" className="pvc-btn" onClick={() => acoes.abrirJanela({ tipo: "pausar", lojaId: loja.id })}>Pausar loja</button>
        </div>
      )}
    </Dialogo>
  );
}
