// frontend/src/pages/CarteiraTrabalho.jsx
// Carteira de Trabalho (loja a loja): shell com as sub-abas e o overlay de impressão. A montagem
// e o acompanhamento ficam em components/carteira/.
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { fetchCarteiras } from "../api.js";
import { SubTabs } from "../components/SubTabs.jsx";
import { CarteiraImpressao } from "../components/CarteiraImpressao.jsx";
import { NovaCarteira } from "../components/carteira/NovaCarteira.jsx";
import { CarteirasLista } from "../components/carteira/CarteirasLista.jsx";

export default function CarteiraTrabalho() {
  const [searchParams] = useSearchParams();
  const [aba, setAba] = useState("nova");
  const [impressao, setImpressao] = useState(null); // { carteira, preVisualizacao }
  const [totais, setTotais] = useState(null);

  // Contadores das abas. Atualiza ao trocar de aba (depois de salvar uma carteira nova, por ex.).
  useEffect(() => {
    fetchCarteiras({})
      .then((r) => setTotais(r.totais))
      .catch(() => {});
  }, [aba]);

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Carteira de Trabalho</h2>
          <p className="subtitle">
            Monte a carteira de uma equipe para uma loja, programe o veículo, imprima em A4 e acompanhe até a conclusão no Desk.
          </p>
        </div>
      </div>

      <SubTabs
        options={[
          { value: "nova", label: "Nova carteira" },
          { value: "Pendente", label: "Pendentes", count: totais?.Pendente },
          { value: "Em andamento", label: "Em andamento", count: totais?.["Em andamento"] },
          { value: "Concluída", label: "Concluídas", count: totais?.["Concluída"] },
        ]}
        active={aba}
        onChange={setAba}
      />

      {aba === "nova" ? (
        <NovaCarteira
          lojaInicial={searchParams.get("loja") ?? ""}
          preMarcarPecaEnviada={searchParams.get("pre") === "pecaEnviada"}
          onImprimir={setImpressao}
        />
      ) : (
        <CarteirasLista key={aba} situacao={aba} onImprimir={setImpressao} onTotais={setTotais} />
      )}

      {impressao && (
        <CarteiraImpressao
          carteira={impressao.carteira}
          preVisualizacao={impressao.preVisualizacao}
          onFechar={() => setImpressao(null)}
        />
      )}
    </div>
  );
}
