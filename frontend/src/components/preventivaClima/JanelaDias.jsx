// Configurar dias: periodicidade e alerta por tipo, com o efeito nas lojas antes de salvar.
import { NOME_TIPO, TIPOS, efeitoDias, salvarDias } from "../../lib/preventivaClima.js";
import { CampoTexto, Moldura, Obrigatorio, useFormulario } from "./JanelaBase.jsx";

const numero = (min, max) => ({ type: "number", min, max, inputMode: "numeric" });

function Efeito({ rotulo, antes, depois }) {
  return <div>{rotulo}: <b>{antes === depois ? `${antes}, sem mudança` : `${antes} → ${depois}`}</b></div>;
}

export function JanelaDias(props) {
  const { ctx } = props;
  const f = useFormulario(props, () =>
    Object.fromEntries(TIPOS.flatMap((t) => [[`per-${t}`, String(ctx.config[t].per)], [`aviso-${t}`, String(ctx.config[t].aviso)]]))
  );
  const resultado = salvarDias(ctx, Object.fromEntries(TIPOS.map((t) => [t, { per: f.valor(`per-${t}`), aviso: f.valor(`aviso-${t}`) }])));
  const efeito = resultado.corpo && efeitoDias(ctx, resultado.corpo.config);
  return (
    <Moldura f={f} titulo="Configurar dias" largura={640} acao="Salvar dias" rodape={<Obrigatorio />} onEnviar={() => f.enviar(resultado)}>
      <div className="pvc-j-pilha">
        {TIPOS.map((t) => (
          <fieldset className="pvc-j-bloco" key={t}>
            <legend>{NOME_TIPO[t]}</legend>
            <div className="pvc-j-grade">
              <CampoTexto f={f} campo={`per-${t}`} rotulo="Repetir a cada (dias)" obrig entrada={numero(1, 3650)} dica="Contados da última preventiva feita." />
              <CampoTexto f={f} campo={`aviso-${t}`} rotulo="Alertar antes (dias)" obrig entrada={numero(0, 365)} dica="Use 0 para alertar só no dia." />
            </div>
          </fieldset>
        ))}
        <div className="pvc-j-origem">
          <b>Muda ao salvar:</b> datas previstas, vencidas, alertas e contagens.<br />
          <b>Não muda:</b> programações com data já marcada e o histórico.
        </div>
        <div className="pvc-j-previa" aria-live="polite">
          <b>Efeito nas lojas de hoje</b>
          {efeito ? (
            <>
              <Efeito rotulo="Lojas com preventiva vencida" antes={efeito.antes.vencidas} depois={efeito.depois.vencidas} />
              <Efeito rotulo="Lojas a programar no período de alerta" antes={efeito.antes.vencem} depois={efeito.depois.vencem} />
            </>
          ) : <div>Corrija os valores para ver o efeito.</div>}
        </div>
      </div>
    </Moldura>
  );
}
