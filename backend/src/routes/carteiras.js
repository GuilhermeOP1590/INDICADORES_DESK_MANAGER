// backend/src/routes/carteiras.js
// Carteira de Trabalho (loja a loja): monta a lista de atividades de um técnico, grava técnico /
// urgência / prazo no PCM, imprime e registra a baixa no retorno.
import { Router } from "express";
import { carregarChamadosEnriquecidos } from "../services/enriquecimento.js";
import { excluirCancelados } from "../services/filtros.js";
import { isFinalizado, diasEmAberto } from "../services/indicadores.js";
import { obterHistoricoEmLote } from "../services/historicoChamado.js";
import { atribuicaoDoChamado, resolverAtribuicaoEfetiva, salvarAtribuicao } from "../services/pcmAtribuicoes.js";
import { grupoDaPessoa, listarPessoasGrupo } from "../services/pcmPessoas.js";
import { formatarPlaca, lerVeiculos, veiculoPorId } from "../services/frota.js";
import {
  aplicarBaixa,
  carteiraPorId,
  chamadosEmCarteiraAberta,
  comTrava,
  contarResultados,
  detectarDuplicidade,
  inserirCarteira,
  lerCarteiras,
  mesclarObservacao,
  montarCarteira,
  normalizarEntradaEquipe,
  ordenarItensCarteira,
  proximoNumero,
  removerCarteira,
  substituirCarteira,
  textoObservacaoItem,
  usoDosVeiculos,
  validarNovaCarteira,
} from "../services/carteiras.js";

export const carteirasRouter = Router();

function chamadosAbertos(chamados) {
  return excluirCancelados(chamados).filter((c) => !isFinalizado(c));
}

// CodChamado de todo chamado ainda aberto no Desk (não finalizado, não cancelado). Chamado que
// sumiu da base também conta como não aberto.
function codigosAbertos(chamados) {
  return new Set(chamadosAbertos(chamados).map((c) => c.CodChamado));
}

function resumo(carteira) {
  const { itens, orientacoes, ...cabecalho } = carteira;
  return { ...cabecalho, contagem: contarResultados(itens) };
}

carteirasRouter.get("/carteiras/lojas", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });

    const porLoja = new Map();
    for (const c of chamadosAbertos(chamados)) {
      if (!c.cliente) continue;
      const atual = porLoja.get(c.cliente) || { loja: c.cliente, uf: c.uf ?? null, abertos: 0 };
      atual.abertos += 1;
      porLoja.set(c.cliente, atual);
    }

    const lojas = [...porLoja.values()].sort((a, b) => a.loja.localeCompare(b.loja, "pt-BR"));
    res.json({ lojas });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

carteirasRouter.get("/carteiras/chamados-abertos", async (req, res) => {
  try {
    const { loja } = req.query;
    if (!loja) {
      res.status(400).json({ erro: "Parâmetro loja é obrigatório" });
      return;
    }

    const forceRefresh = req.query.refresh === "true";
    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    const daLoja = chamadosAbertos(chamados).filter((c) => c.cliente === loja);
    const historicoMap = await obterHistoricoEmLote(daLoja, { forceRefresh });
    const emCarteira = chamadosEmCarteiraAberta(lerCarteiras());
    const agora = new Date();

    const linhas = daLoja
      .map((c) => {
        const efetiva = resolverAtribuicaoEfetiva(c, atribuicaoDoChamado(c.CodChamado), grupoDaPessoa);
        return {
          codChamado: c.CodChamado,
          chave: c.Chave,
          assunto: c.Assunto,
          especialidade: c.especialidade ?? null,
          tipo: c.tipo ?? null,
          status: c.NomeStatus,
          dataCriacao: c.DataCriacao,
          diasEmAberto: diasEmAberto(c.DataCriacao, agora),
          solicitante: c.solicitante ?? null,
          descricaoAbertura: c.descricaoAbertura ?? null,
          ics: historicoMap.get(c.Chave)?.ics ?? [],
          urgencia: efetiva.urgencia ?? null,
          dataPrevista: efetiva.dataPrevistaSolucao ?? null,
          pessoaAtual: efetiva.pessoa ?? null,
          emCarteira: emCarteira.get(c.CodChamado) ?? null,
        };
      })
      .sort((a, b) => (b.diasEmAberto ?? 0) - (a.diasEmAberto ?? 0));

    res.json({ loja, uf: daLoja[0]?.uf ?? null, chamados: linhas });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

carteirasRouter.get("/carteiras/tecnicos", (req, res) => {
  const tecnicos = [...listarPessoasGrupo().entries()]
    .filter(([, grupo]) => Boolean(grupo))
    .map(([pessoa, grupo]) => ({ pessoa, grupo }))
    .sort((a, b) => a.pessoa.localeCompare(b.pessoa, "pt-BR"));
  res.json({ tecnicos });
});

carteirasRouter.get("/carteiras/veiculos", async (req, res) => {
  try {
    const { dataVisita } = req.query;
    if (dataVisita && !/^\d{4}-\d{2}-\d{2}$/.test(dataVisita)) {
      res.status(400).json({ erro: "dataVisita inválida (use AAAA-MM-DD)" });
      return;
    }
    const { chamados } = await carregarChamadosEnriquecidos({});
    const uso = dataVisita ? usoDosVeiculos(lerCarteiras(), dataVisita, codigosAbertos(chamados)) : new Map();
    const veiculos = [...lerVeiculos()]
      .sort((a, b) => a.placa.localeCompare(b.placa))
      .map((v) => ({ ...v, placaFormatada: formatarPlaca(v.placa), uso: uso.get(v.id) ?? [] }));
    res.json({ dataVisita: dataVisita ?? null, veiculos });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

carteirasRouter.get("/carteiras", (req, res) => {
  const { situacao } = req.query;
  let carteiras = lerCarteiras();
  if (situacao) carteiras = carteiras.filter((c) => c.situacao === situacao);

  const lista = [...carteiras].sort((a, b) => (b.criadaEm ?? "").localeCompare(a.criadaEm ?? "")).map(resumo);
  res.json({ carteiras: lista });
});

carteirasRouter.get("/carteiras/:id", async (req, res) => {
  try {
    const carteira = carteiraPorId(req.params.id);
    if (!carteira) {
      res.status(404).json({ erro: `Carteira ${req.params.id} não encontrada` });
      return;
    }

    const { chamados } = await carregarChamadosEnriquecidos({});
    const porCodigo = new Map(chamados.map((c) => [c.CodChamado, c]));
    const daCarteira = carteira.itens.map((i) => porCodigo.get(i.codChamado)).filter(Boolean);
    const historicoMap = await obterHistoricoEmLote(daCarteira);
    const agora = new Date();

    const itens = carteira.itens.map((item) => {
      const c = porCodigo.get(item.codChamado);
      return {
        ...item,
        statusAtual: c?.NomeStatus ?? null,
        descricaoAbertura: c?.descricaoAbertura ?? null,
        solicitante: c?.solicitante ?? null,
        ics: c ? historicoMap.get(c.Chave)?.ics ?? [] : [],
        diasEmAberto: c ? diasEmAberto(c.DataCriacao, agora) : null,
      };
    });

    res.json({ ...carteira, itens: ordenarItensCarteira(itens), contagem: contarResultados(carteira.itens) });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

carteirasRouter.post("/carteiras", async (req, res) => {
  try {
    const dados = normalizarEntradaEquipe(req.body);
    const tecnicos = listarPessoasGrupo();
    const erros = validarNovaCarteira(dados, tecnicos, lerVeiculos());
    if (erros.length > 0) {
      res.status(400).json({ erro: erros.join("; "), erros });
      return;
    }

    const { chamados } = await carregarChamadosEnriquecidos({});
    const porCodigo = new Map(chamados.map((c) => [c.CodChamado, c]));
    const naoEncontrados = dados.itens.filter((i) => !porCodigo.has(i.codChamado)).map((i) => i.codChamado);
    if (naoEncontrados.length > 0) {
      res.status(400).json({ erro: `Chamado(s) não encontrado(s): ${naoEncontrados.join(", ")}` });
      return;
    }

    const resultado = await comTrava(async () => {
      const duplicados = detectarDuplicidade(
        lerCarteiras(),
        dados.itens.map((i) => i.codChamado)
      );
      if (duplicados.length > 0) return { conflito: duplicados };

      const id = proximoNumero(lerCarteiras(), new Date().getFullYear());
      const grupo = tecnicos.get(dados.responsavel);
      const uf = porCodigo.get(dados.itens[0].codChamado)?.uf ?? null;
      const veiculo = dados.veiculoId ? veiculoPorId(dados.veiculoId) : null;
      const carteira = montarCarteira({ ...dados, uf }, { id, grupo, chamadoPorCodigo: porCodigo, veiculo });

      // Grava no PCM: técnico/grupo/urgência/prazo da carteira, preservando a observação existente.
      for (const item of carteira.itens) {
        const chamado = porCodigo.get(item.codChamado);
        const efetiva = resolverAtribuicaoEfetiva(chamado, atribuicaoDoChamado(item.codChamado), grupoDaPessoa);
        await salvarAtribuicao(item.codChamado, {
          pessoa: carteira.responsavel,
          grupo,
          urgencia: item.urgencia,
          dataPrevistaSolucao: item.prazo,
          observacao: mesclarObservacao(efetiva.observacao, id, textoObservacaoItem(carteira.equipe, item.observacao)),
        });
      }

      await inserirCarteira(carteira);
      return { carteira };
    });

    if (resultado.conflito) {
      const lista = resultado.conflito.map((d) => `${d.codChamado} (${d.id} · ${d.tecnico})`).join(", ");
      res.status(409).json({ erro: `Já estão em outra carteira não baixada: ${lista}`, duplicados: resultado.conflito });
      return;
    }

    res.status(201).json(resultado.carteira);
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

carteirasRouter.put("/carteiras/:id/situacao", async (req, res) => {
  try {
    const { situacao } = req.body ?? {};
    if (!["Emitida", "Em campo"].includes(situacao)) {
      res.status(400).json({ erro: `Situação "${situacao}" inválida — use "Em campo" (a baixa é feita em /baixa)` });
      return;
    }

    const resultado = await comTrava(async () => {
      const carteira = carteiraPorId(req.params.id);
      if (!carteira) return { status: 404, erro: `Carteira ${req.params.id} não encontrada` };
      if (carteira.situacao === "Baixada") return { status: 400, erro: "Carteira já baixada" };
      return { carteira: await substituirCarteira({ ...carteira, situacao, emCampo: situacao === "Em campo" }) };
    });

    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json(resumo(resultado.carteira));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

carteirasRouter.put("/carteiras/:id/baixa", async (req, res) => {
  try {
    const itens = req.body?.itens;
    if (!Array.isArray(itens) || itens.length === 0) {
      res.status(400).json({ erro: "Informe os resultados dos itens" });
      return;
    }

    const resultado = await comTrava(async () => {
      const carteira = carteiraPorId(req.params.id);
      if (!carteira) return { status: 404, erro: `Carteira ${req.params.id} não encontrada` };
      return { carteira: await substituirCarteira(aplicarBaixa(carteira, itens)) };
    });

    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json(resumo(resultado.carteira));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

carteirasRouter.delete("/carteiras/:id", async (req, res) => {
  try {
    const resultado = await comTrava(async () => {
      const carteira = carteiraPorId(req.params.id);
      if (!carteira) return { status: 404, erro: `Carteira ${req.params.id} não encontrada` };
      if (carteira.situacao !== "Emitida") {
        return { status: 400, erro: `Só é possível excluir carteira "Emitida" (esta está "${carteira.situacao}")` };
      }
      await removerCarteira(carteira.id);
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
