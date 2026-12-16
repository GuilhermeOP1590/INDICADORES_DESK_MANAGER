// frontend/src/lib/FiltroClienteContext.jsx
// Filtro global de cliente (loja) compartilhado por Manutenção, Engenharia e Equipamentos:
// escolher uma loja numa página mantém a escolha ao trocar de página. Persiste na
// sessionStorage (sobrevive a recarregar a aba, some ao fechar).
import { createContext, useCallback, useContext, useMemo, useState } from "react";

const CHAVE_STORAGE = "indicadores-desk:filtro-cliente";
const FiltroClienteContext = createContext({ cliente: "", setCliente: () => {} });

function lerSalvo() {
  try {
    return sessionStorage.getItem(CHAVE_STORAGE) ?? "";
  } catch {
    return "";
  }
}

export function FiltroClienteProvider({ children }) {
  const [cliente, setClienteState] = useState(lerSalvo);

  const setCliente = useCallback((valor) => {
    const novo = valor ?? "";
    setClienteState(novo);
    try {
      if (novo) sessionStorage.setItem(CHAVE_STORAGE, novo);
      else sessionStorage.removeItem(CHAVE_STORAGE);
    } catch {
      // sessionStorage indisponível (modo privado restrito): segue só em memória.
    }
  }, []);

  const valor = useMemo(() => ({ cliente, setCliente }), [cliente, setCliente]);
  return <FiltroClienteContext.Provider value={valor}>{children}</FiltroClienteContext.Provider>;
}

export function useFiltroCliente() {
  return useContext(FiltroClienteContext);
}
