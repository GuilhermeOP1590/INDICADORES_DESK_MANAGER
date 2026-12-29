// Chamado do Desk: vincular ou trocar o número, e conferir a preventiva quando ele fecha no Desk.
import { useState } from "react";
import {
  conferirNaoFeita, dataBr, diasEntre, fimSugerido, lojaPorId, nomesTipos, pedeConferencia, periodo, periodoBr,
  sugestaoProgramacao, textoPrazo, vincularChamado,
} from "../../lib/preventivaClima.js";
import {
  AvisosDaData, CampoChamado, CampoObs, CampoTexto, CamposPeriodo, JanelaVazia, Moldura, useFormulario,
  useRegistro,
} from "./JanelaBase.jsx";
import { FECHADA_FORA, LinhaDaLoja } from "./JanelaProgramacao.jsx";

const NAO_ENCONTRADA = "Preventiva não encontrada. Atualize a tela.";

export function JanelaChamado(props) {
  const { ctx, janela } = props;
  const { registro, existe } = useRegistro(ctx, janela.id);
  const f = useFormulario(props, () => ({ chamado: registro?.chamado }));
  if (!registro) return <JanelaVazia {...props} titulo="Chamado do Desk" texto={NAO_ENCONTRADA} />;
  const troca = !!registro.chamado;
  return (
    <Moldura
      f={f} titulo={troca ? "Chamado do Desk" : "Vincular chamado do Desk"} largura={520} foco="input" acao={troca ? "Trocar chamado" : "Vincular"}
      bloqueio={existe ? "" : NAO_ENCONTRADA} onEnviar={() => f.enviar(vincularChamado(ctx, registro.id, f.valor("chamado")))}
      rodape={pedeConferencia(ctx, registro) && (
        <button type="button" className="pvc-btn" onClick={() => f.trocarPara({ tipo: "conferir", id: registro.id })}>Conferir</button>
      )}
    >
      <LinhaDaLoja loja={lojaPorId(ctx, registro.lojaId)}>
        {nomesTipos(registro.tipos)}, {registro.status === "realizada" ? "realizada em" : "programada para"} {periodoBr(registro)}.
      </LinhaDaLoja>
      <CampoChamado f={f} lojaId={registro.lojaId} registroId={registro.id} obrig dica="Número como aparece no Desk. Fechar o chamado não conclui a preventiva." />
    </Moldura>
  );
}

export function JanelaConferir(props) {
  const { ctx, janela } = props;
  const busca = useRegistro(ctx, janela.id);
  const [naoFeita, setNaoFeita] = useState(false);
  if (!busca.registro) return <JanelaVazia {...props} titulo="Conferir preventiva" texto={NAO_ENCONTRADA} />;
  return naoFeita
    ? <FormNaoFeita {...props} busca={busca} onVoltar={() => setNaoFeita(false)} />
    : <Pergunta {...props} registro={busca.registro} onNaoFeita={() => setNaoFeita(true)} />;
}

function Pergunta({ registro, onNaoFeita, ...props }) {
  const { ctx } = props;
  const f = useFormulario(props);
  const info = ctx.chamados?.[registro.chamado];
  const aberta = registro.status === "programada";
  const { conferido } = registro;
  const vencida = periodo(registro).fim < ctx.hoje;
  return (
    <Moldura f={f} titulo={registro.chamado ? `Chamado ${registro.chamado}` : "Conferir preventiva"} largura={560}>
      <dl className="pvc-j-dados">
        <dt>Status no Desk</dt><dd>{info?.encontrado ? info.status : info ? "não encontrado" : "sem informação agora"}</dd>
        {info?.fechadoEm && <><dt>Fechado em</dt><dd>{dataBr(info.fechadoEm)}</dd></>}
        <dt>Loja</dt><dd>{lojaPorId(ctx, registro.lojaId)?.nome}</dd>
        <dt>Preventiva</dt>
        <dd>
          {nomesTipos(registro.tipos)}, {aberta ? "programada para" : "realizada em"} {periodoBr(registro)}
          {aberta && vencida && <span className="pvc-critico"> ({textoPrazo(diasEntre(ctx.hoje, periodo(registro).fim))})</span>}
        </dd>
        <dt>Responsável</dt><dd>{registro.resp || "não informado"}{registro.tel && <>, <a href={`tel:${registro.tel.replace(/[^\d+]/g, "")}`}>{registro.tel}</a></>}</dd>
      </dl>
      {conferido && <p className="pvc-dica">Conferida em {dataBr(conferido.em)}{conferido.chamado && `, com o chamado ${conferido.chamado}`}: não tinha sido feita.</p>}
      {aberta && (
        <>
          <p className="pvc-aviso">O fechamento do chamado não conclui a preventiva. Confira com o responsável ou no Desk.</p>
          <p className="pvc-j-pergunta" id="pvc-j-pergunta">A preventiva foi realmente feita?</p>
          <div className="pvc-j-saidas" role="group" aria-labelledby="pvc-j-pergunta">
            <div>
              <button type="button" className="pvc-btn pvc-btn-primario" onClick={() => f.trocarPara({ tipo: "concluir", id: registro.id })}>Foi feita, concluir</button>
              <p className="pvc-dica">Abre a conclusão{info?.fechadoEm && ` com a data ${dataBr(info.fechadoEm)}, que você pode mudar`}.</p>
            </div>
            <div>
              <button type="button" className="pvc-btn" onClick={onNaoFeita}>Não foi feita</button>
              <p className="pvc-dica">Continua aberta. Você pode remarcar ou trocar o chamado.</p>
            </div>
          </div>
        </>
      )}
    </Moldura>
  );
}

function FormNaoFeita({ busca, onVoltar, ...props }) {
  const { ctx } = props;
  const { registro, existe } = busca;
  const f = useFormulario(props, (d) => ({ chamado: registro.chamado, obs: registro.obs, fim: fimSugerido(registro, d.data) }));
  const data = f.valor("data");
  const fim = f.valor("fim");
  const de = data || (fim ? registro.data : "");
  const mudou = !!de && (de !== registro.data || (fim || de) !== periodo(registro).fim);
  const passou = periodo(registro).fim < ctx.hoje;
  function enviar() {
    f.enviar(conferirNaoFeita(ctx, registro.id, Object.fromEntries(["data", "fim", "motivo", "chamado", "obs"].map((c) => [c, f.valor(c)]))));
  }
  return (
    <Moldura
      f={f} titulo="Não foi feita" largura={560} acao="Registrar conferência" onEnviar={enviar} onVoltar={() => f.sair(onVoltar)}
      bloqueio={existe && registro.status === "programada" ? "" : FECHADA_FORA}
    >
      <LinhaDaLoja loja={lojaPorId(ctx, registro.lojaId)}>
        {nomesTipos(registro.tipos)}. A preventiva continua aberta e a conferência de hoje fica registrada.
      </LinhaDaLoja>
      <div className="pvc-j-grade">
        <CamposPeriodo
          f={f} rotulos={["Novo início", "Novo fim"]} opcional min={ctx.hoje}
          dicas={{ inicio: `Em branco, continua em ${periodoBr(registro)}${passou ? " e vencida" : ""}.`, fim: "Acompanha o início. Se só o fim mudou, preencha só ele." }}
          depois={<AvisosDaData f={f} data={de} fim={fim} resp={registro.resp} lojaId={registro.lojaId} limite={sugestaoProgramacao(ctx, registro.lojaId, registro.tipos)?.limite} />}
        />
        <CampoTexto f={f} campo="motivo" rotulo="Motivo" opcional largo maxLength={500} dica="Fica guardado junto da mudança de data." entrada={{ disabled: !mudou }} />
        <CampoChamado f={f} lojaId={registro.lojaId} registroId={registro.id} largo dica="Troque se abriram outro. Apague para vincular depois." />
        <CampoObs f={f} />
      </div>
    </Moldura>
  );
}
