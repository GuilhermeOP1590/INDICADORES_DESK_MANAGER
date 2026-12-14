// frontend/src/pages/CarteiraTrabalho.jsx
// Carteira de Trabalho (loja a loja): shell com as sub-abas e o overlay de impressão. A montagem
// e o acompanhamento ficam em components/carteira/.
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SubTabs } from "../components/SubTabs.jsx";
import { CarteiraImpressao } from "../components/CarteiraImpressao.jsx";
import { NovaCarteira } from "../components/carteira/NovaCarteira.jsx";
import { CarteirasEmitidas } from "../components/carteira/CarteirasEmitidas.jsx";

export default function CarteiraTrabalho() {
  const [searchParams] = useSearchParams();
  const [aba, setAba] = useState("nova");
  const [impressao, setImpressao] = useState(null); // { carteira, preVisualizacao }

  return (
    <div>
      <div className="page-toolbar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Carteira de Trabalho</h2>
          <p className="subtitle">
            Monte a carteira de atividades de um técnico para uma loja, imprima em A4 e dê baixa no retorno.
          </p>
        </div>
      </div>

      <SubTabs
        options={[
          { value: "nova", label: "Nova carteira" },
          { value: "emitidas", label: "Carteiras emitidas" },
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
        <CarteirasEmitidas onImprimir={setImpressao} />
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
