import { useCallback, useEffect, useRef, useState } from "react";
import {
  alterarStatusEntregador,
  avancarEntrega,
  enviarPosicao,
  ErroApi,
  obterEntregaAtual,
  obterEntregador,
} from "../api";
import type { Entrega, Entregador, StatusDespacho, StatusEntregador } from "../api/types";
import { reais, useSessao } from "../store";
import { PedeConta } from "./PainelLoja";

// Área do entregador (conta ENTREGADOR da Eq. 1), pelas APIs da Logística (Eq. 4): a Frota diz se
// ele está na fila, o Despacho traz a entrega atual e recebe cada passo, e o Tracking guarda as
// posições que movem a moto no rastreio do cliente.

const ETAPAS = ["Ir até a loja", "Pedido coletado", "A caminho do cliente", "Entregue"];
const INDICE: Record<StatusDespacho, number> = { pendente: 0, alocado: 0, coletado: 1, em_rota: 2, entregue: 3, cancelado: 0 };
const PROXIMO: Partial<Record<StatusDespacho, { status: "coletado" | "em_rota" | "entregue"; rotulo: string }>> = {
  alocado: { status: "coletado", rotulo: "Confirmar coleta na loja" },
  coletado: { status: "em_rota", rotulo: "Saí para a entrega" },
  em_rota: { status: "entregue", rotulo: "Confirmar entrega" },
};
const ROTULO_STATUS: Record<StatusEntregador, string> = { disponivel: "Disponível", ocupado: "Em entrega", inativo: "Fora da fila" };

// Simulação do trajeto para a demonstração (sem GPS): pontos em linha reta da loja ao cliente.
const PASSOS = 8;
const INTERVALO_MS = 2000;
const ATUALIZACAO_MS = 4000;

const mensagem = (e: unknown, padrao: string) => (e instanceof ErroApi ? e.message : padrao);
const km = (m: number) => `${(m / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;

export function EntregadorPage() {
  const { usuario } = useSessao();
  const [perfil, setPerfil] = useState<Entregador | null | undefined>(undefined);
  const [entrega, setEntrega] = useState<Entrega | null | undefined>(undefined);
  const [erro, setErro] = useState("");
  const [recado, setRecado] = useState("");
  const [trabalhando, setTrabalhando] = useState(false);
  const [simulacao, setSimulacao] = useState<{ enviados: number; total: number } | null>(null);
  const simulador = useRef<number | undefined>(undefined);

  const ativo = usuario?.papel === "entregador" ? usuario : null;

  const carregar = useCallback(async () => {
    if (!ativo) return;
    try {
      const [p, e] = await Promise.all([obterEntregador(ativo), obterEntregaAtual(ativo)]);
      setPerfil(p);
      setEntrega(e);
      setErro("");
    } catch (e) {
      setErro(mensagem(e, "Não foi possível falar com a Logística agora."));
    }
  }, [ativo]);

  // A Logística aloca entregas por fora (quando um pedido é pago): a tela confere de tempos em tempos.
  useEffect(() => {
    void carregar();
    const t = setInterval(() => void carregar(), ATUALIZACAO_MS);
    return () => clearInterval(t);
  }, [carregar]);

  const pararSimulacao = useCallback(() => {
    window.clearInterval(simulador.current);
    simulador.current = undefined;
    setSimulacao(null);
  }, []);
  useEffect(() => () => window.clearInterval(simulador.current), []);

  if (!usuario) return <PedeConta texto="Entre com a sua conta de entregador para ver as suas entregas." />;
  if (!ativo) return <PedeConta texto="Esta área é das contas de entregador. Saia e entre com uma conta de entregador." />;
  const conta = ativo;

  async function mudarFila(status: "disponivel" | "inativo") {
    setTrabalhando(true);
    setRecado("");
    setErro("");
    try {
      setPerfil(await alterarStatusEntregador(conta, status));
      setRecado(status === "disponivel" ? "Você está na fila: a próxima entrega paga vem para você." : "Você saiu da fila de entregas.");
    } catch (e) {
      setErro(mensagem(e, "Não foi possível mudar o seu status."));
    } finally {
      setTrabalhando(false);
    }
  }

  async function avancar(atual: Entrega, status: "coletado" | "em_rota" | "entregue") {
    setTrabalhando(true);
    setRecado("");
    setErro("");
    try {
      const nova = await avancarEntrega(conta, atual.id, status);
      if (status === "entregue") {
        pararSimulacao();
        setRecado(`Entrega do pedido ${nova.pedidoId} concluída. Bom trabalho!`);
      }
      await carregar();
    } catch (e) {
      setErro(mensagem(e, "Não foi possível avançar a entrega."));
      void carregar();
    } finally {
      setTrabalhando(false);
    }
  }

  function simularTrajeto(atual: Entrega) {
    if (atual.latitudeOrigem == null || atual.longitudeOrigem == null) return;
    pararSimulacao();
    const origem = { lat: atual.latitudeOrigem, lng: atual.longitudeOrigem };
    const pontos = Array.from({ length: PASSOS }, (_, i) => {
      const f = (i + 1) / PASSOS;
      return { lat: origem.lat + (atual.latitudeDestino - origem.lat) * f, lng: origem.lng + (atual.longitudeDestino - origem.lng) * f };
    });
    let proximo = 0;
    const enviar = () => {
      const ponto = pontos[proximo];
      proximo += 1;
      if (proximo >= pontos.length) {
        window.clearInterval(simulador.current);
        simulador.current = undefined;
      }
      setSimulacao(proximo >= pontos.length ? null : { enviados: proximo, total: pontos.length });
      enviarPosicao(conta, atual.id, ponto.lat, ponto.lng).catch((e: unknown) => {
        pararSimulacao();
        setErro(mensagem(e, "Não foi possível enviar a posição."));
      });
    };
    setSimulacao({ enviados: 0, total: pontos.length });
    simulador.current = window.setInterval(enviar, INTERVALO_MS);
    enviar();
  }

  const passo = entrega ? PROXIMO[entrega.status] : undefined;
  const podeSimular = entrega && (entrega.status === "coletado" || entrega.status === "em_rota") && entrega.latitudeOrigem != null;

  return (
    <section className="painel">
      <div className="painel-item__topo">
        <div>
          <h1>Entregas</h1>
          <p className="mudo">Suas entregas pela Logística (Eq. 4). Cada passo aparece na hora no rastreio do cliente.</p>
        </div>
        {perfil ? (
          <span className={perfil.status === "disponivel" ? "etiqueta etiqueta--ok" : perfil.status === "ocupado" ? "etiqueta etiqueta--alerta" : "etiqueta"}>
            {ROTULO_STATUS[perfil.status]}
          </span>
        ) : null}
      </div>

      {recado ? <p className="ok" role="status">{recado}</p> : null}
      {erro ? <p className="erro" role="alert">{erro}</p> : null}

      {perfil === undefined ? (
        <p className="vazio">Carregando… (a Logística pode levar até um minuto para acordar)</p>
      ) : perfil === null ? (
        <p className="aviso">Seu cadastro de entregador não está na Frota da Logística. Peça ao admin da frota (Eq. 4) para cadastrar a sua conta.</p>
      ) : (
        <>
          {perfil.status !== "ocupado" ? (
            <div className="cartao painel-item">
              <p>
                {perfil.status === "disponivel"
                  ? "Você está na fila. Quando um cliente pagar um pedido, a Logística manda a entrega para você."
                  : "Você está fora da fila e não recebe entregas."}
              </p>
              <div className="acoes">
                {perfil.status === "disponivel" ? (
                  <button type="button" className="botao botao--contorno" disabled={trabalhando} onClick={() => mudarFila("inativo")}>
                    Sair da fila
                  </button>
                ) : (
                  <button type="button" className="botao" disabled={trabalhando} onClick={() => mudarFila("disponivel")}>
                    Entrar na fila
                  </button>
                )}
              </div>
            </div>
          ) : null}

          {entrega ? (
            <div className="cartao painel-item">
              <div className="painel-item__topo">
                <h2>Pedido {entrega.pedidoId}</h2>
                <span className="mudo">
                  {entrega.distanciaMetros != null ? km(entrega.distanciaMetros) : ""}
                  {entrega.freteCentavos != null ? ` · frete ${reais(entrega.freteCentavos)}` : ""}
                </span>
              </div>
              <ol className="etapas">
                {ETAPAS.map((titulo, i) => (
                  <li key={titulo} className={i < INDICE[entrega.status] ? "etapa etapa--feita" : i === INDICE[entrega.status] ? "etapa etapa--atual" : "etapa"}>
                    {titulo}
                  </li>
                ))}
              </ol>
              <div className="acoes">
                {passo ? (
                  <button type="button" className="botao" disabled={trabalhando} onClick={() => avancar(entrega, passo.status)}>
                    {passo.rotulo}
                  </button>
                ) : null}
                {podeSimular ? (
                  simulacao ? (
                    <button type="button" className="botao botao--contorno" onClick={pararSimulacao}>
                      Parar trajeto ({simulacao.enviados}/{simulacao.total})
                    </button>
                  ) : (
                    <button type="button" className="botao botao--contorno" onClick={() => simularTrajeto(entrega)}>
                      Simular trajeto
                    </button>
                  )
                ) : null}
              </div>
              {podeSimular ? <p className="mudo">"Simular trajeto" envia a posição da moto a cada 2 s, da loja até o cliente.</p> : null}
            </div>
          ) : entrega === null ? (
            <p className="vazio">Nenhuma entrega agora.</p>
          ) : null}
        </>
      )}
    </section>
  );
}
