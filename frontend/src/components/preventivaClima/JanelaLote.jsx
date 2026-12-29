// Programar várias lojas: 1) responsável e lojas; 2) datas; 3) resultado com os meses.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  SITUACAO_ESTADO, avisosLote, candidatosLote, dataBr, diasEntre, mesPorExtenso, nomesTipos, normalizar, plural, programarVarias,
  telefoneConhecido, textoPrazo,
} from "../../lib/preventivaClima.js";
import { CamposPessoa, Erro, Moldura, Obrigatorio, enterVaiAoProximo, idCampo, invalido, useFormulario } from "./JanelaBase.jsx";
import { FiltroDeLojas, ufsDe } from "./JanelaCadastro.jsx";

const TIPO_DO_AVISO = {
  "fim-de-semana": "em fim de semana", feriado: "em feriado", "passa-prazo": "depois do prazo", "mesmo-dia": "com outra loja no mesmo dia",
};

function CaixaTodas({ marcadas, total, onMudar }) {
  const caixa = useRef(null);
  useEffect(() => {
    caixa.current.indeterminate = marcadas > 0 && marcadas < total;
  }, [marcadas, total]);
  return (
    <label className="pvc-j-marcar">
      <input ref={caixa} type="checkbox" checked={total > 0 && marcadas === total} onChange={(e) => onMudar(e.target.checked)} /> Marcar todas as que estão na lista
    </label>
  );
}

const textoMaquinas = (c) =>
  c.tipos.map((t) => (t === "C" ? plural(c.maq.C, "climatizador", "climatizadores") : `${c.maq.A} ar-condicionado`)).join(" e ");

function Escolha({ f, candidatos }) {
  const [busca, setBusca] = useState("");
  const [uf, setUf] = useState("");
  const termo = normalizar(busca);
  const visiveis = candidatos.filter(({ loja }) => (!termo || normalizar(loja.nome).includes(termo)) && (!uf || loja.uf === uf));
  const marcadas = visiveis.filter((c) => f.valor(`sel-${c.chave}`)).length;
  function marcarTodas(sim) {
    f.setDigitado((d) => ({ ...d, ...Object.fromEntries(visiveis.map((c) => [`sel-${c.chave}`, sim])) }));
    f.limparErro("itens");
  }
  return (
    <>
      <div className="pvc-j-grade"><CamposPessoa f={f} obrig rotulo="Responsável por todas" /></div>
      <h3 className="pvc-j-subtitulo">Lojas<span className="pvc-j-obrig" aria-hidden="true"> *</span></h3>
      <Erro f={f} campo="itens" />
      {!candidatos.length ? <p className="pvc-j-texto">Todas as lojas ativas já têm programação aberta.</p> : (
        <>
          <FiltroDeLojas
            busca={busca} setBusca={setBusca} uf={uf} setUf={setUf} ufs={ufsDe(candidatos.map((c) => c.loja))}
            resumo={visiveis.length ? `Mostrando ${visiveis.length} de ${plural(candidatos.length, "linha", "linhas")}.` : "Nenhuma loja com esse filtro."}
          />
          <CaixaTodas marcadas={marcadas} total={visiveis.length} onMudar={marcarTodas} />
          <table className="pvc-tabela pvc-j-tabela" onKeyDown={enterVaiAoProximo} data-invalido={invalido(f, "itens") || undefined}>
            <thead><tr><th scope="col">Loja</th><th scope="col">Equipamento e máquinas</th><th scope="col">Prazo</th><th scope="col">Situação</th></tr></thead>
            <tbody>
              {visiveis.map((c) => (
                <tr key={c.chave}>
                  <td className="pvc-cheio">
                    <label className="pvc-j-marcar">
                      <input type="checkbox" checked={!!f.valor(`sel-${c.chave}`)} onChange={(e) => f.mudar(`sel-${c.chave}`, e.target.checked)} />
                      <span><b>{c.loja.nome}</b> <span className="pvc-meta">{c.loja.uf}</span><span className="pvc-sr">, {nomesTipos(c.tipos)}</span></span>
                    </label>
                  </td>
                  <td data-r="Equipamento">{textoMaquinas(c)}{c.estado.pend && <span className="pvc-j-parcial"> restante</span>}</td>
                  <td data-r="Prazo">
                    {c.limite ? <><b>{dataBr(c.limite)}</b> <span className="pvc-meta">{textoPrazo(diasEntre(f.ctx.hoje, c.limite))}</span></> : <span className="pvc-meta">sem histórico</span>}
                  </td>
                  <td data-r="Situação"><span className={`pvc-selo pvc-selo-${c.estado.sit}`}>{SITUACAO_ESTADO[c.estado.sit].rotulo}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

function Revisao({ f, marcados, itens }) {
  const [vazias, setVazias] = useState("");
  const resp = f.valor("resp");
  const avisos = useMemo(() => avisosLote(f.ctx, { resp, itens }), [f.ctx, resp, JSON.stringify(itens)]); // eslint-disable-line
  const semData = itens.filter((i) => !i.data);
  const porTipo = Object.entries(TIPO_DO_AVISO)
    .map(([codigo, texto]) => [itens.filter((i) => avisos[i.chave].some((a) => a.codigo === codigo)).length, texto])
    .filter(([n]) => n);
  function preencher() {
    f.setDigitado((d) => ({ ...d, ...Object.fromEntries(semData.map((i) => [`data-${i.chave}`, vazias])) }));
    for (const i of semData) f.limparErro(`data-${i.chave}`);
  }
  return (
    <>
      <p className="pvc-j-texto"><b>{resp}</b>, {f.valor("tel")}. Confira a data de cada loja. Os avisos não impedem de salvar.</p>
      {semData.length > 1 && (
        <div className="pvc-j-filtros">
          <label htmlFor="pvc-j-vazias">Data para as {semData.length} linhas sem data</label>
          <input
            id="pvc-j-vazias" className="pvc-campo" type="date" min={f.ctx.hoje} max="2100-12-31" value={vazias} onChange={(e) => setVazias(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (vazias) preencher(); } }}
          />
          <button type="button" className="pvc-btn" onClick={preencher} disabled={!vazias}>Preencher vazias</button>
        </div>
      )}
      <p className="pvc-dica" role="status">
        {porTipo.length ? `Avisos: ${porTipo.map(([n, texto]) => `${n} ${texto}`).join(", ")}.` : "Nenhum aviso nas datas escolhidas."} Cada loja entra com um dia; para mais dias, edite depois.
      </p>
      <table className="pvc-tabela pvc-j-tabela" onKeyDown={enterVaiAoProximo}>
        <thead><tr><th scope="col">Loja</th><th scope="col">Equipamento e máquinas</th><th scope="col">Data programada</th><th scope="col">Avisos</th><th scope="col"><span className="pvc-sr">Ações</span></th></tr></thead>
        <tbody>
          {marcados.map((c) => {
            const campo = `data-${c.chave}`;
            return (
              <tr key={c.chave}>
                <td className="pvc-cheio"><b>{c.loja.nome}</b> <span className="pvc-meta">{c.loja.uf}</span></td>
                <td data-r="Equipamento">{textoMaquinas(c)}<div className="pvc-meta">{c.limite ? `prazo ${dataBr(c.limite)}` : "sem histórico"}</div></td>
                <td data-r="Data programada">
                  <input
                    id={idCampo(campo)} className="pvc-campo" type="date" min={f.ctx.hoje} max="2100-12-31" value={f.valor(campo)} onChange={(e) => f.mudar(campo, e.target.value)}
                    aria-label={`Data programada, ${c.loja.nome}, ${nomesTipos(c.tipos)}`} aria-describedby={`${idCampo(campo)}-erro ${idCampo(campo)}-avisos`}
                    aria-invalid={invalido(f, campo) || undefined} data-invalido={invalido(f, campo) || undefined}
                  />
                  <Erro f={f} campo={campo} />
                </td>
                <td className="pvc-cheio pvc-j-selos" id={`${idCampo(campo)}-avisos`}>
                  {avisos[c.chave].map((a) => <span key={a.codigo} className="pvc-selo pvc-selo-aviso" title={a.texto}>{a.curto}</span>)}
                </td>
                <td className="pvc-cheio">
                  <button type="button" className="pvc-btn-link" aria-label={`Tirar ${c.loja.nome}, ${nomesTipos(c.tipos)}`} onClick={() => f.mudar(`sel-${c.chave}`, false)}>Tirar</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

export function JanelaLote(props) {
  const { ctx, onFechar, onIrParaMes } = props;
  const [passo, setPasso] = useState(1);
  const [feito, setFeito] = useState(null); // { quantas, meses }
  const candidatos = useMemo(() => candidatosLote(ctx), [ctx]);
  const f = useFormulario(props, (d) => ({
    tel: telefoneConhecido(ctx, d.resp),
    ...Object.fromEntries(candidatos.flatMap((c) => [[`data-${c.chave}`, c.data], [`sel-${c.chave}`, false]])),
  }));
  const marcados = candidatos.filter((c) => f.valor(`sel-${c.chave}`) === true);
  const itens = marcados.map((c) => ({ chave: c.chave, lojaId: c.lojaId, tipos: c.tipos, data: f.valor(`data-${c.chave}`) }));
  const revisando = passo === 2 && marcados.length > 0;

  if (feito) {
    return (
      <Resultado {...props} feito={feito} irPara={(mes) => { onFechar(); onIrParaMes?.(mes); }} />
    );
  }

  function enviar() {
    const resultado = programarVarias(ctx, { resp: f.valor("resp"), tel: f.valor("tel"), itens }, { novoId: f.novoId() });
    if (!revisando) {
      // Aqui só importam os campos deste passo; datas em branco se resolvem na revisão.
      if (f.mostrarErros(resultado.erros.filter((e) => !e.campo.startsWith("data-")))) setPasso(2);
      return;
    }
    f.enviar(resultado, () => setFeito({ quantas: resultado.corpo.registros.length, meses: resultado.meses }));
  }

  return (
    <Moldura
      key={revisando ? "revisao" : "escolha"} f={f} largura={900} onEnviar={enviar}
      titulo={revisando ? `Programar várias lojas: revisar ${marcados.length}` : "Programar várias lojas: escolher"}
      acao={revisando ? `Salvar ${plural(marcados.length, "programação", "programações")}` : candidatos.length ? "Revisar datas" : undefined}
      rodape={revisando
        ? <button type="button" className="pvc-btn" disabled={f.ocupado} onClick={() => { f.mostrarErros([]); setPasso(1); }}>Voltar e mudar lojas</button>
        : <><Obrigatorio /><span className="pvc-meta" role="status">. {plural(marcados.length, "marcada", "marcadas")}</span></>}
    >
      {revisando ? <Revisao f={f} marcados={marcados} itens={itens} /> : <Escolha f={f} candidatos={candidatos} />}
    </Moldura>
  );
}

function Resultado({ feito, irPara, ...props }) {
  const f = useFormulario(props);
  return (
    <Moldura f={f} titulo="Programações salvas" largura={520}>
      <p className="pvc-j-texto">
        <b>{plural(feito.quantas, "programação criada", "programações criadas")}</b> em {feito.meses.map(mesPorExtenso).join(", ")}.
      </p>
      <div className="pvc-j-meses">
        {feito.meses.map((mes) => <button type="button" className="pvc-btn" key={mes} onClick={() => irPara(mes)}>Ir para {mesPorExtenso(mes)}</button>)}
      </div>
    </Moldura>
  );
}
