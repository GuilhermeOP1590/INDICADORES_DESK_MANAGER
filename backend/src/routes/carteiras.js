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
  derivarSituacao,
  detectarDuplicidade,
  ehDevolvido,
  inserirCarteira,
  itensDeOutraLoja,
  itensReativadosEmConflito,
  itensRecemDevolvidos,
  lerCarteiras,
  mesclarObservacao,
  montarCarteira,
  normalizarEntradaEquipe,
  ordenarItensCarteira,
  proximoNumero,
  removerCarteira,
  SITUACOES_CARTEIRA,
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

// Cabeçalho da carteira + situação/progresso derivados do Desk. O campo `situacao` antigo
// (gravado nas carteiras legadas) é sobrescrito pelo derivado.
function resumo(carteira, abertos) {
  const { itens, orientacoes, ...cabecalho } = carteira;
  const { situacao, progresso } = derivarSituacao(carteira, abertos);
  return { ...cabecalho, situacao, progresso, contagem: contarResultados(itens) };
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
    const emCarteira = chamadosEmCarteiraAberta(lerCarteiras(), codigosAbertos(chamados));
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
          slaNivel: c.slaNivel ?? null,
          slaNivelLabel: c.slaNivelLabel ?? null,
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

carteirasRouter.get("/carteiras", async (req, res) => {
  try {
    const { situacao, dataVisita } = req.query;
    if (situacao && !SITUACOES_CARTEIRA.includes(situacao)) {
      res.status(400).json({ erro: `Situação "${situacao}" inválida — use ${SITUACOES_CARTEIRA.join(", ")}` });
      return;
    }
    const { chamados } = await carregarChamadosEnriquecidos({});
    const abertos = codigosAbertos(chamados);

    let resumos = lerCarteiras()
      .filter((c) => !dataVisita || c.dataVisita === dataVisita)
      .map((c) => resumo(c, abertos));

    const totais = Object.fromEntries(SITUACOES_CARTEIRA.map((s) => [s, 0]));
    for (const r of resumos) totais[r.situacao] += 1;

    if (situacao) resumos = resumos.filter((r) => r.situacao === situacao);
    resumos.sort((a, b) => (b.criadaEm ?? "").localeCompare(a.criadaEm ?? ""));
    res.json({ carteiras: resumos, totais });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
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
    const abertos = codigosAbertos(chamados);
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
        resolvido: !abertos.has(item.codChamado),
        devolvido: ehDevolvido(item),
      };
    });

    const { situacao, progresso } = derivarSituacao(carteira, abertos);
    res.json({ ...carteira, situacao, progresso, itens: ordenarItensCarteira(itens), contagem: contarResultados(carteira.itens) });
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
    const deOutraLoja = itensDeOutraLoja(dados.itens, porCodigo, dados.loja);
    if (deOutraLoja.length > 0) {
      res.status(400).json({ erro: `Chamado(s) de outra loja (não são de ${dados.loja}): ${deOutraLoja.join(", ")}` });
      return;
    }

    const resultado = await comTrava(async () => {
      const duplicados = detectarDuplicidade(
        lerCarteiras(),
        dados.itens.map((i) => i.codChamado),
        codigosAbertos(chamados)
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
      res.status(409).json({ erro: `Já estão em outra carteira em aberto: ${lista}`, duplicados: resultado.conflito });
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
    if (situacao !== "Em campo") {
      res.status(400).json({ erro: `Situação "${situacao}" inválida — só é possível marcar "Em campo"` });
      return;
    }
    const { chamados } = await carregarChamadosEnriquecidos({});
    const abertos = codigosAbertos(chamados);

    const resultado = await comTrava(async () => {
      const carteira = carteiraPorId(req.params.id);
      if (!carteira) return { status: 404, erro: `Carteira ${req.params.id} não encontrada` };
      const atual = derivarSituacao(carteira, abertos).situacao;
      if (atual !== "Pendente") return { status: 400, erro: `Só carteira Pendente pode ir para campo (esta está "${atual}")` };
      return { carteira: await substituirCarteira({ ...carteira, emCampo: true }) };
    });

    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json(resumo(resultado.carteira, abertos));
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
    const { chamados } = await carregarChamadosEnriquecidos({});
    const abertos = codigosAbertos(chamados);
    const porCodigo = new Map(chamados.map((c) => [c.CodChamado, c]));

    const resultado = await comTrava(async () => {
      const carteira = carteiraPorId(req.params.id);
      if (!carteira) return { status: 404, erro: `Carteira ${req.params.id} não encontrada` };

      const outras = lerCarteiras().filter((c) => c.id !== carteira.id);
      const conflitos = itensReativadosEmConflito(carteira, itens, outras, abertos);
      if (conflitos.length > 0) {
        const lista = conflitos.map((d) => `${d.codChamado} (${d.id} · ${d.tecnico})`).join(", ");
        return { status: 409, erro: `Não dá para marcar como Concluído — o chamado já está em outra carteira: ${lista}` };
      }

      const nova = aplicarBaixa(carteira, itens);
      await substituirCarteira(nova);

      // Registra a devolução no PCM, preservando a atribuição (só quando há atribuição manual,
      // que é o caso de todo item emitido em carteira).
      for (const item of itensRecemDevolvidos(carteira, nova)) {
        const chamado = porCodigo.get(item.codChamado);
        if (!chamado || !abertos.has(item.codChamado)) continue;
        const efetiva = resolverAtribuicaoEfetiva(chamado, atribuicaoDoChamado(item.codChamado), grupoDaPessoa);
        if (efetiva.origem !== "pcm") continue;
        await salvarAtribuicao(item.codChamado, {
          pessoa: efetiva.pessoa,
          grupo: efetiva.grupo,
          urgencia: efetiva.urgencia,
          dataPrevistaSolucao: efetiva.dataPrevistaSolucao,
          observacao: mesclarObservacao(efetiva.observacao, carteira.id, `devolvido: ${item.motivo || "sem motivo"}`),
        });
      }
      return { carteira: nova };
    });

    if (resultado.erro) {
      res.status(resultado.status).json({ erro: resultado.erro });
      return;
    }
    res.json(resumo(resultado.carteira, abertos));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

carteirasRouter.delete("/carteiras/:id", async (req, res) => {
  try {
    const { chamados } = await carregarChamadosEnriquecidos({});
    const abertos = codigosAbertos(chamados);

    const resultado = await comTrava(async () => {
      const carteira = carteiraPorId(req.params.id);
      if (!carteira) return { status: 404, erro: `Carteira ${req.params.id} não encontrada` };
      const atual = derivarSituacao(carteira, abertos).situacao;
      if (atual !== "Pendente") {
        return { status: 400, erro: `Só é possível excluir carteira Pendente (esta está "${atual}")` };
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
