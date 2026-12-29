// Janelas (formulários) da Preventiva Climatização. A tela diz qual abrir em `janela`:
//   "nova" {lojaId?, tipos?, data?} | "editar" | "remarcar" | "cancelar" | "concluir" | "corrigir" | "reabrir" | "excluir" |
//   "conferir" | "chamado" {id} | "registrar" {lojaId?} | "lote" {} | "cadastro" {lojaId?} |
//   "encerrar" {lojaId, maquina: "C" | "A"} | "pausar" {lojaId} | "reativar" {lojaId} | "dias" {}
//   "editar" e "cancelar" aceitam `depois`: a janela que abre ao salvar.
import { useEffect, useRef } from "react";
import { JanelaCadastro } from "./JanelaCadastro.jsx";
import { JanelaChamado, JanelaConferir } from "./JanelaChamado.jsx";
import { JanelaConclusao } from "./JanelaConclusao.jsx";
import { JanelaExcluir, JanelaReabrir } from "./JanelaDesfazer.jsx";
import { JanelaDias } from "./JanelaDias.jsx";
import { JanelaEncerrar, JanelaPausar, JanelaReativar } from "./JanelaLoja.jsx";
import { JanelaLote } from "./JanelaLote.jsx";
import { JanelaCancelar, JanelaProgramacao, JanelaRemarcar } from "./JanelaProgramacao.jsx";
import "./janelas.css";

const JANELAS = {
  nova: JanelaProgramacao,
  editar: JanelaProgramacao,
  remarcar: JanelaRemarcar,
  cancelar: JanelaCancelar,
  concluir: JanelaConclusao,
  corrigir: JanelaConclusao,
  registrar: JanelaConclusao,
  reabrir: JanelaReabrir,
  excluir: JanelaExcluir,
  conferir: JanelaConferir,
  chamado: JanelaChamado,
  lote: JanelaLote,
  cadastro: JanelaCadastro,
  encerrar: JanelaEncerrar,
  pausar: JanelaPausar,
  reativar: JanelaReativar,
  dias: JanelaDias,
};

// O foco volta para quem abriu a janela ou, se ele saiu da tela ao salvar, para o bloco onde estava.
function useDevolverFoco(aberta) {
  const caminho = useRef(null);
  if (aberta && !caminho.current) {
    caminho.current = [];
    for (let el = document.activeElement; el && el !== document.body; el = el.parentElement) caminho.current.push(el);
  }
  useEffect(() => {
    if (!aberta) return undefined;
    const rolagem = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = rolagem;
      const alvo = caminho.current?.find((el) => el.isConnected && el.id !== "root");
      caminho.current = null;
      if (!alvo) return;
      if (!alvo.matches("button, input, select, textarea, a[href], [tabindex]")) alvo.tabIndex = -1;
      alvo.focus({ preventScroll: true });
    };
  }, [aberta]);
}

export function JanelaPreventiva({ janela, ...props }) {
  const Janela = JANELAS[janela?.tipo];
  useDevolverFoco(!!Janela);
  return Janela ? <Janela key={JSON.stringify(janela)} janela={janela} {...props} /> : null;
}
