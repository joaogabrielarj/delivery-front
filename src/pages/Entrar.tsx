import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { entrar, ErroApi, iniciarLogin, loginPelaIdentidade } from "../api";
import { useSessao } from "../store";

export function Entrar() {
  const [params] = useSearchParams();
  const voltar = params.get("voltar") ?? "/";
  return loginPelaIdentidade() ? <EntrarPelaIdentidade voltar={voltar} /> : <EntrarSimulado voltar={voltar} />;
}

// Login real: a senha é digitada na página da Identidade (Eq. 1), nunca no Zeppel.
function EntrarPelaIdentidade({ voltar }: { voltar: string }) {
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");

  async function ir() {
    setErro("");
    setIndo(true);
    try {
      await iniciarLogin(voltar);
    } catch {
      setErro("Não foi possível abrir o login da Identidade.");
      setIndo(false);
    }
  }

  return (
    <section className="cartao cartao--estreito">
      <h1>Entrar</h1>
      <p className="mudo">
        O login é feito pela Identidade da plataforma. Você volta para cá depois de entrar, e quem já entrou há pouco
        volta direto, sem digitar a senha de novo.
      </p>
      {erro ? <p className="erro" role="alert">{erro}</p> : null}
      <button type="button" className="botao" onClick={ir} disabled={indo}>
        {indo ? "Abrindo o login…" : "Entrar com a Identidade"}
      </button>
      <p className="mudo">
        Ainda não tem conta? <Link to="/cadastro">Criar conta</Link> de cliente, loja ou entregador.
      </p>
    </section>
  );
}

function EntrarSimulado({ voltar }: { voltar: string }) {
  const { entrarCom } = useSessao();
  const navegar = useNavigate();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro("");
    setEnviando(true);
    try {
      entrarCom(await entrar(email, senha));
      navegar(voltar);
    } catch (err) {
      setErro(err instanceof ErroApi ? err.message : "Não foi possível entrar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="cartao cartao--estreito">
      <h1>Entrar</h1>
      <p className="mudo">Use o e-mail da sua conta. No modo de demonstração, qualquer e-mail e senha com 3 ou mais caracteres funciona.</p>
      <form onSubmit={enviar} className="form">
        <label htmlFor="email">E-mail</label>
        <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <label htmlFor="senha">Senha</label>
        <input id="senha" type="password" required value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" />
        {erro ? <p className="erro" role="alert">{erro}</p> : null}
        <button type="submit" className="botao" disabled={enviando}>
          {enviando ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </section>
  );
}
