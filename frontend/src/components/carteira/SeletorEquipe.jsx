// frontend/src/components/carteira/SeletorEquipe.jsx
// Escolha dos técnicos da carteira (1 ou mais) com ★ para o responsável — quem vai para o PCM.
import { useState } from "react";
import { normalizarTexto } from "../../lib/carteiraBusca.js";
import { alternarMembro, definirResponsavel } from "../../lib/carteiraProgramacao.js";

export function SeletorEquipe({ tecnicos, valor, onChange }) {
  const [filtro, setFiltro] = useState("");
  const { equipe, responsavel } = valor;
  const termo = normalizarTexto(filtro).trim();
  const visiveis = tecnicos.filter((t) => !termo || equipe.includes(t.pessoa) || normalizarTexto(t.pessoa).includes(termo));

  return (
    <div className="carteira-equipe">
      <input type="search" className="search-input" placeholder="Filtrar técnico..." value={filtro} onChange={(e) => setFiltro(e.target.value)} />
      <div className="carteira-equipe-lista">
        {visiveis.map((t) => {
          const marcado = equipe.includes(t.pessoa);
          const ehResponsavel = responsavel === t.pessoa;
          return (
            <div key={t.pessoa} className={`carteira-equipe-item ${marcado ? "marcado" : ""}`}>
              <label>
                <input type="checkbox" checked={marcado} onChange={() => onChange(alternarMembro(valor, t.pessoa))} />
                {t.pessoa} <span className="meta">({t.grupo})</span>
              </label>
              <button
                type="button"
                className={`carteira-btn-estrela ${ehResponsavel ? "ativa" : ""}`}
                title={ehResponsavel ? "Responsável" : "Marcar como responsável"}
                aria-pressed={ehResponsavel}
                onClick={() => onChange(definirResponsavel(valor, t.pessoa))}
              >
                {ehResponsavel ? "★" : "☆"}
              </button>
            </div>
          );
        })}
        {visiveis.length === 0 && <span className="meta">Nenhum técnico encontrado.</span>}
      </div>
      {equipe.length > 0 && (
        <span className="meta">
          {equipe.length} técnico(s) · responsável: <strong>{responsavel}</strong>
        </span>
      )}
    </div>
  );
}
