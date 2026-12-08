// Camada de API: uma função por operação, com modo mock ou real por equipe.
// Variáveis (veja o README): VITE_MODE_<EQUIPE>=real e VITE_<EQUIPE>_URL.
// Com API real: Identidade (Eq. 1), Catálogo (Eq. 2), Logística (Eq. 4) e Financeiro (Eq. 5);
// o Zeppel registra o pedido no mock do Checkout (Eq. 3), e o Pagamentos aceita também os pedidos do
// Checkout real.
import { AUTH, PERFIS, sessaoExpirada } from "./identidade";
import { cardapio, categorias, cupons, restaurantes } from "./mock/data";
import type {
  Categoria,
  Cupom,
  DadosCartao,
  DadosProduto,
  DadosRestaurante,
  Entrega,
  Entregador,
  Frete,
  ItemCardapio,
  ItemCarrinho,
  MetodoPagamento,
  NovaAvaliacao,
  Pagamento,
  Pedido,
  ProdutoDaLoja,
  Rastreio,
  Restaurante,
  RestauranteDaLoja,
  StatusPedido,
  StatusRestaurante,
  Usuario,
} from "./types";

type Equipe = "IDENTIDADE" | "CATALOGO" | "PEDIDOS" | "LOGISTICA" | "FINANCEIRO";

const env = import.meta.env as Record<string, string | undefined>;
const modoReal = (e: Equipe) => env[`VITE_MODE_${e}`] === "real";
const urlDe = (e: Equipe) => env[`VITE_${e}_URL`] ?? `/api/${e.toLowerCase()}`;
const PAGAMENTOS = () => env.VITE_PAGAMENTOS_URL ?? "/api/pagamentos";
const AVALIACOES = () => env.VITE_AVALIACOES_URL ?? "/api/avaliacoes";
const PEDIDOS_MOCK = () => env.VITE_PEDIDOS_URL ?? "/api/pedidos";
const espera = (ms = 350) => new Promise((r) => setTimeout(r, ms));

export class ErroApi extends Error {
  status: number;
  codigo?: string;
  motivo?: string;
  constructor(mensagem: string, status = 0, codigo?: string, motivo?: string) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
    this.motivo = motivo;
  }
}

const TEMPO_LIMITE_MS = 90_000;

async function http<T>(
  base: string,
  caminho: string,
  opcoes: { metodo?: string; corpo?: unknown; token?: string; chave?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opcoes.token) headers.Authorization = `Bearer ${opcoes.token}`;
  if (opcoes.chave) headers["Idempotency-Key"] = opcoes.chave;
  // Sem limite, uma chamada a um serviço travado deixaria a tela carregando para sempre. 90 s cobre o
  // Render acordando (os serviços gratuitos dormem sem uso; a Logística leva perto de 80 s).
  const controle = new AbortController();
  const limite = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
  let resp: Response;
  try {
    resp = await fetch(`${base}${caminho}`, {
      method: opcoes.metodo ?? "GET",
      headers,
      body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
      signal: controle.signal,
    });
  } catch {
    throw controle.signal.aborted
      ? new ErroApi("O serviço demorou demais para responder. Tente de novo em instantes.", 504)
      : new ErroApi("Serviço indisponível. Tente de novo em instantes.", 503);
  } finally {
    clearTimeout(limite);
  }
  const dados = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    throw new ErroApi(String(dados.mensagem ?? "Algo deu errado."), resp.status, dados.codigo as string | undefined, dados.motivo as string | undefined);
  }
  return dados as T;
}

// ---------- Eq. 1: Identidade ----------
// VITE_MODE_IDENTIDADE=real: login real da Eq. 1 (OAuth, ver ./identidade.ts), sem formulário próprio.
// VITE_MODE_IDENTIDADE=local: mock da Identidade que sobe com o compose do Financeiro (POST /tokens).
// Sem a variável: tudo simulado no navegador.
export const loginPelaIdentidade = () => modoReal("IDENTIDADE");
export { concluirLogin, encerrarSessao, ErroIdentidade, iniciarLogin, lerPerfil, sessaoExpirada } from "./identidade";
export { buscarCep, cadastrarConta, ErroCadastro } from "./cadastro";
export type { DadosCadastro, EnderecoCadastro, TipoConta, TipoVeiculo } from "./cadastro";

export async function entrar(email: string, senha: string): Promise<Usuario> {
  if (env.VITE_MODE_IDENTIDADE === "local") {
    // Contrato do mock da Identidade: POST /tokens {sub, papel, email, nome} -> {access_token}.
    const id = email.split("@")[0].replace(/[^a-z0-9-]/gi, "-").toLowerCase();
    const nome = id;
    const r = await http<{ access_token: string }>(urlDe("IDENTIDADE"), "/tokens", {
      metodo: "POST",
      corpo: { sub: id, papel: "cliente", email, nome },
    });
    return { id, nome, email, papel: "cliente", token: r.access_token };
  }
  await espera();
  if (!email.includes("@") || senha.length < 3) throw new ErroApi("E-mail ou senha inválidos.", 401);
  return { id: "cliente-1", nome: email.split("@")[0], email, papel: "cliente", token: "mock-token" };
}

// ---------- Eq. 2: Catálogo ----------
// VITE_MODE_CATALOGO=real: Busca, Restaurantes e Cardápio da Eq. 2 (MarcusV4/CatalogosDelivery).
// O front chama {VITE_CATALOGO_URL}/busca, /restaurantes e /cardapio no próprio domínio, e o proxy
// (deploy/Caddyfile na imagem; vite.config.ts no dev) repassa para o Render, sem depender de CORS.
// Valores em centavos, como no Catálogo.
const CATALOGO = () => env.VITE_CATALOGO_URL ?? "/api/catalogo";

// Categorias de restaurante do Catálogo (enum CategoriaRestaurante) agrupadas nas da tela inicial.
const GRUPOS_CATALOGO: Record<string, string[]> = {
  lanches: ["HAMBURGUERIA", "LANCHONETE"],
  pizza: ["PIZZARIA", "COMIDA_ITALIANA"],
  japonesa: ["COMIDA_JAPONESA", "COMIDA_CHINESA"],
  brasileira: ["COMIDA_BRASILEIRA", "COMIDA_REGIONAL", "MARMITARIA", "CHURRASCARIA"],
  doces: ["DOCERIA", "SORVETERIA", "ACAI", "PADARIA"],
  saudavel: ["COMIDA_SAUDAVEL", "COMIDA_VEGETARIANA_E_VEGANA"],
};
const grupoDe = (cat: string) => Object.keys(GRUPOS_CATALOGO).find((g) => GRUPOS_CATALOGO[g].includes(cat));
const VISUAL_GRUPO: Record<string, { cor: string; icone: string }> = {
  lanches: { cor: "#ffe2c7", icone: "🍔" },
  pizza: { cor: "#ffd9d6", icone: "🍕" },
  japonesa: { cor: "#e0f0ea", icone: "🍣" },
  brasileira: { cor: "#fff1bf", icone: "🍛" },
  doces: { cor: "#fbdcec", icone: "🍰" },
  saudavel: { cor: "#dcf0d2", icone: "🥗" },
};
const rotulo = (enumValor: string) =>
  enumValor
    .replace(/^COMIDA_/, "")
    .replace(/_E_/g, " e ")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/^Acai$/, "Açaí")
    .replace(/^Arabe$/, "Árabe");

interface RestauranteCatalogo {
  restauranteId: number;
  restauranteNome: string;
  categoriaRestaurante: string;
  statusRestaurante: string;
  taxaEntrega: number;
  pedidoMinimo: number | null;
  tempoEstimadoMin: number;
  tempoEstimadoMax: number;
  abertoAgora: boolean;
  urlImagem?: string | null;
  // Endereço: só no serviço Restaurantes (a Busca não traz).
  logradouro?: string | null;
  numero?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  estado?: string | null;
}

// "Rua, número, bairro, cidade, UF", o formato em texto que a Logística geocodifica.
function enderecoDe(r: RestauranteCatalogo): string | undefined {
  if (!r.logradouro || !r.cidade) return undefined;
  return [r.numero ? `${r.logradouro}, ${r.numero}` : r.logradouro, r.bairro, r.cidade, r.estado].filter(Boolean).join(", ");
}

interface ProdutoCatalogo {
  id: number;
  nome: string;
  descricao: string | null;
  preco: number;
  disponivel: boolean;
  categoria: string;
  restauranteId: number;
}

function deCatalogo(r: RestauranteCatalogo): Restaurante {
  const visual = VISUAL_GRUPO[grupoDe(r.categoriaRestaurante) ?? ""] ?? { cor: "#eeeeee", icone: "🍽️" };
  return {
    id: String(r.restauranteId),
    nome: r.restauranteNome,
    categoria: rotulo(r.categoriaRestaurante),
    tempoMin: r.tempoEstimadoMin,
    tempoMax: r.tempoEstimadoMax,
    freteCentavos: r.taxaEntrega,
    aberto: r.abertoAgora,
    urlImagem: r.urlImagem ?? undefined,
    pedidoMinimoCentavos: r.pedidoMinimo,
    endereco: enderecoDe(r),
    ...visual,
  };
}

// Seções do cardápio a partir do enum CategoriaProduto, na ordem em que aparecem na tela.
const SECOES_PRODUTO: Record<string, { secao: string; icone: string }> = {
  ENTRADA: { secao: "Entradas", icone: "🥟" },
  PRATO_PRINCIPAL: { secao: "Pratos principais", icone: "🍛" },
  LANCHE: { secao: "Lanches", icone: "🍔" },
  PIZZA: { secao: "Pizzas", icone: "🍕" },
  ORIENTAL: { secao: "Orientais", icone: "🍣" },
  VEGETARIANO: { secao: "Vegetarianos", icone: "🥗" },
  SALGADO: { secao: "Salgados", icone: "🥐" },
  SOBREMESA: { secao: "Sobremesas", icone: "🍰" },
  BEBIDA: { secao: "Bebidas", icone: "🥤" },
};
const ORDEM_SECOES = Object.keys(SECOES_PRODUTO);

const naoEncontrado = (e: unknown) => e instanceof ErroApi && (e.status === 404 || e.status === 400);

export async function listarCategorias(): Promise<Categoria[]> {
  if (modoReal("CATALOGO")) return categorias;
  await espera(120);
  return categorias;
}

export async function listarRestaurantes(busca = "", categoria = ""): Promise<Restaurante[]> {
  if (modoReal("CATALOGO")) {
    const q = new URLSearchParams({ size: "100" });
    if (busca.trim()) q.set("nome", busca.trim());
    const pagina = await http<{ conteudo: RestauranteCatalogo[] }>(`${CATALOGO()}/busca`, `/api/busca/restaurantes?${q}`);
    return pagina.conteudo
      .filter((r) => !categoria || (GRUPOS_CATALOGO[categoria] ?? []).includes(r.categoriaRestaurante))
      .map(deCatalogo)
      .sort((a, b) => Number(b.aberto) - Number(a.aberto));
  }
  await espera(200);
  const q = busca.trim().toLowerCase();
  return restaurantes.filter(
    (r) => (!categoria || r.categoria === categoria) && (!q || r.nome.toLowerCase().includes(q) || r.categoria.includes(q)),
  );
}

export async function obterRestaurante(id: string): Promise<{ restaurante: Restaurante; itens: ItemCardapio[] } | null> {
  if (modoReal("CATALOGO")) {
    if (!/^\d+$/.test(id)) return null;
    try {
      const [r, produtos] = await Promise.all([
        http<RestauranteCatalogo>(`${CATALOGO()}/restaurantes`, `/api/restaurantes/${id}`),
        http<ProdutoCatalogo[]>(`${CATALOGO()}/cardapio`, `/api/restaurantes/${id}/cardapio`).catch((e) => {
          if (naoEncontrado(e)) return [] as ProdutoCatalogo[];
          throw e;
        }),
      ]);
      const itens = produtos
        .filter((p) => p.disponivel)
        .sort((a, b) => ORDEM_SECOES.indexOf(a.categoria) - ORDEM_SECOES.indexOf(b.categoria))
        .map((p) => {
          const s = SECOES_PRODUTO[p.categoria] ?? { secao: "Outros", icone: "🍽️" };
          return {
            id: String(p.id),
            restauranteId: String(p.restauranteId),
            nome: p.nome,
            descricao: p.descricao ?? "",
            precoCentavos: p.preco,
            secao: s.secao,
            icone: s.icone,
          };
        });
      return { restaurante: deCatalogo(r), itens };
    } catch (e) {
      if (naoEncontrado(e)) return null;
      throw e;
    }
  }
  await espera(200);
  const restaurante = restaurantes.find((r) => r.id === id);
  return restaurante ? { restaurante, itens: cardapio.filter((i) => i.restauranteId === id) } : null;
}

// ---------- Eq. 2: Catálogo, área da loja ----------
// A conta LOJA da Eq. 1 cadastra e cuida dos próprios restaurantes e cardápios pelas mesmas APIs
// do Catálogo (via gateway). O Catálogo exige o token da loja nas escritas e só deixa a conta dona
// (ownerUserId = sub do token) alterar o restaurante e o cardápio.

/** Taxa de entrega mínima do Catálogo: R$ 5,00, o valor fixo do frete da Logística. Não existe entrega grátis. */
export const TAXA_ENTREGA_MINIMA_CENTAVOS = 500;

/** Categorias de restaurante aceitas pelo Catálogo (enum CategoriaRestaurante). */
export const CATEGORIAS_RESTAURANTE = [
  "HAMBURGUERIA", "LANCHONETE", "PIZZARIA", "COMIDA_ITALIANA", "COMIDA_JAPONESA", "COMIDA_CHINESA",
  "COMIDA_BRASILEIRA", "COMIDA_REGIONAL", "MARMITARIA", "CHURRASCARIA", "COMIDA_MEXICANA", "COMIDA_ARABE",
  "COMIDA_SAUDAVEL", "COMIDA_VEGETARIANA_E_VEGANA", "PADARIA", "DOCERIA", "SORVETERIA", "ACAI", "OUTROS",
].map((valor) => ({ valor, rotulo: rotulo(valor) }));

/** Categorias de produto (enum CategoriaProduto), na ordem das seções do cardápio. */
export const CATEGORIAS_PRODUTO = ORDEM_SECOES.map((valor) => ({ valor, rotulo: SECOES_PRODUTO[valor].secao }));

const DIAS_SEMANA = ["DOMINGO", "SEGUNDA", "TERCA", "QUARTA", "QUINTA", "SEXTA", "SABADO"];

function exigirCatalogoReal() {
  if (!modoReal("CATALOGO")) throw new ErroApi("A área da loja precisa do Catálogo real (VITE_MODE_CATALOGO=real).", 400);
}

// 401 e 403 do Catálogo viram uma mensagem que a loja entende.
async function comoLoja<T>(usuario: Usuario, chamada: () => Promise<T>): Promise<T> {
  exigirCatalogoReal();
  exigirSessao(usuario);
  try {
    return await chamada();
  } catch (e) {
    if (e instanceof ErroApi && e.status === 401) throw new ErroApi(SESSAO_EXPIRADA, 401);
    if (e instanceof ErroApi && e.status === 403) {
      throw new ErroApi("Sua conta não pode alterar este restaurante: só a conta de loja dona dele.", 403);
    }
    throw e;
  }
}

/** Restaurantes cuja dona é a conta logada. A listagem do Catálogo omite os desativados. */
export async function listarMeusRestaurantes(usuario: Usuario): Promise<RestauranteDaLoja[]> {
  return comoLoja(usuario, async () => {
    const todos = await http<RestauranteDaLoja[]>(`${CATALOGO()}/restaurantes`, "/api/restaurantes", { token: usuario.token });
    const conta = usuario.id.toLowerCase();
    return todos.filter((r) => r.ownerUserId?.toLowerCase() === conta);
  });
}

export async function obterMeuRestaurante(usuario: Usuario, id: number): Promise<RestauranteDaLoja> {
  return comoLoja(usuario, () =>
    http<RestauranteDaLoja>(`${CATALOGO()}/restaurantes`, `/api/restaurantes/${id}`, { token: usuario.token }),
  );
}

/**
 * Cadastra (sem id) ou atualiza o restaurante. No cadastro, já deixa a loja aberta todos os dias,
 * para ela aparecer como aberta no Zeppel: sem horários, o Catálogo a considera fechada.
 */
export async function salvarRestaurante(usuario: Usuario, dados: DadosRestaurante, id?: number): Promise<RestauranteDaLoja> {
  return comoLoja(usuario, async () => {
    const r = await http<RestauranteDaLoja>(
      `${CATALOGO()}/restaurantes`,
      id ? `/api/restaurantes/${id}` : "/api/restaurantes",
      { metodo: id ? "PUT" : "POST", corpo: dados, token: usuario.token },
    );
    if (id) return r;
    // O restaurante já existe: se abrir falhar, devolvemos ele mesmo assim (o painel tem os botões
    // para abrir e ajustar o horário), em vez de um erro que levaria a cadastrar de novo.
    try {
      await abrirTodosOsDias(usuario, r.restauranteId);
      return await alterarStatusRestaurante(usuario, r.restauranteId, "ABERTO");
    } catch {
      return r;
    }
  });
}

export async function alterarStatusRestaurante(
  usuario: Usuario,
  id: number,
  statusRestaurante: StatusRestaurante,
): Promise<RestauranteDaLoja> {
  return comoLoja(usuario, () =>
    http<RestauranteDaLoja>(`${CATALOGO()}/restaurantes`, `/api/restaurantes/${id}/status`, {
      metodo: "PATCH",
      corpo: { statusRestaurante },
      token: usuario.token,
    }),
  );
}

/** Horário de funcionamento de 00:00 a 23:59 em todos os dias (America/Recife). */
export async function abrirTodosOsDias(usuario: Usuario, id: number): Promise<void> {
  await comoLoja(usuario, () =>
    http(`${CATALOGO()}/restaurantes`, `/api/restaurantes/${id}/horarios`, {
      metodo: "PUT",
      corpo: { horarios: DIAS_SEMANA.map((diaSemana) => ({ diaSemana, horaAbertura: "00:00:00", horaFechamento: "23:59:00" })) },
      token: usuario.token,
    }),
  );
}

/** Cardápio completo do restaurante, inclusive os itens indisponíveis. */
export async function listarCardapioDaLoja(usuario: Usuario, restauranteId: number): Promise<ProdutoDaLoja[]> {
  return comoLoja(usuario, () =>
    http<ProdutoDaLoja[]>(`${CATALOGO()}/cardapio`, `/api/restaurantes/${restauranteId}/cardapio`, { token: usuario.token }),
  );
}

/** Cadastra (sem id) ou atualiza um produto do cardápio. */
export async function salvarProduto(usuario: Usuario, restauranteId: number, dados: DadosProduto, id?: number): Promise<ProdutoDaLoja> {
  return comoLoja(usuario, () =>
    http<ProdutoDaLoja>(
      `${CATALOGO()}/cardapio`,
      id ? `/api/produtos/${id}` : `/api/restaurantes/${restauranteId}/cardapio`,
      { metodo: id ? "PUT" : "POST", corpo: dados, token: usuario.token },
    ),
  );
}

export async function alterarDisponibilidadeProduto(usuario: Usuario, id: number, disponivel: boolean): Promise<ProdutoDaLoja> {
  return comoLoja(usuario, () =>
    http<ProdutoDaLoja>(`${CATALOGO()}/cardapio`, `/api/produtos/${id}/disponibilidade`, {
      metodo: "PATCH",
      corpo: { disponivel },
      token: usuario.token,
    }),
  );
}

export async function excluirProduto(usuario: Usuario, id: number): Promise<void> {
  await comoLoja(usuario, () =>
    http(`${CATALOGO()}/cardapio`, `/api/produtos/${id}`, { metodo: "DELETE", token: usuario.token }),
  );
}

// ---------- Eq. 3: Checkout ----------
// Cupom é regra do Checkout (Eq. 3), e os cupons daqui são uma lista fixa no navegador. Com o
// Financeiro real, o desconto mudaria o valor cobrado sem nenhuma equipe validar: por isso só existe
// no modo simulado.
export const cuponsAtivos = () => !modoReal("FINANCEIRO");

export async function validarCupom(codigo: string): Promise<Cupom> {
  if (!cuponsAtivos()) throw new ErroApi("Cupons não estão disponíveis.", 422);
  await espera(250);
  const c = cupons.find((x) => x.codigo === codigo.trim().toUpperCase());
  if (!c) throw new ErroApi("Cupom inválido ou expirado.", 422);
  return c;
}

const CHAVE_PEDIDOS = "zeppel.pedidos";
const lerPedidos = (): Pedido[] => {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_PEDIDOS) ?? "[]") as Pedido[];
  } catch {
    return [];
  }
};
const gravarPedidos = (p: Pedido[]) => {
  try {
    localStorage.setItem(CHAVE_PEDIDOS, JSON.stringify(p));
  } catch {
    /* sem armazenamento: o pedido vale só até recarregar */
  }
};

const emReais = (centavos: number) => (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * A sacola guarda a loja e os preços de quando cada item entrou. Antes de cobrar, confere no Catálogo
 * se a loja continua aberta e se cada item ainda existe com o mesmo preço; e devolve a loja atual.
 */
async function conferirNoCatalogo(restaurante: Restaurante, itens: ItemCarrinho[]): Promise<Restaurante> {
  if (!modoReal("CATALOGO")) return restaurante;
  const atual = await obterRestaurante(restaurante.id);
  if (!atual) throw new ErroApi(`${restaurante.nome} não está mais no Catálogo.`, 422);
  if (!atual.restaurante.aberto) throw new ErroApi(`${restaurante.nome} fechou. Tente de novo quando a loja abrir.`, 422);
  for (const { item } of itens) {
    const agora = atual.itens.find((i) => i.id === item.id);
    if (!agora) throw new ErroApi(`${item.nome} não está mais disponível. Tire o item da sacola para continuar.`, 422);
    if (agora.precoCentavos !== item.precoCentavos) {
      throw new ErroApi(`O preço de ${item.nome} mudou para ${emReais(agora.precoCentavos)}. Tire o item e adicione de novo.`, 422);
    }
  }
  return atual.restaurante;
}

export async function criarPedido(
  daSacola: Restaurante,
  itens: ItemCarrinho[],
  cupom: Cupom | null,
  clienteId: string,
  entrega: { endereco: string; frete: Frete },
): Promise<Pedido> {
  await espera();
  const restaurante = await conferirNoCatalogo(daSacola, itens);
  const subtotal = itens.reduce((s, x) => s + x.item.precoCentavos * x.quantidade, 0);
  // Pedido mínimo da loja (Catálogo), sobre o valor dos itens, sem frete nem desconto.
  const minimo = restaurante.pedidoMinimoCentavos ?? 0;
  if (subtotal < minimo) {
    throw new ErroApi(`O pedido mínimo de ${restaurante.nome} é ${emReais(minimo)} em itens.`, 422);
  }
  const desconto = cupom && cuponsAtivos() ? Math.round((subtotal * cupom.descontoPercentual) / 100) : 0;
  const frete = entrega.frete.freteCentavos;
  const pedido: Pedido = {
    id: `ped-${Date.now().toString(36)}`,
    clienteId,
    restauranteId: restaurante.id,
    restauranteNome: restaurante.nome,
    itens,
    subtotalCentavos: subtotal,
    descontoCentavos: desconto,
    freteCentavos: frete,
    totalCentavos: subtotal - desconto + frete,
    status: "em_preparo",
    criadoEm: new Date().toISOString(),
    enderecoEntrega: entrega.endereco.trim(),
    enderecoRestaurante: restaurante.endereco,
  };
  // O pedido só é guardado quando o pagamento é aprovado (ver guardarPagamento).
  return pedido;
}

// Pedidos são do cliente que os fez: sem login ou com outra conta, não aparecem.
export async function obterPedido(id: string, clienteId: string): Promise<Pedido | null> {
  const p = lerPedidos().find((x) => x.id === id && x.clienteId === clienteId);
  if (!p) return null;
  return { ...p, status: statusDe(p) };
}

export async function listarPedidos(clienteId: string): Promise<Pedido[]> {
  return lerPedidos()
    .filter((p) => p.clienteId === clienteId)
    .map((p) => ({ ...p, status: statusDe(p) }));
}

const atualizarPedido = (id: string, mudancas: Partial<Pedido>) =>
  gravarPedidos(lerPedidos().map((p) => (p.id === id ? { ...p, ...mudancas } : p)));

// ---------- Eq. 4: Logística ----------
// VITE_MODE_LOGISTICA=real: Despacho da Eq. 4 (Glauco-Siq/IS_delivery_logistica), que não exige token.
// O front chama {VITE_LOGISTICA_URL}/despacho no próprio domínio e o gateway repassa ao Render
// (Caddy de entrada do Financeiro; deploy/Caddyfile na imagem; vite.config.ts no dev).
// - frete: POST /api/v1/fretes/calcular, pela distância entre a loja e o endereço do cliente;
// - despacho: POST /api/v1/despachos quando o pagamento é aprovado. Seria papel do Checkout (Eq. 3),
//   mas o Zeppel registra o pedido no mock. Repetir o mesmo pedidoId não cria outro despacho;
// - rastreio: GET /api/v1/despachos/rastreio?pedido_id=, que já traz o status do pedido.
// O endereço da loja vai junto: hoje o Despacho não consegue buscar a loja só pelo restauranteId.
// Sem o modo real, o rastreio é simulado pelo tempo.
const DESPACHO = () => `${urlDe("LOGISTICA")}/despacho/api/v1`;
const logisticaReal = (p: Pedido) => modoReal("LOGISTICA") && Boolean(p.enderecoEntrega);
/** Com a Logística ligada, a tela avisa quando o frete não veio dela. */
export const logisticaLigada = () => modoReal("LOGISTICA");

export async function calcularFrete(restaurante: Restaurante, enderecoDestino: string): Promise<Frete> {
  const daLoja: Frete = { freteCentavos: restaurante.freteCentavos, origem: "loja" };
  if (!modoReal("LOGISTICA")) {
    await espera(150);
    return daLoja;
  }
  try {
    const r = await http<{ distanciaMetros: number; freteCentavos: number }>(DESPACHO(), "/fretes/calcular", {
      metodo: "POST",
      corpo: { restauranteId: restaurante.id, enderecoOrigem: restaurante.endereco, enderecoDestino: enderecoDestino.trim() },
    });
    return { freteCentavos: r.freteCentavos, distanciaMetros: r.distanciaMetros, origem: "logistica" };
  } catch (e) {
    // Endereço do cliente que a Logística não encontra: só o cliente pode corrigir.
    if (e instanceof ErroApi && e.status === 422 && /destino/i.test(e.message)) {
      throw new ErroApi("Não encontramos esse endereço. Confira rua, número, bairro, cidade e UF.", 422);
    }
    // Loja sem endereço que a Logística encontre, ou Logística fora do ar: vale a taxa da loja.
    return daLoja;
  }
}

// Pedidos de entrega em andamento e a última falha (hora e motivo), para não repetir a chamada a cada 2 s
// e para mostrar ao cliente por que o entregador ainda não saiu.
const despachoEmCurso = new Set<string>();
const falhaDespacho = new Map<string, { em: number; motivo: string }>();
const ESPERA_NOVA_TENTATIVA_MS = 15000;

/** Pede o entregador à Logística. Não lança erro: o pedido já foi pago, e o rastreio tenta de novo. */
export async function solicitarEntrega(pedido: Pedido): Promise<void> {
  if (!logisticaReal(pedido) || despachoEmCurso.has(pedido.id)) return;
  if (Date.now() - (falhaDespacho.get(pedido.id)?.em ?? 0) < ESPERA_NOVA_TENTATIVA_MS) return;
  despachoEmCurso.add(pedido.id);
  try {
    await http(DESPACHO(), "/despachos", {
      metodo: "POST",
      corpo: {
        pedidoId: pedido.id,
        clienteId: pedido.clienteId,
        restauranteId: pedido.restauranteId,
        enderecoOrigem: pedido.enderecoRestaurante,
        enderecoDestino: pedido.enderecoEntrega,
      },
    });
    falhaDespacho.delete(pedido.id);
  } catch (e) {
    // 422 da Eq. 4: sem entregador disponível na Frota, ou endereço que ela não localiza.
    const texto = e instanceof ErroApi ? e.message.replace(/\.$/, "") : "a Logística não respondeu";
    const motivo = texto.charAt(0).toLowerCase() + texto.slice(1);
    falhaDespacho.set(pedido.id, { em: Date.now(), motivo });
  } finally {
    despachoEmCurso.delete(pedido.id);
  }
}

interface RastreioLogistica {
  status: string;
  statusPedido: StatusPedido;
  entregadorNome: string | null;
  distanciaRestanteMetros: number;
  progresso: number;
  etaMin: number;
}

// No staging da Eq. 4 o nome do entregador às vezes é o e-mail: mostramos só a parte antes do @.
const nomeEntregador = (nome: string | null) => (nome ?? "").split("@")[0];

const PREPARO_S = 20;
const ENTREGA_S = 40;
function statusPorTempo(criadoEm: string): StatusPedido {
  const s = (Date.now() - new Date(criadoEm).getTime()) / 1000;
  if (s < PREPARO_S) return "em_preparo";
  if (s < PREPARO_S + ENTREGA_S) return "saiu_para_entrega";
  return "entregue";
}

// Depois que a Logística respondeu, vale o último status dela; antes disso, o modo real espera
// o entregador e o modo simulado segue o relógio.
function statusDe(p: Pedido): StatusPedido {
  if (p.rastreioReal) return p.status;
  return logisticaReal(p) ? "em_preparo" : statusPorTempo(p.criadoEm);
}

function rastreioSimulado(p: Pedido | undefined): Rastreio {
  const s = p ? (Date.now() - new Date(p.criadoEm).getTime()) / 1000 : 0;
  const progresso = Math.min(Math.max((s - PREPARO_S) / ENTREGA_S, 0), 1);
  return {
    entregador: "Carlos M.",
    etaMin: Math.max(Math.ceil((1 - progresso) * 12), 0),
    progresso,
    status: p ? statusPorTempo(p.criadoEm) : "em_preparo",
    // Com a Logística ligada, só chega aqui um pedido sem endereço de entrega: a tela diz que é simulado.
    aviso: modoReal("LOGISTICA") ? "Pedido sem endereço de entrega: o rastreio é simulado." : undefined,
  };
}

export async function obterRastreio(pedidoId: string, usuario?: Usuario): Promise<Rastreio> {
  const p = lerPedidos().find((x) => x.id === pedidoId);
  if (!p || !logisticaReal(p)) return rastreioSimulado(p);
  try {
    // O token do cliente é opcional: o Despacho o repassa ao Tracking, que devolve a posição do entregador.
    // Só vale o token da Eq. 1; o do login simulado seria recusado.
    const r = await http<RastreioLogistica>(DESPACHO(), `/despachos/rastreio?pedido_id=${encodeURIComponent(pedidoId)}`, {
      token: loginPelaIdentidade() ? usuario?.token : undefined,
    });
    atualizarPedido(pedidoId, { status: r.statusPedido, rastreioReal: true });
    return {
      entregador: nomeEntregador(r.entregadorNome),
      etaMin: r.etaMin,
      progresso: r.progresso,
      status: r.statusPedido,
      distanciaRestanteMetros: r.distanciaRestanteMetros,
    };
  } catch {
    if (p.rastreioReal) {
      return { entregador: "", etaMin: 0, progresso: 0, status: p.status, aviso: "A Logística não respondeu agora. Mostrando o último status." };
    }
    // A Logística ainda não conhece o pedido (404) ou não respondeu: pede de novo o entregador,
    // o que não duplica o despacho. Nunca simula a entrega: se a Eq. 4 recusou (por exemplo, sem
    // entregador disponível), a tela mostra o motivo e tenta de novo a cada 15 s.
    void solicitarEntrega(p);
    const falha = falhaDespacho.get(pedidoId);
    return {
      entregador: "",
      etaMin: 0,
      progresso: 0,
      status: "em_preparo",
      aviso: falha ? `A Logística ainda não aceitou a entrega: ${falha.motivo}. Tentando de novo a cada 15 s.` : undefined,
    };
  }
}

// ---------- Eq. 4: Logística, área do entregador ----------
// A conta ENTREGADOR da Eq. 1 recebe e avança as entregas pelas APIs da Logística (via gateway):
// - Frota (exige o token): o cadastro do entregador, cujo id é o sub do token. Na primeira consulta,
//   a Frota importa o entregador do Perfis. Ele se coloca disponível ou sai da fila;
// - Despacho (sem token): a entrega atual e o avanço coletado → em_rota → entregue;
// - Tracking (exige o token do entregador): as posições que aparecem no rastreio do cliente.
const FROTA = () => `${urlDe("LOGISTICA")}/frota/api/v1`;
const TRACKING = () => `${urlDe("LOGISTICA")}/tracking/api/v1`;

async function comoEntregador<T>(usuario: Usuario, chamada: () => Promise<T>): Promise<T> {
  if (!modoReal("LOGISTICA")) throw new ErroApi("A área do entregador precisa da Logística real (VITE_MODE_LOGISTICA=real).", 400);
  exigirSessao(usuario);
  try {
    return await chamada();
  } catch (e) {
    if (e instanceof ErroApi && e.status === 401) throw new ErroApi(SESSAO_EXPIRADA, 401);
    throw e;
  }
}

/** Cadastro do entregador na Frota, ou null se ele não estiver cadastrado. */
export async function obterEntregador(usuario: Usuario): Promise<Entregador | null> {
  return comoEntregador(usuario, async () => {
    try {
      return await http<Entregador>(FROTA(), `/entregadores/${encodeURIComponent(usuario.id)}`, { token: usuario.token });
    } catch (e) {
      if (e instanceof ErroApi && e.status === 404) return null;
      throw e;
    }
  });
}

/** Entra na fila (disponivel) ou sai dela (inativo). Ocupado é a Logística quem define. */
export async function alterarStatusEntregador(usuario: Usuario, status: "disponivel" | "inativo"): Promise<Entregador> {
  return comoEntregador(usuario, () =>
    http<Entregador>(FROTA(), `/entregadores/${encodeURIComponent(usuario.id)}/status`, {
      metodo: "PATCH",
      corpo: { status },
      token: usuario.token,
    }),
  );
}

/** Entrega em andamento do entregador, ou null quando ele está livre. */
export async function obterEntregaAtual(usuario: Usuario): Promise<Entrega | null> {
  return comoEntregador(usuario, async () => {
    try {
      return await http<Entrega>(DESPACHO(), `/despachos/atual?entregador_id=${encodeURIComponent(usuario.id)}`);
    } catch (e) {
      if (e instanceof ErroApi && e.status === 404) return null;
      throw e;
    }
  });
}

export async function avancarEntrega(usuario: Usuario, entregaId: string, status: "coletado" | "em_rota" | "entregue"): Promise<Entrega> {
  return comoEntregador(usuario, () =>
    http<Entrega>(DESPACHO(), `/despachos/${encodeURIComponent(entregaId)}/status`, { metodo: "PATCH", corpo: { status } }),
  );
}

/** Registra uma posição do entregador; é ela que move a moto no rastreio do cliente. */
export async function enviarPosicao(usuario: Usuario, entregaId: string, latitude: number, longitude: number): Promise<void> {
  await comoEntregador(usuario, () =>
    http(TRACKING(), `/entregas/${encodeURIComponent(entregaId)}/localizacoes`, {
      metodo: "POST",
      corpo: { latitude, longitude },
      token: usuario.token,
    }),
  );
}

// ---------- Eq. 5: Financeiro ----------
const SESSAO_EXPIRADA = "Sua sessão expirou. Saia e entre de novo.";

// O token da Eq. 1 vale 25 min; vencido, o Financeiro responde 401.
function exigirSessao(usuario: Usuario) {
  if (sessaoExpirada(usuario)) throw new ErroApi(SESSAO_EXPIRADA, 401);
}

interface PagamentoFinanceiro {
  id: string;
  metodo: MetodoPagamento;
  cartao_final: string | null;
  criado_em: string;
}

/**
 * Uma chave por tentativa: o mesmo pedido com o mesmo meio de pagamento repete a chave, e o Pagamentos
 * devolve o resultado anterior em vez de cobrar de novo. Trocar de meio (outro cartão, ou Pix depois
 * de um cartão recusado) é outra tentativa. Do cartão entram só o final e a validade, nunca o número.
 */
function chaveDaTentativa(pedido: Pedido, metodo: MetodoPagamento, cartao: DadosCartao | null): string {
  if (metodo !== "cartao_credito" || !cartao) return `pedido-${pedido.id}-${metodo}`;
  const final = cartao.numero.replace(/\D/g, "").slice(-4);
  return `pedido-${pedido.id}-${metodo}-${final}-${cartao.validade.replace(/\D/g, "")}`;
}

export async function pagar(
  pedido: Pedido,
  metodo: MetodoPagamento,
  cartao: DadosCartao | null,
  usuario: Usuario,
): Promise<Pagamento> {
  if (modoReal("FINANCEIRO")) {
    exigirSessao(usuario);
    try {
      // Enquanto a Eq. 3 não está no ar, registramos o pedido no mock dela para o Pagamentos poder consultá-lo.
      await http(PEDIDOS_MOCK(), `/pedidos/${pedido.id}`, {
        metodo: "PUT",
        token: usuario.token,
        corpo: {
          cliente_id: usuario.id,
          restaurante_id: pedido.restauranteId,
          valor_total_centavos: pedido.totalCentavos,
          status: "confirmado",
        },
      });
      const postar = (chave: string) =>
        http<PagamentoFinanceiro>(PAGAMENTOS(), "/v1/pagamentos", {
          metodo: "POST",
          token: usuario.token,
          chave,
          corpo: {
            pedido_id: pedido.id,
            metodo,
            // O Pagamentos aceita só dígitos no número ("4111 1111..." daria 422).
            cartao: metodo === "cartao_credito" && cartao ? { ...cartao, numero: cartao.numero.replace(/\D/g, "") } : undefined,
          },
        });
      const chave = chaveDaTentativa(pedido, metodo, cartao);
      const r = await postar(chave).catch(async (e: unknown) => {
        // Mesmo cartão com outro titular ou CVV: é outra tentativa de verdade, com outra chave. Um
        // pagamento já aprovado continua protegido pelo PEDIDO_JA_PAGO abaixo.
        if (e instanceof ErroApi && e.codigo === "IDEMPOTENCY_KEY_REUTILIZADA") return postar(`${chave}-${Date.now().toString(36)}`);
        throw e;
      }).catch(async (e: unknown) => {
        // Uma tentativa anterior foi aprovada, mas a resposta se perdeu: devolve aquele pagamento
        // em vez de um erro, e o cliente não paga duas vezes.
        if (!(e instanceof ErroApi && e.codigo === "PEDIDO_JA_PAGO")) throw e;
        const lista = await http<{ itens: (PagamentoFinanceiro & { status: string })[] }>(
          PAGAMENTOS(),
          `/v1/pagamentos?pedido_id=${encodeURIComponent(pedido.id)}`,
          { token: usuario.token },
        );
        const pago = lista.itens.find((p) => p.status === "aprovado");
        if (!pago) throw e;
        return pago;
      });
      const aprovado: Pagamento = {
        id: r.id,
        pedidoId: pedido.id,
        status: "aprovado",
        metodo: r.metodo,
        cartaoFinal: r.cartao_final,
        criadoEm: r.criado_em,
      };
      guardarPagamento(pedido, aprovado);
      return aprovado;
    } catch (e) {
      if (e instanceof ErroApi && e.codigo === "PAGAMENTO_RECUSADO") {
        const motivos: Record<string, string> = {
          saldo_insuficiente: "Saldo insuficiente.",
          analise_antifraude: "Em análise antifraude.",
        };
        return { id: "", pedidoId: pedido.id, status: "recusado", motivoRecusa: motivos[e.motivo ?? ""] ?? "Recusado pelo emissor." };
      }
      if (e instanceof ErroApi && e.status === 401) throw new ErroApi(SESSAO_EXPIRADA, 401);
      throw e;
    }
  }
  await espera(900);
  if (metodo === "cartao_credito") {
    const problema = validarCartao(cartao);
    if (problema) throw new ErroApi(problema, 422);
  }
  const final = (cartao?.numero ?? "").replace(/\D/g, "").slice(-4);
  if (metodo === "cartao_credito" && final === "0002") {
    return { id: "", pedidoId: pedido.id, status: "recusado", motivoRecusa: "Saldo insuficiente." };
  }
  if (metodo === "cartao_credito" && final === "0119") {
    throw new ErroApi("A operadora demorou a responder. Tente de novo.", 503);
  }
  if (pedido.totalCentavos > 500000) {
    return { id: "", pedidoId: pedido.id, status: "recusado", motivoRecusa: "Em análise antifraude." };
  }
  const pagamento: Pagamento = {
    id: crypto.randomUUID(),
    pedidoId: pedido.id,
    status: "aprovado",
    metodo,
    cartaoFinal: metodo === "cartao_credito" ? final : null,
    criadoEm: new Date().toISOString(),
  };
  guardarPagamento(pedido, pagamento);
  return pagamento;
}

// O comprovante lê o pagamento guardado junto do pedido.
function guardarPagamento(pedido: Pedido, pagamento: Pagamento) {
  gravarPedidos([{ ...pedido, pagamento }, ...lerPedidos().filter((p) => p.id !== pedido.id)]);
}

export async function avaliar(nova: NovaAvaliacao, usuario: Usuario): Promise<void> {
  if (modoReal("FINANCEIRO")) {
    exigirSessao(usuario);
    // Avaliações confere a entrega no Pedidos, e o pedido do Zeppel está no mock: o Zeppel só marca
    // o pedido como entregue no mock depois de a Logística confirmar a entrega.
    const p = lerPedidos().find((x) => x.id === nova.pedidoId);
    if (p && logisticaReal(p)) {
      const r = await http<RastreioLogistica>(DESPACHO(), `/despachos/rastreio?pedido_id=${encodeURIComponent(p.id)}`).catch(() => null);
      if (r?.statusPedido !== "entregue") {
        throw new ErroApi("A Logística ainda não confirmou a entrega deste pedido. Tente de novo em instantes.", 409);
      }
    }
    await http(PEDIDOS_MOCK(), `/pedidos/${nova.pedidoId}`, {
      metodo: "PATCH",
      token: usuario.token,
      corpo: { status: "entregue" },
    });
    try {
      await http(AVALIACOES(), "/v1/avaliacoes", {
        metodo: "POST",
        token: usuario.token,
        corpo: {
          pedido_id: nova.pedidoId,
          nota_restaurante: nova.notaRestaurante,
          nota_entrega: nova.notaEntrega,
          comentario: nova.comentario || undefined,
        },
      });
    } catch (e) {
      if (e instanceof ErroApi && e.status === 401) throw new ErroApi(SESSAO_EXPIRADA, 401);
      throw e;
    }
    return;
  }
  await espera(500);
}

// Validação de formato (não confere o número com o emissor).
export function validarCartao(c: DadosCartao | null): string | null {
  if (!c) return "Informe os dados do cartão.";
  const numero = c.numero.replace(/\s/g, "");
  if (!/^\d{13,19}$/.test(numero)) return "Número do cartão inválido: use de 13 a 19 dígitos.";
  if (c.titular.trim().length < 3) return "Informe o nome impresso no cartão.";
  const m = /^(\d{2})\/(\d{2})$/.exec(c.validade.trim());
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return "Validade inválida: use o formato MM/AA.";
  const fim = new Date(2000 + Number(m[2]), Number(m[1]), 1);
  if (fim <= new Date()) return "Cartão vencido.";
  if (!/^\d{3,4}$/.test(c.cvv)) return "CVV inválido: use 3 ou 4 dígitos.";
  return null;
}

// ---------- Status da integração ----------
// A página /status consulta o endpoint de saúde de cada serviço que o Zeppel usa, pelo mesmo caminho
// que as telas usam (gateway, mesmo domínio ou direto). Serve para acordar o Render antes da demo e
// para mostrar na hora qual equipe caiu, em vez de uma tela de erro genérica.

export type Caminho = "gateway" | "mesmo domínio" | "direto";

export interface ServicoMonitorado {
  equipe: string;
  servico: string;
  papel: string;
  caminho: Caminho;
  /** false: a equipe está em mock neste build (o serviço é consultado mesmo assim). */
  real: boolean;
  url: string;
  /** O mock de pedidos não tem rota de saúde exposta: um 404 em JSON dele já prova que está no ar. */
  aceita404?: boolean;
}

export interface SaudeServico {
  ok: boolean;
  ms: number;
  detalhe: string;
}

export function servicosMonitorados(): ServicoMonitorado[] {
  const cat = CATALOGO();
  const log = urlDe("LOGISTICA");
  const fin = modoReal("FINANCEIRO");
  return [
    { equipe: "1 Identidade", servico: "Auth", papel: "Login (OAuth + PKCE) e tokens", caminho: "direto", real: modoReal("IDENTIDADE"), url: `${AUTH}/health` },
    { equipe: "1 Identidade", servico: "Perfis", papel: "Cadastro de contas e nome do cliente", caminho: "direto", real: modoReal("IDENTIDADE"), url: `${PERFIS}/health/db` },
    { equipe: "2 Catálogo", servico: "Busca", papel: "Lista e busca de restaurantes", caminho: "gateway", real: modoReal("CATALOGO"), url: `${cat}/busca/actuator/health` },
    { equipe: "2 Catálogo", servico: "Restaurantes", papel: "Dados, horários e área da loja", caminho: "gateway", real: modoReal("CATALOGO"), url: `${cat}/restaurantes/actuator/health` },
    { equipe: "2 Catálogo", servico: "Cardápio", papel: "Itens e preços", caminho: "gateway", real: modoReal("CATALOGO"), url: `${cat}/cardapio/actuator/health` },
    { equipe: "3 Checkout", servico: "Pedidos (mock)", papel: "Registro do pedido antes do pagamento", caminho: "mesmo domínio", real: false, url: `${PEDIDOS_MOCK()}/pedidos/verificacao-status`, aceita404: true },
    { equipe: "4 Logística", servico: "Despacho", papel: "Frete, despacho e rastreio", caminho: "gateway", real: modoReal("LOGISTICA"), url: `${log}/despacho/saude` },
    { equipe: "4 Logística", servico: "Frota", papel: "Entregador e fila", caminho: "gateway", real: modoReal("LOGISTICA"), url: `${log}/frota/saude` },
    { equipe: "4 Logística", servico: "Tracking", papel: "Posição do entregador", caminho: "gateway", real: modoReal("LOGISTICA"), url: `${log}/tracking/saude` },
    { equipe: "5 Financeiro", servico: "Pagamentos", papel: "Pix e cartão", caminho: "mesmo domínio", real: fin, url: `${PAGAMENTOS()}/saude/pronto` },
    { equipe: "5 Financeiro", servico: "Avaliações", papel: "Notas do pedido", caminho: "mesmo domínio", real: fin, url: `${AVALIACOES()}/saude/pronto` },
    { equipe: "5 Financeiro", servico: "Notificações", papel: "E-mails de pagamento e entrega", caminho: "mesmo domínio", real: fin, url: `${env.VITE_NOTIFICACOES_URL ?? "/notificacoes"}/saude/pronto` },
  ];
}

/** Consulta a saúde de um serviço. Nunca lança erro: devolve ok=false com o motivo. */
export async function verificarServico(s: ServicoMonitorado): Promise<SaudeServico> {
  const inicio = performance.now();
  const ms = () => Math.round(performance.now() - inicio);
  const controle = new AbortController();
  const limite = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
  try {
    const resp = await fetch(s.url, { cache: "no-store", signal: controle.signal });
    const tipo = resp.headers.get("content-type") ?? "";
    // Sem JSON, quem respondeu foi o index.html do Zeppel: a rota não chegou ao serviço.
    if (!tipo.includes("json")) return { ok: false, ms: ms(), detalhe: `HTTP ${resp.status}, a rota não chegou ao serviço` };
    const corpo = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const fora = ["DOWN", "erro", "error"].includes(String(corpo.status ?? "")) || corpo.banco === "DOWN";
    const ok = !fora && (resp.ok || (s.aceita404 === true && resp.status === 404));
    return { ok, ms: ms(), detalhe: ok ? `HTTP ${resp.status}` : `HTTP ${resp.status}${fora ? ", serviço ou banco fora" : ""}` };
  } catch {
    return {
      ok: false,
      ms: ms(),
      detalhe: controle.signal.aborted ? `sem resposta em ${TEMPO_LIMITE_MS / 1000} s` : "sem conexão (rede ou CORS)",
    };
  } finally {
    clearTimeout(limite);
  }
}

/** Commit publicado (gravado em /versao.json no build da imagem); "local" fora da imagem. */
export async function versaoDoZeppel(): Promise<string> {
  try {
    const resp = await fetch("/versao.json", { cache: "no-store" });
    const dados = (await resp.json()) as { versao?: string };
    return dados.versao || "local";
  } catch {
    return "local";
  }
}
