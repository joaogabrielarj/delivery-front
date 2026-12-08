import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  abrirTodosOsDias,
  alterarStatusRestaurante,
  CATEGORIAS_RESTAURANTE,
  ErroApi,
  lerPerfil,
  listarMeusRestaurantes,
  salvarRestaurante,
  TAXA_ENTREGA_MINIMA_CENTAVOS,
} from "../api";
import type { DadosRestaurante, RestauranteDaLoja, StatusRestaurante, Usuario } from "../api/types";
import { reais, useSessao } from "../store";
import { centavosDe, textoDeCentavos } from "./valores";

// Área da loja (conta LOJA da Eq. 1): os restaurantes da conta, pelas APIs do Catálogo (Eq. 2).

const vazio: DadosRestaurante = {
  restauranteNome: "",
  restauranteDesc: "",
  categoriaRestaurante: "COMIDA_REGIONAL",
  logradouro: "",
  numero: "",
  complemento: null,
  bairro: "",
  // Um restaurante novo começa com os dados do cadastro da loja na Identidade (ver FormRestaurante).
  cidade: "",
  estado: "",
  cep: "",
  restauranteTelefone: "",
  taxaEntrega: 500,
  pedidoMinimo: null,
  tempoEstimadoMin: 20,
  tempoEstimadoMax: 40,
  urlImagem: null,
};

// Categoria da loja na Identidade (Eq. 1) → categoria de restaurante do Catálogo (Eq. 2).
const CATEGORIA_DO_PERFIL: Record<string, string> = {
  PIZZARIA: "PIZZARIA",
  HAMBURGUERIA: "HAMBURGUERIA",
  LANCHONETE: "LANCHONETE",
  JAPONESA: "COMIDA_JAPONESA",
  BRASILEIRA: "COMIDA_BRASILEIRA",
  ITALIANA: "COMIDA_ITALIANA",
  ARABE: "COMIDA_ARABE",
  CHINESA: "COMIDA_CHINESA",
  SAUDAVEL: "COMIDA_SAUDAVEL",
  DOCERIA: "DOCERIA",
  ACAITERIA: "ACAI",
  PADARIA: "PADARIA",
  BEBIDAS: "OUTROS",
  OUTROS: "OUTROS",
};

const mensagem = (e: unknown, padrao: string) => (e instanceof ErroApi ? e.message : padrao);

export function PainelLoja() {
  const { usuario } = useSessao();
  const [restaurantes, setRestaurantes] = useState<RestauranteDaLoja[] | null>(null);
  const [erro, setErro] = useState("");
  const [editando, setEditando] = useState<RestauranteDaLoja | "novo" | null>(null);
  const [recado, setRecado] = useState("");

  const carregar = useCallback(async () => {
    if (!usuario || usuario.papel !== "loja") return;
    try {
      setRestaurantes(await listarMeusRestaurantes(usuario));
      setErro("");
    } catch (e) {
      setErro(mensagem(e, "Não foi possível carregar seus restaurantes."));
      setRestaurantes([]);
    }
  }, [usuario]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!usuario) return <PedeConta texto="Entre com a sua conta de loja para cuidar dos seus restaurantes." />;
  if (usuario.papel !== "loja") return <PedeConta texto="Esta área é das contas de loja. Saia e entre com uma conta de loja." />;

  async function acao(fazer: () => Promise<unknown>, ok: string) {
    setRecado("");
    setErro("");
    try {
      await fazer();
      setRecado(ok);
      await carregar();
    } catch (e) {
      setErro(mensagem(e, "Não foi possível concluir a ação."));
    }
  }

  if (editando) {
    return (
      <FormRestaurante
        usuario={usuario}
        restaurante={editando === "novo" ? null : editando}
        onFim={(salvo) => {
          setEditando(null);
          if (salvo) {
            setRecado(`${salvo.restauranteNome} foi salvo.`);
            void carregar();
          }
        }}
      />
    );
  }

  return (
    <section className="painel">
      <div className="painel-item__topo">
        <div>
          <h1>Minha loja</h1>
          <p className="mudo">Seus restaurantes e cardápios no Catálogo (Eq. 2). O que você muda aqui aparece no Zeppel.</p>
        </div>
        <button type="button" className="botao" onClick={() => setEditando("novo")}>
          Cadastrar restaurante
        </button>
      </div>

      {recado ? <p className="ok" role="status">{recado}</p> : null}
      {erro ? <p className="erro" role="alert">{erro}</p> : null}

      {restaurantes === null ? (
        <p className="vazio">Carregando seus restaurantes… (o Catálogo pode levar até um minuto para acordar)</p>
      ) : restaurantes.length === 0 ? (
        <p className="vazio">Você ainda não tem restaurantes. Cadastre o primeiro.</p>
      ) : (
        restaurantes.map((r) => (
          <article key={r.restauranteId} className="cartao painel-item">
            <div className="painel-item__topo">
              <div>
                <h2>{r.restauranteNome}</h2>
                <p className="mudo">
                  {CATEGORIAS_RESTAURANTE.find((c) => c.valor === r.categoriaRestaurante)?.rotulo ?? r.categoriaRestaurante} ·{" "}
                  {r.logradouro}, {r.numero}, {r.bairro}, {r.cidade}, {r.estado}
                </p>
                <p className="mudo">
                  Entrega a partir de {reais(r.taxaEntrega)} · {r.tempoEstimadoMin}-{r.tempoEstimadoMax} min
                  {r.pedidoMinimo ? ` · Pedido mínimo ${reais(r.pedidoMinimo)}` : ""}
                </p>
              </div>
              <Situacao r={r} />
            </div>
            <div className="acoes">
              <Link to={`/loja/${r.restauranteId}/cardapio`} className="botao botao--pequeno">
                Cardápio
              </Link>
              <button type="button" className="botao botao--pequeno botao--contorno" onClick={() => setEditando(r)}>
                Editar dados
              </button>
              {r.statusRestaurante === "ABERTO" ? (
                <button
                  type="button"
                  className="botao botao--pequeno botao--contorno"
                  onClick={() => acao(() => alterarStatusRestaurante(usuario, r.restauranteId, "FECHADO"), `${r.restauranteNome} foi fechado.`)}
                >
                  Fechar
                </button>
              ) : (
                <button
                  type="button"
                  className="botao botao--pequeno botao--contorno"
                  onClick={() => acao(() => alterarStatusRestaurante(usuario, r.restauranteId, "ABERTO"), `${r.restauranteNome} foi aberto.`)}
                >
                  Abrir
                </button>
              )}
              {r.statusRestaurante === "ABERTO" && !r.abertoAgora ? (
                <button
                  type="button"
                  className="botao botao--pequeno botao--contorno"
                  onClick={() => acao(() => abrirTodosOsDias(usuario, r.restauranteId), "Horário ajustado: aberto todos os dias.")}
                >
                  Abrir todos os dias
                </button>
              ) : null}
              <Link to={`/restaurante/${r.restauranteId}`} className="botao botao--pequeno botao--contorno">
                Ver no Zeppel
              </Link>
              <button
                type="button"
                className="botao botao--pequeno botao--contorno"
                onClick={() => {
                  if (window.confirm(`Desativar ${r.restauranteNome}? Ele some do Zeppel.`)) {
                    void acao(() => alterarStatusRestaurante(usuario, r.restauranteId, "INDISPONIVEL"), `${r.restauranteNome} foi desativado.`);
                  }
                }}
              >
                Desativar
              </button>
            </div>
          </article>
        ))
      )}
    </section>
  );
}

const ROTULO_STATUS: Record<StatusRestaurante, string> = { ABERTO: "Aberto", FECHADO: "Fechado", INDISPONIVEL: "Desativado" };

function Situacao({ r }: { r: RestauranteDaLoja }) {
  if (r.abertoAgora) return <span className="etiqueta etiqueta--ok">Aberto agora</span>;
  if (r.statusRestaurante === "ABERTO") return <span className="etiqueta etiqueta--alerta">Aberto, mas fora do horário</span>;
  return <span className="etiqueta">{ROTULO_STATUS[r.statusRestaurante]}</span>;
}

function FormRestaurante({
  usuario,
  restaurante,
  onFim,
}: {
  usuario: Usuario;
  restaurante: RestauranteDaLoja | null;
  onFim: (salvo: RestauranteDaLoja | null) => void;
}) {
  // Campos que vierem nulos do Catálogo ficam com o valor padrão do formulário.
  const [d, setD] = useState<DadosRestaurante>(() => {
    if (!restaurante) return vazio;
    const preenchidos = Object.fromEntries(Object.entries(restaurante).filter(([, v]) => v !== null));
    return { ...vazio, ...preenchidos, complemento: restaurante.complemento, urlImagem: restaurante.urlImagem, pedidoMinimo: restaurante.pedidoMinimo };
  });
  const [taxa, setTaxa] = useState(textoDeCentavos(d.taxaEntrega));
  const [minimo, setMinimo] = useState(d.pedidoMinimo ? textoDeCentavos(d.pedidoMinimo) : "");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const campo = <K extends keyof DadosRestaurante>(k: K, v: DadosRestaurante[K]) => setD((x) => ({ ...x, [k]: v }));

  // Restaurante novo: preenche com o nome, o telefone e o endereço do cadastro da loja (Perfis, Eq. 1).
  // Só os campos ainda vazios, para não apagar o que a pessoa já digitou enquanto o Perfis respondia.
  useEffect(() => {
    if (restaurante) return;
    let ativo = true;
    void lerPerfil(usuario).then((perfil) => {
      if (!ativo || !perfil) return;
      const e = perfil.endereco;
      const doPerfil: Partial<DadosRestaurante> = {
        restauranteNome: perfil.nome,
        restauranteDesc: perfil.descricao ?? undefined,
        restauranteTelefone: perfil.telefone,
        logradouro: e?.logradouro,
        numero: e?.numero,
        complemento: e?.complemento ?? undefined,
        bairro: e?.bairro,
        cidade: e?.cidade,
        estado: e?.uf,
        cep: e?.cep,
      };
      const categoria = CATEGORIA_DO_PERFIL[perfil.categoria ?? ""];
      setD((x) => {
        const novo = { ...x };
        for (const [k, v] of Object.entries(doPerfil) as [keyof DadosRestaurante, unknown][]) {
          if (typeof v === "string" && v && !x[k]) (novo as Record<string, unknown>)[k] = v;
        }
        // A categoria nunca está vazia: troca só se ainda for a padrão do formulário.
        if (categoria && x.categoriaRestaurante === vazio.categoriaRestaurante) novo.categoriaRestaurante = categoria;
        return novo;
      });
    });
    return () => {
      ativo = false;
    };
  }, [restaurante, usuario]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro("");
    const taxaEntrega = centavosDe(taxa);
    const pedidoMinimo = minimo.trim() ? centavosDe(minimo) : null;
    if (taxaEntrega === null) return setErro("Taxa de entrega inválida: use um valor como 5,00.");
    // Mesma regra do Catálogo, para avisar antes de chamar a API.
    if (taxaEntrega < TAXA_ENTREGA_MINIMA_CENTAVOS) return setErro("A taxa de entrega deve ser de no mínimo R$ 5,00.");
    if (minimo.trim() && pedidoMinimo === null) return setErro("Pedido mínimo inválido: use um valor como 20,00.");
    if (d.tempoEstimadoMax < d.tempoEstimadoMin) return setErro("O tempo máximo precisa ser maior que o mínimo.");
    setEnviando(true);
    try {
      // Só os campos do cadastro: id, dona e status não vão no corpo.
      const so = Object.fromEntries(Object.keys(vazio).map((k) => [k, d[k as keyof DadosRestaurante]])) as unknown as DadosRestaurante;
      const dados: DadosRestaurante = {
        ...so,
        estado: d.estado.trim().toUpperCase(),
        restauranteTelefone: d.restauranteTelefone.replace(/\D/g, ""),
        complemento: d.complemento?.trim() || null,
        urlImagem: d.urlImagem?.trim() || null,
        taxaEntrega,
        pedidoMinimo,
      };
      onFim(await salvarRestaurante(usuario, dados, restaurante?.restauranteId));
    } catch (e) {
      setErro(mensagem(e, "Não foi possível salvar o restaurante."));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="cartao form" onSubmit={enviar}>
      <h1>{restaurante ? `Editar ${restaurante.restauranteNome}` : "Cadastrar restaurante"}</h1>
      {!restaurante ? (
        <p className="mudo">Ele já entra aberto todos os dias. O endereço precisa ser real: é de lá que a Logística calcula o frete e manda o entregador.</p>
      ) : null}

      <label htmlFor="nome">Nome</label>
      <input id="nome" required value={d.restauranteNome} onChange={(e) => campo("restauranteNome", e.target.value)} />
      <label htmlFor="desc">Descrição</label>
      <input id="desc" required value={d.restauranteDesc} onChange={(e) => campo("restauranteDesc", e.target.value)} />
      <label htmlFor="categoria">Categoria</label>
      <select id="categoria" value={d.categoriaRestaurante} onChange={(e) => campo("categoriaRestaurante", e.target.value)}>
        {CATEGORIAS_RESTAURANTE.map((c) => (
          <option key={c.valor} value={c.valor}>{c.rotulo}</option>
        ))}
      </select>

      <div className="par">
        <div>
          <label htmlFor="logradouro">Rua</label>
          <input id="logradouro" required value={d.logradouro} onChange={(e) => campo("logradouro", e.target.value)} />
        </div>
        <div>
          <label htmlFor="numero">Número</label>
          <input id="numero" required value={d.numero} onChange={(e) => campo("numero", e.target.value)} />
        </div>
      </div>
      <div className="par">
        <div>
          <label htmlFor="bairro">Bairro</label>
          <input id="bairro" required value={d.bairro} onChange={(e) => campo("bairro", e.target.value)} />
        </div>
        <div>
          <label htmlFor="complemento">Complemento (opcional)</label>
          <input id="complemento" value={d.complemento ?? ""} onChange={(e) => campo("complemento", e.target.value)} />
        </div>
      </div>
      <div className="par">
        <div>
          <label htmlFor="cidade">Cidade</label>
          <input id="cidade" required value={d.cidade} onChange={(e) => campo("cidade", e.target.value)} />
        </div>
        <div>
          <label htmlFor="estado">UF</label>
          <input id="estado" required pattern="[A-Za-z]{2}" maxLength={2} value={d.estado} onChange={(e) => campo("estado", e.target.value)} />
        </div>
      </div>
      <div className="par">
        <div>
          <label htmlFor="cep">CEP</label>
          <input id="cep" required pattern="\d{5}-?\d{3}" placeholder="55290-000" value={d.cep} onChange={(e) => campo("cep", e.target.value)} />
        </div>
        <div>
          <label htmlFor="telefone">Telefone (com DDD)</label>
          <input id="telefone" required inputMode="numeric" pattern="[\d\s()-]{10,16}" placeholder="87999990000" value={d.restauranteTelefone} onChange={(e) => campo("restauranteTelefone", e.target.value)} />
        </div>
      </div>
      <div className="par">
        <div>
          <label htmlFor="taxa">Taxa de entrega (R$, mínimo 5,00)</label>
          <input id="taxa" required inputMode="decimal" value={taxa} onChange={(e) => setTaxa(e.target.value)} />
        </div>
        <div>
          <label htmlFor="minimo">Pedido mínimo (R$, opcional)</label>
          <input id="minimo" inputMode="decimal" value={minimo} onChange={(e) => setMinimo(e.target.value)} />
        </div>
      </div>
      <div className="par">
        <div>
          <label htmlFor="tmin">Tempo mínimo (min)</label>
          <input id="tmin" type="number" min={1} required value={d.tempoEstimadoMin} onChange={(e) => campo("tempoEstimadoMin", Number(e.target.value))} />
        </div>
        <div>
          <label htmlFor="tmax">Tempo máximo (min)</label>
          <input id="tmax" type="number" min={1} required value={d.tempoEstimadoMax} onChange={(e) => campo("tempoEstimadoMax", Number(e.target.value))} />
        </div>
      </div>
      <label htmlFor="foto">Foto (endereço da imagem, opcional)</label>
      <input id="foto" type="url" placeholder="https://…" value={d.urlImagem ?? ""} onChange={(e) => campo("urlImagem", e.target.value)} />

      {erro ? <p className="erro" role="alert">{erro}</p> : null}
      <div className="acoes">
        <button type="submit" className="botao" disabled={enviando}>
          {enviando ? "Salvando…" : "Salvar"}
        </button>
        <button type="button" className="botao botao--contorno" onClick={() => onFim(null)} disabled={enviando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function PedeConta({ texto }: { texto: string }) {
  return (
    <section className="cartao cartao--estreito">
      <h1>Entre para continuar</h1>
      <p className="mudo">{texto}</p>
      <Link to="/entrar" className="botao">
        Entrar
      </Link>
    </section>
  );
}
