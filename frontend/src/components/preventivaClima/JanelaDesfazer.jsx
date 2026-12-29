// Desfazer uma preventiva realizada: reabrir (não foi feita) ou excluir (nunca existiu).
import {
  NOME_TIPO, efeitoDesfazer, excluirRealizada, fimSugerido, impedimentoReabrir, lojaPorId, nomesTipos, periodoBr,
  reabrirRealizada, realizadasDaLoja, sugestaoReabrir, telefoneParaNome,
} from "../../lib/preventivaClima.js";
import { AvisosDaData, CampoObs, CamposPeriodo, CamposPessoa, JanelaVazia, Moldura, Obrigatorio, useFormulario, useRegistro } from "./JanelaBase.jsx";
import { LinhaDaLoja } from "./JanelaProgramacao.jsx";

const SEM_REGISTRO = "Preventiva não encontrada. Atualize a tela.";
const FORA = "Esta preventiva não está mais como realizada.";

function Efeito({ ctx, registro, resultado, children }) {
  const linhas = efeitoDesfazer(ctx, registro.id, resultado);
  return (
    <div className="pvc-j-previa pvc-j-largo" aria-live="polite">
      <b>O que vai mudar</b>
      <div>{children}</div>
      {linhas
        ? linhas.map(({ tipo, texto }) => <div key={`${tipo}${texto}`}>{tipo && <b>{NOME_TIPO[tipo]}: </b>}{texto}</div>)
        : <div>Preencha início, responsável e telefone para ver como a loja fica.</div>}
      {resultado.trocas?.length > 0 && (
        <div className="pvc-aviso pvc-j-perde">
          <b>Não continua</b>
          <ul>{resultado.trocas.map((troca) => <li key={troca}>{troca}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

const Resumo = ({ ctx, registro }) => (
  <LinhaDaLoja loja={lojaPorId(ctx, registro.lojaId)}>
    {nomesTipos(registro.tipos)}, marcada como realizada em <b>{periodoBr(registro)}</b>{registro.resp && `, ${registro.resp}`}.
  </LinhaDaLoja>
);

export function JanelaReabrir(props) {
  const busca = useRegistro(props.ctx, props.janela.id);
  if (!busca.registro) return <JanelaVazia {...props} titulo="Reabrir preventiva" texto={SEM_REGISTRO} />;
  return <FormReabrir {...props} busca={busca} />;
}

function FormReabrir({ busca, ...props }) {
  const { ctx } = props;
  const { registro } = busca;
  const { plano } = registro;
  const f = useFormulario(props, (d) => {
    const base = busca.existe ? sugestaoReabrir(ctx, registro.id) : { data: "", fim: "", resp: registro.resp, tel: registro.tel, obs: registro.obs };
    if ("data" in d) base.fim = fimSugerido(plano, d.data);
    return "resp" in d ? { ...base, tel: telefoneParaNome(ctx, d.resp, base) } : base;
  });
  const impedimento = impedimentoReabrir(ctx, registro.id);
  // Depois de resolver, volta para cá.
  const resolver = (tipo) => f.trocarPara({ tipo, id: impedimento.aberta.id, depois: { tipo: "reabrir", id: registro.id } });
  const data = f.valor("data");
  const resultado = reabrirRealizada(ctx, registro.id, {
    data, fim: f.valor("fim"), resp: f.valor("resp"), tel: f.valor("tel"), obs: f.valor("obs"),
  });
  // Da mais nova para a mais antiga; no mesmo dia vale a ordem em que foram concluídas.
  const visitas = realizadasDaLoja(ctx, registro.lojaId);
  const maisNova = visitas.slice(0, Math.max(0, visitas.findIndex((r) => r.id === registro.id))).find((r) => r.tipos.some((t) => registro.tipos.includes(t)));
  return (
    <Moldura
      f={f} titulo="Reabrir preventiva" largura={620} acao="Reabrir" rodape={!impedimento && <Obrigatorio />}
      bloqueio={impedimento?.aberta ? "Resolva a outra programação para poder reabrir." : impedimento?.texto}
      onEnviar={() => f.enviar(resultado)}
    >
      <Resumo ctx={ctx} registro={registro} />
      <p className="pvc-j-texto">
        Use quando ela foi marcada como feita, mas não foi. Se nunca existiu,{" "}
        <button type="button" className="pvc-btn-link" onClick={() => f.trocarPara({ tipo: "excluir", id: registro.id })}>exclua</button>.
      </p>
      {impedimento?.aberta && (
        <div className="pvc-aviso">
          {impedimento.texto}
          {impedimento.outros.length > 0 && ` Se cancelar, ${nomesTipos(impedimento.outros).toLowerCase()} também sai do calendário. Para manter, edite e desmarque ${nomesTipos(impedimento.aberta.tipos.filter((t) => !impedimento.outros.includes(t))).toLowerCase()}.`}
          <div className="pvc-links">
            <button type="button" className="pvc-btn-link" onClick={() => resolver("cancelar")}>Cancelar a programação de {periodoBr(impedimento.aberta)}</button>
            {impedimento.outros.length > 0 && <button type="button" className="pvc-btn-link" onClick={() => resolver("editar")}>Editar essa programação</button>}
          </div>
        </div>
      )}
      {maisNova && <p className="pvc-aviso">Há {maisNova.data === registro.data ? "outra preventiva do mesmo dia nesta loja, registrada depois" : `uma preventiva mais recente nesta loja, de ${periodoBr(maisNova)}`}. Se as duas foram marcadas por engano, reabra antes a mais recente.</p>}
      {!impedimento && (
        <div className="pvc-j-grade">
          <CamposPeriodo
            f={f} min={plano && plano.data < ctx.hoje ? plano.data : ctx.hoje}
            dicas={{ inicio: plano ? `O original era ${periodoBr(plano)}.` : "A data original não ficou guardada. Informe para quando fica.", fim: "Se for um dia só, deixe igual ao início." }}
            depois={(f.valor("fim") || data) >= ctx.hoje && <AvisosDaData f={f} data={data} fim={f.valor("fim")} resp={f.valor("resp")} lojaId={registro.lojaId} />}
          />
          <CamposPessoa f={f} obrig />
          <CampoObs f={f} />
          <Efeito ctx={ctx} registro={registro} resultado={resultado}>
            Sai do histórico e do custo realizado e volta para o calendário.{resultado.registro?.chamado && ` Fica o chamado ${resultado.registro.chamado}.`}
          </Efeito>
        </div>
      )}
    </Moldura>
  );
}

export function JanelaExcluir(props) {
  const { ctx, janela } = props;
  const { registro, existe } = useRegistro(ctx, janela.id);
  const f = useFormulario(props);
  if (!registro) return <JanelaVazia {...props} titulo="Excluir preventiva" texto={SEM_REGISTRO} />;
  const fora = !existe || registro.status !== "realizada";
  const resultado = excluirRealizada(ctx, registro.id);
  return (
    <Moldura
      f={f} titulo="Excluir preventiva" largura={560} acao="Excluir preventiva" perigo cancelar="Manter" bloqueio={fora ? FORA : ""}
      onEnviar={() => f.enviar(resultado)}
    >
      <Resumo ctx={ctx} registro={registro} />
      <p className="pvc-j-texto">
        Use quando ela nunca existiu, como um registro na loja errada.
        {!registro.ini && (
          <>
            {" "}Se estava programada e só não foi feita,{" "}
            <button type="button" className="pvc-btn-link" onClick={() => f.trocarPara({ tipo: "reabrir", id: registro.id })}>reabra</button>.
          </>
        )}
      </p>
      {!fora && <Efeito ctx={ctx} registro={registro} resultado={resultado}>Sai do histórico e do custo. Não dá para desfazer pela tela.</Efeito>}
    </Moldura>
  );
}
