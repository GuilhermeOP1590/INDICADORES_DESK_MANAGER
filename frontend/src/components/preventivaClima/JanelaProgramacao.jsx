// Nova programação, editar, remarcar e cancelar.
import {
  NOME_TIPO, SEMANA, TIPOS, abertasDaLoja, cancelarProgramacao, criarProgramacao, dataBr, dataValida, diaDaSemana, diasEntre,
  editarProgramacao, feriado, fimSugerido, limiteMaquinas, lojaAtiva, lojaPorId, nomesTipos, periodo, periodoBr, plural, remarcarProgramacao,
  responsavelSugerido, sugestaoProgramacao, telefoneConhecido, telefoneParaNome, textoParcial, textoPendencia, textoPrazo, tiposDaLoja,
} from "../../lib/preventivaClima.js";
import {
  AvisosDaData, Campo, CampoChamado, CampoObs, CampoTexto, CamposPeriodo, CamposPessoa, Custos, Erro, JanelaVazia,
  Moldura, Obrigatorio, Quantidade, atributos, baseCustos, invalido, lerCustos, useFormulario, useRegistro,
} from "./JanelaBase.jsx";

export const FECHADA_FORA = "Esta programação não está mais aberta: foi concluída ou cancelada em outra tela.";
const SEM_REGISTRO = "Programação não encontrada. Ela pode ter sido cancelada. Atualize a tela.";
const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
const naoAberta = ({ registro, existe }) => (!existe || registro.status !== "programada" ? FECHADA_FORA : "");

// `depois`: janela que esperava esta (reabrir uma preventiva impedida por esta programação).
const voltarPara = ({ janela, onAbrir }) => (janela.depois ? () => onAbrir(janela.depois) : undefined);

const UM_DIA = "Se for um dia só, deixe igual ao início.";
// Programação que já começou: o calendário do campo precisa alcançar o início dela.
const inicioMinimo = (ctx, registro) => (registro && registro.data < ctx.hoje ? registro.data : ctx.hoje);
const mudouPeriodo = (f, registro) => f.valor("data") !== registro.data || (f.valor("fim") || f.valor("data")) !== periodo(registro).fim;

const tiposMarcados = (f) => TIPOS.filter((t) => f.valor(`tipo-${t}`) === true);

export function LinhaDaLoja({ loja, children }) {
  return <p className="pvc-j-texto"><b>{loja?.nome}</b>{loja?.uf ? ` (${loja.uf})` : ""}. {children}</p>;
}

function baseNova(ctx, janela, d) {
  const lojaInicial = String(janela.lojaId ?? "");
  const lojaId = d.loja ?? lojaInicial;
  const loja = lojaPorId(ctx, lojaId);
  const pedidos = lojaId === lojaInicial ? [...(janela.tipos ?? [])] : [];
  const livres = loja ? tiposDaLoja(loja).filter((t) => !abertasDaLoja(ctx, lojaId).some((r) => r.tipos.includes(t))) : [];
  const iniciais = pedidos.length ? pedidos : livres;
  const base = { loja: lojaInicial, ...Object.fromEntries(TIPOS.map((t) => [`tipo-${t}`, iniciais.includes(t)])) };
  const tipos = TIPOS.filter((t) => d[`tipo-${t}`] ?? base[`tipo-${t}`]);
  const ultimo = loja && tipos.length ? responsavelSugerido(ctx, lojaId, tipos) : null;
  if (loja) for (const t of TIPOS) base[`maq-${t}`] = String(limiteMaquinas(ctx, { lojaId, tipo: t }).maximo);
  base.data = janela.data || (loja && sugestaoProgramacao(ctx, lojaId, tipos)?.data) || "";
  base.fim = fimSugerido(null, d.data ?? base.data);
  base.resp = ultimo?.resp ?? "";
  base.tel = telefoneConhecido(ctx, d.resp ?? base.resp) || ("resp" in d ? "" : ultimo?.tel ?? "");
  return base;
}

function baseEditar(ctx, registro, d) {
  return {
    loja: registro.lojaId,
    ...Object.fromEntries(TIPOS.map((t) => [`tipo-${t}`, registro.tipos.includes(t)])),
    ...Object.fromEntries(TIPOS.map((t) => {
      const { pend, maximo } = limiteMaquinas(ctx, { lojaId: registro.lojaId, tipo: t });
      return [`maq-${t}`, String(pend ? maximo : registro.maq[t] ?? maximo)];
    })),
    ...baseCustos(registro.custo, registro.tipos),
    data: registro.data, fim: fimSugerido(registro, d.data ?? registro.data), resp: registro.resp, chamado: registro.chamado, obs: registro.obs,
    tel: telefoneParaNome(ctx, d.resp ?? registro.resp, registro),
  };
}

function Equipamento({ f, loja, tipo, registro }) {
  const marcado = f.valor(`tipo-${tipo}`) === true;
  const outra = abertasDaLoja(f.ctx, loja.id).find((r) => r.id !== registro?.id && r.tipos.includes(tipo));
  const nome = NOME_TIPO[tipo];
  if (!marcado && !tiposDaLoja(loja).includes(tipo)) {
    const motivo = tipo === "C" && !loja.aceitaC ? "não se aplica a esta loja" : "sem quantidade no cadastro";
    return <div className="pvc-j-equip pvc-j-equip-fora">{nome}: {motivo}.</div>;
  }
  if (!marcado && outra) {
    return (
      <div className="pvc-j-equip pvc-j-equip-fora">
        <span>{nome}: já programado para {periodoBr(outra)}.</span>
        <button type="button" className="pvc-btn-link" onClick={() => f.trocarPara({ tipo: "editar", id: outra.id })}>Editar essa programação</button>
      </div>
    );
  }
  const { pend } = limiteMaquinas(f.ctx, { lojaId: loja.id, tipo });
  return (
    <div className={`pvc-j-equip${marcado ? " pvc-j-equip-on" : ""}`}>
      <label className="pvc-j-marcar">
        <input type="checkbox" checked={marcado} onChange={(e) => f.mudar(`tipo-${tipo}`, e.target.checked)} />
        {nome}
      </label>
      <Quantidade
        f={f} lojaId={loja.id} tipo={tipo} minimo={1} disabled={!marcado || !!pend} aceito={registro?.maq[tipo]}
        rotulo="Quantidade de máquinas" texto={() => "máquinas"}
      />
    </div>
  );
}

function OrigemDaData({ f, lojaId, tipos, nova }) {
  const { ctx } = f;
  const s = sugestaoProgramacao(ctx, lojaId, tipos);
  if (!s) return null;
  const data = f.valor("data");
  function usarSugerida() {
    f.setDigitado(({ fim: _fim, ...d }) => ({ ...d, data: s.data }));
    ["data", "fim"].forEach(f.limparErro);
  }
  const semHistorico = s.estados.some((e) => !e.ultima && !e.pend);
  const passou = s.limite && s.limite < ctx.hoje;
  const depois = s.limite && !passou && dataValida(data) && (f.valor("fim") || data) > s.limite;
  const motivoAjuste = s.limite && (feriado(s.limite) ? `feriado (${feriado(s.limite)})` : SEMANA[diaDaSemana(s.limite)]);
  return (
    <div className={`pvc-j-origem pvc-j-largo${passou || depois ? " pvc-j-origem-alerta" : ""}`}>
      <b>De onde vem a data</b>
      {s.estados.map((e) => (
        <div key={e.tipo}>
          {e.pend && <div>{NOME_TIPO[e.tipo]}: {textoParcial(e.pend)}. O prazo continua o do ciclo atual.</div>}
          {e.ultima && <div>{NOME_TIPO[e.tipo]}: última em {dataBr(e.ultima.data)} + {plural(diasEntre(e.ultima.data, e.limite), "dia", "dias")} = <b>{dataBr(e.limite)}</b></div>}
          {!e.ultima && !e.pend && <div>{NOME_TIPO[e.tipo]}: sem histórico. Escolha a data da primeira.</div>}
        </div>
      ))}
      {nova && semHistorico && (
        <div>
          Já sabe a última data?{" "}
          <button type="button" className="pvc-btn-link" onClick={() => f.trocarPara({ tipo: "registrar", lojaId })}>Registrar preventiva já feita</button>
        </div>
      )}
      {passou && <div>O prazo {textoPrazo(diasEntre(ctx.hoje, s.limite))}. Sugestão: próximo dia útil, <b>{dataBr(s.data)}</b>.</div>}
      {!passou && s.limite && s.data !== s.limite && (
        <div>O prazo {dataBr(s.limite)} cai em {motivoAjuste}. Sugestão: {s.data < s.limite ? "dia útil anterior" : "próximo dia útil"}, <b>{dataBr(s.data)}</b>.</div>
      )}
      {s.data && data !== s.data && (
        <button type="button" className="pvc-btn-link" onClick={usarSugerida}>Usar {dataBr(s.data)}</button>
      )}
    </div>
  );
}

export function JanelaProgramacao(props) {
  const { ctx, janela } = props;
  const busca = useRegistro(ctx, janela.id);
  if (janela.tipo === "editar" && !busca.registro) return <JanelaVazia {...props} titulo="Editar programação" texto={SEM_REGISTRO} />;
  return <FormProgramacao {...props} busca={janela.tipo === "editar" ? busca : null} />;
}

function FormProgramacao({ busca, ...props }) {
  const { ctx, janela } = props;
  const registro = busca?.registro ?? null;
  const f = useFormulario(props, (d) => (registro ? baseEditar(ctx, registro, d) : baseNova(ctx, janela, d)));
  const lojaId = f.valor("loja");
  const loja = lojaPorId(ctx, lojaId);
  const tipos = tiposMarcados(f);
  const lojas = ctx.lojas.filter((l) => lojaAtiva(l) || l === loja).sort(porNome);
  const mudouData = registro && mudouPeriodo(f, registro);
  const ultimo = !registro && loja && !("resp" in f.digitado) ? responsavelSugerido(ctx, lojaId, tipos) : null;

  function trocarLoja(id) {
    // Equipamentos, quantidades e custos eram da outra loja.
    f.setDigitado((d) => Object.fromEntries([...Object.entries(d).filter(([c]) => !/^(tipo|maq|custo)-/.test(c)), ["loja", id]]));
    f.mostrarErros([]);
  }

  function enviar() {
    const dados = {
      lojaId, tipos, maq: Object.fromEntries(tipos.map((t) => [t, f.valor(`maq-${t}`)])), custo: lerCustos(f, tipos),
      ...Object.fromEntries(["data", "fim", "resp", "tel", "chamado", "obs"].map((c) => [c, f.valor(c)])),
    };
    f.enviar(registro
      ? editarProgramacao(ctx, registro.id, { ...dados, motivo: f.valor("motivo") })
      : criarProgramacao(ctx, dados, { novoId: f.novoId() }), voltarPara(props));
  }

  return (
    <Moldura
      f={f} titulo={registro ? "Editar programação" : "Nova programação"} onEnviar={enviar}
      acao={registro ? "Salvar alterações" : "Salvar programação"} bloqueio={busca && naoAberta(busca)}
      rodape={registro
        ? <button type="button" className="pvc-btn pvc-btn-perigo" disabled={f.ocupado} onClick={() => f.trocarPara({ tipo: "cancelar", id: registro.id, depois: janela.depois })}>Cancelar programação</button>
        : <Obrigatorio />}
      cancelar={registro ? "Fechar" : "Cancelar"}
    >
      <div className="pvc-j-grade">
        {registro ? <div className="pvc-j-largo"><LinhaDaLoja loja={loja}>Programada para {periodoBr(registro)}.</LinhaDaLoja></div> : (
          <Campo
            f={f} campo="loja" rotulo="Loja" obrig largo
            dica={!loja && <>Não achou a loja? <button type="button" className="pvc-btn-link" onClick={() => f.trocarPara({ tipo: "cadastro" })}>Abrir cadastro de lojas</button></>}
          >
            <select {...atributos(f, "loja")} aria-required="true" value={lojaId} onChange={(e) => trocarLoja(e.target.value)}>
              <option value="">Escolha a loja</option>
              {lojas.map((l) => <option key={l.id} value={l.id} disabled={!!l.pausa}>{l.nome}{l.uf ? ` (${l.uf})` : ""}{l.pausa ? ", pausada" : ""}</option>)}
            </select>
          </Campo>
        )}
        {!registro && loja?.pausa && (
          <div className="pvc-j-largo pvc-aviso">Loja pausada. <button type="button" className="pvc-btn-link" onClick={() => f.trocarPara({ tipo: "reativar", lojaId })}>Reativar loja</button></div>
        )}
        <fieldset className="pvc-j-largo" tabIndex={-1} data-invalido={invalido(f, "tipos") || undefined} aria-describedby="pvc-j-tipos-erro">
          <legend>Equipamentos e quantidade<span className="pvc-j-obrig" aria-hidden="true"> *</span></legend>
          {!loja && <p className="pvc-dica">Escolha a loja para ver as máquinas cadastradas.</p>}
          {loja && (
            <>
              <div className="pvc-j-equips">{TIPOS.map((t) => <Equipamento key={t} f={f} loja={loja} tipo={t} registro={registro} />)}</div>
              {tiposDaLoja(loja).length
                ? <span className="pvc-dica">Quantidade do cadastro da loja. O que não for feito continua pendente.</span>
                : <button type="button" className="pvc-btn-link" onClick={() => f.trocarPara({ tipo: "cadastro", lojaId })}>Preencher as máquinas desta loja</button>}
            </>
          )}
          <Erro f={f} campo="tipos" />
        </fieldset>
        {loja && <OrigemDaData f={f} lojaId={lojaId} tipos={tipos} nova={!registro} />}
        <CamposPeriodo
          f={f} min={inicioMinimo(ctx, registro)} dicas={{ fim: UM_DIA }}
          depois={<AvisosDaData f={f} data={f.valor("data")} fim={f.valor("fim")} resp={f.valor("resp")} lojaId={lojaId} limite={sugestaoProgramacao(ctx, lojaId, tipos)?.limite} />}
        />
        <CampoChamado f={f} lojaId={lojaId} registroId={registro?.id} largo dica="Pode ser vinculado depois." />
        {mudouData && <CampoTexto f={f} campo="motivo" rotulo="Motivo da mudança de data" opcional largo maxLength={500} />}
        <CamposPessoa f={f} obrig dicaResp={ultimo ? `Mesmo da última, em ${dataBr(ultimo.data)}. Pode trocar.` : undefined} />
        <Custos f={f} tipos={tipos} titulo="Custo estimado (R$)" dica="Pode informar na conclusão. Em branco fica como não informado." />
        <CampoObs f={f} />
      </div>
    </Moldura>
  );
}

export function JanelaRemarcar(props) {
  const busca = useRegistro(props.ctx, props.janela.id);
  if (!busca.registro) return <JanelaVazia {...props} titulo="Remarcar preventiva" texto={SEM_REGISTRO} />;
  return <FormRemarcar {...props} busca={busca} />;
}

function FormRemarcar({ busca, ...props }) {
  const { ctx } = props;
  const { registro } = busca;
  const f = useFormulario(props, (d) => ({ data: registro.data, fim: fimSugerido(registro, d.data ?? registro.data) }));
  const s = sugestaoProgramacao(ctx, registro.lojaId, registro.tipos);
  return (
    <Moldura
      f={f} titulo="Remarcar preventiva" largura={560} foco="input" acao="Remarcar" bloqueio={naoAberta(busca)} rodape={<Obrigatorio />}
      onEnviar={() => f.enviar(remarcarProgramacao(ctx, registro.id, { data: f.valor("data"), fim: f.valor("fim"), motivo: f.valor("motivo") }))}
    >
      <LinhaDaLoja loja={lojaPorId(ctx, registro.lojaId)}>
        {nomesTipos(registro.tipos)}, programada para <b>{periodoBr(registro)}</b> com {registro.resp}.
        {s?.limite && ` Prazo: ${dataBr(s.limite)}.`}
      </LinhaDaLoja>
      <div className="pvc-j-grade">
        <CamposPeriodo
          f={f} rotulos={["Novo início", "Novo fim"]} min={inicioMinimo(ctx, registro)} dicas={{ fim: "Acompanha o início. Mude só ele se a data de início não mudou." }}
          depois={mudouPeriodo(f, registro) && <AvisosDaData f={f} data={f.valor("data")} fim={f.valor("fim")} resp={registro.resp} lojaId={registro.lojaId} limite={s?.limite} />}
        />
        <CampoTexto f={f} campo="motivo" rotulo="Motivo da mudança" opcional largo maxLength={500} />
      </div>
    </Moldura>
  );
}

export function JanelaCancelar(props) {
  const { ctx, janela } = props;
  const busca = useRegistro(ctx, janela.id);
  const f = useFormulario(props);
  const { registro } = busca;
  if (!registro) return <JanelaVazia {...props} titulo="Cancelar programação" texto={SEM_REGISTRO} />;
  const pendencia = textoPendencia(ctx, registro.lojaId, registro.tipos);
  return (
    <Moldura
      f={f} titulo="Cancelar programação" largura={520} acao="Cancelar programação" perigo cancelar="Manter" bloqueio={naoAberta(busca)}
      onEnviar={() => f.enviar(cancelarProgramacao(ctx, registro.id), voltarPara(props))}
    >
      <LinhaDaLoja loja={lojaPorId(ctx, registro.lojaId)}>{nomesTipos(registro.tipos)}, {periodoBr(registro)}, {registro.resp}.</LinhaDaLoja>
      <p className="pvc-j-texto">
        A data sai do calendário. {pendencia ? `O restante continua pendente: ${pendencia}.` : "A loja volta para a data prevista, sem programação."}
      </p>
    </Moldura>
  );
}
