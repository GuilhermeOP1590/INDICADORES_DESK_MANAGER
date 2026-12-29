// frontend/src/components/preventivaClima/Comeco.jsx
import { plural } from "../../lib/preventivaClima.js";

const PASSOS = [
  ["Preencha a tabela de lojas", "As lojas já vêm do sistema. Informe as máquinas e, se souber, a data da última preventiva."],
  ["Confira os dias", "A periodicidade e o alerta já vêm preenchidos. Mude em Configurar dias se precisar."],
  ["Programe as lojas", "Uma por vez ou várias com o mesmo responsável. Chamado e custo podem ficar para depois."],
  ["Conclua quando for feita", "A próxima data sai sozinha, contando os dias definidos."],
];

export function Comeco({ ctx, onAbrir, onAtualizar }) {
  const disponiveis = ctx.lojas.filter((l) => l.incluida).length;
  return (
    <section className="pvc-painel" aria-labelledby="pvc-titulo">
      <div className="pvc-comeco">
        <h2 id="pvc-titulo" tabIndex={-1}>Comece cadastrando as lojas</h2>
        <p className="pvc-meta">
          O calendário e o mapa se montam conforme você cadastra.
          {disponiveis > 0 && ` ${plural(disponiveis, "loja espera", "lojas esperam")} a quantidade de máquinas.`}
        </p>
        <ol>
          {PASSOS.map(([titulo, texto], i) => <li key={titulo}><span aria-hidden="true">{i + 1}</span><div><b>{titulo}</b>{texto}</div></li>)}
        </ol>
        {ctx.lojas.length ? (
          <div className="pvc-acoes">
            <button type="button" className="pvc-btn-primario" onClick={() => onAbrir({ tipo: "cadastro" })}>Preencher tabela de lojas</button>
            <button type="button" className="pvc-btn" onClick={() => onAbrir({ tipo: "dias" })}>Configurar dias</button>
          </div>
        ) : (
          <div className="pvc-aviso">
            <span>A lista de lojas não veio do Desk agora.</span>
            <button type="button" className="pvc-btn" onClick={onAtualizar}>Tentar de novo</button>
          </div>
        )}
      </div>
    </section>
  );
}
