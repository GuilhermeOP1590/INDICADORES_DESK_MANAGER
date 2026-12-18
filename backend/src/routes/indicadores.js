import { Router } from "express";
import { fetchChamados } from "../services/chamados.js";
import {
  buildIndicadores,
  buildBacklog,
  buildPorCliente,
  isFinalizado,
  parseDateTime,
  diasEmAberto,
} from "../services/indicadores.js";
import { carregarChamadosEnriquecidos, anexarUf, anexarArea, anexarSlaNivel, CLIENTE_FICTICIO } from "../services/enriquecimento.js";
import {
  buildIndicadoresManutencao,
  buildIndicadoresEngenharia,
  listarPorCliente,
  buildCondenados,
  STATUS_CONDENADO,
  buildAguardandoPeca,
  STATUS_AGUARDANDO_PECA,
} from "../services/indicadoresPorTaxonomia.js";
import { buildOrcamento, buildResumoRapidoOrcamento, foiReprovado } from "../services/orcamento.js";
import {
  excluirCancelados,
  filtrarPorData,
  filtrarPorUf,
  filtrarPorCliente,
  buscarPorTexto,
  ampliarParaTras,
  filtrarPorDataHistorico,
  filtrarPorTaxonomia,
  listarClientes,
} from "../services/filtros.js";
import { fetchDetalheChamado } from "../services/chamadoDetalhe.js";
import { obterHistoricoEmLote } from "../services/historicoChamado.js";
import { lerConfiguracao, salvarConfiguracao, classificarStatus } from "../services/configuracaoIndicadores.js";
import {
  lerConfiguracaoEquipamentos,
  salvarConfiguracaoEquipamentos,
  grupoDoEquipamento,
  normalizarEquipamento,
} from "../services/configuracaoEquipamentos.js";
import { lerPrioridades, adicionarOuAtualizarPrioridade, removerPrioridade } from "../services/prioridades.js";
import { buildPorIc } from "../services/icsEquipamento.js";
import { lerConfiguracaoPreventivas, salvarConfiguracaoPreventivas, validarConfiguracaoPreventivas } from "../services/configuracaoPreventivas.js";
import { calcularPlano, totaisDoPlano, rankingPorLoja } from "../services/planoPreventivas.js";
import { buildTendenciaMensal } from "../services/tendenciaMensalManutencao.js";
import { buildTendenciaMensalPorCausa } from "../services/tendenciaMensalCausa.js";
import {
  buildFechamentoSemanal,
  buildPorUf,
  filtrarFechadosDaSemana,
  filtrarPorEspecialidadeSetor,
  especialidadeValida,
  normalizarSemana,
  dataLocalHoje,
  dataValida,
  somarDias,
  TIPOS as TIPOS_FECHAMENTO,
} from "../services/fechamentoSemanal.js";
import { fetchUsuarios, fetchCodigoClientePorUsuario, fetchNomePorUsuario } from "../services/usuarios.js";
import { fetchUfPorCodigoCliente } from "../services/clientesUf.js";
import { fetchSubCategorias } from "../services/subcategorias.js";

export const indicadoresRouter = Router();

// Dashboard é só pra Manutenção e Engenharia — outras áreas (TI, Sesmt, etc) não são
// responsabilidade desse time e não devem contar nos indicadores gerais.
function apenasManutencaoEEngenharia(chamados) {
  return chamados.filter((c) => c.area === "Manutenção" || c.area === "Engenharia");
}

function lerPeriodo(req) {
  const { dataInicio, dataFim } = req.query;
  return { dataInicio: dataInicio || undefined, dataFim: dataFim || undefined };
}

function nomeOperador(chamado) {
  return [chamado.NomeOperador, chamado.SobrenomeOperador].filter(Boolean).join(" ") || "Sem operador";
}

// Usado quando o usuário clica na barra "Outros (agregado)" de um gráfico: como ela soma
// N categorias diferentes, não dá pra filtrar por um único valor — filtra por "não está no topo".
function valorDaDimensao(chamado, dimensao) {
  switch (dimensao) {
    case "tipo":
      return chamado.tipo;
    case "tipoAtividade":
      return chamado.tipoAtividade;
    // "atividade" combina os dois: usada no Orçamento pra funcionar em Manutenção e
    // Engenharia com um único gráfico (Engenharia não usa "tipo" — é sempre Corretiva).
    case "atividade":
      return chamado.especialidade === "Engenharia" ? chamado.tipoAtividade : chamado.tipo;
    case "equipamento":
      return chamado.equipamento;
    case "grupoEquipamento":
      return grupoDoEquipamento(chamado.equipamento);
    case "status":
      return chamado.NomeStatus;
    case "cliente":
      return chamado.cliente;
    case "operador":
      return nomeOperador(chamado);
    default:
      return undefined;
  }
}

async function carregarCausas(chamados) {
  const historicoMap = await obterHistoricoEmLote(chamados);
  const comCausa = chamados.filter((c) => historicoMap.get(c.Chave)?.causa);
  const contagem = new Map();
  for (const c of comCausa) {
    const causa = historicoMap.get(c.Chave).causa;
    contagem.set(causa, (contagem.get(causa) || 0) + 1);
  }
  const porCausa = [...contagem.entries()].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total);

  const aguardando = chamados.filter((c) => c.NomeStatus === "Aguardando Aprovação");
  const avaliadosBrutos = chamados.filter(
    (c) => historicoMap.get(c.Chave)?.passouPorAguardandoAprovacao && c.NomeStatus !== "Aguardando Aprovação"
  );
  // Reprovado passou pela aprovação mas o valor foi negado — não é "avaliado" pra fins de
  // custo (ver foiReprovado em orcamento.js), fica separado em jaReprovados/valorReprovado.
  const avaliados = avaliadosBrutos.filter((c) => !foiReprovado(c));
  const reprovados = avaliadosBrutos.filter(foiReprovado);

  const somarValor = (lista) =>
    lista.reduce((soma, c) => soma + (historicoMap.get(c.Chave)?.valorAprovacao ?? 0), 0);

  return {
    porCausa,
    jaAvaliados: avaliados.length,
    jaReprovados: reprovados.length,
    valorAguardando: Math.round(somarValor(aguardando) * 100) / 100,
    valorAvaliado: Math.round(somarValor(avaliados) * 100) / 100,
    valorReprovado: Math.round(somarValor(reprovados) * 100) / 100,
  };
}

indicadoresRouter.get("/indicadores", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const [{ data, total, fetchedAt }, clientePorUsuario, codigoClientePorUsuario, ufPorCodigoCliente, subCategoriaIndex] =
      await Promise.all([
        fetchChamados({ forceRefresh }),
        fetchUsuarios({ forceRefresh }),
        fetchCodigoClientePorUsuario({ forceRefresh }),
        fetchUfPorCodigoCliente({ forceRefresh }),
        fetchSubCategorias({ forceRefresh }),
      ]);

    const comUf = anexarUf(data, { codigoClientePorUsuario, ufPorCodigoCliente });
    const comArea = anexarSlaNivel(apenasManutencaoEEngenharia(anexarArea(comUf, subCategoriaIndex)));
    const comCliente = comArea
      .map((c) => ({ ...c, cliente: clientePorUsuario.get(c.ChaveUsuario) ?? null }))
      .filter((c) => c.cliente !== CLIENTE_FICTICIO);
    const semCancelados = excluirCancelados(comCliente);
    const comFiltrosGlobais = filtrarPorUf(buscarPorTexto(semCancelados, req.query.q), req.query.uf);
    const noPeriodo = filtrarPorData(comFiltrosGlobais, periodo);

    res.json({
      indicadores: buildIndicadores(noPeriodo),
      backlog: buildBacklog(comFiltrosGlobais, periodo),
      totalCarregado: data.length,
      totalFiltrado: noPeriodo.length,
      totalNoDesk: total,
      atualizadoEm: new Date(fetchedAt).toISOString(),
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Drill-down do Dashboard: usa o MESMO pipeline bruto (não-enriquecido, todos os
// departamentos) de /indicadores, pra garantir que o total sempre bate com o número do card
// que o usuário clicou — /chamados usa o dataset enriquecido (só Manutenção/Engenharia).
indicadoresRouter.get("/dashboard/chamados", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const { situacaoVolume, operador, area, cliente, tipo, status, criadosAntes, q, dimensao, foraDoTopo, nivel } = req.query;

    const [{ data }, clientePorUsuario, codigoClientePorUsuario, ufPorCodigoCliente, subCategoriaIndex, nomePorUsuario] =
      await Promise.all([
        fetchChamados({ forceRefresh }),
        fetchUsuarios({ forceRefresh }),
        fetchCodigoClientePorUsuario({ forceRefresh }),
        fetchUfPorCodigoCliente({ forceRefresh }),
        fetchSubCategorias({ forceRefresh }),
        fetchNomePorUsuario({ forceRefresh }),
      ]);

    const comUf = anexarUf(data, { codigoClientePorUsuario, ufPorCodigoCliente });
    const comArea = anexarSlaNivel(
      apenasManutencaoEEngenharia(anexarArea(comUf, subCategoriaIndex)).filter(
        (c) => (clientePorUsuario.get(c.ChaveUsuario) ?? null) !== CLIENTE_FICTICIO
      )
    );
    const comFiltrosGlobais = filtrarPorUf(buscarPorTexto(excluirCancelados(comArea), q), req.query.uf);

    // Backlog (criadosAntes) fica FORA do período selecionado por definição — não faz
    // sentido aplicar o filtro de data do período nesse caso, o corte é feito abaixo.
    let filtrados = criadosAntes ? comFiltrosGlobais : filtrarPorData(comFiltrosGlobais, periodo);

    if (criadosAntes) filtrados = filtrados.filter((c) => c.DataCriacao && c.DataCriacao < criadosAntes);
    if (operador) filtrados = filtrados.filter((c) => nomeOperador(c) === operador);
    if (area) filtrados = filtrados.filter((c) => c.area === area);
    if (tipo) filtrados = filtrados.filter((c) => c.tipo === tipo);
    if (nivel) filtrados = filtrados.filter((c) => c.slaNivel === Number(nivel));
    if (cliente) filtrados = filtrados.filter((c) => (clientePorUsuario.get(c.ChaveUsuario) ?? null) === cliente);
    if (situacaoVolume === "aberto") filtrados = filtrados.filter((c) => !isFinalizado(c));
    if (situacaoVolume === "finalizado") filtrados = filtrados.filter((c) => isFinalizado(c));
    if (status) filtrados = filtrados.filter((c) => c.NomeStatus === status);

    if (dimensao && foraDoTopo) {
      const noTopo = new Set(foraDoTopo.split("|"));
      filtrados = filtrados.filter((c) => !noTopo.has(valorDaDimensao(c, dimensao)));
    }

    const config = lerConfiguracao();
    const agora = new Date();

    res.json({
      total: filtrados.length,
      chamados: filtrados.map((c) => {
        const inicio = parseDateTime(c.DataCriacao, c.HoraCriacao);
        const fim = parseDateTime(c.DataFinalizacao, c.HoraFinalizacao);
        const tempoResolucaoHoras = inicio && fim ? Math.max(0, (fim.getTime() - inicio.getTime()) / (1000 * 60 * 60)) : null;
        const finalizado = isFinalizado(c);

        return {
          chave: c.Chave,
          codChamado: c.CodChamado,
          assunto: c.Assunto,
          status: c.NomeStatus,
          situacao: classificarStatus(c.NomeStatus, config),
          prioridade: c.NomePrioridade,
          slaNivel: c.slaNivel,
          dataCriacao: c.DataCriacao,
          horaCriacao: c.HoraCriacao,
          dataFinalizacao: finalizado ? c.DataFinalizacao : null,
          horaFinalizacao: finalizado ? c.HoraFinalizacao : null,
          cliente: clientePorUsuario.get(c.ChaveUsuario) ?? null,
          solicitante: nomePorUsuario.get(c.ChaveUsuario) ?? null,
          uf: c.uf,
          area: c.area,
          tipo: c.tipo,
          equipamento: c.equipamento ?? null,
          operador: nomeOperador(c),
          tempoResolucaoHoras: situacaoVolume === "finalizado" ? tempoResolucaoHoras : undefined,
          // Só faz sentido pra quem ainda não fechou — pra um chamado finalizado o que importa
          // é tempoResolucaoHoras (quanto levou), não "há quanto tempo está aberto".
          diasEmAberto: finalizado ? undefined : diasEmAberto(c.DataCriacao, agora),
        };
      }),
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Painel de drill-down de um nível de SLA: breakdown por atividade + ranking de lojas —
// mesmo pipeline/filtros de /dashboard/chamados, só que devolve os dois agregados de uma vez
// (evita 2 round-trips quando o usuário clica num card de nível).
indicadoresRouter.get("/dashboard/sla/nivel-detalhe", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const { situacaoVolume, operador, area, cliente, tipo, status, q, nivel } = req.query;

    if (!nivel) {
      res.status(400).json({ erro: "Parâmetro nivel é obrigatório" });
      return;
    }

    const [{ data }, clientePorUsuario, codigoClientePorUsuario, ufPorCodigoCliente, subCategoriaIndex] = await Promise.all([
      fetchChamados({ forceRefresh }),
      fetchUsuarios({ forceRefresh }),
      fetchCodigoClientePorUsuario({ forceRefresh }),
      fetchUfPorCodigoCliente({ forceRefresh }),
      fetchSubCategorias({ forceRefresh }),
    ]);

    const comUf = anexarUf(data, { codigoClientePorUsuario, ufPorCodigoCliente });
    const comArea = anexarSlaNivel(
      apenasManutencaoEEngenharia(anexarArea(comUf, subCategoriaIndex)).filter(
        (c) => (clientePorUsuario.get(c.ChaveUsuario) ?? null) !== CLIENTE_FICTICIO
      )
    );
    const comFiltrosGlobais = filtrarPorUf(buscarPorTexto(excluirCancelados(comArea), q), req.query.uf);

    let filtrados = filtrarPorData(comFiltrosGlobais, periodo);
    filtrados = filtrados.filter((c) => c.slaNivel === Number(nivel));
    if (operador) filtrados = filtrados.filter((c) => nomeOperador(c) === operador);
    if (area) filtrados = filtrados.filter((c) => c.area === area);
    if (tipo) filtrados = filtrados.filter((c) => c.tipo === tipo);
    if (cliente) filtrados = filtrados.filter((c) => (clientePorUsuario.get(c.ChaveUsuario) ?? null) === cliente);
    if (situacaoVolume === "aberto") filtrados = filtrados.filter((c) => !isFinalizado(c));
    if (situacaoVolume === "finalizado") filtrados = filtrados.filter((c) => isFinalizado(c));
    if (status) filtrados = filtrados.filter((c) => c.NomeStatus === status);

    const comCliente = filtrados.map((c) => ({ ...c, cliente: clientePorUsuario.get(c.ChaveUsuario) ?? null }));
    const porAtividade = [...comCliente.reduce((mapa, c) => {
      const chave = valorDaDimensao(c, "atividade") || "Não informado";
      mapa.set(chave, (mapa.get(chave) || 0) + 1);
      return mapa;
    }, new Map())].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total);

    res.json({
      total: filtrados.length,
      abertos: filtrados.filter((c) => !isFinalizado(c)).length,
      porAtividade,
      porCliente: buildPorCliente(comCliente),
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/indicadores/causas", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const [{ data }, clientePorUsuario, codigoClientePorUsuario, ufPorCodigoCliente, subCategoriaIndex] = await Promise.all([
      fetchChamados({ forceRefresh }),
      fetchUsuarios({ forceRefresh }),
      fetchCodigoClientePorUsuario({ forceRefresh }),
      fetchUfPorCodigoCliente({ forceRefresh }),
      fetchSubCategorias({ forceRefresh }),
    ]);
    const comUf = anexarUf(data, { codigoClientePorUsuario, ufPorCodigoCliente });
    const comArea = apenasManutencaoEEngenharia(anexarArea(comUf, subCategoriaIndex)).filter(
      (c) => (clientePorUsuario.get(c.ChaveUsuario) ?? null) !== CLIENTE_FICTICIO
    );

    const noPeriodo = filtrarPorUf(buscarPorTexto(filtrarPorData(excluirCancelados(comArea), periodo), req.query.q), req.query.uf);
    res.json(await carregarCausas(noPeriodo));
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/chamados-enriquecidos", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const { chamados, totalOriginal } = await carregarChamadosEnriquecidos({ forceRefresh });

    const noPeriodo = filtrarPorData(excluirCancelados(chamados), periodo);

    res.json({
      totalOriginal,
      totalEnriquecido: noPeriodo.length,
      porEspecialidade: {
        Manutenção: noPeriodo.filter((c) => c.especialidade === "Manutenção").length,
        Engenharia: noPeriodo.filter((c) => c.especialidade === "Engenharia").length,
      },
      amostra: noPeriodo.slice(0, 5),
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

async function chamadosDaEspecialidade(req, especialidade) {
  const forceRefresh = req.query.refresh === "true";
  const periodo = lerPeriodo(req);
  const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });

  const noPeriodo = filtrarPorUf(buscarPorTexto(filtrarPorData(excluirCancelados(chamados), periodo), req.query.q), req.query.uf);
  return filtrarPorCliente(noPeriodo, req.query.cliente).filter((chamado) => chamado.especialidade === especialidade);
}

indicadoresRouter.get("/manutencao", async (req, res) => {
  try {
    const chamadosManutencao = await chamadosDaEspecialidade(req, "Manutenção");
    res.json(buildIndicadoresManutencao(chamadosManutencao));
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/manutencao/causas", async (req, res) => {
  try {
    const chamadosManutencao = await chamadosDaEspecialidade(req, "Manutenção");
    res.json(await carregarCausas(chamadosManutencao));
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Sem parâmetro de período — o objetivo é nunca perder de vista um condenado antigo, então
// olha o dataset inteiro carregado (mesmo cache de 5min de carregarChamadosEnriquecidos).
// Filtra pelo status ANTES de buscar histórico: evita repetir a busca cara
// (obterHistoricoEmLote) sobre milhares de chamados como Orçamento faz — aqui só os poucos
// já condenados pagam esse custo.
indicadoresRouter.get("/condenados", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    const semCancelados = excluirCancelados(chamados);
    const condenados = semCancelados.filter((c) => c.NomeStatus === STATUS_CONDENADO);
    const historicoMap = await obterHistoricoEmLote(condenados, { forceRefresh });

    res.json(buildCondenados(condenados, historicoMap));
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Contraparte de /condenados pros 2 status de "parado esperando peça" — mesmo racional: sem
// filtro de período, pra nunca perder de vista peça pendente de mês anterior.
indicadoresRouter.get("/aguardando-peca", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    const semCancelados = excluirCancelados(chamados);
    const pendentes = semCancelados.filter((c) => STATUS_AGUARDANDO_PECA.includes(c.NomeStatus));
    const historicoMap = await obterHistoricoEmLote(pendentes, { forceRefresh });

    res.json(buildAguardandoPeca(pendentes, historicoMap));
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/engenharia", async (req, res) => {
  try {
    const chamadosEngenharia = await chamadosDaEspecialidade(req, "Engenharia");
    res.json(buildIndicadoresEngenharia(chamadosEngenharia));
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/engenharia/causas", async (req, res) => {
  try {
    const chamadosEngenharia = await chamadosDaEspecialidade(req, "Engenharia");
    res.json(await carregarCausas(chamadosEngenharia));
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Contraparte rápida de /orcamento — só filtra a lista de chamados já cacheada (sem buscar
// histórico de interações), pra renderizar total/aguardando na tela antes do resto do payload
// (que pode levar até 1 minuto). Ver docs/superpowers/plans/2026-08-24-orcamento-carregamento-em-camadas.md.
indicadoresRouter.get("/orcamento/resumo-rapido", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const especialidade = req.query.especialidade || "Geral";

    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    let noPeriodo = filtrarPorUf(buscarPorTexto(filtrarPorData(excluirCancelados(chamados), periodo), req.query.q), req.query.uf);
    if (especialidade !== "Geral") {
      noPeriodo = noPeriodo.filter((c) => c.especialidade === especialidade);
    }

    res.json(buildResumoRapidoOrcamento(noPeriodo));
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

const MESES_LOOKBACK_HISTORICO = 3;
const CAMPO_HISTORICO_POR_MODO = { aprovacao: "dataDecisao", insercao: "dataAprovacao" };

indicadoresRouter.get("/orcamento", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const especialidade = req.query.especialidade || "Geral";
    const modoData = req.query.modoData || "criacao";

    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    const periodoBusca = modoData === "criacao" ? periodo : ampliarParaTras(periodo, MESES_LOOKBACK_HISTORICO);
    let candidatos = filtrarPorUf(buscarPorTexto(filtrarPorData(excluirCancelados(chamados), periodoBusca), req.query.q), req.query.uf);
    if (especialidade !== "Geral") {
      candidatos = candidatos.filter((c) => c.especialidade === especialidade);
    }

    const historicoMap = await obterHistoricoEmLote(candidatos);
    const noPeriodo =
      modoData === "criacao"
        ? candidatos
        : filtrarPorDataHistorico(candidatos, historicoMap, CAMPO_HISTORICO_POR_MODO[modoData], periodo);

    res.json({ especialidade, modoData, ...buildOrcamento(noPeriodo, historicoMap) });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/ufs", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const ufPorCodigoCliente = await fetchUfPorCodigoCliente({ forceRefresh });
    const ufs = [...new Set(ufPorCodigoCliente.values())].filter(Boolean).sort();
    res.json({ ufs });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Intervalo real de datas com chamados — usado pra esconder do seletor de mês fiscal os meses
// sem nenhum dado (ex: antes do sistema começar a ser usado), em vez de listar 15 meses fixos.
indicadoresRouter.get("/periodos", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const { data } = await fetchChamados({ forceRefresh });
    const datas = data.map((c) => c.DataCriacao).filter((d) => d && d !== "0000-00-00");

    res.json({
      dataMinima: datas.length ? datas.reduce((min, d) => (d < min ? d : min)) : null,
      dataMaxima: datas.length ? datas.reduce((max, d) => (d > max ? d : max)) : null,
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Resumo de um cliente/unidade específico, aberto ao clicar numa barra do gráfico "Por
// cliente" — cruza Manutenção x Engenharia (o gráfico em si já é escopado a uma especialidade),
// pra mostrar de onde vem a demanda real daquela unidade, não só o total de uma especialidade.
// Clientes (lojas) para o filtro global de Manutenção/Engenharia/Equipamentos: [{ cliente, uf }].
indicadoresRouter.get("/clientes", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    res.json({ clientes: listarClientes(excluirCancelados(chamados)) });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/clientes/resumo", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const { cliente, q, tipo, tipoAtividade } = req.query;

    if (!cliente) {
      res.status(400).json({ erro: "Parâmetro cliente é obrigatório" });
      return;
    }

    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    const noPeriodo = filtrarPorUf(buscarPorTexto(filtrarPorData(excluirCancelados(chamados), periodo), q), req.query.uf);
    // tipo/tipoAtividade vêm da aba de onde o drill saiu (ex.: Manutenção › Corretiva): o resumo
    // aplica o mesmo recorte que a lista de chamados aplicará ao clicar numa linha, para os
    // números baterem com a barra clicada e com a lista.
    const doCliente = filtrarPorTaxonomia(noPeriodo.filter((c) => c.cliente === cliente), { tipo, tipoAtividade });

    const config = lerConfiguracao();
    const porEspecialidade = new Map();
    for (const c of doCliente) {
      const atual = porEspecialidade.get(c.especialidade) || {
        especialidade: c.especialidade,
        total: 0,
        abertos: 0,
        fechados: 0,
        concluidos: 0,
      };
      atual.total += 1;

      const classe = classificarStatus(c.NomeStatus, config);
      if (classe === "concluido") {
        atual.concluidos += 1;
        atual.fechados += 1;
      } else if (classe === "aberto") {
        atual.abertos += 1;
      }
      // classe "outro" só soma no total, não em abertos/concluidos.

      porEspecialidade.set(c.especialidade, atual);
    }

    const lista = [...porEspecialidade.values()]
      .map((e) => {
        const avaliados = e.concluidos + e.abertos;
        return { ...e, percentualResolucao: avaliados ? Math.round((e.concluidos / avaliados) * 1000) / 10 : null };
      })
      .sort((a, b) => b.total - a.total);

    res.json({ cliente, total: doCliente.length, porEspecialidade: lista });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/chamados", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const {
      especialidade,
      tipo,
      tipoAtividade,
      atividade,
      equipamento,
      cliente,
      operador,
      status,
      situacao,
      causa,
      statusAprovacao,
      empresa,
      q,
      dimensao,
      foraDoTopo,
      nivel,
      situacaoVolume,
      semEquipamento,
      grupoEquipamento,
    } = req.query;

    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    let filtrados = filtrarPorUf(buscarPorTexto(filtrarPorData(excluirCancelados(chamados), periodo), q), req.query.uf);

    if (especialidade) filtrados = filtrados.filter((c) => c.especialidade === especialidade);
    if (tipo) filtrados = filtrados.filter((c) => c.tipo === tipo);
    if (tipoAtividade) filtrados = filtrados.filter((c) => c.tipoAtividade === tipoAtividade);
    if (nivel) filtrados = filtrados.filter((c) => c.slaNivel === Number(nivel));
    if (atividade) filtrados = filtrados.filter((c) => valorDaDimensao(c, "atividade") === atividade);
    // Comparação normalizada (trim/minúsculas/espaços), igual à chave dos itens do sub-ranking.
    if (equipamento) {
      const alvo = normalizarEquipamento(equipamento);
      filtrados = filtrados.filter((c) => c.equipamento && normalizarEquipamento(c.equipamento) === alvo);
    }
    // Linha "Sem equipamento" do orçamento por loja (3º nível) — chamados sem equipamento.
    if (semEquipamento === "1") filtrados = filtrados.filter((c) => !c.equipamento);
    // Grupo efetivo do equipamento (mesmo grupoDoEquipamento dos painéis e do plano de preventivas).
    if (grupoEquipamento) filtrados = filtrados.filter((c) => c.equipamento && grupoDoEquipamento(c.equipamento) === grupoEquipamento);
    if (cliente) filtrados = filtrados.filter((c) => c.cliente === cliente);
    // "aberto" = ainda sem data de finalização (ex.: preventivas abertas do plano de preventivas).
    if (situacaoVolume === "aberto") filtrados = filtrados.filter((c) => !isFinalizado(c));
    // "status" aceita 1 valor ou uma lista separada por vírgula (ex: os 2 status de "aguardando
    // peça" — Aguardando Peça do Estoque / Peça Enviada para Loja — contam como um card só).
    if (status) {
      const statusLista = status.split(",");
      filtrados = filtrados.filter((c) => statusLista.includes(c.NomeStatus));
    }
    if (operador) filtrados = filtrados.filter((c) => nomeOperador(c) === operador);

    // "causa" só existe no histórico de interações (assíncrono) — tratada junto com
    // causa/statusAprovacao mais abaixo. As demais dimensões já estão no chamado enriquecido.
    if (dimensao && dimensao !== "causa" && foraDoTopo) {
      const noTopo = new Set(foraDoTopo.split("|"));
      filtrados = filtrados.filter((c) => !noTopo.has(valorDaDimensao(c, dimensao)));
    }

    const config = lerConfiguracao();
    if (situacao) filtrados = filtrados.filter((c) => classificarStatus(c.NomeStatus, config) === situacao);

    const foraDoTopoCausa = dimensao === "causa" && foraDoTopo ? new Set(foraDoTopo.split("|")) : null;
    let historicoMap = null;
    if (causa || statusAprovacao || empresa || foraDoTopoCausa) {
      historicoMap = await obterHistoricoEmLote(filtrados);
      filtrados = filtrados.filter((c) => {
        const historico = historicoMap.get(c.Chave) || {};
        if (causa && historico.causa !== causa) return false;
        if (empresa && historico.nomeEmpresa !== empresa) return false;
        if (foraDoTopoCausa && foraDoTopoCausa.has(historico.causa)) return false;
        // "Avaliado" = passou pela aprovação E foi aceito. Reprovado (valor pedido e negado)
        // é um bucket à parte — ver foiReprovado em orcamento.js.
        const passouAprovacao = historico.passouPorAguardandoAprovacao && c.NomeStatus !== "Aguardando Aprovação";
        const ehReprovado = passouAprovacao && foiReprovado(c);
        const ehAvaliado = passouAprovacao && !ehReprovado;
        const ehAguardando = c.NomeStatus === "Aguardando Aprovação";
        if (statusAprovacao === "aguardando" && !ehAguardando) return false;
        if (statusAprovacao === "avaliado" && !ehAvaliado) return false;
        if (statusAprovacao === "reprovado" && !ehReprovado) return false;
        // "comOrcamento" = pendente OU já avaliado — usado pelo drill de "Custo por unidade",
        // que soma os dois grupos; sem isso o clique numa barra mostrava TODOS os chamados
        // daquele cliente, não só os que compõem o valor exibido.
        if (statusAprovacao === "comOrcamento" && !(ehAguardando || ehAvaliado)) return false;
        return true;
      });
    }

    const agora = new Date();

    res.json({
      total: filtrados.length,
      chamados: filtrados.map((c) => {
        const finalizado = isFinalizado(c);
        return {
          chave: c.Chave,
          codChamado: c.CodChamado,
          assunto: c.Assunto,
          status: c.NomeStatus,
          situacao: classificarStatus(c.NomeStatus, config),
          prioridade: c.NomePrioridade,
          slaNivel: c.slaNivel,
          dataCriacao: c.DataCriacao,
          horaCriacao: c.HoraCriacao,
          dataFinalizacao: finalizado ? c.DataFinalizacao : null,
          horaFinalizacao: finalizado ? c.HoraFinalizacao : null,
          cliente: c.cliente,
          equipamento: c.equipamento ?? null,
          tipo: c.tipo ?? null,
          solicitante: c.solicitante ?? null,
          uf: c.uf,
          operador: nomeOperador(c),
          valorAprovacao: historicoMap ? historicoMap.get(c.Chave)?.valorAprovacao ?? null : undefined,
          empresa: historicoMap ? historicoMap.get(c.Chave)?.nomeEmpresa ?? null : undefined,
          diasEmAberto: finalizado ? undefined : diasEmAberto(c.DataCriacao, agora),
        };
      }),
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Equivalente a /dashboard/sla/nivel-detalhe, mas no pipeline enriquecido usado por
// Manutenção/Engenharia (mesmos filtros de /chamados: especialidade, tipo, tipoAtividade...).
indicadoresRouter.get("/sla/nivel-detalhe", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    const { especialidade, tipo, tipoAtividade, cliente, operador, status, q, nivel } = req.query;

    if (!nivel) {
      res.status(400).json({ erro: "Parâmetro nivel é obrigatório" });
      return;
    }

    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    let filtrados = filtrarPorUf(buscarPorTexto(filtrarPorData(excluirCancelados(chamados), periodo), q), req.query.uf);

    filtrados = filtrados.filter((c) => c.slaNivel === Number(nivel));
    if (especialidade) filtrados = filtrados.filter((c) => c.especialidade === especialidade);
    if (tipo) filtrados = filtrados.filter((c) => c.tipo === tipo);
    if (tipoAtividade) filtrados = filtrados.filter((c) => c.tipoAtividade === tipoAtividade);
    if (cliente) filtrados = filtrados.filter((c) => c.cliente === cliente);
    if (status) filtrados = filtrados.filter((c) => c.NomeStatus === status);
    if (operador) filtrados = filtrados.filter((c) => nomeOperador(c) === operador);

    const porAtividade = [...filtrados.reduce((mapa, c) => {
      const chave = valorDaDimensao(c, "atividade") || "Não informado";
      mapa.set(chave, (mapa.get(chave) || 0) + 1);
      return mapa;
    }, new Map())].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total);

    res.json({
      total: filtrados.length,
      abertos: filtrados.filter((c) => !isFinalizado(c)).length,
      porAtividade,
      porCliente: listarPorCliente(filtrados),
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/chamados/:chave", async (req, res) => {
  try {
    const { chave } = req.params;
    const { codChamado } = req.query;

    if (!codChamado) {
      res.status(400).json({ erro: "Parâmetro codChamado é obrigatório" });
      return;
    }

    const resultado = await fetchDetalheChamado({ chave: Number(chave), codChamado });
    res.json(resultado);
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/configuracao/status", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const { data } = await fetchChamados({ forceRefresh });
    const statusDisponiveis = [...new Set(data.map((c) => c.NomeStatus))].sort();

    res.json({ config: lerConfiguracao(), statusDisponiveis });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.put("/configuracao/status", async (req, res) => {
  try {
    const config = await salvarConfiguracao(req.body);
    res.json({ config });
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

indicadoresRouter.get("/configuracao/equipamentos", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });

    const porChaveNormalizada = new Map();
    for (const c of chamados) {
      if (!c.equipamento) continue;
      const chave = normalizarEquipamento(c.equipamento);
      const atual = porChaveNormalizada.get(chave) || { label: c.equipamento, total: 0 };
      atual.total += 1;
      porChaveNormalizada.set(chave, atual);
    }

    // Grupo efetivo de cada item (o mesmo que os painéis usam): "exato" = atribuição salva para
    // aquele nome; senão inferido pelos fallbacks de grupoDoEquipamento (prefixo, nome do grupo...).
    const config = lerConfiguracaoEquipamentos();
    const equipamentosDisponiveis = [...porChaveNormalizada.entries()]
      .map(([chave, item]) => ({ ...item, grupo: grupoDoEquipamento(item.label, config), exato: Boolean(config.atribuicoes[chave]) }))
      .sort((a, b) => b.total - a.total);

    res.json({ config, equipamentosDisponiveis });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.put("/configuracao/equipamentos", async (req, res) => {
  try {
    const config = await salvarConfiguracaoEquipamentos(req.body);
    res.json({ config });
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

indicadoresRouter.get("/configuracao/preventivas", async (req, res) => {
  try {
    const config = lerConfiguracaoPreventivas();
    const { grupos } = lerConfiguracaoEquipamentos();
    res.json({ config, grupos });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.put("/configuracao/preventivas", async (req, res) => {
  try {
    const erros = validarConfiguracaoPreventivas(req.body ?? {});
    if (erros.length > 0) {
      res.status(400).json({ erro: erros.join(" ") });
      return;
    }
    const config = await salvarConfiguracaoPreventivas(req.body);
    res.json({ config });
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

// Plano de preventivas: usa o histórico INTEIRO em cache (sem filtro de período — a última
// preventiva de um equipamento pode ter sido meses atrás). Filtros: uf, cliente, grupo.
// O ranking ignora o filtro de cliente de propósito (serve pra escolher a loja).
indicadoresRouter.get("/manutencao/plano-preventivas", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    const validos = excluirCancelados(chamados);
    const config = lerConfiguracaoPreventivas();
    const hoje = new Date().toLocaleDateString("sv-SE");

    const daUf = filtrarPorUf(validos, req.query.uf);
    const { grupo } = req.query;
    const doGrupo = (linhas) => (grupo ? linhas.filter((l) => l.grupo === grupo) : linhas);

    const plano = calcularPlano(filtrarPorCliente(daUf, req.query.cliente), config, hoje);
    const linhas = doGrupo(plano.linhas);
    const totais = totaisDoPlano(linhas);
    const semCliente = req.query.cliente ? calcularPlano(daUf, config, hoje) : plano;
    const ranking = rankingPorLoja(doGrupo(semCliente.linhas));

    let historicoDesde = null;
    for (const c of validos) {
      if (c.DataCriacao && c.DataCriacao !== "0000-00-00" && (!historicoDesde || c.DataCriacao < historicoDesde)) historicoDesde = c.DataCriacao;
    }

    res.json({
      linhas,
      totais,
      ranking,
      config,
      grupos: [...new Set(plano.linhas.map((l) => l.grupo))].sort((a, b) => a.localeCompare(b, "pt-BR")),
      hoje,
      historicoDesde,
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Junta a lista salva (código + nota) com o dataset já enriquecido (Manutenção + Engenharia)
// — mesmo pipeline usado por /manutencao, /engenharia, /orcamento etc. Se um código salvo não
// bater com nenhum chamado do dataset atual (ex: saiu do escopo depois de marcado), a linha
// ainda aparece, só com status "Não encontrado", em vez de sumir ou quebrar a rota.
async function buildPrioritarios({ forceRefresh = false } = {}) {
  const { chamados: salvos } = lerPrioridades();
  const { chamados: enriquecidos } = await carregarChamadosEnriquecidos({ forceRefresh });
  const porCodigo = new Map(enriquecidos.map((c) => [c.CodChamado, c]));

  const linhas = salvos.map((prioridade) => {
    const chamado = porCodigo.get(prioridade.codChamado);

    if (!chamado) {
      return {
        codChamado: prioridade.codChamado,
        chave: null,
        assunto: null,
        status: "Não encontrado",
        cliente: null,
        uf: null,
        especialidade: null,
        finalizado: false,
        diasEmAberto: null,
        tempoResolucaoHoras: null,
        nota: prioridade.nota,
        adicionadoEm: prioridade.adicionadoEm,
        encontrado: false,
      };
    }

    const finalizado = isFinalizado(chamado);
    const inicio = parseDateTime(chamado.DataCriacao, chamado.HoraCriacao);
    let diasEmAberto = null;
    let tempoResolucaoHoras = null;

    if (finalizado) {
      const fim = parseDateTime(chamado.DataFinalizacao, chamado.HoraFinalizacao);
      tempoResolucaoHoras = inicio && fim ? Math.max(0, (fim.getTime() - inicio.getTime()) / (1000 * 60 * 60)) : null;
    } else {
      diasEmAberto = inicio ? Math.round((Date.now() - inicio.getTime()) / (1000 * 60 * 60 * 24)) : null;
    }

    return {
      codChamado: chamado.CodChamado,
      chave: chamado.Chave,
      assunto: chamado.Assunto,
      status: chamado.NomeStatus,
      cliente: chamado.cliente,
      uf: chamado.uf,
      especialidade: chamado.especialidade,
      finalizado,
      diasEmAberto,
      tempoResolucaoHoras,
      nota: prioridade.nota,
      adicionadoEm: prioridade.adicionadoEm,
      encontrado: true,
    };
  });

  // Grupo 0 = aberto (mais antigo primeiro — parado há mais tempo pede mais atenção),
  // grupo 1 = fechado, grupo 2 = não encontrado (sem dado confiável pra ordenar por tempo).
  const grupo = (c) => (!c.encontrado ? 2 : c.finalizado ? 1 : 0);
  linhas.sort((a, b) => {
    if (grupo(a) !== grupo(b)) return grupo(a) - grupo(b);
    if (grupo(a) === 0) return (b.diasEmAberto ?? 0) - (a.diasEmAberto ?? 0);
    return new Date(b.adicionadoEm).getTime() - new Date(a.adicionadoEm).getTime();
  });

  const abertos = linhas.filter((c) => c.encontrado && !c.finalizado);
  const fechados = linhas.filter((c) => c.encontrado && c.finalizado);
  const tempoMedioAbertoDias = abertos.length
    ? Math.round((abertos.reduce((soma, c) => soma + (c.diasEmAberto ?? 0), 0) / abertos.length) * 10) / 10
    : null;

  return {
    resumo: { total: linhas.length, abertos: abertos.length, fechados: fechados.length, tempoMedioAbertoDias },
    chamados: linhas,
  };
}

indicadoresRouter.get("/prioritarios", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    res.json(await buildPrioritarios({ forceRefresh }));
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.post("/prioritarios", async (req, res) => {
  try {
    const { codChamado, nota } = req.body;
    if (!codChamado || !codChamado.trim()) {
      res.status(400).json({ erro: "Código do chamado é obrigatório" });
      return;
    }

    const { chamados: enriquecidos } = await carregarChamadosEnriquecidos({});
    const existe = enriquecidos.some((c) => c.CodChamado === codChamado.trim());
    if (!existe) {
      res.status(400).json({ erro: `Chamado ${codChamado.trim()} não encontrado` });
      return;
    }

    await adicionarOuAtualizarPrioridade(codChamado, nota ?? "");
    res.json(await buildPrioritarios({}));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

indicadoresRouter.delete("/prioritarios/:codChamado", async (req, res) => {
  try {
    await removerPrioridade(req.params.codChamado);
    res.json(await buildPrioritarios({}));
  } catch (error) {
    console.error(error);
    res.status(500).json({ erro: error.message });
  }
});

indicadoresRouter.get("/configuracao/equipamentos/por-ic", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    if (!periodo.dataInicio || !periodo.dataFim) {
      res.status(400).json({ erro: "Período (dataInicio e dataFim) é obrigatório" });
      return;
    }
    const { tipo, cliente } = req.query;

    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    const noPeriodo = filtrarPorCliente(filtrarPorUf(filtrarPorData(excluirCancelados(chamados), periodo), req.query.uf), cliente).filter(
      (c) => c.especialidade === "Manutenção"
    );

    // Busca o histórico (Ics/horímetro/causa) sobre o período inteiro, não sobre o já filtrado por
    // tipo, pra reaproveitar o mesmo cache de 15min usado por Orçamento e outras abas.
    const historicoMap = await obterHistoricoEmLote(noPeriodo);
    const filtrados = tipo ? noPeriodo.filter((c) => c.tipo === tipo) : noPeriodo;
    const ics = buildPorIc(filtrados, historicoMap);

    const totalComIc = filtrados.filter((c) => (historicoMap.get(c.Chave)?.ics?.length ?? 0) > 0).length;

    res.json({ ics, totalChamados: filtrados.length, totalComIc, totalSemIc: filtrados.length - totalComIc });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/manutencao/tendencia-mensal", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    if (!periodo.dataInicio || !periodo.dataFim) {
      res.status(400).json({ erro: "Período (dataInicio e dataFim) é obrigatório" });
      return;
    }

    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    const noPeriodo = filtrarPorCliente(
      filtrarPorUf(buscarPorTexto(filtrarPorData(excluirCancelados(chamados), periodo), req.query.q), req.query.uf),
      req.query.cliente
    ).filter((c) => c.especialidade === "Manutenção");

    const historicoMap = await obterHistoricoEmLote(noPeriodo);
    const tendencia = buildTendenciaMensal(noPeriodo, historicoMap);

    res.json({ tendencia, totalChamados: noPeriodo.length });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Fechamento semanal (contrato: docs/superpowers/specs/2026-12-18-fechamento-semanal-contrato.md).
// Pipeline SEM filtrarPorData (ela filtra por DataCriacao; aqui o corte é por DataFinalizacao,
// feito em services/fechamentoSemanal.js) e sem histórico em lote.
// Devolve { semUf, comUf }: semUf tem todos os filtros exceto `uf` (base do porUf, Adendo 1);
// comUf é o conjunto da tela (semUf + filtro de UF).
async function chamadosDoFechamentoSemanal(req) {
  const forceRefresh = req.query.refresh === "true";
  const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
  const semUf = filtrarPorEspecialidadeSetor(
    filtrarPorCliente(buscarPorTexto(excluirCancelados(chamados), req.query.q), req.query.cliente),
    req.query.especialidade
  );
  return { semUf, comUf: filtrarPorUf(semUf, req.query.uf) };
}

// Valida semana/especialidade; devolve a segunda-feira normalizada ou responde 400.
function lerSemanaFechamento(req, res, hoje) {
  const semana = normalizarSemana(req.query.semana || hoje);
  if (!semana) {
    res.status(400).json({ erro: "Semana inválida (use AAAA-MM-DD)" });
    return null;
  }
  if (!especialidadeValida(req.query.especialidade)) {
    res.status(400).json({ erro: "Especialidade inválida (todas, Manutenção ou Engenharia)" });
    return null;
  }
  return semana;
}

// Mesmo formato de item de /dashboard/chamados (consumido pelo ChamadosList), a partir do
// chamado enriquecido (que já traz cliente/solicitante). Todos aqui são fechados.
function itemListaFechado(c, config) {
  const inicio = parseDateTime(c.DataCriacao, c.HoraCriacao);
  const fim = parseDateTime(c.DataFinalizacao, c.HoraFinalizacao);
  const tempoResolucaoHoras = inicio && fim ? Math.max(0, (fim.getTime() - inicio.getTime()) / (1000 * 60 * 60)) : null;
  return {
    chave: c.Chave,
    codChamado: c.CodChamado,
    assunto: c.Assunto,
    status: c.NomeStatus,
    situacao: classificarStatus(c.NomeStatus, config),
    prioridade: c.NomePrioridade,
    slaNivel: c.slaNivel,
    dataCriacao: c.DataCriacao,
    horaCriacao: c.HoraCriacao,
    dataFinalizacao: c.DataFinalizacao,
    horaFinalizacao: c.HoraFinalizacao,
    cliente: c.cliente ?? null,
    solicitante: c.solicitante ?? null,
    uf: c.uf,
    area: c.area ?? c.especialidade,
    tipo: c.tipo,
    equipamento: c.equipamento ?? null,
    operador: nomeOperador(c),
    tempoResolucaoHoras,
    diasEmAberto: undefined,
  };
}

indicadoresRouter.get("/fechamento-semanal", async (req, res) => {
  try {
    const hoje = dataLocalHoje();
    const semana = lerSemanaFechamento(req, res, hoje);
    if (!semana) return;

    const { semUf, comUf } = await chamadosDoFechamentoSemanal(req);
    res.json({
      ...buildFechamentoSemanal(comUf, { semana, hoje, atualizadoEm: new Date().toISOString() }),
      porUf: buildPorUf(semUf, { semana }),
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

indicadoresRouter.get("/fechamento-semanal/chamados", async (req, res) => {
  try {
    const hoje = dataLocalHoje();
    const semana = lerSemanaFechamento(req, res, hoje);
    if (!semana) return;

    const { dia, tipo } = req.query;
    if (dia && (!dataValida(dia) || dia < semana || dia > somarDias(semana, 6))) {
      res.status(400).json({ erro: "Dia inválido ou fora da semana" });
      return;
    }
    if (tipo && !TIPOS_FECHAMENTO.includes(tipo)) {
      res.status(400).json({ erro: "Tipo inválido (Preventiva, Corretiva, Rotina ou Outros)" });
      return;
    }

    const { comUf } = await chamadosDoFechamentoSemanal(req);
    const fechados = filtrarFechadosDaSemana(comUf, { semana, dia: dia || undefined, tipo: tipo || undefined });
    const config = lerConfiguracao();
    res.json({ total: fechados.length, chamados: fechados.map((c) => itemListaFechado(c, config)) });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});

// Mesmo padrão de /manutencao/tendencia-mensal: cálculo caro (histórico de interações),
// self-service com período próprio no frontend — não faz parte do payload principal de
// /orcamento pra não deixar o carregamento inicial da aba ainda mais lento.
indicadoresRouter.get("/orcamento/tendencia-mensal-causa", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "true";
    const periodo = lerPeriodo(req);
    if (!periodo.dataInicio || !periodo.dataFim) {
      res.status(400).json({ erro: "Período (dataInicio e dataFim) é obrigatório" });
      return;
    }
    const especialidade = req.query.especialidade || "Geral";

    const { chamados } = await carregarChamadosEnriquecidos({ forceRefresh });
    let noPeriodo = filtrarPorUf(buscarPorTexto(filtrarPorData(excluirCancelados(chamados), periodo), req.query.q), req.query.uf);
    if (especialidade !== "Geral") {
      noPeriodo = noPeriodo.filter((c) => c.especialidade === especialidade);
    }

    const historicoMap = await obterHistoricoEmLote(noPeriodo);
    // Reprovado não é "avaliado" pra fins de valor — ver foiReprovado em orcamento.js.
    const avaliados = noPeriodo.filter(
      (c) => historicoMap.get(c.Chave)?.passouPorAguardandoAprovacao && c.NomeStatus !== "Aguardando Aprovação" && !foiReprovado(c)
    );
    const tendencia = buildTendenciaMensalPorCausa(avaliados, historicoMap);

    res.json({ ...tendencia, totalChamados: noPeriodo.length, totalAvaliados: avaliados.length });
  } catch (error) {
    console.error(error);
    res.status(502).json({ erro: error.message });
  }
});
