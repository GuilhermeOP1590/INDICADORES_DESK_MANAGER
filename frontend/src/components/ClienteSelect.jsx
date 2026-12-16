// Filtro global de cliente (loja) — vive junto da busca e da UF no topo das páginas de
// Manutenção, Engenharia e Equipamentos (molde do UfSelect). Com UF escolhida, lista só os
// clientes daquela UF. Quando ativo, mostra também o chip "Cliente: X ✕".
import { useEffect } from "react";
import { clienteForaDaUf, clientesDaUf } from "../lib/clientesFiltro.js";

export function ClienteSelect({ value, onChange, clientes, uf }) {
  // Trocar para uma UF que não é a do cliente escolhido limpa o filtro (senão a tela fica vazia).
  useEffect(() => {
    if (clienteForaDaUf(clientes, uf, value)) onChange("");
  }, [clientes, uf, value, onChange]);

  if (clientes.length === 0 && !value) return null;
  const opcoes = clientesDaUf(clientes, uf, value);

  return (
    <>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Cliente (loja)">
        <option value="">Todos os clientes</option>
        {opcoes.map((c) => (
          <option key={c.cliente} value={c.cliente}>
            {c.cliente}
          </option>
        ))}
      </select>
      {value && (
        <span className="filtro-chip">
          Cliente: <strong>{value}</strong>
          <button type="button" onClick={() => onChange("")} aria-label="Remover filtro de cliente" title="Remover filtro de cliente">
            ✕
          </button>
        </span>
      )}
    </>
  );
}
