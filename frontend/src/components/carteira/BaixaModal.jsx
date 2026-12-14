// frontend/src/components/carteira/BaixaModal.jsx
// Baixa manual da carteira: resultado e motivo por item.
import { useState } from "react";
import { darBaixaCarteira } from "../../api.js";
import { Modal } from "../Modal.jsx";
import { MOTIVOS, RESULTADOS } from "./constantes.js";

// Separa o motivo salvo (texto livre) em opção do select + complemento — "Outro" guarda o texto.
function motivoInicial(motivo) {
  if (!motivo) return { opcao: "", texto: "" };
  if (MOTIVOS.includes(motivo) && motivo !== "Outro") return { opcao: motivo, texto: "" };
  return { opcao: "Outro", texto: motivo.replace(/^Outro:\s*/, "") };
}

export function BaixaModal({ carteira, onFechar, onSalvo }) {
  const [respostas, setRespostas] = useState(() =>
    Object.fromEntries(
      carteira.itens.map((i) => [i.codChamado, { resultado: i.resultado ?? "", ...motivoInicial(i.motivo) }])
    )
  );
  const [erro, setErro] = useState(null);
  const [salvando, setSalvando] = useState(false);

  function atualizar(codChamado, campo, valor) {
    setRespostas((r) => ({ ...r, [codChamado]: { ...r[codChamado], [campo]: valor } }));
  }

  async function salvar() {
    const itens = Object.entries(respostas)
      .filter(([, r]) => r.resultado)
      .map(([codChamado, r]) => ({
        codChamado,
        resultado: r.resultado,
        motivo: r.resultado === "Concluído" ? "" : r.opcao === "Outro" ? r.texto.trim() || "Outro" : r.opcao,
      }));
    if (itens.length === 0) {
      setErro("Marque o resultado de ao menos um item.");
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      await darBaixaCarteira(carteira.id, itens);
      await onSalvo();
    } catch (error) {
      setErro(error.message);
      setSalvando(false);
    }
  }

  const respondidos = Object.values(respostas).filter((r) => r.resultado).length;

  return (
    <Modal title={`Baixa da carteira ${carteira.id} — ${carteira.loja} · ${carteira.responsavel ?? carteira.tecnico}`} onClose={onFechar}>
      <p className="meta">
        {respondidos} de {carteira.itens.length} itens com resultado. A carteira conclui sozinha quando os chamados forem resolvidos no
        Desk. Itens marcados Pendente ou Não executado são <strong>devolvidos</strong>: saem da carteira e podem entrar numa nova.
      </p>
      <table className="carteira-tabela-baixa">
        <thead>
          <tr>
            <th>Chamado</th>
            <th>Urgência</th>
            <th>Resultado</th>
            <th>Motivo</th>
          </tr>
        </thead>
        <tbody>
          {carteira.itens.map((item) => {
            const r = respostas[item.codChamado];
            return (
              <tr key={item.codChamado}>
                <td>
                  <strong>{item.codChamado}</strong> · {item.assunto}
                  {item.resolvido && <span className="carteira-selo carteira-selo-baixada carteira-selo-inline">resolvido no Desk</span>}
                  {!item.resolvido && item.devolvido && <span className="carteira-selo carteira-selo-campo carteira-selo-inline">devolvido</span>}
                  {!item.resolvido && item.resultado === "Concluído" && (
                    <span className="carteira-selo carteira-selo-emitida carteira-selo-inline">aguardando fechamento no Desk</span>
                  )}
                </td>
                <td>{item.urgencia}</td>
                <td>
                  <div className="carteira-opcoes-resultado">
                    {RESULTADOS.map((res) => (
                      <label key={res}>
                        <input
                          type="radio"
                          name={`resultado-${item.codChamado}`}
                          checked={r.resultado === res}
                          onChange={() => atualizar(item.codChamado, "resultado", res)}
                        />
                        {res}
                      </label>
                    ))}
                  </div>
                </td>
                <td>
                  {r.resultado && r.resultado !== "Concluído" && (
                    <div className="carteira-motivo">
                      <select value={r.opcao} onChange={(e) => atualizar(item.codChamado, "opcao", e.target.value)}>
                        <option value="">Motivo...</option>
                        {MOTIVOS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      {r.opcao === "Outro" && (
                        <input
                          type="text"
                          className="search-input"
                          placeholder="Descreva o motivo"
                          value={r.texto}
                          onChange={(e) => atualizar(item.codChamado, "texto", e.target.value)}
                        />
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {erro && <div className="state-banner error">{erro}</div>}
      <div className="carteira-modal-acoes">
        <button type="button" className="refresh-btn" onClick={onFechar}>
          Cancelar
        </button>
        <button type="button" className="carteira-btn-primario" onClick={salvar} disabled={salvando}>
          {salvando ? "Salvando..." : "Salvar baixa"}
        </button>
      </div>
    </Modal>
  );
}
