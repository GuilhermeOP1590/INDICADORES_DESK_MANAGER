// frontend/src/components/carteira/SemanaProgramacao.jsx
// Calendário semanal (seg–dom) na montagem da carteira: mostra as carteiras já programadas
// (loja, equipe, carro, atividades, situação), a carteira em montagem como rascunho no dia
// escolhido e avisa quando o carro ou um técnico já está em outra carteira no mesmo dia.
// Clicar no cabeçalho de um dia define a data da visita.
import { useEffect, useMemo, useState } from "react";
import { fetchCarteiras } from "../../api.js";
import { formatISO } from "../../lib/datas.js";
import { equipeDaCarteira, formatarPlaca } from "../../lib/carteiraProgramacao.js";
import { agruparPorDia, conflitosComRascunho, deslocarSemana, diasDaSemana } from "../../lib/carteiraSemana.js";
import { CLASSE_SITUACAO } from "./constantes.js";

const NOMES_DIA = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];

function diaMes(iso) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function rotuloEquipe(equipe, responsavel) {
  if (equipe.length === 0) return "sem equipe";
  const principal = responsavel ?? equipe[0];
  const primeiroNome = principal.split(" ")[0];
  return equipe.length > 1 ? `★ ${primeiroNome} +${equipe.length - 1}` : `★ ${primeiroNome}`;
}

export function SemanaProgramacao({ dataVisita, onEscolherDia, rascunho, versao }) {
  const [base, setBase] = useState(dataVisita || formatISO(new Date()));
  const [estado, setEstado] = useState({ status: "loading", carteiras: [], error: null });
  const hoje = formatISO(new Date());

  // A semana acompanha a data da visita escolhida no painel.
  useEffect(() => {
    if (dataVisita) setBase(dataVisita);
  }, [dataVisita]);

  useEffect(() => {
    let ativo = true;
    setEstado((s) => ({ ...s, status: "loading" }));
    fetchCarteiras({})
      .then(({ carteiras }) => ativo && setEstado({ status: "ready", carteiras, error: null }))
      .catch((error) => ativo && setEstado({ status: "error", carteiras: [], error: error.message }));
    return () => {
      ativo = false;
    };
  }, [versao]);

  const dias = useMemo(() => diasDaSemana(base), [base]);
  const porDia = useMemo(() => agruparPorDia(estado.carteiras, dias), [estado.carteiras, dias]);
  const conflitos = useMemo(
    () =>
      conflitosComRascunho(estado.carteiras, {
        dataVisita,
        equipe: rascunho.equipe,
        veiculoId: rascunho.veiculoId,
      }),
    [estado.carteiras, dataVisita, rascunho.equipe, rascunho.veiculoId]
  );
  const temRascunho = Boolean(rascunho.loja || rascunho.equipe.length > 0 || rascunho.qtd > 0);

  return (
    <section className="semana-prog">
      <div className="semana-prog-topo">
        <strong>Programação da semana</strong>
        <span className="semana-prog-periodo">
          {diaMes(dias[0])} a {diaMes(dias[6])}/{dias[6].slice(0, 4)}
        </span>
        {estado.status === "loading" && <span className="semana-prog-periodo">carregando…</span>}
        <div className="semana-prog-nav">
          <button type="button" className="refresh-btn" onClick={() => setBase((b) => deslocarSemana(b, -1))} title="Semana anterior">
            ‹
          </button>
          <button type="button" className="refresh-btn" onClick={() => setBase(dataVisita || hoje)}>
            Semana da visita
          </button>
          <button type="button" className="refresh-btn" onClick={() => setBase((b) => deslocarSemana(b, 1))} title="Próxima semana">
            ›
          </button>
        </div>
      </div>

      {estado.status === "error" && <div className="state-banner error">Erro ao carregar a programação: {estado.error}</div>}

      <div className="semana-prog-grade">
        {dias.map((dia, i) => {
          const carteiras = porDia.get(dia) ?? [];
          const escolhido = dia === dataVisita;
          return (
            <div key={dia} className={`semana-prog-dia${escolhido ? " escolhido" : ""}${dia === hoje ? " hoje" : ""}`}>
              <button
                type="button"
                className="semana-prog-cabecalho"
                onClick={() => onEscolherDia(dia)}
                title="Programar a visita neste dia"
              >
                <span>{NOMES_DIA[i]}</span>
                <strong>{diaMes(dia)}</strong>
                {carteiras.length > 0 && <em>{carteiras.length} carteira(s)</em>}
              </button>

              {escolhido && temRascunho && (
                <div className="semana-prog-cartao rascunho">
                  <strong>{rascunho.loja || "Loja a definir"}</strong>
                  <span>{rotuloEquipe(rascunho.equipe, rascunho.responsavel)}</span>
                  <span>{rascunho.veiculoPlaca ? `🚗 ${rascunho.veiculoPlaca}` : "sem veículo"}</span>
                  <span>{rascunho.qtd} ativ.</span>
                  <span className="semana-prog-tag">em montagem</span>
                </div>
              )}

              {carteiras.map((c) => {
                const { equipe, responsavel } = equipeDaCarteira(c);
                const conflito = escolhido && conflitos.ids.has(c.id);
                return (
                  <div
                    key={c.id}
                    className={`semana-prog-cartao${conflito ? " conflito" : ""}`}
                    title={`${c.id} · ${c.loja}\nEquipe: ${equipe.join(", ") || "—"}\nVeículo: ${
                      c.veiculo ? `${formatarPlaca(c.veiculo.placa)} ${c.veiculo.modelo ?? ""}` : "sem veículo"
                    }`}
                  >
                    <strong>{c.loja}</strong>
                    <span>{rotuloEquipe(equipe, responsavel)}</span>
                    <span>{c.veiculo ? `🚗 ${formatarPlaca(c.veiculo.placa)}` : "sem veículo"}</span>
                    <span>
                      {c.id} · {c.progresso?.total ?? 0} ativ.
                    </span>
                    <span className={`carteira-selo ${CLASSE_SITUACAO[c.situacao] ?? ""}`}>{c.situacao}</span>
                  </div>
                );
              })}

              {carteiras.length === 0 && !(escolhido && temRascunho) && <div className="semana-prog-vazio">livre</div>}
            </div>
          );
        })}
      </div>

      {(conflitos.veiculo.length > 0 || conflitos.tecnicos.length > 0) && (
        <div className="state-banner semana-prog-alerta">
          {conflitos.veiculo.length > 0 && (
            <div>
              ⚠ O carro {rascunho.veiculoPlaca} já está programado neste dia em{" "}
              {conflitos.veiculo.map((v) => `${v.id} (${v.loja})`).join(", ")}.
            </div>
          )}
          {conflitos.tecnicos.map((t) => (
            <div key={`${t.pessoa}-${t.id}`}>
              ⚠ {t.pessoa} já está na {t.id} ({t.loja}) neste dia.
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
