import { NavLink, Outlet, Link } from "react-router-dom";
import { encerrarSessao } from "../api";
import { reais, useCarrinho, useSessao } from "../store";

// O último endereço de entrega usado no checkout (o Carrinho grava em zeppel.endereco).
function enderecoSalvo(): string {
  try {
    return localStorage.getItem("zeppel.endereco") ?? "";
  } catch {
    return "";
  }
}

export function Layout() {
  const { usuario, sair } = useSessao();
  const { quantidadeTotal, subtotalCentavos, limpar } = useCarrinho();
  // Sem login, o Zeppel se mostra como para o cliente; loja e entregador veem a própria área.
  const papel = usuario?.papel ?? "cliente";
  const sairDaConta = () => {
    // No login real, também encerra a sessão na Identidade (não espera a resposta).
    if (usuario) void encerrarSessao(usuario);
    limpar();
    sair();
  };

  return (
    <div className="app">
      <header className="topo">
        <div className="topo__interno">
          <Link to="/" className="marca" aria-label="Zeppel, página inicial">
            zeppel
          </Link>
          {papel === "cliente" && enderecoSalvo() ? (
            <span className="endereco">
              Entregar em <b>{enderecoSalvo()}</b>
            </span>
          ) : null}
          <nav className="topo__nav" aria-label="Principal">
            {papel === "loja" ? <NavLink to="/loja">Minha loja</NavLink> : null}
            {papel === "entregador" ? <NavLink to="/entregador">Entregas</NavLink> : null}
            {papel === "cliente" ? <NavLink to="/pedidos">Pedidos</NavLink> : null}
            <NavLink to="/status">Status</NavLink>
            {usuario ? (
              <button type="button" className="link" onClick={sairDaConta}>
                Sair ({usuario.nome})
              </button>
            ) : (
              <NavLink to="/entrar">Entrar</NavLink>
            )}
            {papel === "cliente" ? (
              <Link to="/carrinho" className="sacola" aria-label={`Sacola com ${quantidadeTotal} itens`}>
                Sacola
                {quantidadeTotal > 0 ? (
                  <span className="sacola__valor">
                    {reais(subtotalCentavos)} · {quantidadeTotal}
                  </span>
                ) : null}
              </Link>
            ) : null}
          </nav>
        </div>
      </header>

      <main className="conteudo">
        <Outlet />
      </main>

      <nav className="abas" aria-label="Navegação">
        <NavLink to="/" end>
          <span aria-hidden>🏠</span>Início
        </NavLink>
        {papel === "loja" ? (
          <NavLink to="/loja">
            <span aria-hidden>🏪</span>Minha loja
          </NavLink>
        ) : papel === "entregador" ? (
          <NavLink to="/entregador">
            <span aria-hidden>🛵</span>Entregas
          </NavLink>
        ) : (
          <>
            <NavLink to="/pedidos">
              <span aria-hidden>🧾</span>Pedidos
            </NavLink>
            <NavLink to="/carrinho">
              <span aria-hidden>🛍️</span>Sacola{quantidadeTotal > 0 ? ` (${quantidadeTotal})` : ""}
            </NavLink>
          </>
        )}
        <NavLink to={!usuario ? "/entrar" : papel === "loja" ? "/loja" : papel === "entregador" ? "/entregador" : "/pedidos"}>
          <span aria-hidden>👤</span>Perfil
        </NavLink>
      </nav>
    </div>
  );
}
