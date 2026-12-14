// frontend/src/components/carteira/SeletorVeiculo.jsx
// Escolha do veículo da carteira, mostrando se o carro está livre ou em uso na data da visita.
// Carro em uso só gera aviso (rota com mais de uma loja no mesmo dia é permitida).
import { rotuloVeiculo } from "../../lib/carteiraProgramacao.js";

export function SeletorVeiculo({ veiculos, valor, onChange, carregando }) {
  const ativos = veiculos.filter((v) => v.ativo);
  const selecionado = veiculos.find((v) => v.id === valor);

  return (
    <>
      <select value={valor} onChange={(e) => onChange(e.target.value)} disabled={carregando}>
        <option value="">{carregando ? "Carregando frota..." : "Sem veículo"}</option>
        {ativos.map((v) => (
          <option key={v.id} value={v.id}>
            {rotuloVeiculo(v)}
          </option>
        ))}
      </select>
      {!carregando && ativos.length === 0 && <span className="meta">Nenhum veículo ativo — cadastre em Configurações → Frota.</span>}
      {selecionado?.uso?.length > 0 && (
        <div className="state-banner carteira-aviso-veiculo">
          Este carro já está na {selecionado.uso.map((u) => `${u.id} (${u.loja})`).join(", ")} nesta data. Dá para salvar mesmo assim
          (rota com mais de uma loja).
        </div>
      )}
    </>
  );
}
