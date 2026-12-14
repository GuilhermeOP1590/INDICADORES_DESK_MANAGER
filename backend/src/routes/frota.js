// backend/src/routes/frota.js
// Cadastro da frota (Configurações → Frota).
import { Router } from "express";
import { lerCarteiras } from "../services/carteiras.js";
import {
  AREAS_FROTA,
  comTravaFrota,
  editarVeiculo,
  formatarPlaca,
  inserirVeiculo,
  lerVeiculos,
  montarVeiculo,
  proximoIdVeiculo,
  removerVeiculo,
  substituirVeiculo,
  validarVeiculo,
  veiculoJaUsado,
  veiculoPorId,
} from "../services/frota.js";

export const frotaRouter = Router();

const comPlacaFormatada = (v) => ({ ...v, placaFormatada: formatarPlaca(v.placa) });

frotaRouter.get("/frota", (req, res) => {
  const veiculos = [...lerVeiculos()].sort((a, b) => a.placa.localeCompare(b.placa)).map(comPlacaFormatada);
  res.json({ veiculos, areas: AREAS_FROTA });
});

frotaRouter.post("/frota", async (req, res) => {
  try {
    const resultado = await comTravaFrota(async () => {
      const erros = validarVeiculo(req.body, lerVeiculos());
      if (erros.length > 0) return { status: 400, erro: erros.join("; ") };
      const veiculo = montarVeiculo(req.body, { id: proximoIdVeiculo(lerVeiculos()) });
      return { veiculo: await inserirVeiculo(veiculo) };
    });
    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.status(201).json(comPlacaFormatada(resultado.veiculo));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

frotaRouter.put("/frota/:id", async (req, res) => {
  try {
    const resultado = await comTravaFrota(async () => {
      const atual = veiculoPorId(req.params.id);
      if (!atual) return { status: 404, erro: `Veículo ${req.params.id} não encontrado` };
      const erros = validarVeiculo(req.body, lerVeiculos(), atual.id);
      if (erros.length > 0) return { status: 400, erro: erros.join("; ") };
      return { veiculo: await substituirVeiculo(editarVeiculo(atual, req.body)) };
    });
    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json(comPlacaFormatada(resultado.veiculo));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

frotaRouter.delete("/frota/:id", async (req, res) => {
  try {
    const resultado = await comTravaFrota(async () => {
      const atual = veiculoPorId(req.params.id);
      if (!atual) return { status: 404, erro: `Veículo ${req.params.id} não encontrado` };
      if (veiculoJaUsado(atual.id, lerCarteiras())) {
        return { status: 400, erro: "Veículo já usado em carteira — desative em vez de excluir" };
      }
      await removerVeiculo(atual.id);
      return { ok: true };
    });
    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});
