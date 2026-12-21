// frontend/src/pages/ConfiguracaoNotificacoes.jsx
// Configurações → Notificações: quem recebe os relatórios automáticos pelo Telegram (bot
// @EcoManutbot). Cadastro de destinatários (supervisor por UF ou gerente consolidado), link de
// ativação, pré-visualização, envio de teste e histórico de envios.
import { useEffect, useRef, useState } from "react";
import {
  atualizarDestinatarioNotificacao,
  criarDestinatarioNotificacao,
  enviarTesteNotificacao,
  excluirDestinatarioNotificacao,
  fetchEnviosNotificacao,
  fetchNotificacoesDestinatarios,
  fetchPreviaNotificacao,
  urlPreviaPdfNotificacao,
  gerarNovoLinkNotificacao,
  sincronizarAtivacoesNotificacao,
} from "../api.js";
import { Modal } from "../components/Modal.jsx";

// UFs com filial atendidas pelos relatórios (mesma lista de UFS_RELATORIO no backend). SP não
// tem filial; o consolidado do gerente também só considera estas.
const UFS_NOTIFICACAO = ["MG", "BA"];
const ROTULO_CONSOLIDADO = `${UFS_NOTIFICACAO.join(" + ")} (consolidado)`;

const RELATORIOS_PADRAO = ["abertura", "fechamento", "semanal"];

const RELATORIO_LABEL = {
  abertura: "Abertura (08h)",
  fechamento: "Fechamento (18h)",
  semanal: "Resumo semanal (sex 14h)",
};

const RELATORIO_CURTO = {
  abertura: "Abertura",
  fechamento: "Fechamento",
  semanal: "Semanal",
};

const PERFIL_LABEL = { supervisor: "Supervisor", gerente: "Gerente" };

const FORM_VAZIO = { nome: "", perfil: "supervisor", uf: "", relatorios: ["abertura", "fechamento"], ativo: true };

const rotuloRelatorio = (tipo) => RELATORIO_LABEL[tipo] ?? tipo;

function formatarDataHora(iso) {
  if (!iso) return "—";
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return iso;
  return data.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
}

// Copia para a área de transferência; em HTTP sem contexto seguro cai no execCommand.
async function copiarTexto(texto) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      // tenta o método antigo abaixo
    }
  }
  const area = document.createElement("textarea");
  area.value = texto;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(area);
  return ok;
}

// Resumo do disparo automático mais recente: as entradas de um mesmo disparo compartilham `em`
// e `tipo`. Entrada com destinatarioId null = falha geral (nada foi enviado).
function resumoUltimoDisparo(envios) {
  const primeiro = envios.find((e) => !e.teste);
  if (!primeiro) return null;
  const doDisparo = envios.filter((e) => !e.teste && e.em === primeiro.em && e.tipo === primeiro.tipo);
  const falhaGeral = doDisparo.find((e) => e.destinatarioId === null || e.destinatarioId === undefined);
  const falhas = doDisparo.filter((e) => !e.ok).length;
  return {
    em: primeiro.em,
    tipo: primeiro.tipo,
    ok: falhas === 0,
    falhaGeral: falhaGeral ? falhaGeral.erro || "erro desconhecido" : null,
    enviados: doDisparo.filter((e) => e.ok).length,
    falhas,
  };
}

function mensagemSincronizacao(resultado, telegramConfigurado) {
  if (resultado.desativado) {
    return {
      tipo: "warning",
      texto: "Ativações automáticas desligadas neste ambiente — a verificação só funciona no servidor do Render.",
    };
  }
  if (!telegramConfigurado) {
    return { tipo: "warning", texto: "Token do Telegram não configurado no servidor — não foi possível verificar." };
  }
  const ativados = resultado.ativados ?? [];
  if (ativados.length === 0) return { tipo: "info", texto: "Nenhuma nova ativação." };
  const nomes = ativados.map((d) => d.nome).join(", ");
  return {
    tipo: "success",
    texto: ativados.length === 1 ? `1 pessoa ativada: ${nomes}.` : `${ativados.length} pessoas ativadas: ${nomes}.`,
  };
}

function mensagemTeste(resumo, nome, tipo) {
  if (resumo.erro) return { tipo: "error", texto: `Falha no envio de teste: ${resumo.erro}` };
  if (resumo.enviados > 0) return { tipo: "success", texto: `Teste de ${rotuloRelatorio(tipo)} enviado para ${nome}.` };
  if (resumo.falhas > 0) return { tipo: "error", texto: `O envio de teste para ${nome} falhou — veja o histórico abaixo.` };
  return { tipo: "warning", texto: `Nada foi enviado para ${nome} (destinatário inativo ou sem Telegram ativado?).` };
}

export default function ConfiguracaoNotificacoes() {
  const [state, setState] = useState({
    status: "loading",
    destinatarios: [],
    relatorios: RELATORIOS_PADRAO,
    telegramConfigurado: true,
    pollingAtivo: true,
    botUsuario: "EcoManutbot",
    error: null,
  });
  const [envios, setEnvios] = useState({ status: "loading", lista: [], error: null });
  const [form, setForm] = useState(FORM_VAZIO);
  const [editandoId, setEditandoId] = useState(null);
  const [erro, setErro] = useState(null);
  const [aviso, setAviso] = useState(null); // { tipo: success|info|warning|error, texto }
  const [ocupado, setOcupado] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [acao, setAcao] = useState(null); // { id, modo: previa|teste|novoLink|excluir, tipo }
  const [copiadoId, setCopiadoId] = useState(null);
  const [previa, setPrevia] = useState(null); // { nome, tipo, status, texto, erro }
  const formRef = useRef(null);
  const timerCopiado = useRef(null);

  function aplicarDados(dados) {
    setState({
      status: "ready",
      destinatarios: dados.destinatarios ?? [],
      relatorios: dados.relatorios?.length ? dados.relatorios : RELATORIOS_PADRAO,
      telegramConfigurado: dados.telegramConfigurado !== false,
      pollingAtivo: dados.pollingAtivo !== false,
      botUsuario: dados.botUsuario || "EcoManutbot",
      error: null,
    });
  }

  async function carregar() {
    try {
      aplicarDados(await fetchNotificacoesDestinatarios());
    } catch (error) {
      setState((s) => ({ ...s, status: "error", error: error.message }));
    }
  }

  async function carregarEnvios() {
    try {
      const { envios: lista } = await fetchEnviosNotificacao();
      setEnvios({ status: "ready", lista: lista ?? [], error: null });
    } catch (error) {
      setEnvios((s) => ({ ...s, status: "error", error: error.message }));
    }
  }

  useEffect(() => {
    carregar();
    carregarEnvios();
    return () => clearTimeout(timerCopiado.current);
  }, []);

  async function executar(fn) {
    setErro(null);
    setAviso(null);
    setOcupado(true);
    try {
      await fn();
      await carregar();
      return true;
    } catch (error) {
      setErro(error.message);
      return false;
    } finally {
      setOcupado(false);
    }
  }

  function dadosDoForm() {
    return {
      nome: form.nome,
      perfil: form.perfil,
      uf: form.perfil === "supervisor" ? form.uf : null,
      relatorios: form.relatorios,
      ativo: form.ativo,
    };
  }

  async function salvar(e) {
    e.preventDefault();
    const nome = form.nome.trim();
    const ok = await executar(() =>
      editandoId ? atualizarDestinatarioNotificacao(editandoId, dadosDoForm()) : criarDestinatarioNotificacao(dadosDoForm())
    );
    if (ok) {
      setAviso({
        tipo: "success",
        texto: editandoId
          ? `${nome} atualizado.`
          : `${nome} cadastrado. Agora copie o link de ativação na tabela e envie para a pessoa.`,
      });
      setForm(FORM_VAZIO);
      setEditandoId(null);
    }
  }

  function iniciarEdicao(d) {
    setErro(null);
    setAviso(null);
    setAcao(null);
    setEditandoId(d.id);
    setForm({
      nome: d.nome,
      perfil: d.perfil,
      uf: d.uf ?? "",
      relatorios: d.relatorios ?? [],
      ativo: d.ativo !== false,
    });
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function cancelarEdicao() {
    setEditandoId(null);
    setForm(FORM_VAZIO);
    setErro(null);
  }

  function alternarRelatorio(tipo) {
    setForm((f) => ({
      ...f,
      relatorios: f.relatorios.includes(tipo) ? f.relatorios.filter((r) => r !== tipo) : [...f.relatorios, tipo],
    }));
  }

  const alternarAtivo = (d) =>
    executar(() =>
      atualizarDestinatarioNotificacao(d.id, {
        nome: d.nome,
        perfil: d.perfil,
        uf: d.uf,
        relatorios: d.relatorios,
        ativo: !d.ativo,
      })
    );

  async function copiarLink(d) {
    const ok = await copiarTexto(d.linkAtivacao);
    if (ok) {
      setCopiadoId(d.id);
      clearTimeout(timerCopiado.current);
      timerCopiado.current = setTimeout(() => setCopiadoId(null), 2000);
    } else {
      setAviso({ tipo: "warning", texto: `Não consegui copiar automaticamente. Link de ${d.nome}: ${d.linkAtivacao}` });
    }
  }

  async function verificarAtivacoes() {
    setErro(null);
    setAviso(null);
    setSincronizando(true);
    try {
      const resultado = await sincronizarAtivacoesNotificacao();
      if (resultado.destinatarios) setState((s) => ({ ...s, destinatarios: resultado.destinatarios }));
      setAviso(mensagemSincronizacao(resultado, state.telegramConfigurado));
    } catch (error) {
      setErro(error.message);
    } finally {
      setSincronizando(false);
    }
  }

  function abrirAcao(d, modo) {
    setErro(null);
    setAviso(null);
    const tipoPadrao = d.relatorios?.[0] ?? state.relatorios[0];
    setAcao({ id: d.id, modo, tipo: tipoPadrao });
  }

  async function verPrevia(d, tipo) {
    setAcao(null);
    setPrevia({ id: d.id, nome: d.nome, tipo, status: "loading", texto: "", erro: null });
    try {
      const { texto } = await fetchPreviaNotificacao(d.id, tipo);
      setPrevia({ id: d.id, nome: d.nome, tipo, status: "ready", texto, erro: null });
    } catch (error) {
      setPrevia({ id: d.id, nome: d.nome, tipo, status: "error", texto: "", erro: error.message });
    }
  }

  async function enviarTeste(d, tipo) {
    setErro(null);
    setAviso(null);
    setOcupado(true);
    try {
      const resumo = await enviarTesteNotificacao(d.id, tipo);
      setAviso(mensagemTeste(resumo, d.nome, tipo));
      setAcao(null);
    } catch (error) {
      setErro(error.message);
    } finally {
      setOcupado(false);
      carregarEnvios();
    }
  }

  async function gerarNovoLink(d) {
    const ok = await executar(() => gerarNovoLinkNotificacao(d.id));
    if (ok) {
      setAcao(null);
      setAviso({ tipo: "success", texto: `Novo link gerado para ${d.nome}. Copie e envie para a pessoa ativar de novo.` });
    }
  }

  async function excluir(d) {
    const ok = await executar(() => excluirDestinatarioNotificacao(d.id));
    if (ok) {
      setAcao(null);
      if (editandoId === d.id) cancelarEdicao();
      setAviso({ tipo: "success", texto: `${d.nome} excluído.` });
    }
  }

  const nomePorId = new Map(state.destinatarios.map((d) => [d.id, d.nome]));
  // Destinatário antigo com outra UF: mantém o valor atual no select para não apagá-lo ao editar.
  const ufsDoSelect = form.uf && !UFS_NOTIFICACAO.includes(form.uf) ? [...UFS_NOTIFICACAO, form.uf] : UFS_NOTIFICACAO;
  const ativados = state.destinatarios.filter((d) => d.chatId !== null && d.chatId !== undefined).length;
  const ultimo = resumoUltimoDisparo(envios.lista);

  function renderAcoes(d) {
    const ativado = d.chatId !== null && d.chatId !== undefined;

    if (acao?.id === d.id && (acao.modo === "previa" || acao.modo === "teste")) {
      const ehTeste = acao.modo === "teste";
      return (
        <>
          <span className="meta">{ehTeste ? "Enviar teste de" : "Pré-visualizar"}</span>
          <select value={acao.tipo} onChange={(e) => setAcao({ ...acao, tipo: e.target.value })}>
            {state.relatorios.map((tipo) => (
              <option key={tipo} value={tipo}>
                {rotuloRelatorio(tipo)}
              </option>
            ))}
          </select>
          {ehTeste ? (
            <>
              <span className="meta">para {d.nome} agora?</span>
              <button type="button" className="carteira-btn-primario" onClick={() => enviarTeste(d, acao.tipo)} disabled={ocupado}>
                {ocupado ? "Enviando..." : "Sim, enviar"}
              </button>
            </>
          ) : (
            <button type="button" className="carteira-btn-primario" onClick={() => verPrevia(d, acao.tipo)}>
              Ver
            </button>
          )}
          <button type="button" className="refresh-btn" onClick={() => setAcao(null)}>
            Cancelar
          </button>
        </>
      );
    }

    if (acao?.id === d.id && acao.modo === "novoLink") {
      return (
        <>
          <span className="meta">
            {ativado
              ? `Gerar novo link? O celular atual de ${d.nome} deixa de receber até ativar de novo.`
              : "Gerar novo link? O link anterior deixa de funcionar."}
          </span>
          <button type="button" className="carteira-btn-primario" onClick={() => gerarNovoLink(d)} disabled={ocupado}>
            Sim, gerar
          </button>
          <button type="button" className="refresh-btn" onClick={() => setAcao(null)}>
            Não
          </button>
        </>
      );
    }

    if (acao?.id === d.id && acao.modo === "excluir") {
      return (
        <>
          <span className="meta">Excluir {d.nome}? Ele(a) deixa de receber os relatórios.</span>
          <button type="button" className="carteira-btn-perigo" onClick={() => excluir(d)} disabled={ocupado}>
            Sim, excluir
          </button>
          <button type="button" className="refresh-btn" onClick={() => setAcao(null)}>
            Não
          </button>
        </>
      );
    }

    return (
      <>
        <button type="button" className="refresh-btn" onClick={() => iniciarEdicao(d)}>
          Editar
        </button>
        <button type="button" className="refresh-btn" onClick={() => abrirAcao(d, "previa")}>
          Pré-visualizar
        </button>
        <button
          type="button"
          className="refresh-btn"
          onClick={() => abrirAcao(d, "teste")}
          disabled={!ativado || !state.telegramConfigurado}
          title={
            !state.telegramConfigurado
              ? "Token do Telegram não configurado no servidor"
              : ativado
                ? "Envia agora uma mensagem de teste para esta pessoa"
                : "A pessoa ainda não ativou o Telegram"
          }
        >
          Enviar teste
        </button>
        <button type="button" className="refresh-btn" onClick={() => abrirAcao(d, "novoLink")}>
          Gerar novo link
        </button>
        <button type="button" className="carteira-btn-perigo" onClick={() => abrirAcao(d, "excluir")}>
          Excluir
        </button>
      </>
    );
  }

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Notificações</h2>
          <p className="subtitle">
            Relatórios automáticos de chamados enviados pelo Telegram (bot{" "}
            <a href={`https://t.me/${state.botUsuario}`} target="_blank" rel="noreferrer">
              @{state.botUsuario}
            </a>
            ). Supervisores recebem a UF deles; gerentes recebem o consolidado {UFS_NOTIFICACAO.join(" + ")}.
          </p>
          <p className="subtitle">
            Agenda: segunda a sexta às 08h (abertura) e 18h (fechamento); sexta às 14h, resumo semanal. Todos vão em PDF
            (diários com a evolução dia a dia da semana; semanal com as últimas semanas). A abertura de segunda cobre o fim
            de semana.
          </p>
          <p className="subtitle">
            <strong>Como ativar:</strong> copie o link e envie para a pessoa; ela abre no celular e toca em Iniciar.
          </p>
        </div>
        <button type="button" className="refresh-btn" onClick={verificarAtivacoes} disabled={sincronizando || state.status !== "ready"}>
          {sincronizando ? "Verificando..." : "Verificar ativações"}
        </button>
      </div>

      {state.status === "ready" && !state.telegramConfigurado && (
        <div className="state-banner error">
          Token do Telegram não configurado no servidor — nenhum relatório será enviado até configurar
          TELEGRAM_BOT_TOKEN.
        </div>
      )}
      {state.status === "ready" && !state.pollingAtivo && (
        <p className="meta notif-aviso-discreto">
          Ativações automáticas desligadas neste ambiente (só rodam no servidor do Render).
        </p>
      )}

      <form ref={formRef} className="panel full-width notif-form" onSubmit={salvar}>
        <h2>{editandoId ? `Editando: ${state.destinatarios.find((d) => d.id === editandoId)?.nome ?? ""}` : "Novo destinatário"}</h2>
        <div className="filter-bar frota-form">
          <input
            className="search-input"
            placeholder="Nome (ex.: João — Supervisor SP)"
            value={form.nome}
            onChange={(e) => setForm({ ...form, nome: e.target.value })}
          />
          <select value={form.perfil} onChange={(e) => setForm({ ...form, perfil: e.target.value })} aria-label="Perfil">
            <option value="supervisor">Supervisor</option>
            <option value="gerente">Gerente</option>
          </select>
          {form.perfil === "supervisor" && (
            <select value={form.uf} onChange={(e) => setForm({ ...form, uf: e.target.value })} aria-label="UF">
              <option value="">Selecione a UF</option>
              {ufsDoSelect.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
          )}
          {form.perfil === "gerente" && <span className="meta">Recebe {ROTULO_CONSOLIDADO}</span>}
        </div>
        <div className="notif-checks">
          {state.relatorios.map((tipo) => (
            <label key={tipo}>
              <input type="checkbox" checked={form.relatorios.includes(tipo)} onChange={() => alternarRelatorio(tipo)} />{" "}
              {rotuloRelatorio(tipo)}
            </label>
          ))}
          <label>
            <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} /> Ativo
          </label>
        </div>
        <div className="carteira-acoes">
          <button type="submit" className="carteira-btn-primario" disabled={ocupado || !form.nome.trim()}>
            {editandoId ? "Salvar alterações" : "Adicionar destinatário"}
          </button>
          {editandoId && (
            <button type="button" className="refresh-btn" onClick={cancelarEdicao}>
              Cancelar
            </button>
          )}
        </div>
      </form>

      {erro && <div className="state-banner error">{erro}</div>}
      {aviso && <div className={`state-banner ${aviso.tipo === "error" ? "error" : aviso.tipo === "warning" ? "warning" : "notif-ok"}`}>{aviso.texto}</div>}
      {state.status === "error" && <div className="state-banner error">Erro ao carregar os destinatários: {state.error}</div>}
      {state.status === "loading" && <p className="subtitle">Carregando destinatários...</p>}

      {state.status === "ready" && (
        <div className="panel full-width">
          <h2>Destinatários</h2>
          <p className="subtitle">
            {state.destinatarios.length} cadastrado(s), {ativados} com Telegram ativado.
          </p>
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Perfil</th>
                <th>UF</th>
                <th>Relatórios</th>
                <th>Telegram</th>
                <th>Ativo</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {state.destinatarios.map((d) => {
                const ativado = d.chatId !== null && d.chatId !== undefined;
                return (
                  <tr key={d.id} className={d.ativo ? "" : "carteira-linha-bloqueada"}>
                    <td>
                      <strong>{d.nome}</strong>
                    </td>
                    <td>{PERFIL_LABEL[d.perfil] ?? d.perfil}</td>
                    <td>{d.perfil === "gerente" ? <span className="meta">{ROTULO_CONSOLIDADO}</span> : d.uf}</td>
                    <td>
                      <span className="notif-chips">
                        {(d.relatorios ?? []).map((tipo) => (
                          <span key={tipo} className="notif-chip" title={rotuloRelatorio(tipo)}>
                            {RELATORIO_CURTO[tipo] ?? tipo}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td>
                      {ativado ? (
                        <span>
                          ✅ Ativado
                          {d.telegramUsuario && <span className="meta"> @{d.telegramUsuario}</span>}
                          {d.ativadoEm && <span className="meta notif-bloco">em {formatarDataHora(d.ativadoEm)}</span>}
                        </span>
                      ) : (
                        <span className="notif-pendente">
                          ⏳ Aguardando ativação
                          <button type="button" className="refresh-btn" onClick={() => copiarLink(d)}>
                            {copiadoId === d.id ? "Copiado!" : "Copiar link"}
                          </button>
                        </span>
                      )}
                    </td>
                    <td>
                      <input type="checkbox" checked={d.ativo} disabled={ocupado} onChange={() => alternarAtivo(d)} />
                    </td>
                    <td className="carteira-acoes">{renderAcoes(d)}</td>
                  </tr>
                );
              })}
              {state.destinatarios.length === 0 && (
                <tr>
                  <td colSpan={7} className="meta">
                    Nenhum destinatário cadastrado ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel full-width">
        <div className="panel-header-row">
          <h2>Histórico de envios</h2>
          <button type="button" className="refresh-btn" onClick={carregarEnvios}>
            Atualizar
          </button>
        </div>
        {ultimo && (
          <p className={`notif-ultimo ${ultimo.ok ? "ok" : "falha"}`}>
            Último disparo automático: {formatarDataHora(ultimo.em)} ({rotuloRelatorio(ultimo.tipo)}) —{" "}
            {ultimo.falhaGeral
              ? `falha geral: ${ultimo.falhaGeral}`
              : ultimo.ok
                ? `ok (${ultimo.enviados} enviado(s))`
                : `falha (${ultimo.falhas} de ${ultimo.enviados + ultimo.falhas} não enviado(s))`}
          </p>
        )}
        {envios.status === "error" && <div className="state-banner error">Erro ao carregar o histórico: {envios.error}</div>}
        {envios.status === "loading" && <p className="subtitle">Carregando histórico...</p>}
        {envios.status === "ready" && (
          <table>
            <thead>
              <tr>
                <th>Data/hora</th>
                <th>Tipo</th>
                <th>Destinatário</th>
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {envios.lista.map((e, i) => {
                const falhaGeral = e.destinatarioId === null || e.destinatarioId === undefined;
                return (
                  <tr key={`${e.em}-${e.destinatarioId ?? "geral"}-${i}`}>
                    <td>{formatarDataHora(e.em)}</td>
                    <td>
                      {rotuloRelatorio(e.tipo)}
                      {e.teste && <span className="notif-chip notif-chip-teste">teste</span>}
                    </td>
                    <td>{falhaGeral ? "⚠️ Falha geral do disparo" : e.nome || nomePorId.get(e.destinatarioId) || e.destinatarioId}</td>
                    <td>
                      {e.ok ? "✅ Enviado" : "❌ Falhou"}
                      {/* Com ok, `erro` é só uma observação (ex.: semanal enviado em texto porque o PDF falhou). */}
                      {e.erro && <span className="meta notif-bloco">{e.erro}</span>}
                    </td>
                  </tr>
                );
              })}
              {envios.lista.length === 0 && (
                <tr>
                  <td colSpan={4} className="meta">
                    Nenhum envio registrado ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {previa && (
        <Modal title={`Pré-visualização — ${rotuloRelatorio(previa.tipo)} para ${previa.nome}`} onClose={() => setPrevia(null)}>
          {previa.status === "loading" && <p className="subtitle">Montando a mensagem...</p>}
          {previa.status === "error" && <div className="state-banner error">{previa.erro}</div>}
          {previa.status === "ready" && (
            <div className="notif-chat">
              {/* O backend escapa todo o conteúdo dinâmico (nomes de loja, UF etc.) ao montar o HTML do
                  Telegram; as únicas tags que chegam aqui são <b> e <a> geradas por ele. */}
              <div className="notif-bolha" dangerouslySetInnerHTML={{ __html: previa.texto }} />
              <p className="meta">Mensagem como sairia agora, com os dados atuais.</p>
              <p className="meta">
                {previa.tipo === "semanal"
                  ? "O resumo semanal vai como PDF anexo (com a evolução das últimas semanas) e uma legenda curta;"
                  : "O relatório vai como PDF anexo (com a evolução dia a dia da semana × semana anterior) e uma legenda curta;"}{" "}
                o texto acima só é enviado se o PDF falhar.{" "}
                <a className="refresh-btn" href={urlPreviaPdfNotificacao(previa.id, previa.tipo)} target="_blank" rel="noreferrer">
                  Abrir PDF
                </a>
              </p>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
