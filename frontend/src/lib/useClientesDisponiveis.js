import { useEffect, useState } from "react";
import { fetchClientesDisponiveis } from "../api.js";

// Lista [{ cliente, uf }] para o ClienteSelect (mesmo padrão de useUfsDisponiveis).
export function useClientesDisponiveis() {
  const [clientes, setClientes] = useState([]);

  useEffect(() => {
    fetchClientesDisponiveis()
      .then((resultado) => setClientes(resultado.clientes ?? []))
      .catch(() => setClientes([]));
  }, []);

  return clientes;
}
