// Cadastro de lojas em tabela: máquinas, última preventiva e quais clientes do Desk entram na preventiva.
import { memo, useMemo, useState } from "react";
import { dataBr, lojaPorId, normalizar, plural, realizadasDaLoja, salvarCadastro } from "../../lib/preventivaClima.js";
import { Moldura, enterVaiAoProximo, idCampo, useFormulario } from "./JanelaBase.jsx";

const COLUNAS = ["C", "A", "ultima", "incluida", "aceitaC"];
const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
const quantidade = (n) => (n === null || n === undefined ? "" : String(n));

export function FiltroDeLojas({ busca, setBusca, uf, setUf, ufs, resumo, children }) {
  return (
    <>
      <div className="pvc-j-filtros">
        <input
          type="search" className="pvc-campo" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar loja por nome ou número" aria-label="Buscar loja na tabela"
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
        <select className="pvc-campo" value={uf} onChange={(e) => setUf(e.target.value)} aria-label="UF da tabela">
          <option value="">Todas as UFs</option>
          {ufs.map((u) => <option key={u}>{u}</option>)}
        </select>
        {children}
      </div>
      <p className="pvc-dica" role="status">{resumo}</p>
    </>
  );
}

export const ufsDe = (lojas) => [...new Set(lojas.map((l) => l.uf).filter(Boolean))].sort();

// Memorizada: com "outros clientes" são centenas de linhas e só a que mudou precisa redesenhar.
const Linha = memo(function Linha({ loja, ultimaFeita, C, A, ultima, incluida, aceitaC, erros, mudar, hoje }) {
  const erroDe = (coluna) => erros?.find((e) => e.campo === `${loja.id}-${coluna}`)?.mensagem;
  const campo = (coluna, rotulo, valor, props) => {
    const nome = `${loja.id}-${coluna}`;
    const erro = erroDe(coluna);
    return (
      <>
        <input
          id={idCampo(nome)} className={props.type === "checkbox" ? undefined : "pvc-campo"} value={valor} aria-label={`${rotulo}, ${loja.nome}`} aria-describedby={`${idCampo(nome)}-erro`}
          aria-invalid={!!erro || undefined} data-invalido={!!erro || undefined} onChange={(e) => mudar(nome, e.target.value)} {...props}
        />
        <span className="pvc-erro pvc-j-erro" id={`${idCampo(nome)}-erro`} data-erro={nome}>{erro}</span>
      </>
    );
  };
  const marca = (coluna, rotulo, valor) =>
    campo(coluna, rotulo, undefined, { type: "checkbox", checked: valor, onChange: (e) => mudar(`${loja.id}-${coluna}`, e.target.checked) });
  const numero = { type: "number", max: 999, inputMode: "numeric", placeholder: "falta" };
  return (
    <tr className={incluida ? undefined : "pvc-j-linha-fora"}>
      <td className="pvc-cheio"><b>{loja.nome}</b>{loja.uf && <span className="pvc-meta"> {loja.uf}</span>}{loja.pausa && " "}{loja.pausa && <span className="pvc-selo pvc-selo-pausada">Pausada</span>}</td>
      <td data-r="Na preventiva">{marca("incluida", "Na preventiva", incluida)}</td>
      <td data-r="Aceita climatizador">{marca("aceitaC", "Aceita climatizador", aceitaC)}</td>
      <td data-r="Climatizadores">{aceitaC ? campo("C", "Climatizadores", C, { ...numero, min: 0 }) : <span className="pvc-meta">não se aplica</span>}</td>
      <td data-r="Ar-condicionado">{campo("A", "Ar-condicionado", A, { ...numero, min: 1 })}</td>
      <td className="pvc-cheio" data-r="Última preventiva">
        {ultimaFeita ? <span className="pvc-meta">{dataBr(ultimaFeita)}, do histórico</span> : campo("ultima", "Última preventiva", ultima, { type: "date", max: hoje })}
      </td>
    </tr>
  );
});

export function JanelaCadastro(props) {
  const { ctx, janela } = props;
  const pedida = janela.lojaId ? lojaPorId(ctx, janela.lojaId) : null;
  const [busca, setBusca] = useState(pedida?.nome ?? "");
  const [uf, setUf] = useState("");
  const [outros, setOutros] = useState(!!pedida && !pedida.incluida);

  const lojas = useMemo(() => [...ctx.lojas].sort(porNome), [ctx.lojas]);
  const ultimas = useMemo(() => Object.fromEntries(ctx.lojas.map((l) => [l.id, realizadasDaLoja(ctx, l.id)[0]?.data])), [ctx]);
  const base = useMemo(() => Object.fromEntries(lojas.flatMap((l) => [
    [`${l.id}-C`, quantidade(l.maq?.C)], [`${l.id}-A`, quantidade(l.maq?.A)], [`${l.id}-ultima`, ""],
    [`${l.id}-incluida`, !!l.incluida], [`${l.id}-aceitaC`, !!l.aceitaC],
  ])), [lojas]);
  const f = useFormulario(props, () => base);

  const mudou = (l) => COLUNAS.some((c) => `${l.id}-${c}` in f.digitado && f.digitado[`${l.id}-${c}`] !== base[`${l.id}-${c}`]);
  const alteradas = lojas.filter(mudou);
  const naPreventiva = lojas.filter((l) => f.valor(`${l.id}-incluida`));
  const faltam = naPreventiva.filter((l) => f.valor(`${l.id}-A`) === "").length;
  const errosPorLoja = useMemo(() => {
    const mapa = {};
    for (const e of f.erros) (mapa[e.campo.split("-")[0]] ??= []).push(e);
    return mapa;
  }, [f.erros]);

  const termo = normalizar(busca);
  const disponiveis = lojas.filter((l) => outros || l.incluida || mudou(l));
  const visiveis = disponiveis.filter((l) => (!termo || normalizar(l.nome).includes(termo)) && (!uf || l.uf === uf));

  function enviar() {
    const linhas = alteradas.map((l) => {
      const v = (coluna) => f.valor(`${l.id}-${coluna}`);
      return { id: l.id, maq: { C: v("C"), A: v("A") }, ultima: v("ultima"), incluida: v("incluida"), aceitaC: v("aceitaC") };
    });
    const resultado = salvarCadastro(ctx, linhas, { novoId: f.novoId() });
    // A linha com erro pode estar escondida pelo filtro.
    if (resultado.erros.some((e) => !visiveis.some((l) => e.campo.startsWith(`${l.id}-`)))) {
      setBusca("");
      setUf("");
    }
    f.enviar(resultado);
  }

  return (
    <Moldura
      f={f} titulo="Cadastro de lojas" largura={1040} acao="Salvar tudo" onEnviar={enviar} foco={pedida ? `#${CSS.escape(idCampo(`${pedida.id}-A`))}` : undefined}
      rodape={
        <span className="pvc-meta" role="status">
          {faltam ? `${faltam === 1 ? "Falta 1 loja" : `Faltam ${faltam} lojas`} de ${naPreventiva.length}` : "Todas as lojas preenchidas"}
          {alteradas.length > 0 && `. ${plural(alteradas.length, "alterada", "alteradas")}`}
        </span>
      }
    >
      <p className="pvc-dica">
        Loja e UF vêm do Desk. Digite as máquinas e, se souber, a data da última preventiva, que vale para todas as máquinas da loja. Deixe em branco a loja que vai preencher depois.
      </p>
      <FiltroDeLojas
        busca={busca} setBusca={setBusca} uf={uf} setUf={setUf} ufs={ufsDe(disponiveis)}
        resumo={visiveis.length ? `Mostrando ${visiveis.length} de ${plural(disponiveis.length, "loja", "lojas")}.` : "Nenhuma loja com esse filtro."}
      >
        <label className="pvc-j-marcar">
          <input type="checkbox" checked={outros} onChange={(e) => setOutros(e.target.checked)} /> Mostrar outros clientes do Desk
        </label>
      </FiltroDeLojas>
      <table className="pvc-tabela pvc-j-tabela" onKeyDown={enterVaiAoProximo}>
        <thead>
          <tr>
            <th scope="col">Loja</th><th scope="col">Na preventiva</th><th scope="col">Aceita climatizador</th>
            <th scope="col">Climatizadores</th><th scope="col">Ar-condicionado</th><th scope="col">Última preventiva <span className="pvc-j-opc">(opcional)</span></th>
          </tr>
        </thead>
        <tbody>
          {visiveis.map((l) => (
            <Linha
              key={l.id} loja={l} ultimaFeita={ultimas[l.id]} hoje={ctx.hoje} mudar={f.mudar} erros={errosPorLoja[l.id]}
              {...Object.fromEntries(COLUNAS.map((c) => [c, f.valor(`${l.id}-${c}`)]))}
            />
          ))}
        </tbody>
      </table>
    </Moldura>
  );
}
