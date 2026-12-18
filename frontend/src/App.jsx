import { lazy, Suspense } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import logoEconomart from "./assets/economart-logo.png";
import { FiltroClienteProvider } from "./lib/FiltroClienteContext.jsx";

// Cada página vira um chunk separado (React.lazy) — o navegador só baixa o código da tela
// aberta. O mesmo mapa de importadores é usado para pré-carregar a página quando o usuário
// passa o mouse/foca no link do menu, de modo que o chunk já esteja pronto ao clicar.
const importadores = {
  Dashboard: () => import("./pages/Dashboard.jsx"),
  Manutencao: () => import("./pages/Manutencao.jsx"),
  EquipamentosPorIc: () => import("./pages/EquipamentosPorIc.jsx"),
  Engenharia: () => import("./pages/Engenharia.jsx"),
  Orcamento: () => import("./pages/Orcamento.jsx"),
  Performance: () => import("./pages/Performance.jsx"),
  Pcm: () => import("./pages/Pcm.jsx"),
  ChamadosPrioritarios: () => import("./pages/ChamadosPrioritarios.jsx"),
  ChamadosCondenados: () => import("./pages/ChamadosCondenados.jsx"),
  ChamadosAguardandoPeca: () => import("./pages/ChamadosAguardandoPeca.jsx"),
  CarteiraTrabalho: () => import("./pages/CarteiraTrabalho.jsx"),
  FechamentoSemanal: () => import("./pages/FechamentoSemanal.jsx"),
  Configuracoes: () => import("./pages/Configuracoes.jsx"),
};

const Dashboard = lazy(importadores.Dashboard);
const Manutencao = lazy(importadores.Manutencao);
const EquipamentosPorIc = lazy(importadores.EquipamentosPorIc);
const Engenharia = lazy(importadores.Engenharia);
const Orcamento = lazy(importadores.Orcamento);
const Performance = lazy(importadores.Performance);
const Pcm = lazy(importadores.Pcm);
const ChamadosPrioritarios = lazy(importadores.ChamadosPrioritarios);
const ChamadosCondenados = lazy(importadores.ChamadosCondenados);
const ChamadosAguardandoPeca = lazy(importadores.ChamadosAguardandoPeca);
const CarteiraTrabalho = lazy(importadores.CarteiraTrabalho);
const FechamentoSemanal = lazy(importadores.FechamentoSemanal);
const Configuracoes = lazy(importadores.Configuracoes);

// Rota do menu -> página, para o preload ao passar o mouse/focar.
const importadorPorRota = {
  "/": importadores.Dashboard,
  "/manutencao": importadores.Manutencao,
  "/equipamentos-ic": importadores.EquipamentosPorIc,
  "/engenharia": importadores.Engenharia,
  "/orcamento": importadores.Orcamento,
  "/performance": importadores.Performance,
  "/pcm": importadores.Pcm,
  "/prioritarios": importadores.ChamadosPrioritarios,
  "/condenados": importadores.ChamadosCondenados,
  "/aguardando-peca": importadores.ChamadosAguardandoPeca,
  "/carteira": importadores.CarteiraTrabalho,
  "/fechamento-semanal": importadores.FechamentoSemanal,
  "/configuracoes": importadores.Configuracoes,
};

function preCarregar(rota) {
  importadorPorRota[rota]?.().catch(() => {
    // Falha no preload é silenciosa: o lazy tenta de novo ao navegar.
  });
}

// Props de preload para os NavLinks do menu.
function propsPreload(rota) {
  return { onMouseEnter: () => preCarregar(rota), onFocus: () => preCarregar(rota) };
}

export default function App() {
  return (
    <FiltroClienteProvider>
    <div className="app">
      <header className="app-header">
        <div className="app-brand">
          <img src={logoEconomart} alt="Economart" className="app-logo" />
          <h1>Indicadores Manutenção - Melhoria Contínua</h1>
        </div>
        <nav className="top-nav">
          <NavLink to="/" {...propsPreload("/")} end className={({ isActive }) => (isActive ? "active" : "")}>
            Dashboard
          </NavLink>
          <NavLink to="/manutencao" {...propsPreload("/manutencao")} className={({ isActive }) => (isActive ? "active" : "")}>
            Manutenção
          </NavLink>
          <NavLink to="/equipamentos-ic" {...propsPreload("/equipamentos-ic")} className={({ isActive }) => (isActive ? "active" : "")}>
            Equipamentos
          </NavLink>
          <NavLink to="/engenharia" {...propsPreload("/engenharia")} className={({ isActive }) => (isActive ? "active" : "")}>
            Engenharia
          </NavLink>
          <NavLink to="/orcamento" {...propsPreload("/orcamento")} className={({ isActive }) => (isActive ? "active" : "")}>
            Orçamento
          </NavLink>
          <NavLink to="/performance" {...propsPreload("/performance")} className={({ isActive }) => (isActive ? "active" : "")}>
            Performance
          </NavLink>
          <NavLink to="/pcm" {...propsPreload("/pcm")} className={({ isActive }) => (isActive ? "active" : "")}>
            PCM
          </NavLink>
          <NavLink to="/prioritarios" {...propsPreload("/prioritarios")} className={({ isActive }) => (isActive ? "active" : "")}>
            Prioritários
          </NavLink>
          <NavLink to="/condenados" {...propsPreload("/condenados")} className={({ isActive }) => (isActive ? "active" : "")}>
            Condenados
          </NavLink>
          <NavLink to="/aguardando-peca" {...propsPreload("/aguardando-peca")} className={({ isActive }) => (isActive ? "active" : "")}>
            Aguardando Peça
          </NavLink>
          <NavLink to="/carteira" {...propsPreload("/carteira")} className={({ isActive }) => (isActive ? "active" : "")}>
            Carteira de Trabalho
          </NavLink>
          <NavLink to="/fechamento-semanal" {...propsPreload("/fechamento-semanal")} className={({ isActive }) => (isActive ? "active" : "")}>
            Fechamento Semanal
          </NavLink>
          <NavLink to="/configuracoes" {...propsPreload("/configuracoes")} className={({ isActive }) => (isActive ? "active" : "")}>
            Configurações
          </NavLink>
        </nav>
      </header>

      <Suspense fallback={<p className="subtitle">Carregando...</p>}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/manutencao" element={<Manutencao />} />
          <Route path="/equipamentos-ic" element={<EquipamentosPorIc />} />
          <Route path="/engenharia" element={<Engenharia />} />
          <Route path="/orcamento" element={<Orcamento />} />
          <Route path="/performance" element={<Performance />} />
          <Route path="/pcm" element={<Pcm />} />
          <Route path="/prioritarios" element={<ChamadosPrioritarios />} />
          <Route path="/condenados" element={<ChamadosCondenados />} />
          <Route path="/aguardando-peca" element={<ChamadosAguardandoPeca />} />
          <Route path="/carteira" element={<CarteiraTrabalho />} />
          <Route path="/fechamento-semanal" element={<FechamentoSemanal />} />
          <Route path="/configuracoes" element={<Configuracoes />} />
        </Routes>
      </Suspense>
    </div>
    </FiltroClienteProvider>
  );
}
