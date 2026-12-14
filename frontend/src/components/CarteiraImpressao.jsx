// frontend/src/components/CarteiraImpressao.jsx
// Folha A4 da Carteira de Trabalho, num overlay em tela cheia. Renderizada via portal direto no
// <body> pra que o CSS de impressão (@media print em styles.css) consiga esconder o app inteiro
// e imprimir só a folha.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import logoEconomart from "../assets/economart-logo-documento.png";
import { formatBR } from "../lib/datas.js";
import { equipeDaCarteira, formatarPlaca } from "../lib/carteiraProgramacao.js";

const STATUS_PECA_NA_LOJA = "Peça Enviada para Loja";
const LIMITE_DESCRICAO = 400;

function truncar(texto, limite) {
  const limpo = (texto ?? "").replace(/\s+/g, " ").trim();
  if (limpo.length <= limite) return limpo;
  return `${limpo.slice(0, limite).trimEnd()}…`;
}

function diaMes(iso) {
  if (!iso) return "";
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function dataEmissao(carteira) {
  const data = carteira.criadaEm ? new Date(carteira.criadaEm) : new Date();
  return data.toLocaleDateString("pt-BR");
}

function urgente(urgencia) {
  return urgencia === "Crítica" || urgencia === "Alta";
}

export function CarteiraImpressao({ carteira, preVisualizacao = false, onFechar }) {
  useEffect(() => {
    document.body.classList.add("carteira-imprimindo");
    function onKeyDown(e) {
      if (e.key === "Escape") onFechar();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.classList.remove("carteira-imprimindo");
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onFechar]);

  const itens = carteira.itens ?? [];
  const { equipe, responsavel } = equipeDaCarteira(carteira);

  return createPortal(
    <div className="carteira-overlay">
      <div className="carteira-overlay-barra">
        <span>
          {preVisualizacao ? "Pré-visualização (não salva)" : `Carteira ${carteira.id}`} · {itens.length} atividade(s)
        </span>
        <div className="carteira-overlay-acoes">
          <button type="button" className="carteira-btn-primario" onClick={() => window.print()}>
            Imprimir
          </button>
          <button type="button" className="refresh-btn" onClick={onFechar}>
            Fechar
          </button>
        </div>
      </div>

      <div className="carteira-folha">
        {/* Tabela "moldura": o <tfoot> com as assinaturas é repetido pelo navegador no pé de CADA
            página impressa, então toda folha A4 sai com o campo de assinatura. */}
        <table className="carteira-pagina">
          <tfoot>
            <tr>
              <td>
                <div className="carteira-folha-assinaturas">
                  {(equipe.length > 0 ? equipe : ["Técnico"]).map((pessoa) => (
                    <div key={pessoa}>
                      <div className="carteira-linha-assinatura" />
                      {pessoa}
                      {pessoa === responsavel ? " (responsável)" : ""}
                    </div>
                  ))}
                  <div>
                    <div className="carteira-linha-assinatura" />
                    Responsável da loja
                  </div>
                  <div>
                    <div className="carteira-linha-assinatura" />
                    Data/hora de saída
                  </div>
                </div>
              </td>
            </tr>
          </tfoot>
          <tbody>
            <tr>
              <td>
        {preVisualizacao && <div className="carteira-tarja">PRÉ-VISUALIZAÇÃO — NÃO SALVA</div>}

        <header className="carteira-folha-cabecalho">
          <img src={logoEconomart} alt="Economart" className="carteira-folha-logo" />
          <div className="carteira-folha-titulo">
            <h1>CARTEIRA DE TRABALHO</h1>
            <span>Manutenção — atividades por loja</span>
          </div>
          <div className="carteira-folha-numero">
            <strong>{preVisualizacao ? "—" : carteira.id}</strong>
            <span>Emissão: {dataEmissao(carteira)}</span>
          </div>
        </header>

        <div className="carteira-folha-grade">
          <div>
            <span>Loja</span>
            <strong>
              {carteira.loja}
              {carteira.uf ? ` · ${carteira.uf}` : ""}
            </strong>
          </div>
          <div>
            <span>Equipe</span>
            <strong>{equipe.length > 0 ? equipe.map((p) => (p === responsavel ? `★ ${p}` : p)).join(", ") : "—"}</strong>
            {carteira.grupo && <em>{carteira.grupo} · ★ responsável</em>}
          </div>
          <div>
            <span>Veículo</span>
            {carteira.veiculo ? (
              <>
                <strong>{formatarPlaca(carteira.veiculo.placa)}</strong>
                <em>{carteira.veiculo.modelo}</em>
                <em>KM saída ________ · KM chegada ________</em>
              </>
            ) : (
              <strong>Sem veículo</strong>
            )}
          </div>
          <div>
            <span>Data da visita</span>
            <strong>{carteira.dataVisita ? formatBR(carteira.dataVisita) : "—"}</strong>
          </div>
          <div>
            <span>Atividades</span>
            <strong>{itens.length}</strong>
          </div>
        </div>

        {carteira.orientacoes && (
          <div className="carteira-folha-orientacoes">
            <span>Orientações</span>
            <p>{carteira.orientacoes}</p>
          </div>
        )}

        <table className="carteira-folha-tabela">
          <thead>
            <tr>
              <th className="carteira-col-num">#</th>
              <th>Chamado / Atividade</th>
              <th className="carteira-col-urg">Urgência</th>
              <th className="carteira-col-prazo">Prazo</th>
              <th className="carteira-col-servico">Serviço executado</th>
              <th className="carteira-col-hora">Chegada / Saída</th>
              <th className="carteira-col-sit">Situação</th>
            </tr>
          </thead>
          <tbody>
            {itens.map((item, i) => {
              const status = item.statusNaEmissao ?? item.status;
              const pecaNaLoja = status === STATUS_PECA_NA_LOJA;
              const descricao = truncar(item.descricaoAbertura, LIMITE_DESCRICAO);
              const ics = item.ics ?? [];
              return (
                <tr key={item.codChamado}>
                  <td className="carteira-col-num">{i + 1}</td>
                  <td>
                    <div className="carteira-item-titulo">
                      <strong>{item.codChamado}</strong> · {item.assunto}
                      {pecaNaLoja && <span className="carteira-selo carteira-selo-peca">PEÇA NA LOJA</span>}
                    </div>
                    <div className="carteira-item-sub">
                      {[
                        item.especialidade,
                        item.diasEmAberto !== null && item.diasEmAberto !== undefined ? `aberto há ${item.diasEmAberto} dias` : null,
                        status,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    {item.solicitante && <div className="carteira-item-sub">Solicitante: {item.solicitante}</div>}
                    {ics.length > 0 && <div className="carteira-item-sub">Equipamento/IC: {ics.join(", ")}</div>}
                    {descricao && <div className="carteira-item-desc">{descricao}</div>}
                    {item.observacao && <div className="carteira-item-obs">Obs.: {item.observacao}</div>}
                  </td>
                  <td className="carteira-col-urg">
                    {urgente(item.urgencia) ? (
                      <>
                        <span className={`carteira-selo carteira-selo-${item.urgencia === "Crítica" ? "critica" : "alta"}`}>
                          {item.urgencia}
                        </span>
                        <div className="carteira-urgente">URGENTE — executar até {diaMes(item.prazo)}</div>
                      </>
                    ) : (
                      item.urgencia
                    )}
                  </td>
                  <td className="carteira-col-prazo">{item.prazo ? formatBR(item.prazo) : "—"}</td>
                  <td className="carteira-col-servico">
                    <div className="carteira-espaco-escrita" />
                  </td>
                  <td className="carteira-col-hora">
                    <div>Cheg. __:__</div>
                    <div>Saída __:__</div>
                  </td>
                  <td className="carteira-col-sit">
                    <div>☐ Concluído</div>
                    <div>☐ Pendente</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="carteira-folha-caixa">
          <span>Observações do técnico / peças utilizadas</span>
        </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>,
    document.body
  );
}
