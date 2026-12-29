// Encerrar o restante de uma parcial, pausar e reativar loja.
import {
  NOME_TIPO, abertasDaLoja, aplicarSalvos, ciclo, dataBr, encerrarRestante, estadoSemData, estadosDaLoja,
  lojaPorId, nomesTipos, pausarLoja, periodoBr, plural, proximoDiaUtil, reativarLoja, responsavelSugerido,
  telefoneConhecido, textoParcial, textoPeriodo, textoQuando,
} from "../../lib/preventivaClima.js";
import {
  AvisosDaData, CampoData, CampoTexto, CamposPessoa, Erro, JanelaVazia, Moldura, Obrigatorio, invalido, useFormulario,
} from "./JanelaBase.jsx";
import { LinhaDaLoja } from "./JanelaProgramacao.jsx";

const SEM_LOJA = "Loja não encontrada. Atualize a tela.";

export function JanelaEncerrar(props) {
  const { ctx, janela: { lojaId, maquina } } = props;
  const f = useFormulario(props);
  const loja = lojaPorId(ctx, lojaId);
  if (!loja) return <JanelaVazia {...props} titulo="Encerrar restante" texto={SEM_LOJA} />;
  const { pend } = ciclo(ctx, lojaId, maquina);
  // O motivo aqui só serve para simular o resultado.
  const previa = pend && encerrarRestante(ctx, lojaId, maquina, "prévia");
  const aberta = abertasDaLoja(ctx, lojaId).find((r) => r.tipos.includes(maquina));
  const depois = aberta && previa?.corpo.registros.find((r) => r.id === aberta.id);
  return (
    <Moldura
      f={f} titulo="Encerrar restante" largura={520} foco="textarea" acao="Encerrar restante" rodape={<Obrigatorio />}
      bloqueio={pend ? "" : "Não há restante em aberto nesta loja."} onEnviar={() => f.enviar(encerrarRestante(ctx, lojaId, maquina, f.valor("motivo")))}
    >
      <LinhaDaLoja loja={loja}>{NOME_TIPO[maquina]}{pend && <>: <b>{textoParcial(pend)}</b></>}.</LinhaDaLoja>
      <CampoTexto f={f} campo="motivo" rotulo="Motivo" obrig linhas={3} maxLength={500} dica="Aparece no histórico da loja." />
      {pend && (
        <div className="pvc-j-previa">
          {plural(pend.faltam, "máquina fica", "máquinas ficam")} sem preventiva neste ciclo.<br />
          Próxima: <strong>{dataBr(previa.proxima)}</strong>, contada da última visita, {dataBr(pend.reg.data)}.
          {depois && (
            <div className="pvc-dica">
              A programação de {periodoBr(aberta)} {depois.status === "cancelada" ? "sai do calendário" : `continua para ${nomesTipos(depois.tipos).toLowerCase()}`}.
            </div>
          )}
        </div>
      )}
    </Moldura>
  );
}

export function JanelaPausar(props) {
  const { ctx, janela: { lojaId } } = props;
  const f = useFormulario(props);
  const loja = lojaPorId(ctx, lojaId);
  if (!loja) return <JanelaVazia {...props} titulo="Pausar loja" texto={SEM_LOJA} />;
  const abertas = abertasDaLoja(ctx, lojaId);
  const opcao = (valor, texto) => (
    <label className="pvc-j-marcar">
      <input type="radio" name="programacoes" checked={f.valor("programacoes") === valor} onChange={() => f.mudar("programacoes", valor)} /> {texto}
    </label>
  );
  function enviar() {
    f.enviar(pausarLoja(ctx, lojaId, { motivo: f.valor("motivo"), retorno: f.valor("retorno"), programacoes: f.valor("programacoes") }));
  }
  return (
    <Moldura f={f} titulo="Pausar loja" largura={520} foco="input" acao="Pausar loja" rodape={<Obrigatorio />} onEnviar={enviar} bloqueio={loja.pausa ? "Esta loja já está pausada." : ""}>
      <LinhaDaLoja loja={loja}>Sai das vencidas e dos alertas até ser reativada. O histórico continua.</LinhaDaLoja>
      <div className="pvc-j-grade">
        <CampoTexto f={f} campo="motivo" rotulo="Motivo" obrig largo maxLength={500} entrada={{ placeholder: "Ex.: loja em reforma" }} />
        <CampoData f={f} campo="retorno" rotulo="Previsão de retorno" opcional largo min={ctx.hoje} dica="Só informa. A loja não volta sozinha." />
        {abertas.length > 0 && (
          <fieldset className="pvc-j-largo" tabIndex={-1} data-invalido={invalido(f, "programacoes") || undefined} aria-describedby="pvc-j-programacoes-erro">
            <legend>
              O que fazer com {abertas.length === 1 ? "a programação aberta" : `as ${abertas.length} programações abertas`}?<span className="pvc-j-obrig" aria-hidden="true"> *</span>
            </legend>
            {abertas.map((r) => <p className="pvc-dica" key={r.id}>{periodoBr(r)}, {nomesTipos(r.tipos)}, {r.resp}</p>)}
            {opcao("manter", "Manter, a data continua no calendário como pausada")}
            {opcao("cancelar", "Cancelar, a data sai do calendário")}
            <Erro f={f} campo="programacoes" />
          </fieldset>
        )}
      </div>
    </Moldura>
  );
}

// Como a loja fica se voltar agora: os ciclos vencidos ou sem data pedem uma data nova.
function aoReativar(ctx, loja) {
  const reativada = { ...loja, pausa: null };
  const depois = aplicarSalvos(ctx, { lojas: [reativada] });
  const estados = estadosDaLoja(depois, reativada);
  return { estados, urgentes: estados.filter((e) => e.sit === "vencida" || estadoSemData(e)) };
}

export function JanelaReativar(props) {
  const { ctx, janela: { lojaId } } = props;
  const loja = lojaPorId(ctx, lojaId);
  const { estados, urgentes } = loja ? aoReativar(ctx, loja) : { estados: [], urgentes: [] };
  const semProgramacao = urgentes.filter((e) => !e.prog);
  const f = useFormulario(props, (d) => {
    const quem = urgentes.find((e) => e.prog)?.prog ?? (loja && responsavelSugerido(ctx, lojaId, semProgramacao.flatMap((e) => e.tipos)));
    return {
      quando: "agora", resp: quem?.resp,
      tel: "resp" in d ? telefoneConhecido(ctx, d.resp) : quem?.tel,
    };
  });
  if (!loja) return <JanelaVazia {...props} titulo="Reativar loja" texto={SEM_LOJA} />;

  const definir = urgentes.length > 0 && f.valor("quando") === "agora";
  const data = f.valor("data");
  const sugestao = proximoDiaUtil(ctx.hoje);
  function enviar() {
    if (definir && !data) return f.mostrarErros([{ campo: "data", mensagem: "Informe a nova data ou marque Definir depois." }]);
    const pessoa = semProgramacao.length ? { resp: f.valor("resp"), tel: f.valor("tel") } : {};
    return f.enviar(reativarLoja(ctx, lojaId, definir ? { data, motivo: f.valor("motivo"), ...pessoa } : {}, { novoId: f.novoId() }));
  }
  const opcao = (valor, texto) => (
    <label className="pvc-j-marcar">
      <input type="radio" name="quando" checked={f.valor("quando") === valor} onChange={() => { f.mudar("quando", valor); f.mostrarErros([]); }} /> {texto}
    </label>
  );
  return (
    <Moldura
      f={f} titulo="Reativar loja" largura={560} acao={definir ? "Reativar e programar" : "Reativar loja"} onEnviar={enviar}
      bloqueio={loja.pausa ? "" : "Esta loja não está pausada."}
    >
      <LinhaDaLoja loja={loja}>{loja.pausa && `Pausada em ${dataBr(loja.pausa.em)}. Motivo: ${loja.pausa.motivo}`}</LinhaDaLoja>
      <ul className="pvc-j-lista">
        {estados.map((e) => (
          <li key={e.tipos.join("")}>
            <b>{nomesTipos(e.tipos)}</b>: {e.proxima ? `${e.prog ? "programada para" : "prazo em"} ${textoPeriodo(e.proxima, e.fim)}, ${textoQuando(ctx.hoje, e.proxima, e.fim)}` : "sem data"}.
          </li>
        ))}
      </ul>
      {urgentes.length > 0 && (
        <div className="pvc-j-grade">
          <fieldset className="pvc-j-largo">
            <legend>Nova data da preventiva</legend>
            {opcao("agora", "Definir agora")}
            {opcao("depois", "Definir depois, a loja volta como está acima")}
          </fieldset>
          {definir && (
            <>
              <CampoData
                f={f} rotulo="Nova data" obrig largo min={ctx.hoje}
                dica={data !== sugestao && <button type="button" className="pvc-btn-link" onClick={() => f.mudar("data", sugestao)}>Usar o próximo dia útil, {dataBr(sugestao)}</button>}
                depois={<AvisosDaData f={f} data={data} resp={f.valor("resp")} lojaId={lojaId} />}
              />
              {semProgramacao.length > 0 ? <CamposPessoa f={f} obrig /> : null}
              {semProgramacao.length < urgentes.length && <CampoTexto f={f} campo="motivo" rotulo="Motivo da mudança de data" opcional largo maxLength={500} />}
            </>
          )}
        </div>
      )}
    </Moldura>
  );
}
