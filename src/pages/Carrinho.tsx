import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { calcularFrete, criarPedido, cuponsAtivos, ErroApi, logisticaLigada, pagar, solicitarEntrega, validarCartao, validarCupom } from "../api";
import type { DadosCartao, Frete, MetodoPagamento, Pedido } from "../api/types";
import { reais, useCarrinho, useSessao } from "../store";

const cartaoVazio: DadosCartao = { numero: "", titular: "", validade: "", cvv: "" };

// O último endereço usado fica no navegador, para não digitar de novo no próximo pedido.
const CHAVE_ENDERECO = "zeppel.endereco";
const lerEndereco = () => {
  try {
    return localStorage.getItem(CHAVE_ENDERECO) ?? "";
  } catch {
    return "";
  }
};
const ENDERECO_MINIMO = 10;
const km = (metros: number) => `${(metros / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;

export function Carrinho() {
  const c = useCarrinho();
  const { usuario } = useSessao();
  const navegar = useNavigate();
  const [codigo, setCodigo] = useState("");
  const [msgCupom, setMsgCupom] = useState("");
  const [metodo, setMetodo] = useState<MetodoPagamento>("pix");
  const [cartao, setCartao] = useState(cartaoVazio);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [endereco, setEndereco] = useState(lerEndereco);
  const [frete, setFrete] = useState<Frete | null>(null);
  const [calculandoFrete, setCalculandoFrete] = useState(false);
  const [erroFrete, setErroFrete] = useState("");
  // O pedido da última tentativa e o que ele cobrava. Se o cliente tenta de novo sem mudar a sacola,
  // o endereço ou o frete (depois de um timeout ou de um cartão recusado), é o mesmo pedido: com a
  // Idempotency-Key, repetir não cobra duas vezes.
  const tentativa = useRef<{ assinatura: string; pedido: Pedido } | null>(null);

  // O frete é da Logística (Eq. 4): recalcula quando o endereço ou a loja mudam, com uma pausa
  // para não chamar a cada tecla.
  const lojaAtual = c.restaurante;
  useEffect(() => {
    setFrete(null);
    setErroFrete("");
    if (!lojaAtual || endereco.trim().length < ENDERECO_MINIMO) {
      setCalculandoFrete(false);
      return;
    }
    let ativo = true;
    setCalculandoFrete(true);
    const t = setTimeout(() => {
      calcularFrete(lojaAtual, endereco)
        .then((f) => ativo && setFrete(f))
        .catch((e: unknown) => ativo && setErroFrete(e instanceof ErroApi ? e.message : "Não foi possível calcular o frete."))
        .finally(() => ativo && setCalculandoFrete(false));
    }, 600);
    return () => {
      ativo = false;
      clearTimeout(t);
    };
  }, [lojaAtual, endereco]);

  if (!c.restaurante || c.itens.length === 0) {
    return (
      <section className="cartao cartao--estreito">
        <h1>Sua sacola está vazia</h1>
        <p className="mudo">Escolha um restaurante e adicione os pratos que quiser.</p>
        <Link to="/" className="botao">
          Ver restaurantes
        </Link>
      </section>
    );
  }

  const restaurante = c.restaurante;
  const desconto = c.cupom && cuponsAtivos() ? Math.round((c.subtotalCentavos * c.cupom.descontoPercentual) / 100) : 0;
  const freteCentavos = frete?.freteCentavos ?? restaurante.freteCentavos;
  const total = c.subtotalCentavos - desconto + freteCentavos;
  const enderecoPronto = endereco.trim().length >= ENDERECO_MINIMO;
  // Pedido mínimo da loja, sobre o valor dos itens (sem frete nem desconto).
  const faltaMinimo = Math.max((restaurante.pedidoMinimoCentavos ?? 0) - c.subtotalCentavos, 0);

  async function aplicar() {
    setMsgCupom("");
    try {
      const cupom = await validarCupom(codigo);
      c.aplicarCupom(cupom);
      setMsgCupom(`Cupom aplicado: ${cupom.descontoPercentual}% de desconto.`);
    } catch (e) {
      c.aplicarCupom(null);
      setMsgCupom(e instanceof ErroApi ? e.message : "Não foi possível validar o cupom.");
    }
  }

  async function finalizar(e: FormEvent) {
    e.preventDefault();
    if (!usuario) {
      navegar("/entrar?voltar=/carrinho");
      return;
    }
    setErro("");
    if (usuario.papel !== "cliente") {
      setErro("Só contas de cliente fazem pedidos. Saia e entre com uma conta de cliente.");
      return;
    }
    if (faltaMinimo > 0) {
      setErro(`O pedido mínimo desta loja é ${reais(restaurante.pedidoMinimoCentavos ?? 0)} em itens: faltam ${reais(faltaMinimo)}.`);
      return;
    }
    if (!enderecoPronto) {
      setErro("Informe o endereço de entrega: rua, número, bairro, cidade e UF.");
      return;
    }
    if (erroFrete || !frete) {
      setErro(erroFrete || "Aguarde o cálculo do frete.");
      return;
    }
    if (metodo === "cartao_credito") {
      const problema = validarCartao(cartao);
      if (problema) {
        setErro(problema);
        return;
      }
    }
    setEnviando(true);
    try {
      const assinatura = JSON.stringify([usuario.id, restaurante.id, c.itens, c.cupom, endereco.trim(), frete.freteCentavos]);
      const pedido =
        tentativa.current?.assinatura === assinatura
          ? tentativa.current.pedido
          : await criarPedido(restaurante, c.itens, c.cupom, usuario.id, { endereco, frete });
      tentativa.current = { assinatura, pedido };
      const pagamento = await pagar(pedido, metodo, metodo === "cartao_credito" ? cartao : null, usuario);
      if (pagamento.status === "recusado") {
        setErro(`Pagamento recusado. ${pagamento.motivoRecusa ?? "Tente outro cartão."}`);
        return;
      }
      // Pago: a Logística aloca o entregador. Sem esperar, porque o Render pode levar um minuto
      // para acordar; a tela do pedido acompanha e tenta de novo se preciso.
      void solicitarEntrega(pedido);
      try {
        localStorage.setItem(CHAVE_ENDERECO, endereco.trim());
      } catch {
        /* sem armazenamento: o endereço não fica salvo */
      }
      tentativa.current = null;
      c.limpar();
      navegar(`/pedido/${pedido.id}`);
    } catch (err) {
      setErro(err instanceof ErroApi ? err.message : "Não foi possível finalizar o pedido.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="duas-colunas" onSubmit={finalizar}>
      <div className="coluna">
        <section className="cartao">
          <h1>Sacola · {restaurante.nome}</h1>
          <ul className="linhas">
            {c.itens.map(({ item, quantidade }) => (
              <li key={item.id} className="linha">
                <span className="linha__nome">{item.nome}</span>
                <span className="qtd">
                  <button type="button" aria-label={`Remover um ${item.nome}`} onClick={() => c.alterar(item.id, -1)}>
                    −
                  </button>
                  <span aria-live="polite">{quantidade}</span>
                  <button type="button" aria-label={`Adicionar um ${item.nome}`} onClick={() => c.alterar(item.id, 1)}>
                    +
                  </button>
                </span>
                <span className="linha__valor">{reais(item.precoCentavos * quantidade)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="cartao">
          <h2>Entrega</h2>
          <div className="form">
            <label htmlFor="endereco">Endereço de entrega</label>
            <input
              id="endereco"
              autoComplete="street-address"
              placeholder="Rua Dom José, 100, Centro, Garanhuns, PE"
              required
              value={endereco}
              onChange={(e) => setEndereco(e.target.value)}
            />
            <p className="mudo">Rua, número, bairro, cidade e UF, sem complemento.</p>
          </div>
          {erroFrete ? <p className="erro" role="alert">{erroFrete}</p> : null}
          {frete?.origem === "logistica" && frete.distanciaMetros !== undefined ? (
            <p className="mudo" role="status">
              Frete calculado pela Logística pela distância: {km(frete.distanciaMetros)} da loja.
            </p>
          ) : null}
          {frete?.origem === "loja" && logisticaLigada() ? (
            <p className="aviso" role="status">
              A Logística não calculou o frete agora. Vale a taxa da loja, {reais(frete.freteCentavos)}.
            </p>
          ) : null}
        </section>

        {cuponsAtivos() ? (
          <section className="cartao">
            <h2>Cupom</h2>
            <div className="cupom">
              <label className="sr" htmlFor="cupom">Código do cupom</label>
              <input id="cupom" placeholder="Ex.: PRIMEIRA" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
              <button type="button" className="botao botao--contorno" onClick={aplicar} disabled={!codigo.trim()}>
                Aplicar
              </button>
            </div>
            {msgCupom ? <p className={c.cupom ? "ok" : "erro"} role="status">{msgCupom}</p> : null}
          </section>
        ) : null}

        <section className="cartao">
          <h2>Pagamento</h2>
          <div className="metodos" role="radiogroup" aria-label="Forma de pagamento">
            <label className={`metodo${metodo === "pix" ? " metodo--ativo" : ""}`}>
              <input type="radio" name="metodo" checked={metodo === "pix"} onChange={() => setMetodo("pix")} />
              Pix
            </label>
            <label className={`metodo${metodo === "cartao_credito" ? " metodo--ativo" : ""}`}>
              <input type="radio" name="metodo" checked={metodo === "cartao_credito"} onChange={() => setMetodo("cartao_credito")} />
              Cartão de crédito
            </label>
          </div>
          {metodo === "cartao_credito" ? (
            <div className="form">
              <label htmlFor="numero">Número do cartão</label>
              <input id="numero" inputMode="numeric" autoComplete="cc-number" required value={cartao.numero} onChange={(e) => setCartao({ ...cartao, numero: e.target.value })} />
              <label htmlFor="titular">Nome no cartão</label>
              <input id="titular" autoComplete="cc-name" required value={cartao.titular} onChange={(e) => setCartao({ ...cartao, titular: e.target.value })} />
              <div className="par">
                <div>
                  <label htmlFor="validade">Validade (MM/AA)</label>
                  <input id="validade" placeholder="12/28" autoComplete="cc-exp" required value={cartao.validade} onChange={(e) => setCartao({ ...cartao, validade: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="cvv">CVV</label>
                  <input id="cvv" inputMode="numeric" autoComplete="cc-csc" required value={cartao.cvv} onChange={(e) => setCartao({ ...cartao, cvv: e.target.value })} />
                </div>
              </div>
            </div>
          ) : (
            <p className="mudo">O Pix é aprovado na hora: o pagamento é real entre as equipes, mas o banco é simulado.</p>
          )}
        </section>
      </div>

      <aside className="cartao resumo" aria-label="Resumo do pedido">
        <h2>Resumo</h2>
        <dl>
          <div><dt>Subtotal</dt><dd>{reais(c.subtotalCentavos)}</dd></div>
          {desconto > 0 ? <div className="ok"><dt>Desconto</dt><dd>− {reais(desconto)}</dd></div> : null}
          <div>
            <dt>Entrega</dt>
            <dd>
              {calculandoFrete ? "Calculando…" : !frete ? "Informe o endereço" : reais(freteCentavos)}
            </dd>
          </div>
          <div className="total"><dt>Total</dt><dd>{reais(total)}</dd></div>
        </dl>
        {faltaMinimo > 0 ? (
          <p className="aviso" role="status">
            Pedido mínimo de {reais(restaurante.pedidoMinimoCentavos ?? 0)} em itens: faltam {reais(faltaMinimo)}.
          </p>
        ) : null}
        {erro ? <p className="erro" role="alert">{erro}</p> : null}
        <button type="submit" className="botao botao--grande" disabled={enviando || calculandoFrete || faltaMinimo > 0}>
          {enviando ? "Processando…" : usuario ? `Pagar ${reais(total)}` : "Entrar para pagar"}
        </button>
      </aside>
    </form>
  );
}
