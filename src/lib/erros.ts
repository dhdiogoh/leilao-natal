const textos: Record<string, string> = {
  NOME_INVALIDO: 'Escreva um nome com 2 a 30 letras.',
  NOME_EM_USO: 'Já tem alguém com esse nome. Tente com sobrenome ou apelido.',
  ENTRADA_FECHADA: 'A entrada está fechada. Fale com o Marquinhos.',
  PARTICIPANTE_NAO_ENCONTRADO: 'Não achamos essa conta. Recarregue a página.',
  VENDA_NAO_ENCONTRADA: 'Não achamos essa venda. Confira o código.',
  VENDA_DE_OUTRA_PESSOA: 'Essa venda é de outra pessoa.',
  VENDA_CANCELADA: 'Essa venda foi cancelada.',
  VENDA_DESFEITA: 'Essa venda foi desfeita.',
  VENDA_NAO_PENDENTE: 'Essa venda não está mais aguardando pagamento.',
  VENDA_NAO_PAGA: 'Essa venda não está paga.',
  PRESENTE_INVALIDO: 'Escreva o nome do presente (até 60 letras).',
  VALOR_INVALIDO: 'Digite um valor válido.',
  SALDO_INSUFICIENTE: 'Saldo insuficiente. Confira também as vendas que aguardam pagamento.',
  JA_HOUVE_VENDA: 'O valor inicial só muda antes da primeira venda.',
  TEM_VENDAS: 'Essa pessoa tem vendas. Cancele ou desfaça antes de remover.',
  CODIGO_INVALIDO: 'Código errado ou vencido. Peça um novo.',
  CONFIRMACAO_INVALIDA: 'Digite ZERAR para confirmar.',
  NAO_AUTORIZADO: 'Essa conta não é de organizador.',
  SEM_INTERNET: 'Sem internet. Tente de novo.',
}

export const mensagem = (codigo: string) => textos[codigo] ?? 'Não deu certo. Tente de novo.'
