import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { concluirLogin, ErroIdentidade } from "../api";
import { useSessao } from "../store";

// Volta do login da Identidade (/oauth/callback?code=...&state=...).
export function RetornoLogin() {
  const { entrarCom } = useSessao();
  const navegar = useNavigate();
  const [erro, setErro] = useState("");

  useEffect(() => {
    let ativo = true;
    concluirLogin(window.location.search)
      .then(({ usuario, voltar }) => {
        if (!ativo) return;
        entrarCom(usuario);
        // Loja e entregador caem na própria área; o cliente volta para onde estava.
        const area = usuario.papel === "loja" ? "/loja" : usuario.papel === "entregador" ? "/entregador" : voltar;
        navegar(area, { replace: true });
      })
      .catch((e: unknown) => {
        if (ativo) setErro(e instanceof ErroIdentidade ? e.message : "Não foi possível concluir o login.");
      });
    return () => {
      ativo = false;
    };
  }, [entrarCom, navegar]);

  return (
    <section className="cartao cartao--estreito">
      <h1>Entrar</h1>
      {erro ? (
        <>
          <p className="erro" role="alert">{erro}</p>
          <Link to="/entrar" className="botao">
            Tentar de novo
          </Link>
        </>
      ) : (
        <p className="mudo">Concluindo o login…</p>
      )}
    </section>
  );
}
