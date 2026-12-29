// frontend/src/components/preventivaClima/Historico.jsx
import { useEffect, useMemo, useState } from "react";
import { exportarLinhas } from "../../lib/exportExcel.js";
import {
  NOME_TIPO, anosHistorico, dataBr, filtrarHistorico, formatarReais, lojaPorId, nomesTipos, notasDoCiclo, periodo,
  periodoBr, periodoHistorico, plural, somaCusto, totaisHistorico,
} from "../../lib/preventivaClima.js";
import { AcoesRealizada, Chamado, Custo, Link, Maquinas, Remarcada, Responsavel, Vazio } from "./Comuns.jsx";

const POR_VEZ = 100;
const COLUNAS = ["Data", "Loja", "Equipamento", "Responsável", "Máquinas", "Chamado", "Custo", "Ações"];

const COLUNAS_EXCEL = [
  ["inicio", "Início"], ["fim", "Fim"], ["loja", "Loja"], ["uf", "UF"], ["equipamento", "Equipamento"], ["maqC", "Climatizadores feitos"],
  ["maqA", "Ar-condicionado feitos"], ["resp", "Responsável"], ["tel", "Telefone"], ["chamado", "Chamado"],
  ["mo", "Mão de obra (R$)"], ["mat", "Material (R$)"], ["total", "Total (R$)"], ["custo", "Situação do custo"],
  ["andamento", "Andamento"], ["obs", "Observação"],
].map(([chave, titulo]) => ({ chave, titulo }));

function linhaExcel(ctx, { registro, loja }, tipo) {
  const tipos = tipo ? [tipo] : registro.tipos;
  const soma = somaCusto(registro.custo, tipos);
  // Em branco quando não foi informado: zero quer dizer "sem custo".
  const valor = (chave) => (tipos.some((t) => (registro.custo?.[t]?.[chave] ?? null) !== null) ? soma[chave] : "");
  return {
    inicio: dataBr(periodo(registro).inicio), fim: dataBr(periodo(registro).fim), loja: loja.nome, uf: loja.uf, equipamento: nomesTipos(tipos),
    maqC: tipos.includes("C") ? registro.maq.C : "", maqA: tipos.includes("A") ? registro.maq.A : "",
    resp: registro.resp || "não informado", tel: registro.tel, chamado: registro.chamado,
    mo: valor("mo"), mat: valor("mat"), total: soma.nada ? "" : soma.total,
    custo: soma.nada ? "não informado" : soma.parcial ? "parcial" : "informado",
    andamento: notasDoCiclo(ctx, registro).join(" "), obs: registro.obs,
  };
}

function Linha({ ctx, linha, tipo, acoes }) {
  const { registro, loja } = linha;
  const quem = `${loja.nome}, ${periodoBr(registro)}`;
  const notas = notasDoCiclo(ctx, registro).join(" ");
  const temNota = !!(notas || registro.obs || registro.mud?.length);
  return (
    <tbody>
      <tr className={temNota ? "pvc-segue" : ""}>
        <td data-r="Data"><b className="pvc-nb">{periodoBr(registro)}</b></td>
        <td data-r="Loja">
          {lojaPorId(ctx, loja.id)
            ? <Link className="pvc-btn-loja" onClick={() => acoes.abrirFicha(loja.id)}>{loja.nome}</Link>
            : loja.nome} <span className="pvc-meta">{loja.uf}</span>
        </td>
        <td data-r="Equipamento">{registro.tipos.map((t) => <div key={t} className="pvc-nb">{NOME_TIPO[t]}</div>)}</td>
        <td data-r="Responsável"><Responsavel registro={registro} /></td>
        <td data-r="Máquinas"><Maquinas registro={registro} /></td>
        <td data-r="Chamado"><Chamado registro={registro} sobre={quem} onAbrir={acoes.abrirJanela} /></td>
        <td data-r="Custo" className="pvc-num"><Custo registro={registro} tipos={tipo ? [tipo] : undefined} /></td>
        <td data-r="Ações" className="pvc-cheio"><AcoesRealizada registro={registro} sobre={quem} onAbrir={acoes.abrirJanela} /></td>
      </tr>
      {temNota && (
        <tr className="pvc-nota">
          <td colSpan={COLUNAS.length}>
            <div className="pvc-obs">
              <Remarcada registro={registro} onAbrir={acoes.abrirRemarcacoes} />{" "}
              {notas && <span className="pvc-parcial">{notas} </span>}
              {registro.obs && <><b>Obs.:</b> {registro.obs}</>}
            </div>
          </td>
        </tr>
      )}
    </tbody>
  );
}

export function Historico({ ctx, filtros, periodo: { de, ate }, acoes, onPeriodo, onLimpar }) {
  const [limite, setLimite] = useState(POR_VEZ);
  const [exportando, setExportando] = useState(false);
  const [erroExcel, setErroExcel] = useState("");
  const { tipo } = filtros;
  const linhas = useMemo(() => filtrarHistorico(ctx, { ...filtros, de, ate }), [ctx, filtros, de, ate]);
  const totais = totaisHistorico(linhas, tipo);
  const temAlguma = ctx.registros.some((r) => r.status === "realizada");
  useEffect(() => setLimite(POR_VEZ), [filtros, de, ate]);

  const anoAtual = ctx.hoje.slice(0, 4);
  const atalhos = [
    ["Tudo", periodoHistorico("", ctx.hoje)],
    ["Este mês", periodoHistorico("mes", ctx.hoje)],
    ["Este ano", periodoHistorico("ano", ctx.hoje)],
    ...anosHistorico(ctx).filter((a) => a !== anoAtual).map((a) => [a, { de: `${a}-01-01`, ate: `${a}-12-31` }]),
  ];

  async function exportar() {
    setExportando(true);
    setErroExcel("");
    try {
      await exportarLinhas(linhas.map((l) => linhaExcel(ctx, l, tipo)), COLUNAS_EXCEL, `preventiva-climatizacao-${ctx.hoje}`);
    } catch {
      setErroExcel("Não foi possível gerar o Excel. Tente de novo.");
    } finally {
      setExportando(false);
    }
  }

  const cartoes = [
    ["Preventivas", totais.quantidade],
    ["Mão de obra", formatarReais(totais.mo)],
    ["Material", formatarReais(totais.mat)],
    ["Total", formatarReais(totais.total)],
    ["Sem custo informado", `${totais.semCusto}${totais.custoParcial ? ` e ${plural(totais.custoParcial, "parcial", "parciais")}` : ""}`],
  ];

  return (
    <section className="pvc-painel" aria-labelledby="pvc-titulo">
      <div className="pvc-painel-topo">
        <h2 id="pvc-titulo" tabIndex={-1}>Preventivas realizadas</h2>
        <div className="pvc-acoes">
          <button type="button" className="pvc-btn" disabled={!linhas.length || exportando} onClick={exportar}>{exportando ? "Gerando..." : "Exportar Excel"}</button>
          <button type="button" className="pvc-btn-primario" onClick={() => acoes.abrirJanela({ tipo: "registrar" })}>Registrar preventiva já feita</button>
        </div>
      </div>
      {erroExcel && <div className="pvc-aviso-erro pvc-faixa-aviso" role="alert"><span>{erroExcel}</span></div>}
      <div className="pvc-periodo" role="group" aria-label="Período">
        {atalhos.map(([rotulo, p]) => (
          <button key={rotulo} type="button" className="pvc-btn" aria-pressed={p.de === de && p.ate === ate} onClick={() => onPeriodo(p)}>{rotulo}</button>
        ))}
        <label>De <input type="date" className="pvc-campo" value={de} max={ate || undefined} onChange={(e) => onPeriodo({ de: e.target.value, ate })} /></label>
        <label>Até <input type="date" className="pvc-campo" value={ate} min={de || undefined} onChange={(e) => onPeriodo({ de, ate: e.target.value })} /></label>
        {de && ate && de > ate && <span className="pvc-erro" role="alert">A data inicial é depois da final.</span>}
      </div>
      <dl className="pvc-totais">
        {cartoes.map(([rotulo, valor]) => <div key={rotulo}><dt>{rotulo}</dt><dd>{valor}</dd></div>)}
      </dl>
      {tipo && <p className="pvc-meta" style={{ margin: "0 0 8px" }}>Custos só de {NOME_TIPO[tipo].toLowerCase()}, mesmo nas visitas que atenderam os dois.</p>}
      {!linhas.length ? (
        temAlguma
          ? <Vazio onLimpar={onLimpar}>Nenhuma preventiva realizada com esses filtros.</Vazio>
          : <Vazio>Nenhuma preventiva realizada até agora. Conclua uma programação ou registre uma já feita.</Vazio>
      ) : (
        <>
          <div className="pvc-rolagem">
            <table className="pvc-tabela pvc-lista">
              <thead><tr>{COLUNAS.map((c) => <th key={c} scope="col" className={c === "Custo" ? "pvc-num" : ""}>{c}</th>)}</tr></thead>
              {linhas.slice(0, limite).map((l) => <Linha key={l.registro.id} ctx={ctx} linha={l} tipo={tipo} acoes={acoes} />)}
            </table>
          </div>
          {linhas.length > limite && (
            <div className="pvc-vazio">
              <p>Mostrando {limite} de {linhas.length}. Os totais e o Excel consideram todas.</p>
              <button type="button" className="pvc-btn" onClick={() => setLimite(limite + POR_VEZ)}>Mostrar mais</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
