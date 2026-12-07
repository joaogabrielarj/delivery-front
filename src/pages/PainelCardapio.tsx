import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  alterarDisponibilidadeProduto,
  CATEGORIAS_PRODUTO,
  ErroApi,
  excluirProduto,
  listarCardapioDaLoja,
  obterMeuRestaurante,
  salvarProduto,
} from "../api";
import type { DadosProduto, ProdutoDaLoja, RestauranteDaLoja, Usuario } from "../api/types";
import { reais, useSessao } from "../store";
import { PedeConta } from "./PainelLoja";
import { centavosDe, textoDeCentavos } from "./valores";

// Cardápio de um restaurante da loja, pelo serviço de Cardápio do Catálogo (Eq. 2).

const mensagem = (e: unknown, padrao: string) => (e instanceof ErroApi ? e.message : padrao);
const rotuloCategoria = (c: string) => CATEGORIAS_PRODUTO.find((x) => x.valor === c)?.rotulo ?? c;

export function PainelCardapio() {
  const { id = "" } = useParams();
  const restauranteId = Number(id);
  const { usuario } = useSessao();
  const [restaurante, setRestaurante] = useState<RestauranteDaLoja | null>(null);
  const [produtos, setProdutos] = useState<ProdutoDaLoja[] | null>(null);
  const [editando, setEditando] = useState<ProdutoDaLoja | "novo" | null>(null);
  const [erro, setErro] = useState("");
  const [recado, setRecado] = useState("");

  const carregar = useCallback(async () => {
    if (!usuario || usuario.papel !== "loja" || !restauranteId) return;
    try {
      const [r, p] = await Promise.all([obterMeuRestaurante(usuario, restauranteId), listarCardapioDaLoja(usuario, restauranteId)]);
      setRestaurante(r);
      setProdutos(p);
      setErro("");
    } catch (e) {
      setErro(mensagem(e, "Não foi possível carregar o cardápio."));
      setProdutos([]);
    }
  }, [usuario, restauranteId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!usuario) return <PedeConta texto="Entre com a sua conta de loja para cuidar do cardápio." />;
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
      <FormProduto
        usuario={usuario}
        restauranteId={restauranteId}
        produto={editando === "novo" ? null : editando}
        onFim={(salvo) => {
          setEditando(null);
          if (salvo) {
            setRecado(`${salvo.nome} foi salvo.`);
            void carregar();
          }
        }}
      />
    );
  }

  const ordenados = [...(produtos ?? [])].sort(
    (a, b) =>
      CATEGORIAS_PRODUTO.findIndex((c) => c.valor === a.categoria) - CATEGORIAS_PRODUTO.findIndex((c) => c.valor === b.categoria) ||
      a.nome.localeCompare(b.nome),
  );

  return (
    <section className="painel">
      <p>
        <Link to="/loja">← Minha loja</Link>
      </p>
      <div className="painel-item__topo">
        <div>
          <h1>Cardápio{restaurante ? ` · ${restaurante.restauranteNome}` : ""}</h1>
          <p className="mudo">Os itens disponíveis aparecem na página do restaurante no Zeppel.</p>
        </div>
        <div className="acoes">
          <button type="button" className="botao" onClick={() => setEditando("novo")}>
            Novo item
          </button>
          <Link to={`/restaurante/${restauranteId}`} className="botao botao--contorno">
            Ver no Zeppel
          </Link>
        </div>
      </div>

      {recado ? <p className="ok" role="status">{recado}</p> : null}
      {erro ? <p className="erro" role="alert">{erro}</p> : null}

      {produtos === null ? (
        <p className="vazio">Carregando o cardápio…</p>
      ) : ordenados.length === 0 ? (
        <p className="vazio">O cardápio está vazio. Cadastre o primeiro item.</p>
      ) : (
        <ul className="linhas cartao">
          {ordenados.map((p) => (
            <li key={p.id} className="linha">
              <span className="linha__nome">
                <b>{p.nome}</b> <span className="mudo">· {rotuloCategoria(p.categoria)}</span>
                {p.descricao ? <><br /><span className="mudo">{p.descricao}</span></> : null}
                <br />
                {p.disponivel ? <span className="etiqueta etiqueta--ok">Disponível</span> : <span className="etiqueta">Indisponível</span>}
              </span>
              <span className="acoes">
                <span className="linha__valor">{reais(p.preco)}</span>
                <button type="button" className="botao botao--pequeno botao--contorno" onClick={() => setEditando(p)}>
                  Editar
                </button>
                <button
                  type="button"
                  className="botao botao--pequeno botao--contorno"
                  onClick={() =>
                    acao(
                      () => alterarDisponibilidadeProduto(usuario, p.id, !p.disponivel),
                      p.disponivel ? `${p.nome} ficou indisponível.` : `${p.nome} voltou ao cardápio.`,
                    )
                  }
                >
                  {p.disponivel ? "Pausar" : "Disponibilizar"}
                </button>
                <button
                  type="button"
                  className="botao botao--pequeno botao--contorno"
                  onClick={() => {
                    if (window.confirm(`Excluir ${p.nome} do cardápio?`)) void acao(() => excluirProduto(usuario, p.id), `${p.nome} foi excluído.`);
                  }}
                >
                  Excluir
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FormProduto({
  usuario,
  restauranteId,
  produto,
  onFim,
}: {
  usuario: Usuario;
  restauranteId: number;
  produto: ProdutoDaLoja | null;
  onFim: (salvo: ProdutoDaLoja | null) => void;
}) {
  const [nome, setNome] = useState(produto?.nome ?? "");
  const [descricao, setDescricao] = useState(produto?.descricao ?? "");
  const [preco, setPreco] = useState(produto ? textoDeCentavos(produto.preco) : "");
  const [categoria, setCategoria] = useState(produto?.categoria ?? "PRATO_PRINCIPAL");
  const [urlImagem, setUrlImagem] = useState(produto?.urlImagem ?? "");
  const [disponivel, setDisponivel] = useState(produto?.disponivel ?? true);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro("");
    const centavos = centavosDe(preco);
    if (!centavos) return setErro("Preço inválido: use um valor como 24,90.");
    const dados: DadosProduto = {
      nome: nome.trim(),
      descricao: descricao.trim() || null,
      preco: centavos,
      disponivel,
      urlImagem: urlImagem.trim() || null,
      categoria,
    };
    setEnviando(true);
    try {
      onFim(await salvarProduto(usuario, restauranteId, dados, produto?.id));
    } catch (e) {
      setErro(mensagem(e, "Não foi possível salvar o item."));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="cartao form" onSubmit={enviar}>
      <h1>{produto ? `Editar ${produto.nome}` : "Novo item"}</h1>
      <label htmlFor="nome">Nome</label>
      <input id="nome" required value={nome} onChange={(e) => setNome(e.target.value)} />
      <label htmlFor="descricao">Descrição (opcional)</label>
      <input id="descricao" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
      <div className="par">
        <div>
          <label htmlFor="preco">Preço (R$)</label>
          <input id="preco" required inputMode="decimal" placeholder="24,90" value={preco} onChange={(e) => setPreco(e.target.value)} />
        </div>
        <div>
          <label htmlFor="categoria">Seção</label>
          <select id="categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            {CATEGORIAS_PRODUTO.map((c) => (
              <option key={c.valor} value={c.valor}>{c.rotulo}</option>
            ))}
          </select>
        </div>
      </div>
      <label htmlFor="foto">Foto (endereço da imagem, opcional)</label>
      <input id="foto" type="url" placeholder="https://…" value={urlImagem} onChange={(e) => setUrlImagem(e.target.value)} />
      <label className="marcar">
        <input type="checkbox" checked={disponivel} onChange={(e) => setDisponivel(e.target.checked)} />
        Disponível para pedidos
      </label>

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
