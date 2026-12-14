// frontend/src/lib/carteiraProgramacao.js
// Regras puras da programação da carteira: equipe com responsável e rótulos do veículo.

export function alternarMembro({ equipe, responsavel }, pessoa) {
  const novaEquipe = equipe.includes(pessoa) ? equipe.filter((p) => p !== pessoa) : [...equipe, pessoa];
  const novoResponsavel = novaEquipe.includes(responsavel) ? responsavel : novaEquipe[0] ?? "";
  return { equipe: novaEquipe, responsavel: novoResponsavel };
}

export function definirResponsavel({ equipe }, pessoa) {
  return { equipe: equipe.includes(pessoa) ? equipe : [...equipe, pessoa], responsavel: pessoa };
}

export function formatarPlaca(placa) {
  if (!placa) return "";
  return /^[A-Z]{3}\d{4}$/.test(placa) ? `${placa.slice(0, 3)}-${placa.slice(3)}` : placa;
}

export function rotuloVeiculo(veiculo) {
  const base = `${veiculo.placaFormatada} · ${veiculo.modelo}`;
  if (!veiculo.uso || veiculo.uso.length === 0) return `${base} — livre`;
  return `${base} — em uso: ${veiculo.uso.map((u) => `${u.id} (${u.loja})`).join(", ")}`;
}

// Carteiras antigas só têm `tecnico`.
export function equipeDaCarteira(carteira) {
  const equipe = carteira.equipe?.length ? carteira.equipe : carteira.tecnico ? [carteira.tecnico] : [];
  return { equipe, responsavel: carteira.responsavel ?? carteira.tecnico ?? equipe[0] ?? null };
}
