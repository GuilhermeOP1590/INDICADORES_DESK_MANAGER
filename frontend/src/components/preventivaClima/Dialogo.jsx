// frontend/src/components/preventivaClima/Dialogo.jsx
import { useEffect, useId, useRef } from "react";

const FOCAVEIS = "button, input, select, textarea, a[href], summary";

// Janela só de leitura (ficha, detalhe, lista do dia). Os formulários ficam em Janelas.jsx.
export function Dialogo({ titulo, largura = 540, onFechar, onVoltar, rodape, children }) {
  const cartao = useRef(null);
  const tituloRef = useRef(null);
  const idTitulo = useId();
  const sair = useRef(null);
  sair.current = onVoltar ?? onFechar;

  useEffect(() => {
    tituloRef.current?.focus();
    const rolagem = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = rolagem;
    };
  }, []);

  useEffect(() => {
    function aoTeclar(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        sair.current();
        return;
      }
      if (e.key !== "Tab" || !cartao.current) return;
      const focaveis = [...cartao.current.querySelectorAll(FOCAVEIS)].filter((x) => !x.disabled && x.offsetParent);
      if (!focaveis.length) return;
      const atual = document.activeElement;
      const fora = !cartao.current.contains(atual) || atual === tituloRef.current;
      if (e.shiftKey && (fora || atual === focaveis[0])) {
        e.preventDefault();
        focaveis.at(-1).focus();
      } else if (!e.shiftKey && atual === focaveis.at(-1)) {
        e.preventDefault();
        focaveis[0].focus();
      }
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, []);

  return (
    <div className="pvc-fundo" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div className="pvc-dialogo" ref={cartao} role="dialog" aria-modal="true" aria-labelledby={idTitulo} style={{ maxWidth: largura }}>
        <div className="pvc-dialogo-topo">
          {onVoltar && (
            <button type="button" className="pvc-btn" onClick={onVoltar}>← Voltar</button>
          )}
          <h2 id={idTitulo} ref={tituloRef} tabIndex={-1}>{titulo}</h2>
          <button type="button" className="pvc-btn" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>
        <div className="pvc-dialogo-corpo">{children}</div>
        {rodape && <div className="pvc-dialogo-rodape">{rodape}</div>}
      </div>
    </div>
  );
}
