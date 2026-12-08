import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { avaliar, ErroApi, listarPedidos, obterPedido, obterRastreio } from "../api";
import type { Pagamento, Pedido, Rastreio, StatusPedido } from "../api/types";
import { reais, useSessao } from "../store";

const etapas: { id: StatusPedido; titulo: string }[] = [
  { id: "em_preparo", titulo: "Preparando seu pedido" },
  { id: "saiu_para_entrega", titulo: "Saiu para entrega" },
  { id: "entregue", titulo: "Entregue" },
];

function Estrelas({ valor, onChange, nome }: { valor: number; onChange: (n: number) => void; nome: string }) {
  return (
    <div className="estrelas" role="radiogroup" aria-label={nome}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={valor === n}
          aria-label={`${n} ${n === 1 ? "estrela" : "estrelas"}`}
          className={n <= valor ? "estrela estrela--on" : "estrela"}
          onClick={() => onChange(n)}
        >
          ★
        </button>
      ))}
    </div>
  );
}

function Comprovante({ pedido, pagamento }: { pedido: Pedido; pagamento: Pagamento }) {
  const metodo =
    pagamento.metodo === "pix" ? "Pix" : `Cartão de crédito${pagamento.cartaoFinal ? ` final ${pagamento.cartaoFinal}` : ""}`;
  const data = pagamento.criadoEm ? new Date(pagamento.criadoEm).toLocaleString("pt-BR") : "";
  return (
    <section className="cartao comprovante" aria-label="Comprovante de pagamento">
      <h2>Comprovante de pagamento</h2>
      <p className="comprovante__status">Pagamento aprovado</p>
      <dl>
        <div><dt>Número do pagamento</dt><dd className="mono">{pagamento.id.slice(0, 8).toUpperCase()}</dd></div>
        <div><dt>Pedido</dt><dd className="mono">{pedido.id}</dd></div>
        <div><dt>Restaurante</dt><dd>{pedido.restauranteNome}</dd></div>
        <div><dt>Data e hora</dt><dd>{data}</dd></div>
        <div><dt>Forma de pagamento</dt><dd>{metodo}</dd></div>
        <div className="total"><dt>Valor pago</dt><dd>{reais(pedido.totalCentavos)}</dd></div>
      </dl>
      <p className="mudo comprovante__nota">Este comprovante confirma o pagamento e não substitui a nota fiscal do restaurante.</p>
    </section>
  );
}

export function PedidoPage() {
  const { id = "" } = useParams();
  const { usuario } = useSessao();
  const [pedido, setPedido] = useState<Pedido | null | undefined>(undefined);
  const [rastreio, setRastreio] = useState<Rastreio | null>(null);
  const [notaR, setNotaR] = useState(0);
  const [notaE, setNotaE] = useState(0);
  const [comentario, setComentario] = useState("");
  const [msg, setMsg] = useState("");
  const [avaliado, setAvaliado] = useState(false);

  // O token vai no rastreio (posição do entregador); a ref evita reiniciar a consulta quando ele é renovado.
  const usuarioRef = useRef(usuario ?? undefined);
  useEffect(() => {
    usuarioRef.current = usuario ?? undefined;
  }, [usuario]);

  const clienteId = usuario?.id;
  useEffect(() => {
    if (!clienteId) return;
    let ativo = true;
    const atualizar = async () => {
      const p = await obterPedido(id, clienteId);
      if (!ativo) return;
      setPedido(p);
      if (!p) return;
      const r = await obterRastreio(id, usuarioRef.current);
      if (ativo) setRastreio(r);
    };
    void atualizar();
    const t = setInterval(() => void atualizar(), 2000);
    return () => {
      ativo = false;
      clearInterval(t);
    };
  }, [id, clienteId]);

  if (!usuario) return <PedeLogin voltar={`/pedido/${id}`} texto="Entre na sua conta para ver este pedido." />;
  if (pedido === undefined) return <p className="vazio">Carregando pedido…</p>;
  if (pedido === null)
    return (
      <p className="vazio">
        Pedido não encontrado. <Link to="/pedidos">Ver meus pedidos</Link>
      </p>
    );

  // No modo real, o status vem da Logística (Eq. 4) pelo rastreio.
  const status = rastreio?.status ?? pedido.status;
  const indice = etapas.findIndex((e) => e.id === status);

  async function enviarAvaliacao(e: FormEvent) {
    e.preventDefault();
    if (!usuario || !pedido) return;
    setMsg("");
    try {
      await avaliar({ pedidoId: pedido.id, notaRestaurante: notaR, notaEntrega: notaE, comentario }, usuario);
      setAvaliado(true);
    } catch (err) {
      setMsg(err instanceof ErroApi ? err.message : "Não foi possível enviar a avaliação.");
    }
  }

  return (
    <div className="duas-colunas">
      <div className="coluna">
        <section className="cartao">
          <h1>Pedido de {pedido.restauranteNome}</h1>
          <ol className="etapas">
            {etapas.map((e, i) => (
              <li key={e.id} className={i < indice ? "etapa etapa--feita" : i === indice ? "etapa etapa--atual" : "etapa"}>
                {e.titulo}
              </li>
            ))}
          </ol>

          {status === "cancelado" ? <p className="aviso">A entrega deste pedido foi cancelada.</p> : null}

          {status === "em_preparo" && rastreio ? (
            <p className="mudo" role="status">
              {rastreio.entregador
                ? `${rastreio.entregador} vai buscar seu pedido na loja.`
                : "Procurando um entregador… (a primeira chamada à Logística pode levar até um minuto)"}
            </p>
          ) : null}

          {status === "saiu_para_entrega" && rastreio ? (
            <div className="mapa" role="img" aria-label={`Entregador a caminho, chega em cerca de ${rastreio.etaMin} minutos`}>
              <div className="mapa__trajeto">
                <span className="mapa__ponto mapa__ponto--origem" aria-hidden>🍽️</span>
                <span className="mapa__moto" style={{ left: `${rastreio.progresso * 100}%` }} aria-hidden>🛵</span>
                <span className="mapa__ponto mapa__ponto--destino" aria-hidden>🏠</span>
              </div>
              <p>
                {rastreio.entregador || "O entregador"} está a caminho · chega em cerca de <b>{rastreio.etaMin} min</b>
              </p>
            </div>
          ) : null}

          {rastreio?.aviso ? <p className="mudo">{rastreio.aviso}</p> : null}
          {pedido.enderecoEntrega ? <p className="mudo">Entrega em {pedido.enderecoEntrega}</p> : null}
        </section>

        {pedido.pagamento ? <Comprovante pedido={pedido} pagamento={pedido.pagamento} /> : null}

        {status === "entregue" ? (
          <section className="cartao">
            <h2>Como foi o pedido?</h2>
            {avaliado ? (
              <p className="ok" role="status">Obrigado! Sua avaliação foi enviada.</p>
            ) : (
              <form onSubmit={enviarAvaliacao} className="form">
                <span id="l-rest">Restaurante</span>
                <Estrelas valor={notaR} onChange={setNotaR} nome="Nota do restaurante" />
                <span id="l-ent">Entrega</span>
                <Estrelas valor={notaE} onChange={setNotaE} nome="Nota da entrega" />
                <label htmlFor="comentario">Comentário (opcional)</label>
                <textarea id="comentario" maxLength={1000} rows={3} value={comentario} onChange={(e) => setComentario(e.target.value)} />
                {msg ? <p className="erro" role="alert">{msg}</p> : null}
                <button type="submit" className="botao" disabled={notaR === 0 || !usuario}>
                  Enviar avaliação
                </button>
                {!usuario ? <p className="mudo">Entre na sua conta para avaliar.</p> : null}
              </form>
            )}
          </section>
        ) : null}
      </div>

      <aside className="cartao resumo" aria-label="Itens do pedido">
        <h2>Itens</h2>
        <ul className="linhas">
          {pedido.itens.map(({ item, quantidade }) => (
            <li key={item.id} className="linha">
              <span className="linha__nome">{quantidade}× {item.nome}</span>
              <span className="linha__valor">{reais(item.precoCentavos * quantidade)}</span>
            </li>
          ))}
        </ul>
        <dl>
          <div><dt>Entrega</dt><dd>{reais(pedido.freteCentavos)}</dd></div>
          <div className="total"><dt>Total pago</dt><dd>{reais(pedido.totalCentavos)}</dd></div>
        </dl>
      </aside>
    </div>
  );
}

function PedeLogin({ voltar, texto }: { voltar: string; texto: string }) {
  return (
    <section className="cartao cartao--estreito">
      <h1>Entre para continuar</h1>
      <p className="mudo">{texto}</p>
      <Link to={`/entrar?voltar=${voltar}`} className="botao">
        Entrar
      </Link>
    </section>
  );
}

export function PedidosPage() {
  const { usuario } = useSessao();
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const clienteId = usuario?.id;
  useEffect(() => {
    if (!clienteId) return;
    let ativo = true;
    void (async () => {
      const lista = await listarPedidos(clienteId);
      if (!ativo) return;
      setPedidos(lista);
      // O status vem da Logística: consulta os pedidos em andamento, como a página do pedido faz,
      // senão a lista fica em "preparando" até o cliente abrir o pedido. No máximo os 5 mais recentes.
      const abertos = lista.filter((p) => p.status !== "entregue" && p.status !== "cancelado").slice(0, 5);
      if (abertos.length === 0) return;
      await Promise.allSettled(abertos.map((p) => obterRastreio(p.id, usuario ?? undefined)));
      if (ativo) setPedidos(await listarPedidos(clienteId));
    })();
    return () => {
      ativo = false;
    };
  }, [clienteId, usuario]);
  if (!usuario) return <PedeLogin voltar="/pedidos" texto="Entre na sua conta para ver seus pedidos." />;
  if (pedidos === null) return <p className="vazio">Carregando pedidos…</p>;
  return (
    <section>
      <h1>Meus pedidos</h1>
      {pedidos.length === 0 ? (
        <p className="vazio">Você ainda não fez pedidos. <Link to="/">Escolher um restaurante</Link></p>
      ) : (
        <ul className="lista-pedidos">
          {pedidos.map((p) => (
            <li key={p.id}>
              <Link to={`/pedido/${p.id}`} className="pedido-linha">
                <span><b>{p.restauranteNome}</b><br /><span className="mudo">{new Date(p.criadoEm).toLocaleString("pt-BR")}</span></span>
                <span>{reais(p.totalCentavos)}<br /><span className="mudo">{etapas.find((e) => e.id === p.status)?.titulo ?? "Entrega cancelada"}</span></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
