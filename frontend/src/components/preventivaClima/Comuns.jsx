// frontend/src/components/preventivaClima/Comuns.jsx
// Peças pequenas usadas por mais de uma visão da Preventiva Climatização.
import {
  NOME_TIPO, SITUACAO_ESTADO, SITUACAO_ITEM, dataBr, diasEntre, formatarReais, lojaPorId, nomesTipos, notaDoPrazo,
  notasDoCiclo, pedeConferencia, periodoBr, plural, somaCusto, textoCusto, textoParcial, textoPendencia,
  textoPeriodo, textoQuando, totalMaquinas,
} from "../../lib/preventivaClima.js";

const DESENHOS = {
  realizada: "M1.5 6.5 4.5 9.5 10.5 2.5",
  programada: "M1.5 3h9v7.5h-9zM1.5 5.5h9M4 1v2.5M8 1v2.5",
  prevista: "M10 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  vencida: "M6 1.5v5.5M6 10v.6",
  pausada: "M4 2.5v7M8 2.5v7",
  projecao: "M2.5 6h.1M6 6h.1M9.5 6h.1",
};

export function Icone({ situacao }) {
  if (situacao === "conferir") return <IconeAlerta />;
  return (
    <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={["vencida", "projecao"].includes(situacao) ? 2.4 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={DESENHOS[situacao]} />
    </svg>
  );
}

export function IconeAlerta() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 1.8 15 14H1zM8 6.3v3.6M8 12v.2" />
    </svg>
  );
}

export function Ponto({ situacao }) {
  return <span className={`pvc-ponto pvc-m-${situacao}`}><Icone situacao={situacao} /></span>;
}

export function Selo({ situacao }) {
  const rotulo = (SITUACAO_ESTADO[situacao] ?? SITUACAO_ITEM[situacao]).rotulo;
  return <span className={`pvc-selo pvc-selo-${situacao}`}>{rotulo}</span>;
}

// Botão com cara de link. `sobre` completa o nome para leitor de tela ("Concluir, Loja 12").
export function Link({ sobre, className = "", children, ...props }) {
  return (
    <button type="button" className={`pvc-btn-link ${className}`} {...props}>
      {children}
      {sobre && <span className="pvc-sr">, {sobre}</span>}
    </button>
  );
}

// Data vinda do cadastro nunca foi programação: não há o que reabrir.
export function AcoesRealizada({ registro, sobre, onAbrir }) {
  const acoes = [["corrigir", "Corrigir"], ...(registro.ini ? [] : [["reabrir", "Reabrir"]]), ["excluir", "Excluir"]];
  return (
    <div className="pvc-links">
      {acoes.map(([tipo, rotulo]) => <Link key={tipo} sobre={sobre} onClick={() => onAbrir({ tipo, id: registro.id })}>{rotulo}</Link>)}
    </div>
  );
}

export function Telefone({ tel }) {
  if (!tel) return null;
  return <a className="pvc-tel" href={`tel:${tel.replace(/[^\d+]/g, "")}`}>{tel}</a>;
}

export function Responsavel({ registro }) {
  if (!registro.resp) return <span className="pvc-meta">não informado</span>;
  return <><span>{registro.resp}</span> <Telefone tel={registro.tel} /></>;
}

// Total com a composição escondida. `tipos` limita a soma (ex.: histórico filtrado por tipo).
export function Custo({ registro, tipos = registro.tipos }) {
  const soma = somaCusto(registro.custo, tipos);
  if (soma.nada) return <span className="pvc-meta pvc-nb">não informado</span>;
  const valor = (v) => (v === null || v === undefined ? "não informado" : formatarReais(v));
  return (
    <details className="pvc-custo">
      <summary aria-label={`Custo ${textoCusto(soma)}, ver composição`}>
        {formatarReais(soma.total)}{soma.parcial && <span className="pvc-meta"> parcial</span>}
      </summary>
      <dl>
        {tipos.flatMap((t) => [
          <dt key={`${t}-mo`}>{NOME_TIPO[t]}, mão de obra</dt>,
          <dd key={`${t}-mo-v`}>{valor(registro.custo?.[t]?.mo)}</dd>,
          <dt key={`${t}-mat`}>{NOME_TIPO[t]}, material</dt>,
          <dd key={`${t}-mat-v`}>{valor(registro.custo?.[t]?.mat)}</dd>,
        ])}
      </dl>
    </details>
  );
}

export function Chamado({ registro, onAbrir, sobre }) {
  return (
    <Link sobre={sobre} onClick={() => onAbrir({ tipo: "chamado", id: registro.id })}>
      {registro.chamado ? <span className="pvc-nb">{registro.chamado}</span> : "Vincular chamado"}
    </Link>
  );
}

export function AvisoConferir({ ctx, registro, onAbrir }) {
  if (!pedeConferencia(ctx, registro)) return null;
  const fechadoEm = ctx.chamados[registro.chamado].fechadoEm.slice(0, 10);
  return (
    <div className="pvc-aviso">
      <IconeAlerta />
      <span><b>Chamado fechado no Desk</b> em {dataBr(fechadoEm)}. Confira se a preventiva foi feita.</span>
      <button type="button" className="pvc-btn" onClick={() => onAbrir({ tipo: "conferir", id: registro.id })}>
        Conferir<span className="pvc-sr">, {lojaPorId(ctx, registro.lojaId)?.nome}</span>
      </button>
    </div>
  );
}

export const textoConferido = (registro) =>
  registro.status === "programada" && registro.conferido && registro.conferido.chamado === registro.chamado
    ? `Chamado conferido em ${dataBr(registro.conferido.em)}: não foi feita.`
    : "";

export function Remarcada({ registro, onAbrir }) {
  if (!registro.mud?.length) return null;
  return (
    <Link onClick={() => onAbrir(registro.id)}>
      Remarcada {plural(registro.mud.length, "vez", "vezes")}. Data original {textoPeriodo(registro.mud[0].de, registro.mud[0].deFim)}.
    </Link>
  );
}

export const textoMaquinas = (registro) => registro.tipos.filter((t) => registro.maq?.[t] != null).map((t) => `${registro.maq[t]} ${t}`).join(" + ");

export function Maquinas({ registro }) {
  if (!textoMaquinas(registro)) return <span className="pvc-meta">não informado</span>;
  return <><b>{totalMaquinas(registro.maq)}</b> <span className="pvc-meta pvc-nb">({textoMaquinas(registro)})</span></>;
}

// "Encerrar restante" por tipo com parcial em aberto.
export function BotoesEncerrar({ estado, loja, onAbrir }) {
  return estado.porTipo.filter((e) => e.pend).map((e) => (
    <Link key={e.tipo} sobre={`${NOME_TIPO[e.tipo]}, ${loja.nome}`} onClick={() => onAbrir({ tipo: "encerrar", lojaId: loja.id, maquina: e.tipo })}>
      Encerrar restante{estado.porTipo.length > 1 ? ` (${e.tipo})` : ""}
    </Link>
  ));
}

export function AcoesEstado({ ctx, loja, estado, semConferir, onAbrir }) {
  const { prog } = estado;
  if (!prog) {
    return (
      <>
        <Link sobre={loja.nome} onClick={() => onAbrir({ tipo: "nova", lojaId: loja.id, tipos: estado.tipos })}>Programar</Link>
        <BotoesEncerrar estado={estado} loja={loja} onAbrir={onAbrir} />
      </>
    );
  }
  const abrir = (tipo) => () => onAbrir({ tipo, id: prog.id });
  return (
    <>
      {!semConferir && pedeConferencia(ctx, prog) && <Link sobre={loja.nome} onClick={abrir("conferir")}>Conferir chamado</Link>}
      <Link sobre={loja.nome} onClick={abrir("concluir")}>Concluir</Link>
      <Link sobre={loja.nome} onClick={abrir("remarcar")}>Remarcar</Link>
      <Link sobre={loja.nome} onClick={abrir("editar")}>Editar</Link>
      <BotoesEncerrar estado={estado} loja={loja} onAbrir={onAbrir} />
    </>
  );
}

export function TextoPausa({ pausa }) {
  return (
    <>
      Desde {dataBr(pausa.em)}. Motivo: {pausa.motivo}{" "}
      {pausa.retorno ? <>Retorno previsto: <b>{dataBr(pausa.retorno)}</b>.</> : "Sem previsão de retorno."}
    </>
  );
}

export function Mantidas({ registros }) {
  return registros.map((r) => (
    <div key={r.id}>Programação mantida: <b>{periodoBr(r)}</b>, {nomesTipos(r.tipos)}, <Responsavel registro={r} /></div>
  ));
}

export function Pendencia({ estado }) {
  const pendentes = estado.porTipo.filter((e) => e.pend);
  if (!pendentes.length) return null;
  return (
    <div className="pvc-parcial">
      {pendentes.map((e) => `${estado.tipos.length > 1 ? `${NOME_TIPO[e.tipo]}: ` : ""}${textoParcial(e.pend)}`).join(". ")}
    </div>
  );
}

const maiuscula = (s) => s[0].toUpperCase() + s.slice(1);

// "Prazo venceu em dd/mm" de um estado que já tem nova data.
export function notaPrazoDoEstado(estado, hoje) {
  if (estado.sit !== "programada") return "";
  const nota = notaDoPrazo({ situacao: "programada", fim: estado.fim, limite: estado.limite }, hoje);
  return nota ? `${maiuscula(nota)}.` : "";
}

// Situação de um ciclo da loja: próxima data, quem atende e o que dá para fazer.
export function CartaoEstado({ ctx, loja, estado, comTipos, onAbrir, children }) {
  if (estado.sit === "pausada") {
    return (
      <div className="pvc-um">
        <Selo situacao="pausada" />
        <p><TextoPausa pausa={loja.pausa} /></p>
        <Mantidas registros={estado.mantidas} />
        <div className="pvc-links">
          <Link sobre={loja.nome} onClick={() => onAbrir({ tipo: "reativar", lojaId: loja.id })}>Reativar loja</Link>
        </div>
      </div>
    );
  }
  const classe = estado.sit === "vencida" ? "pvc-critico" : "";
  const { prog, ultima } = estado;
  const nota = notaPrazoDoEstado(estado, ctx.hoje);
  return (
    <div className="pvc-um">
      <span className="pvc-meta">Próxima{comTipos ? `: ${nomesTipos(estado.tipos)}` : ""}</span>
      <div className="pvc-prox">
        <span className={`pvc-prox-data ${classe}`}>{estado.proxima ? textoPeriodo(estado.proxima, estado.fim) : "Sem data"}</span>
        {estado.proxima && <span className={classe}>{textoQuando(ctx.hoje, estado.proxima, estado.fim)}</span>}
        <Selo situacao={estado.sit} />
      </div>
      {nota && <p className="pvc-critico">{nota}</p>}
      <Pendencia estado={estado} />
      <p>
        Quem vai atender: {prog ? <Responsavel registro={prog} /> : <b>falta definir</b>}
        {!prog && ultima?.resp && <span className="pvc-meta"> Última vez: {ultima.resp} <Telefone tel={ultima.tel} /></span>}
      </p>
      {children}
      {prog && <AvisoConferir ctx={ctx} registro={prog} onAbrir={onAbrir} />}
      <div className="pvc-links"><AcoesEstado ctx={ctx} loja={loja} estado={estado} semConferir onAbrir={onAbrir} /></div>
    </div>
  );
}

/* ───────────── Itens do calendário e do mapa ───────────── */

export function quemDoItem(item) {
  if (item.registro) return item.registro.resp || "não informado";
  return item.situacao === "projecao" ? "prevista" : "falta definir";
}

const textoParcialDoItem = (ctx, item) => {
  if (item.situacao === "realizada") return notasDoCiclo(ctx, item.registro).join(" ");
  return item.parcial ? textoPendencia(ctx, item.lojaId, item.tipos) : "";
};

// Mesmo texto na dica do mouse e no nome acessível.
export function descreverItem(ctx, item) {
  const { registro, situacao } = item;
  const partes = [`${SITUACAO_ITEM[situacao].rotulo} ${item.fim > item.inicio ? "de" : "em"} ${textoPeriodo(item.inicio, item.fim)}`, nomesTipos(item.tipos)];
  if (!["realizada", "pausada"].includes(situacao)) partes.push(textoQuando(ctx.hoje, item.inicio, item.fim));
  const nota = notaDoPrazo(item, ctx.hoje);
  if (nota) partes.push(nota);
  const parcial = textoParcialDoItem(ctx, item);
  if (parcial) partes.push(parcial.replace(/\.$/, ""));
  if (situacao !== "projecao") partes.push(`Responsável: ${quemDoItem(item)}`);
  if (item.conferir) partes.push("Chamado fechado no Desk, conferir");
  return partes.join(". ");
}

// Segunda linha em diante do cartão. `dia`: célula do calendário em que ele está; do segundo dia em
// diante, basta dizer onde está no período.
function LinhasDoItem({ item, comData, dia }) {
  const { inicio, fim, situacao } = item;
  const periodo = textoPeriodo(inicio, fim, { curto: !comData });
  if (fim === inicio) return <span>{(comData || situacao !== "projecao") && `${periodo}, `}{quemDoItem(item)}</span>;
  if (dia > inicio) return <span>dia {diasEntre(inicio, dia) + 1} de {diasEntre(inicio, fim) + 1}, até {dataBr(fim).slice(0, 5)}</span>;
  return <><span>{periodo}</span><span>{quemDoItem(item)}</span></>;
}

export function ItemCalendario({ ctx, item, extra = false, comData = false, dia = null, onClick }) {
  const parcial = dia > item.inicio ? "" : textoParcialDoItem(ctx, item);
  return (
    <button
      type="button"
      className={`pvc-item pvc-m-${item.situacao}${extra ? " pvc-extra" : ""}`}
      onClick={onClick}
      title={descreverItem(ctx, item)}
      aria-label={`${item.loja.nome}. ${descreverItem(ctx, item)}`}
    >
      <Icone situacao={item.situacao} />
      <span className="pvc-item-texto">
        <b>{item.loja.nome}{item.letra && ` (${item.letra})`}</b>
        <LinhasDoItem item={item} comData={comData} dia={dia} />
        {item.situacao === "pausada" && <span>Loja pausada</span>}
        {parcial && <span><strong>{parcial}</strong></span>}
      </span>
      {item.conferir && <span className="pvc-item-desk"><IconeAlerta />Conferir chamado</span>}
    </button>
  );
}

export function Vazio({ children = "Nada encontrado com esses filtros.", onLimpar }) {
  return (
    <div className="pvc-vazio">
      <p>{children}</p>
      {onLimpar && <button type="button" className="pvc-btn" onClick={onLimpar}>Limpar filtros</button>}
    </div>
  );
}
