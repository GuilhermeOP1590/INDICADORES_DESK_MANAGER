// frontend/src/components/preventivaClima/Detalhes.jsx
// Janelas de leitura abertas pelo calendário e pelo mapa: um item, a lista de um dia e as remarcações.
import {
  NOME_TIPO, SEMANA, SITUACAO_ITEM, dataBr, diaDaSemana, notaDoPrazo, notasDoCiclo, textoPendencia, textoPeriodo,
  textoQuando,
} from "../../lib/preventivaClima.js";
import { AvisoConferir, BotoesEncerrar, Chamado, Custo, ItemCalendario, Link, Ponto, Remarcada, Responsavel, Telefone, textoConferido } from "./Comuns.jsx";
import { Dialogo } from "./Dialogo.jsx";

function QuemAtende({ item }) {
  if (item.registro) return <Responsavel registro={item.registro} />;
  if (item.situacao === "projecao") return "definido quando for programada";
  const ultima = item.estado?.ultima;
  return <>falta definir{ultima?.resp && <div className="pvc-meta">Última vez: {ultima.resp} <Telefone tel={ultima.tel} /></div>}</>;
}

const diaComSemana = (data) => `${dataBr(data)}, ${SEMANA[diaDaSemana(data)]}`;

export function DetalheItem({ ctx, item, acoes, onFechar, onVoltar }) {
  const { registro, loja, situacao } = item;
  const { abrirJanela } = acoes;
  const abrir = (tipo) => () => abrirJanela({ tipo, id: registro.id });
  const nota = notaDoPrazo(item, ctx.hoje);
  const realizada = situacao === "realizada";
  const notas = realizada ? notasDoCiclo(ctx, registro).join(" ") : item.parcial ? textoPendencia(ctx, loja.id, item.tipos) : "";
  const maq = registro?.maq ?? loja.maq;

  let botoes = null;
  if (realizada) {
    botoes = (
      <>
        <button type="button" className="pvc-btn-perigo" onClick={abrir("excluir")}>Excluir</button>
        {!registro.ini && <button type="button" className="pvc-btn" onClick={abrir("reabrir")}>Reabrir</button>}
        <button type="button" className="pvc-btn" onClick={abrir("corrigir")}>Corrigir</button>
      </>
    );
  } else if (situacao === "pausada") {
    botoes = <button type="button" className="pvc-btn-primario" onClick={() => abrirJanela({ tipo: "reativar", lojaId: loja.id })}>Reativar loja</button>;
  } else if (registro) {
    botoes = (
      <>
        <button type="button" className="pvc-btn-perigo" onClick={abrir("cancelar")}>Cancelar programação</button>
        <button type="button" className="pvc-btn" onClick={abrir("editar")}>Editar</button>
        <button type="button" className="pvc-btn" onClick={abrir("remarcar")}>Remarcar</button>
        <button type="button" className="pvc-btn-primario" onClick={abrir("concluir")}>Concluir</button>
      </>
    );
  } else if (situacao !== "projecao") {
    botoes = <button type="button" className="pvc-btn-primario" onClick={() => abrirJanela({ tipo: "nova", lojaId: loja.id, tipos: item.tipos })}>Programar</button>;
  }

  return (
    <Dialogo
      titulo={<>{loja.nome} <span className="pvc-meta">{loja.uf}</span></>}
      largura={600}
      onFechar={onFechar}
      onVoltar={onVoltar}
      rodape={<><Link className="pvc-esq" onClick={() => acoes.abrirFicha(loja.id)}>Ficha da loja</Link>{botoes}</>}
    >
      <dl className="pvc-dados">
        <dt>Situação</dt>
        <dd style={{ display: "flex", gap: 6, alignItems: "center" }}><Ponto situacao={situacao} />{SITUACAO_ITEM[situacao].rotulo}
          {!realizada && situacao !== "pausada" && (
            <span className={situacao === "vencida" ? "pvc-critico" : "pvc-meta"}>({textoQuando(ctx.hoje, item.inicio, item.fim)})</span>
          )}
        </dd>
        {registro && <><dt>Início</dt><dd>{diaComSemana(item.inicio)}</dd></>}
        <dt>{registro ? "Fim" : "Data"}</dt>
        <dd>
          {diaComSemana(item.fim)}
          {nota && <div className="pvc-critico">{nota}</div>}
        </dd>
        <dt>{realizada ? "Quem atendeu" : "Quem vai atender"}</dt>
        <dd><QuemAtende item={item} /></dd>
        <dt>Máquinas</dt>
        <dd>
          {item.tipos.map((t) => `${NOME_TIPO[t]}: ${maq[t] ?? 0}`).join(", ")}
          {notas && <div className="pvc-parcial">{notas}</div>}
          {!realizada && item.estado && <div className="pvc-links"><BotoesEncerrar estado={item.estado} loja={loja} onAbrir={abrirJanela} /></div>}
        </dd>
        {registro && (
          <>
            <dt>Chamado</dt>
            <dd><Chamado registro={registro} onAbrir={abrirJanela} /></dd>
            <dt>{realizada ? "Custo" : "Custo estimado"}</dt>
            <dd><Custo registro={registro} /></dd>
            <dt>Observação</dt>
            <dd style={{ fontWeight: 400, whiteSpace: "pre-line" }}>{registro.obs || "Sem observação"}</dd>
          </>
        )}
      </dl>
      {situacao === "projecao" && <p className="pvc-dica">Previsão dos próximos ciclos. Muda conforme o dia em que a preventiva anterior for feita.</p>}
      {registro && (
        <>
          <Remarcada registro={registro} onAbrir={acoes.abrirRemarcacoes} />
          {textoConferido(registro) && <p className="pvc-dica"><b>{textoConferido(registro)}</b></p>}
          <AvisoConferir ctx={ctx} registro={registro} onAbrir={abrirJanela} />
        </>
      )}
    </Dialogo>
  );
}

export function ListaItens({ ctx, titulo, itens, comData, acoes, onProgramar, onFechar, onVoltar }) {
  return (
    <Dialogo
      titulo={titulo}
      largura={520}
      onFechar={onFechar}
      onVoltar={onVoltar}
      rodape={onProgramar && <button type="button" className="pvc-btn-primario" onClick={onProgramar}>+ Programar neste dia</button>}
    >
      {itens.length ? (
        <ul className="pvc-dia-lista">
          {itens.map((item) => <li key={item.chave}><ItemCalendario ctx={ctx} item={item} comData={comData} onClick={() => acoes.abrirItem(item)} /></li>)}
        </ul>
      ) : <p className="pvc-meta">Nada nesta lista.</p>}
    </Dialogo>
  );
}

export function Remarcacoes({ registro, onFechar, onVoltar }) {
  return (
    <Dialogo titulo="Mudanças de data" largura={480} onFechar={onFechar} onVoltar={onVoltar}>
      <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 10, overflowWrap: "anywhere" }}>
        {(registro.mud ?? []).map((m, i) => (
          <li key={i}>
            De <b>{textoPeriodo(m.de, m.deFim)}</b> para <b>{textoPeriodo(m.para, m.paraFim)}</b>, em {dataBr(m.em)}.
            <div className="pvc-meta">Motivo: {m.motivo || "não informado"}</div>
          </li>
        ))}
      </ol>
    </Dialogo>
  );
}
