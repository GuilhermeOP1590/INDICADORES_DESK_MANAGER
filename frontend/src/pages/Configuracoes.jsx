import { useSearchParams } from "react-router-dom";
import { SubTabs } from "../components/SubTabs.jsx";
import ConfiguracaoStatus from "./ConfiguracaoStatus.jsx";
import ConfiguracaoEquipamentos from "./ConfiguracaoEquipamentos.jsx";
import ConfiguracaoFrota from "./ConfiguracaoFrota.jsx";
import ConfiguracaoPreventivas from "./ConfiguracaoPreventivas.jsx";
import ConfiguracaoNotificacoes from "./ConfiguracaoNotificacoes.jsx";

const ABAS = [
  { value: "status", label: "Status" },
  { value: "equipamentos", label: "Equipamentos" },
  { value: "preventivas", label: "Preventivas" },
  { value: "frota", label: "Frota" },
  { value: "notificacoes", label: "Notificações" },
];

export default function Configuracoes() {
  // Aba na URL (?aba=preventivas) para dar link direto — ex.: "alterar em Configurações" do plano.
  const [searchParams, setSearchParams] = useSearchParams();
  const aba = ABAS.some((a) => a.value === searchParams.get("aba")) ? searchParams.get("aba") : "status";
  const setAba = (nova) => setSearchParams(nova === "status" ? {} : { aba: nova }, { replace: true });

  return (
    <div>
      <SubTabs options={ABAS} active={aba} onChange={setAba} />
      {aba === "status" && <ConfiguracaoStatus />}
      {aba === "equipamentos" && <ConfiguracaoEquipamentos />}
      {aba === "preventivas" && <ConfiguracaoPreventivas />}
      {aba === "frota" && <ConfiguracaoFrota />}
      {aba === "notificacoes" && <ConfiguracaoNotificacoes />}
    </div>
  );
}
