// frontend/src/lib/carteiraSemana.js
// Regras puras do calendário semanal da Carteira: dias da semana (seg–dom), navegação e conflitos
// de carro/técnico entre a carteira em montagem (rascunho) e as já programadas no mesmo dia.
// Datas em ISO "YYYY-MM-DD", calculadas em UTC para não sofrer com fuso/horário de verão.

function paraData(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

function paraIso(data) {
  return data.toISOString().slice(0, 10);
}

function somarDias(iso, dias) {
  const d = paraData(iso);
  d.setUTCDate(d.getUTCDate() + dias);
  return paraIso(d);
}

export function diasDaSemana(iso) {
  const diaSemana = paraData(iso).getUTCDay(); // 0 = domingo
  const segunda = somarDias(iso, diaSemana === 0 ? -6 : 1 - diaSemana);
  return Array.from({ length: 7 }, (_, i) => somarDias(segunda, i));
}

export function deslocarSemana(iso, semanas) {
  return somarDias(iso, semanas * 7);
}

export function agruparPorDia(carteiras, dias) {
  const mapa = new Map(dias.map((d) => [d, []]));
  for (const c of carteiras) mapa.get(c.dataVisita)?.push(c);
  for (const lista of mapa.values()) lista.sort((a, b) => (a.loja ?? "").localeCompare(b.loja ?? "", "pt-BR"));
  return mapa;
}

function equipeDe(c) {
  return c.equipe?.length ? c.equipe : c.tecnico ? [c.tecnico] : [];
}

// Carteiras concluídas não ocupam mais carro nem técnico.
export function conflitosComRascunho(carteiras, { dataVisita, equipe, veiculoId }) {
  const resultado = { veiculo: [], tecnicos: [], ids: new Set() };
  if (!dataVisita) return resultado;
  for (const c of carteiras) {
    if (c.dataVisita !== dataVisita || c.situacao === "Concluída") continue;
    if (veiculoId && c.veiculo?.id === veiculoId) {
      resultado.veiculo.push({ id: c.id, loja: c.loja });
      resultado.ids.add(c.id);
    }
    for (const pessoa of equipe) {
      if (equipeDe(c).includes(pessoa)) {
        resultado.tecnicos.push({ pessoa, id: c.id, loja: c.loja });
        resultado.ids.add(c.id);
      }
    }
  }
  return resultado;
}
