export type Papel = "cliente" | "loja" | "entregador" | "admin";

export interface Usuario {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  token: string;
  /** Só no login real da Identidade: para encerrar a sessão no Auth. */
  refreshToken?: string;
  /** Só no login real da Identidade: quando o access token vence (ms desde a época). */
  expiraEm?: number;
}

export interface Categoria {
  id: string;
  nome: string;
  icone: string;
}

export interface Restaurante {
  id: string;
  nome: string;
  categoria: string;
  /** Os restaurantes do Catálogo real não têm nota. */
  nota?: number;
  tempoMin: number;
  tempoMax: number;
  freteCentavos: number;
  aberto: boolean;
  cor: string;
  icone: string;
  /** Só no Catálogo real: foto do restaurante. */
  urlImagem?: string;
  /** Só no Catálogo real: valor mínimo dos itens, sem a entrega. */
  pedidoMinimoCentavos?: number | null;
  /** Só no Catálogo real: endereço da loja em texto, origem da entrega para a Logística. */
  endereco?: string;
}

export interface ItemCardapio {
  id: string;
  restauranteId: string;
  nome: string;
  descricao: string;
  precoCentavos: number;
  secao: string;
  icone: string;
}

export interface ItemCarrinho {
  item: ItemCardapio;
  quantidade: number;
}

export interface Cupom {
  codigo: string;
  descontoPercentual: number;
}

export type MetodoPagamento = "pix" | "cartao_credito";

export type StatusPedido = "em_preparo" | "saiu_para_entrega" | "entregue" | "cancelado";

export interface Pedido {
  id: string;
  clienteId: string;
  restauranteId: string;
  restauranteNome: string;
  itens: ItemCarrinho[];
  subtotalCentavos: number;
  descontoCentavos: number;
  freteCentavos: number;
  totalCentavos: number;
  status: StatusPedido;
  pagamento?: Pagamento;
  criadoEm: string;
  /** Endereço de entrega em texto (rua, número, bairro, cidade e UF), como a Logística pede. */
  enderecoEntrega?: string;
  /** Endereço da loja, quando o Catálogo o informa. */
  enderecoRestaurante?: string;
  /** true quando a Logística já respondeu sobre este pedido: daí em diante o status vem só dela. */
  rastreioReal?: boolean;
}

export interface Frete {
  freteCentavos: number;
  distanciaMetros?: number;
  /** "logistica": calculado pela Eq. 4 pela distância; "loja": taxa fixa do restaurante. */
  origem: "logistica" | "loja";
}

export interface Pagamento {
  id: string;
  pedidoId: string;
  status: "aprovado" | "recusado";
  motivoRecusa?: string;
  metodo?: MetodoPagamento;
  cartaoFinal?: string | null;
  criadoEm?: string;
}

export interface Rastreio {
  /** Vazio enquanto nenhum entregador foi alocado. */
  entregador: string;
  etaMin: number;
  progresso: number; // 0 a 1 do trajeto
  /** Status do pedido segundo a Logística (só no modo real). */
  status?: StatusPedido;
  distanciaRestanteMetros?: number;
  /** Só no modo real: a Logística não respondeu e a tela mostra o último status conhecido. */
  aviso?: string;
}

export interface NovaAvaliacao {
  pedidoId: string;
  notaRestaurante: number;
  notaEntrega: number;
  comentario: string;
}

export interface DadosCartao {
  numero: string;
  titular: string;
  validade: string;
  cvv: string;
}
