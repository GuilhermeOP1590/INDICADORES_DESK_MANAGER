// frontend/src/components/preventivaClima/LinhaTempo.jsx
import { SITUACAO_ITEM, dataBr, linhaDoTempo, mesPorExtenso } from "../../lib/preventivaClima.js";
import { Ponto, quemDoItem } from "./Comuns.jsx";

// Passado, hoje e futuro da loja. Clicar numa data leva ao mês no calendário.
export function LinhaTempo({ ctx, lojaId, onData, onRemarcacoes }) {
  const { passado, futuro, totalRealizadas, realizadasMostradas } = linhaDoTempo(ctx, lojaId);

  const entrada = (e) => {
    if (e.classe === "remarcacao") {
      return (
        <li key={`${e.registroId}-${e.data}-${e.para}-${e.em}`} className="pvc-clara">
          <button type="button" onClick={() => onRemarcacoes(e.registroId)}>
            <span><s>{dataBr(e.data)}</s><br />remarcada para {dataBr(e.para).slice(0, 5)}</span>
          </button>
        </li>
      );
    }
    const { item } = e;
    const rotulo = `${SITUACAO_ITEM[item.situacao].rotulo} em ${dataBr(item.data)}, ${quemDoItem(item)}. Ir para ${mesPorExtenso(item.data.slice(0, 7))}`;
    return (
      <li key={item.chave} className={item.situacao === "projecao" ? "pvc-clara" : ""}>
        <button type="button" onClick={() => onData(item.data)} aria-label={rotulo}>
          <Ponto situacao={item.situacao} />
          <span><b>{dataBr(item.data)}{item.letra && ` (${item.letra})`}</b>{quemDoItem(item)}</span>
        </button>
      </li>
    );
  };

  return (
    <>
      <span className="pvc-meta">
        Linha do tempo. Clique numa data para ir ao mês.
        {totalRealizadas > realizadasMostradas && ` Mostrando as ${realizadasMostradas} últimas de ${totalRealizadas} realizadas.`}
      </span>
      <ol className="pvc-linha-tempo">
        {passado.length ? passado.map(entrada) : <li className="pvc-meta">Nenhuma realizada.</li>}
        <li className="pvc-agora">hoje</li>
        {futuro.length ? futuro.map(entrada) : <li className="pvc-meta">Nada previsto.</li>}
      </ol>
    </>
  );
}
