// Concluir uma programação, corrigir uma realizada e registrar uma preventiva já feita.
import {
  NOME_TIPO, SEMANA, abertasDaLoja, concluirProgramacao, corrigirRealizada, dataBr, dataValida, diaDaSemana, diasEntre,
  inicioSugerido, limiteMaquinas, lojaAtiva, lojaPorId, nomesTipos, pedeConferencia, periodo, periodoBr, previaConclusao, registrarFeita, telefoneParaNome,
  textoParcial, textoPrazo, tiposDaLoja,
} from "../../lib/preventivaClima.js";
import {
  Campo, CampoChamado, CampoObs, CamposPeriodo, CamposPessoa, Custos, Erro, JanelaVazia, Moldura, Obrigatorio,
  Quantidade, atributos, baseCustos, invalido, lerCustos, useFormulario, useRegistro,
} from "./JanelaBase.jsx";
import { FECHADA_FORA, LinhaDaLoja } from "./JanelaProgramacao.jsx";

const TEXTOS = {
  concluir: { titulo: "Concluir preventiva", acao: "Concluir preventiva", status: "programada", fora: FECHADA_FORA },
  corrigir: { titulo: "Corrigir preventiva realizada", acao: "Salvar correção", status: "realizada", fora: "Esta preventiva não está mais como realizada." },
  registrar: { titulo: "Registrar preventiva já feita", acao: "Registrar" },
};

function montarBase(ctx, { tipo, lojaId: lojaInicial }, registro, d) {
  const lojaId = registro?.lojaId ?? d.loja ?? String(lojaInicial ?? "");
  const loja = lojaPorId(ctx, lojaId);
  const base = { loja: lojaId };
  if (tipo === "corrigir") base.data = registro.data;
  if (tipo === "concluir") {
    // Chamado fechado: o dia do fechamento é a melhor pista. Programação vencida: melhor perguntar.
    const fechado = pedeConferencia(ctx, registro) ? ctx.chamados[registro.chamado].fechadoEm.slice(0, 10) : "";
    base.data = fechado && fechado <= ctx.hoje ? fechado : periodo(registro).fim < ctx.hoje ? "" : ctx.hoje;
  }
  const data = d.data ?? base.data;
  base.inicio = inicioSugerido(registro, data);
  for (const t of registro?.tipos ?? (loja ? tiposDaLoja(loja) : [])) {
    const { pend, maximo } = limiteMaquinas(ctx, { lojaId, tipo: t, registroId: registro?.id, data });
    const doRegistro = tipo === "corrigir" ? registro.maq[t] : Math.min(registro?.maq[t] ?? maximo, maximo);
    base[`maq-${t}`] = String(pend ? pend.faltam : doRegistro);
  }
  if (registro) {
    Object.assign(base, baseCustos(registro.custo, registro.tipos), {
      resp: registro.resp, tel: registro.tel, chamado: registro.chamado, obs: registro.obs,
    });
  }
  if ("resp" in d) base.tel = telefoneParaNome(ctx, d.resp, registro);
  return base;
}

function quemSegue(prog) {
  if (!prog) return "continua pendente, sem nova data";
  return `continua programado para ${periodoBr(prog)}${prog.resp ? ` com ${prog.resp}` : ""}`;
}

function Previa({ ctx, registroId, lojaId, data, maq }) {
  const { erros, tipos } = previaConclusao(ctx, { registroId, lojaId, data, maq });
  if (erros.length) {
    return <>{data ? "Corrija a data e as quantidades" : "Informe o dia em que terminou"} para calcular a próxima preventiva.</>;
  }
  const completas = tipos.filter((t) => t.situacao === "completa");
  const datas = [...new Set(completas.map((t) => t.proxima))].sort();
  return (
    <>
      {datas.length > 0 ? "Próxima preventiva" : "Sem nova data por enquanto."}
      {datas.map((proxima) => {
        const doDia = completas.filter((t) => t.proxima === proxima);
        const marcada = doDia.find((t) => t.prog)?.prog;
        return (
          <div key={proxima}>
            <strong className="pvc-j-grande">{dataBr(proxima)}</strong>{" "}
            <span className="pvc-dica">
              {nomesTipos(doDia.map((t) => t.tipo))}, {SEMANA[diaDaSemana(proxima)]}, {textoPrazo(diasEntre(ctx.hoje, proxima))}.
              {marcada ? ` Já há programação para ${periodoBr(marcada)}.` : " Entra no calendário como prevista, para você programar."}
            </span>
          </div>
        );
      })}
      {tipos.filter((t) => t.situacao === "parcial").map((t) => (
        <div key={t.tipo}>
          <b className="pvc-critico">{NOME_TIPO[t.tipo]}: {textoParcial(t.pend)}.</b> O restante {quemSegue(t.prog)}. A próxima só é calculada quando completar.
        </div>
      ))}
      {tipos.filter((t) => t.situacao === "nao-atendida").map((t) => (
        <div key={t.tipo}><b>{NOME_TIPO[t.tipo]}</b> não atendido, {quemSegue(t.prog)}.</div>
      ))}
    </>
  );
}

export function JanelaConclusao(props) {
  const { ctx, janela } = props;
  const busca = useRegistro(ctx, janela.id);
  const novo = janela.tipo === "registrar";
  if (!novo && !busca.registro) {
    return <JanelaVazia {...props} titulo={TEXTOS[janela.tipo].titulo} texto="Preventiva não encontrada. Atualize a tela." />;
  }
  return <FormConclusao {...props} busca={novo ? null : busca} />;
}

function FormConclusao({ busca, ...props }) {
  const { ctx, janela } = props;
  const { tipo } = janela;
  const textos = TEXTOS[tipo];
  const registro = busca?.registro ?? null;
  const f = useFormulario(props, (d) => montarBase(ctx, janela, registro, d));
  const lojaId = f.valor("loja");
  const loja = lojaPorId(ctx, lojaId);
  const tipos = registro?.tipos ?? (loja ? tiposDaLoja(loja) : []);
  const data = f.valor("data");
  const maq = Object.fromEntries(tipos.map((t) => [t, f.valor(`maq-${t}`)]));
  const atendidos = tipos.filter((t) => Number(maq[t]) > 0);
  const bloqueio = busca && (!busca.existe || registro.status !== textos.status) ? textos.fora : "";
  const abertas = tipo === "registrar" && loja ? abertasDaLoja(ctx, lojaId) : [];
  const lojas = ctx.lojas.filter((l) => lojaAtiva(l) || l === loja).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));

  function trocarLoja(id) {
    f.setDigitado((d) => Object.fromEntries([...Object.entries(d).filter(([c]) => !/^(maq|custo)-/.test(c)), ["loja", id]]));
    f.mostrarErros([]);
  }

  function enviar() {
    const dados = {
      inicio: f.valor("inicio"), data, maq, custo: lerCustos(f, atendidos),
      ...Object.fromEntries(["resp", "tel", "chamado", "obs"].map((c) => [c, f.valor(c)])),
    };
    const operacoes = {
      concluir: () => concluirProgramacao(ctx, registro.id, dados, { novoId: f.novoId() }),
      corrigir: () => corrigirRealizada(ctx, registro.id, dados),
      registrar: () => registrarFeita(ctx, { ...dados, lojaId }, { novoId: f.novoId() }),
    };
    f.enviar(operacoes[tipo]());
  }

  const dicaData = {
    concluir: registro && pedeConferencia(ctx, registro)
      ? "Sugerida pelo fechamento do chamado no Desk. Pode alterar."
      : registro && periodo(registro).fim < ctx.hoje && "A data programada já passou. Informe o dia em que terminou.",
    registrar: "O dia em que a última terminou.",
  }[tipo];

  return (
    <Moldura f={f} titulo={textos.titulo} acao={textos.acao} onEnviar={enviar} bloqueio={bloqueio} rodape={<Obrigatorio />}>
      {registro && (
        <LinhaDaLoja loja={loja}>
          {tipo === "corrigir" ? "Realizada em" : "Programada para"} {periodoBr(registro)}{registro.resp && `, ${registro.resp}`}{registro.tel && `, ${registro.tel}`}.
        </LinhaDaLoja>
      )}
      <div className="pvc-j-grade">
        {!registro && (
          <Campo f={f} campo="loja" rotulo="Loja" obrig largo dica="Serve para o sistema saber de onde contar a próxima.">
            <select {...atributos(f, "loja")} aria-required="true" value={lojaId} onChange={(e) => trocarLoja(e.target.value)}>
              <option value="">Escolha a loja</option>
              {lojas.map((l) => <option key={l.id} value={l.id}>{l.nome}{l.uf ? ` (${l.uf})` : ""}</option>)}
            </select>
          </Campo>
        )}
        {abertas.map((r) => (
          <div className="pvc-j-largo pvc-aviso" key={r.id}>
            Esta loja tem {nomesTipos(r.tipos).toLowerCase()} programado para {periodoBr(r)}. Se foi essa visita,{" "}
            <button type="button" className="pvc-btn-link" onClick={() => f.trocarPara({ tipo: "concluir", id: r.id })}>conclua a programação</button>.
          </div>
        ))}
        <CamposPeriodo
          f={f} inicio="inicio" fim="data" rotulos={["Início da execução", "Fim da execução"]} max={ctx.hoje}
          dicas={{ inicio: "Se foi um dia só, deixe igual ao fim.", fim: <>{dicaData} A próxima conta a partir do fim.</> }}
        />
        <fieldset className="pvc-j-largo" tabIndex={-1} data-invalido={invalido(f, "maqs") || undefined} aria-describedby="pvc-j-maqs-erro">
          <legend>Máquinas atendidas<span className="pvc-j-obrig" aria-hidden="true"> *</span></legend>
          {!loja && <p className="pvc-dica">Escolha a loja para ver as máquinas cadastradas.</p>}
          {loja && !tipos.length && (
            <button type="button" className="pvc-btn-link" onClick={() => f.trocarPara({ tipo: "cadastro", lojaId })}>Preencher as máquinas desta loja</button>
          )}
          {tipos.map((t) => (
            <Quantidade
              key={t} f={f} lojaId={lojaId} tipo={t} registroId={registro?.id} data={dataValida(data) ? data : null} rotulo="Máquinas atendidas"
              texto={({ maximo }) => `${NOME_TIPO[t]} (até ${maximo})`}
            />
          ))}
          <span className="pvc-dica">{tipos.length > 1 && "Use 0 se um tipo não foi atendido. "}Se fez só parte, o restante continua pendente.</span>
          <Erro f={f} campo="maqs" />
        </fieldset>
        {(!registro || loja) && tipos.length > 0 && (
          <div className="pvc-j-previa pvc-j-largo" aria-live="polite">
            {bloqueio ? "Atualize a tela para ver a situação desta preventiva." : <Previa ctx={ctx} registroId={registro?.id} lojaId={lojaId} data={data} maq={maq} />}
          </div>
        )}
        <CamposPessoa f={f} />
        <Custos f={f} tipos={tipos} atendidos={atendidos} titulo="Custo real (R$)" dica="Mão de obra e material. Em branco fica como não informado. Use 0,00 se não houve cobrança." />
        <CampoChamado f={f} lojaId={lojaId} registroId={registro?.id} largo />
        <CampoObs f={f} />
      </div>
    </Moldura>
  );
}
