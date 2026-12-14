// Constantes compartilhadas pelos componentes da Carteira de Trabalho.
export const URGENCIAS = ["Crítica", "Alta", "Média", "Baixa"];
export const STATUS_PECA_NA_LOJA = "Peça Enviada para Loja";
export const SITUACOES = ["Pendente", "Em andamento", "Concluída"];
export const RESULTADOS = ["Concluído", "Pendente", "Não executado"];
export const MOTIVOS = ["Sem peça", "Loja fechada/sem acesso", "Precisa de terceiro", "Falta de tempo", "Outro"];

export const CLASSE_SITUACAO = {
  Pendente: "carteira-selo-emitida",
  "Em andamento": "carteira-selo-campo",
  Concluída: "carteira-selo-baixada",
};
