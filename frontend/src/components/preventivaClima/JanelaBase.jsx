// Peças comuns às janelas da Preventiva Climatização: estado do formulário, gravação, moldura e campos.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Modal } from "../Modal.jsx";
import { fetchChamadoPreventivaClima } from "../../api.js";
import {
  NOME_TIPO, SEMANA, avisosChamado, avisosData, dataBr, dataValida, diaDaSemana, diasEntre, formatarReais,
  lerReais, limiteMaquinas, lojaPorId, mascararTelefone, novoUuid, plural, registroPorId, responsaveis, salvarCadastro,
  somaCusto, textoCampoReais, textoParcial, textoPrazo, vincularChamado,
} from "../../lib/preventivaClima.js";

const SEM_CONEXAO = "Não foi possível falar com o servidor. Verifique a conexão e tente de novo.";
const DATA_MAXIMA = "2100-12-31";
export const idCampo = (campo) => `pvc-j-${campo}`;

// Erro da API já vem em português e com `status`; o resto (rede, resposta que não é JSON) não.
const mensagemDaFalha = (erro) => (erro?.status ? erro.message : SEM_CONEXAO);

// Um campo alterado também resolve o erro do grupo a que pertence.
const GRUPO_DO_CAMPO = [["maq-", "maqs"], ["tipo-", "tipos"], ["sel-", "itens"]];
const grupoDe = (campo) => GRUPO_DO_CAMPO.find(([prefixo]) => campo.startsWith(prefixo))?.[1];

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// As operações de edição devolvem o registro inteiro mesmo sem mudança; gravar assim só subiria a versão.
function nadaMudou(ctx, corpo) {
  const { config, lojas = [], registros = [] } = corpo;
  return !lojas.length && (!config || igual({ C: config.C, A: config.A }, { C: ctx.config?.C, A: ctx.config?.A })) &&
    registros.every((r) => igual(r, registroPorId(ctx, r.id)));
}

// Estado de uma janela. `montarBase(digitado)` devolve os valores que o sistema sugere ou já tem; o que
// a pessoa digita fica à parte, por cima. Assim, "Atualizar" depois de um conflito traz os dados novos
// sem apagar o que foi digitado e sem devolver ao servidor valores antigos que ninguém tocou.
export function useFormulario({ ctx, salvar, onFechar, onAbrir, onAtualizar }, montarBase = () => ({})) {
  const [digitado, setDigitado] = useState({});
  const [erros, setErros] = useState([]);
  const [tentativa, setTentativa] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [falha, setFalha] = useState(null); // { texto, conflito }
  const [aviso, setAviso] = useState("");
  const [saida, setSaida] = useState(null); // ação que espera a confirmação de descarte
  const trava = useRef(false); // o estado só muda no próximo render: dois cliques seguidos passariam
  const ids = useRef([]);

  const base = montarBase(digitado);
  const valor = (campo) => (campo in digitado ? digitado[campo] : base[campo]) ?? "";
  const sujo = Object.keys(digitado).some((campo) => digitado[campo] !== (base[campo] ?? ""));
  const ocupado = salvando || atualizando;
  // Se a resposta de uma gravação se perdeu, os ids que ela criou aparecem depois de atualizar.
  const jaGravado = !ocupado && ids.current.some((id) => registroPorId(ctx, id));

  const limparErro = useCallback((campo) => {
    setErros((atuais) => {
      const restantes = atuais.filter((e) => e.campo !== campo && e.campo !== grupoDe(campo));
      return restantes.length === atuais.length ? atuais : restantes;
    });
  }, []);
  const mudar = useCallback((campo, novo) => {
    setDigitado((atual) => ({ ...atual, [campo]: novo }));
    limparErro(campo);
  }, [limparErro]);

  function mostrarErros(lista) {
    setAviso("");
    setErros(lista);
    if (lista.length) setTentativa((n) => n + 1);
    return !lista.length;
  }

  // Mesmos ids em toda nova tentativa: repetir depois de uma queda de rede não duplica a preventiva.
  function novoId() {
    let i = 0;
    return () => (ids.current[i++] ??= novoUuid());
  }

  // Grava sem fechar; devolve se deu certo. `depois` roda antes de liberar os botões.
  async function gravar(corpo, depois) {
    if (trava.current) return false;
    trava.current = true;
    setSalvando(true);
    setFalha(null);
    setAviso("");
    try {
      await salvar(corpo);
      depois?.();
      return true;
    } catch (erro) {
      setFalha({ texto: mensagemDaFalha(erro), conflito: erro?.status === 409 });
      return false;
    } finally {
      trava.current = false;
      setSalvando(false);
    }
  }

  // Recebe o resultado de uma operação da lib. Sem `aoSalvar`, a janela fecha.
  async function enviar(resultado, aoSalvar = onFechar) {
    if (trava.current || !mostrarErros(resultado.erros)) return;
    if (nadaMudou(ctx, resultado.corpo)) aoSalvar();
    else await gravar(resultado.corpo, aoSalvar);
  }

  async function atualizar() {
    if (trava.current) return;
    trava.current = true;
    setAtualizando(true);
    try {
      await onAtualizar();
      setFalha(null);
      setErros([]);
      setAviso("Dados atualizados. O que você digitou continua aqui: confira e salve de novo.");
    } catch (erro) {
      setFalha({ texto: `Não foi possível atualizar. ${mensagemDaFalha(erro)}`, conflito: true });
    } finally {
      trava.current = false;
      setAtualizando(false);
    }
  }

  function sair(acao) {
    if (trava.current || saida) return;
    if (sujo && !jaGravado) setSaida(() => acao);
    else acao();
  }

  return {
    ctx, digitado, setDigitado, valor, mudar, sujo, erros, limparErro, mostrarErros, tentativa, novoId,
    enviar, gravar, atualizar, ocupado, salvando, atualizando, falha, aviso, jaGravado,
    saida, setSaida, sair, fechar: () => sair(onFechar), trocarPara: (janela) => sair(() => onAbrir(janela)),
  };
}

// Mantém na tela o último registro conhecido se ele sumir depois de atualizar (cancelado em outra tela).
export function useRegistro(ctx, id) {
  const ultimo = useRef(null);
  const atual = registroPorId(ctx, id);
  if (atual) ultimo.current = atual;
  return { registro: ultimo.current, existe: !!atual };
}

/* ═════════════════════════════════ Moldura ═════════════════════════════════ */

const FOCAVEIS = "button, input, select, textarea, a[href], summary, [tabindex='0']";
const focaveis = (raiz) => [...raiz.querySelectorAll(FOCAVEIS)].filter((el) => !el.disabled && el.offsetParent !== null);

function focarPrimeiroErro(raiz) {
  const alvo = raiz.querySelector("[data-invalido='true']");
  if (!alvo) return raiz.querySelector(".pvc-j-recados")?.focus();
  const campo = alvo.matches("fieldset, div") ? focaveis(alvo)[0] ?? alvo : alvo;
  campo.focus();
  campo.scrollIntoView({ block: "center" });
}

// `rodape`: conteúdo à esquerda. `bloqueio`: motivo para não poder salvar. Sem `acao`, só há "Fechar".
export function Moldura({ f, titulo, largura = 720, foco, onVoltar, onEnviar, acao, perigo, cancelar = "Cancelar", bloqueio, rodape, children }) {
  const raiz = useRef(null);
  const antesDaPergunta = useRef(null);
  const inicioDoClique = useRef(null);
  const [orfaos, setOrfaos] = useState([]);
  const impedido = bloqueio || (f.jaGravado && "Esta gravação já tinha sido concluída antes. Feche e confira na tela.");

  useEffect(() => {
    const tituloEl = raiz.current.querySelector(".modal-header h2");
    tituloEl.tabIndex = -1;
    ((foco && raiz.current.querySelector(foco)) || tituloEl).focus();
  }, []); // eslint-disable-line

  // Erro sem campo na tela aparece no recado, para nunca ficar invisível.
  useLayoutEffect(() => {
    setOrfaos(f.erros.filter((e) => !raiz.current.querySelector(`[data-erro="${CSS.escape(e.campo)}"]`)).map((e) => e.mensagem));
  }, [f.erros]);
  useEffect(() => {
    if (f.erros.length) focarPrimeiroErro(raiz.current);
  }, [f.tentativa]);
  useEffect(() => {
    if (f.falha || f.aviso) raiz.current.querySelector(".pvc-j-recados")?.focus();
  }, [f.falha, f.aviso]);

  const perguntando = !!f.saida;
  useEffect(() => {
    if (perguntando) {
      antesDaPergunta.current = document.activeElement;
      raiz.current.querySelector("[data-continuar]").focus();
    } else if (antesDaPergunta.current) {
      antesDaPergunta.current.focus();
      antesDaPergunta.current = null;
    }
  }, [perguntando]);

  const { setSaida } = f;
  useEffect(() => {
    function aoTeclar(e) {
      // Esc na pergunta volta a editar; sem isso, chegaria ao Modal como novo pedido de fechar.
      if (e.key === "Escape" && perguntando) {
        e.stopImmediatePropagation();
        setSaida(null);
      }
      if (e.key !== "Tab") return;
      const lista = focaveis(raiz.current);
      if (!lista.length) return;
      const ativo = document.activeElement;
      const fora = !raiz.current.contains(ativo);
      const naPonta = e.shiftKey ? ativo === lista[0] || !lista.includes(ativo) : ativo === lista.at(-1);
      if (!fora && !naPonta) return;
      e.preventDefault();
      (e.shiftKey ? lista.at(-1) : lista[0]).focus();
    }
    document.addEventListener("keydown", aoTeclar, true);
    return () => document.removeEventListener("keydown", aoTeclar, true);
  }, [perguntando, setSaida]);

  function aoEnviar(e) {
    e.preventDefault();
    if (!f.ocupado && !impedido && !perguntando) onEnviar?.();
  }

  // Selecionar texto e soltar o mouse fora da janela conta como clique no fundo: não é pedido de fechar.
  function aoClicar(e) {
    if (e.target.matches(".modal-backdrop") && inicioDoClique.current !== e.target) e.stopPropagation();
  }

  return (
    <div
      ref={raiz} className="pvc-j-raiz" role="dialog" aria-modal="true" aria-label={titulo} style={{ "--pvc-j-largura": `${largura}px` }}
      onMouseDownCapture={(e) => (inicioDoClique.current = e.target)} onClickCapture={aoClicar}
    >
      <Modal title={titulo} onClose={f.fechar} onBack={onVoltar && !f.ocupado ? onVoltar : undefined}>
        <form className="pvc-j-form" noValidate onSubmit={aoEnviar} aria-busy={f.ocupado}>
          <div className="pvc-j-corpo">{children}</div>
          <div className="pvc-j-recados" tabIndex={-1} role="alert">
            {impedido && <p className="pvc-j-recado">{impedido}</p>}
            {f.falha && (
              <div className="pvc-j-recado pvc-j-recado-erro">
                <span>{f.falha.texto} O que você digitou continua aqui.</span>
                {f.falha.conflito && (
                  <button type="button" className="pvc-btn" onClick={f.atualizar} disabled={f.ocupado}>
                    {f.atualizando ? "Atualizando..." : "Atualizar"}
                  </button>
                )}
              </div>
            )}
            {f.aviso && !impedido && <p className="pvc-j-recado pvc-j-recado-ok">{f.aviso}</p>}
            {f.erros.length > 0 && (
              <div className="pvc-j-recado pvc-j-recado-erro">
                <span>
                  {orfaos.length < f.erros.length && `Corrija ${plural(f.erros.length - orfaos.length, "campo", "campos")} para salvar. `}
                  {orfaos.join(" ")}
                </span>
              </div>
            )}
          </div>
          {perguntando ? (
            <div className="pvc-j-rodape">
              <b className="pvc-j-esq" role="alert">Descartar o que foi digitado?</b>
              <button type="button" className="pvc-btn" data-continuar onClick={() => setSaida(null)}>Continuar editando</button>
              <button type="button" className="pvc-btn pvc-btn-perigo" onClick={f.saida}>Descartar</button>
            </div>
          ) : (
            <div className="pvc-j-rodape">
              <div className="pvc-j-esq">{rodape}</div>
              <button type="button" className="pvc-btn" onClick={f.fechar} disabled={f.ocupado}>{acao ? cancelar : "Fechar"}</button>
              {acao && (
                <button type="submit" className={`pvc-btn ${perigo ? "pvc-btn-perigo" : "pvc-btn-primario"}`} disabled={f.ocupado || !!impedido}>
                  {f.salvando ? "Salvando..." : acao}
                </button>
              )}
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}

export const Obrigatorio = () => <span className="pvc-meta"><span className="pvc-j-obrig">*</span> obrigatório</span>;

// Para janela aberta sobre algo que não existe mais.
export function JanelaVazia({ titulo, texto, ...props }) {
  const f = useFormulario(props);
  return <Moldura f={f} titulo={titulo} largura={480}><p className="pvc-j-texto">{texto}</p></Moldura>;
}

// Enter numa tabela vai para o próximo campo; nunca salva.
export function enterVaiAoProximo(e) {
  if (e.key !== "Enter" || !e.target.matches("input")) return;
  e.preventDefault();
  const campos = [...e.currentTarget.querySelectorAll("input")].filter((el) => !el.disabled && el.offsetParent !== null);
  campos[campos.indexOf(e.target) + 1]?.focus();
}

/* ═════════════════════════════════ Campos ═════════════════════════════════ */

export function Erro({ f, campo }) {
  const mensagem = f.erros.find((e) => e.campo === campo)?.mensagem;
  return <span className="pvc-erro pvc-j-erro" id={`${idCampo(campo)}-erro`} data-erro={campo}>{mensagem}</span>;
}

export const invalido = (f, campo) => f.erros.some((e) => e.campo === campo);

export const atributos = (f, campo) => ({
  id: idCampo(campo),
  "aria-describedby": `${idCampo(campo)}-dica ${idCampo(campo)}-erro`,
  "aria-invalid": invalido(f, campo) || undefined,
  "data-invalido": invalido(f, campo) || undefined,
});

export function Campo({ f, campo, rotulo, obrig, opcional, dica, largo, children, depois }) {
  return (
    <div className={`pvc-campo pvc-j-campo${largo ? " pvc-j-largo" : ""}`}>
      <label htmlFor={idCampo(campo)}>
        {rotulo}
        {obrig && <span className="pvc-j-obrig" aria-hidden="true"> *</span>}
        {opcional && <span className="pvc-j-opc"> (opcional)</span>}
      </label>
      {children}
      <span className="pvc-dica" id={`${idCampo(campo)}-dica`}>{dica}</span>
      <Erro f={f} campo={campo} />
      {depois}
    </div>
  );
}

export function CampoTexto({ f, campo, linhas, maxLength, entrada = {}, aoMudar, ...resto }) {
  const props = {
    ...atributos(f, campo), value: f.valor(campo), maxLength, autoComplete: "off", "aria-required": resto.obrig || undefined,
    onChange: (e) => (aoMudar ? aoMudar(e.target.value) : f.mudar(campo, e.target.value)), ...entrada,
  };
  return <Campo f={f} campo={campo} {...resto}>{linhas ? <textarea rows={linhas} {...props} /> : <input {...props} />}</Campo>;
}

export const CampoObs = ({ f }) => <CampoTexto f={f} campo="obs" rotulo="Observação" opcional largo linhas={3} maxLength={1000} />;

export function CampoData({ f, campo = "data", min, max = DATA_MAXIMA, dica, ...resto }) {
  const data = f.valor(campo);
  const quando = dataValida(data)
    ? `${SEMANA[diaDaSemana(data)]}, ${data < f.ctx.hoje ? `há ${plural(diasEntre(data, f.ctx.hoje), "dia", "dias")}` : textoPrazo(diasEntre(f.ctx.hoje, data))}. `
    : "";
  return <CampoTexto f={f} campo={campo} entrada={{ type: "date", min, max }} dica={<>{quando}{dica}</>} {...resto} />;
}

// Início e fim. "data" é o campo que manda; o outro é sugerido a partir dele.
// Digitar "28" passa por "2": nada pode ser descartado, nem o `min` do campo em foco mudar, a cada
// tecla (o Chrome reinicia o campo e grava dia 8). O `min` do fim só segue o início quando o início
// não depende dele. O que a pessoa digitou nunca é trocado: fim antes do início dá erro ao salvar.
export function CamposPeriodo({ f, inicio = "data", fim = "fim", rotulos = ["Início", "Fim"], min, max, opcional, dicas = {}, depois }) {
  const [de, ate] = [f.valor(inicio), f.valor(fim)];
  const dias = dataValida(de) && dataValida(ate) && ate >= de ? diasEntre(de, ate) + 1 : 0;
  const inicioManda = inicio === "data";
  function mudarPrincipal(nova) {
    f.setDigitado((d) => ({ ...d, data: nova }));
    f.limparErro("data");
    f.limparErro(inicioManda ? fim : inicio);
  }
  const campo = (nome, i) => ({
    f, campo: nome, rotulo: rotulos[i], opcional: opcional && nome === "data", obrig: !opcional && nome === "data",
    ...(nome === "data" ? { aoMudar: mudarPrincipal } : {}),
  });
  return (
    <>
      <CampoData {...campo(inicio, 0)} min={min} max={max} dica={dicas.inicio} />
      <CampoData
        {...campo(fim, 1)} min={inicioManda && dataValida(de) ? de : min} max={max} depois={depois}
        dica={<>{dias > 1 && <b>{dias} dias. </b>}{dicas.fim}</>}
      />
    </>
  );
}

const Alerta = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M8 1.5 15 14H1z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M8 6v4M8 11.6v.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

// Avisos informam e nunca impedem de salvar.
export function Avisos({ avisos }) {
  return (
    <div role="status">
      {avisos.length > 0 && (
        <ul className="pvc-aviso pvc-j-avisos">
          {avisos.map((a) => <li key={a.texto}><Alerta /><span>{a.texto}</span></li>)}
        </ul>
      )}
    </div>
  );
}

export const AvisosDaData = ({ f, ...dados }) => <Avisos avisos={avisosData(f.ctx, dados)} />;

function lerTelefone(e) {
  const { value, selectionStart } = e.target;
  const apagando = e.nativeEvent.inputType?.startsWith("delete");
  return apagando || selectionStart !== value.length ? value : mascararTelefone(value);
}

export function CamposPessoa({ f, obrig, rotulo = "Responsável", dicaResp, dicaTel }) {
  const pessoas = responsaveis(f.ctx);
  function mudarResp(nome) {
    // Telefone apagado volta a ser sugerido quando a pessoa muda.
    f.setDigitado((d) => {
      const { tel, ...resto } = d;
      return { ...resto, resp: nome, ...(tel ? { tel } : {}) };
    });
    f.limparErro("resp");
    f.limparErro("tel");
  }
  return (
    <>
      <CampoTexto
        f={f} campo="resp" rotulo={rotulo} obrig={obrig} opcional={!obrig} maxLength={120} aoMudar={mudarResp}
        entrada={{ list: "pvc-j-pessoas" }} dica={dicaResp ?? "Digite ou escolha da lista."}
        depois={<datalist id="pvc-j-pessoas">{pessoas.map((p) => <option key={p.nome} value={p.nome} />)}</datalist>}
      />
      <CampoTexto
        f={f} campo="tel" rotulo="Telefone do responsável" obrig={obrig} opcional={!obrig} maxLength={40}
        entrada={{ type: "tel", placeholder: "(00) 90000-0000", onChange: (e) => f.mudar("tel", lerTelefone(e)) }}
        dica={dicaTel ?? "Preenche sozinho se já for conhecido."}
      />
    </>
  );
}

/* ═════════════════════════════════ Custos ═════════════════════════════════ */

const PARTES = [["mo", "Mão de obra"], ["mat", "Material"]];

export const baseCustos = (custo, tipos) =>
  Object.fromEntries(tipos.flatMap((t) => PARTES.map(([p]) => [`custo-${t}-${p}`, textoCampoReais(custo?.[t]?.[p])])));

export const lerCustos = (f, tipos) =>
  Object.fromEntries(tipos.map((t) => [t, { mo: f.valor(`custo-${t}-mo`), mat: f.valor(`custo-${t}-mat`) }]));

function Soma({ custo, tipos }) {
  const soma = somaCusto(custo, tipos);
  if (soma.nada) return <small>não informado</small>;
  return <>{formatarReais(soma.total)}{soma.parcial && <small>parcial, {soma.faltam === 1 ? "falta 1 campo" : `faltam ${soma.faltam} campos`}</small>}</>;
}

export function Custos({ f, tipos, atendidos = tipos, titulo, dica }) {
  const lido = (texto) => {
    const n = lerReais(texto);
    return Number.isFinite(n) ? n : null;
  };
  const custo = Object.fromEntries(atendidos.map((t) => [t, { mo: lido(f.valor(`custo-${t}-mo`)), mat: lido(f.valor(`custo-${t}-mat`)) }]));
  function arrumar(campo) {
    const n = lido(f.valor(campo));
    if (campo in f.digitado && n !== null) f.mudar(campo, textoCampoReais(n));
  }
  return (
    <fieldset className="pvc-j-largo">
      <legend>{titulo}<span className="pvc-j-opc"> (opcional)</span></legend>
      {!tipos.length ? <p className="pvc-dica">Marque um equipamento para informar o custo.</p> : (
        <div className="pvc-j-custos">
          {tipos.map((t) => (
            <div className="pvc-j-custos-linha" key={t}>
              <b>{NOME_TIPO[t]}</b>
              {!atendidos.includes(t) ? <span className="pvc-j-custos-fora">Não atendido nesta visita, sem custo.</span> : (
                <>
                  {PARTES.map(([p, rotulo]) => {
                    const campo = `custo-${t}-${p}`;
                    return (
                      <CampoTexto
                        key={p} f={f} campo={campo} rotulo={<>{rotulo}<span className="pvc-sr">, {NOME_TIPO[t]}</span></>}
                        entrada={{ inputMode: "decimal", placeholder: "em branco", onBlur: () => arrumar(campo) }}
                      />
                    );
                  })}
                  <div className="pvc-j-custos-sub"><Soma custo={custo} tipos={[t]} /></div>
                </>
              )}
            </div>
          ))}
          <div className="pvc-j-custos-total"><b>Total da preventiva</b><div aria-live="polite"><Soma custo={custo} tipos={atendidos} /></div></div>
        </div>
      )}
      <span className="pvc-dica">{dica}</span>
    </fieldset>
  );
}

/* ═══════════════════════════ Quantidade e cadastro ═══════════════════════════ */

// Quantidade acima do cadastro: corrige o cadastro aqui mesmo, sem perder o que já foi digitado.
function CorrigirCadastro({ f, loja, tipo, quantidade }) {
  const [aberto, setAberto] = useState(false);
  const [novo, setNovo] = useState("");
  const [erro, setErro] = useState("");
  const id = idCampo(`cadastro-${tipo}`);

  async function gravar() {
    const { erros, corpo } = salvarCadastro(f.ctx, [{ id: loja.id, maq: { [tipo]: novo } }]);
    setErro(erros.map((e) => e.mensagem).join(" "));
    if (erros.length) return;
    if (!corpo.lojas || (await f.gravar(corpo))) {
      f.limparErro(`maq-${tipo}`);
      setAberto(false);
      document.getElementById(idCampo(`maq-${tipo}`))?.focus();
    }
  }

  if (!aberto) {
    return (
      <button type="button" className="pvc-btn-link" onClick={() => { setNovo(String(quantidade)); setAberto(true); }}>
        Corrigir cadastro da loja
      </button>
    );
  }
  return (
    <div className="pvc-j-cadastro-rapido">
      <label htmlFor={id}>{NOME_TIPO[tipo]} no cadastro da loja</label>
      <input
        id={id} type="number" min="1" max="999" inputMode="numeric" autoFocus value={novo} aria-describedby={`${id}-erro`}
        onChange={(e) => setNovo(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); gravar(); } }}
      />
      <button type="button" className="pvc-btn" onClick={gravar} disabled={f.ocupado}>Salvar no cadastro</button>
      <button type="button" className="pvc-btn-link" onClick={() => setAberto(false)}>Desistir</button>
      <span className="pvc-erro pvc-j-erro" id={`${id}-erro`} role="alert">{erro}</span>
    </div>
  );
}

// `aceito`: quantidade já gravada na programação, que continua valendo mesmo acima do cadastro.
export function Quantidade({ f, lojaId, tipo, registroId, data, minimo = 0, aceito, disabled, rotulo, texto }) {
  const campo = `maq-${tipo}`;
  const loja = lojaPorId(f.ctx, lojaId);
  const limite = limiteMaquinas(f.ctx, { lojaId, tipo, registroId, data });
  const n = Number(f.valor(campo));
  const acima = !disabled && n > limite.maximo && n !== aceito;
  return (
    <div className="pvc-j-qtd">
      <div className="pvc-j-qtd-linha">
        <input
          {...atributos(f, campo)} type="number" min={minimo} max={limite.maximo} inputMode="numeric" disabled={disabled}
          aria-label={`${rotulo}, ${NOME_TIPO[tipo]}`} value={f.valor(campo)} onChange={(e) => f.mudar(campo, e.target.value)}
        />
        <span id={`${idCampo(campo)}-dica`}>{texto(limite)}</span>
      </div>
      {limite.pend && <span className="pvc-j-parcial">{textoParcial(limite.pend)}</span>}
      <Erro f={f} campo={campo} />
      {acima && !invalido(f, campo) && <span className="pvc-erro" role="status">Acima do máximo, que é {limite.maximo}.</span>}
      {acima && !limite.pend && loja && <CorrigirCadastro f={f} loja={loja} tipo={tipo} quantidade={n} />}
    </div>
  );
}

/* ═════════════════════════════ Chamado do Desk ═════════════════════════════ */

// A regra do formato é a da lib.
const erroDoFormato = (cod) => vincularChamado({ registros: [{ id: "x" }] }, "x", cod).erros[0];

export function DadosChamado({ info }) {
  if (!info?.encontrado) return null;
  const partes = [
    info.status, info.abertura && `aberto em ${dataBr(info.abertura)}`, info.fechadoEm && `fechado em ${dataBr(info.fechadoEm)}`, info.cliente,
  ];
  return <span className="pvc-dica">No Desk: {partes.filter(Boolean).join(", ")}.</span>;
}

// Consulta só para avisar. Desk fora do ar, chamado inexistente ou de outra loja não impedem de salvar.
export function CampoChamado({ f, lojaId, registroId, obrig, dica, largo }) {
  const [consulta, setConsulta] = useState(null); // { cod, situacao: "buscando" | "ok" | "falhou", info }
  const pedido = useRef(0);
  const cod = String(f.valor("chamado")).trim();
  const atual = consulta?.cod === cod ? consulta : null;
  const info = atual?.info ?? f.ctx.chamados?.[cod];

  async function consultar(peloBotao) {
    if (!cod && !peloBotao) return;
    const erro = erroDoFormato(cod);
    if (erro) {
      if (peloBotao) f.mostrarErros([...f.erros.filter((e) => e.campo !== "chamado"), erro]);
      return;
    }
    if (atual?.situacao === "buscando" || (!peloBotao && (atual || !("chamado" in f.digitado)))) return;
    const meu = ++pedido.current;
    setConsulta({ cod, situacao: "buscando" });
    try {
      const resposta = await fetchChamadoPreventivaClima(cod);
      if (meu === pedido.current) setConsulta({ cod, situacao: "ok", info: resposta });
    } catch {
      if (meu === pedido.current) setConsulta({ cod, situacao: "falhou" });
    }
  }

  return (
    <Campo
      f={f} campo="chamado" rotulo="Chamado do Desk" obrig={obrig} opcional={!obrig} dica={dica} largo={largo}
      depois={
        <>
          <span role="status">
            {atual?.situacao === "buscando" && <span className="pvc-dica">Consultando o Desk...</span>}
            {atual?.situacao === "falhou" && (
              <span className="pvc-aviso pvc-j-avisos">Não foi possível consultar o Desk agora. Você pode salvar assim mesmo.</span>
            )}
            <DadosChamado info={info} />
          </span>
          <Avisos avisos={avisosChamado(f.ctx, { chamado: cod, lojaId, registroId, info })} />
        </>
      }
    >
      <div className="pvc-j-com-botao">
        <input
          {...atributos(f, "chamado")} value={f.valor("chamado")} maxLength={20} placeholder="1226-000123" autoComplete="off"
          aria-required={obrig || undefined} onChange={(e) => f.mudar("chamado", e.target.value)} onBlur={() => consultar(false)}
        />
        <button type="button" className="pvc-btn" onClick={() => consultar(true)} disabled={atual?.situacao === "buscando"}>Consultar</button>
      </div>
    </Campo>
  );
}
