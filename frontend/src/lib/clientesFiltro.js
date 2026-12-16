// Clientes visíveis no seletor global: com UF escolhida, só os daquela UF (o cliente já
// selecionado continua na lista mesmo que seja de outra UF, para não sumir do select).
export function clientesDaUf(clientes, uf, selecionado) {
  const lista = uf ? clientes.filter((c) => c.uf === uf) : clientes;
  if (selecionado && !lista.some((c) => c.cliente === selecionado)) {
    return [{ cliente: selecionado, uf: null }, ...lista];
  }
  return lista;
}

// A UF mudou e o cliente escolhido não é dela? Então o filtro deve ser limpo. Cliente sem UF
// conhecida (ex.: CEASA) também não pertence a nenhuma UF escolhida — combinar os dois deixaria a
// tela vazia. Cliente fora da lista (lista ainda carregando) não é limpo.
export function clienteForaDaUf(clientes, uf, selecionado) {
  if (!uf || !selecionado) return false;
  const encontrado = clientes.find((c) => c.cliente === selecionado);
  return Boolean(encontrado) && encontrado.uf !== uf;
}
