import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  buscarCep,
  cadastrarConta,
  ErroCadastro,
  iniciarLogin,
  loginPelaIdentidade,
  type DadosCadastro,
  type TipoConta,
  type TipoVeiculo,
} from "../api";
import { cnhValida, cnpjValido, cpfValido, idadeEm, limparDocumento, limparPlaca, placaValida } from "../api/documentos";
import { useSessao } from "../store";

// Criar conta na Identidade (Eq. 1) sem sair do Zeppel. O formulário confere os dados como o Perfis
// confere, para o erro aparecer antes de enviar, mas a palavra final é do Perfis. Depois do cadastro,
// o login segue pela página do Auth, como sempre: a senha só é digitada lá para entrar.

const TIPOS: { valor: TipoConta; rotulo: string; texto: string; destino: string }[] = [
  { valor: "cliente", rotulo: "Cliente", texto: "Para pedir comida.", destino: "/" },
  { valor: "loja", rotulo: "Loja", texto: "Para vender: depois de entrar, você cadastra o restaurante e o cardápio.", destino: "/loja" },
  { valor: "entregador", rotulo: "Entregador", texto: "Para fazer entregas pela Logística.", destino: "/entregador" },
];

const VEICULOS: { valor: TipoVeiculo; rotulo: string }[] = [
  { valor: "BICICLETA", rotulo: "Bicicleta" },
  { valor: "MOTO", rotulo: "Moto" },
  { valor: "CARRO", rotulo: "Carro" },
];

interface Campos {
  nome: string;
  email: string;
  telefone: string;
  senha: string;
  confirmacao: string;
  documento: string;
  nascimento: string;
  razaoSocial: string;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  veiculo: TipoVeiculo;
  placa: string;
  cnh: string;
}

const vazio: Campos = {
  nome: "",
  email: "",
  telefone: "",
  senha: "",
  confirmacao: "",
  documento: "",
  nascimento: "",
  razaoSocial: "",
  cep: "",
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  uf: "",
  veiculo: "BICICLETA",
  placa: "",
  cnh: "",
};

/** Confere os campos e monta o corpo do Perfis; devolve os problemas encontrados se houver algum. */
function montar(tipo: TipoConta, c: Campos): DadosCadastro | string[] {
  const problemas: string[] = [];
  const doc = limparDocumento(c.documento);
  const telefone = c.telefone.replace(/\D/g, "");
  if (c.nome.trim().length < 2) problemas.push("Informe o nome.");
  if (telefone.length < 10 || telefone.length > 13) problemas.push("Telefone: use o DDD e o número, como 87999990000.");
  if (c.senha.length < 6 || c.senha.length > 30) problemas.push("A senha precisa ter de 6 a 30 caracteres.");
  else if (c.senha !== c.confirmacao) problemas.push("As senhas não são iguais.");
  if (tipo === "loja" ? !cnpjValido(doc) : !cpfValido(doc)) {
    problemas.push(tipo === "loja" ? "CNPJ inválido: confira os números." : "CPF inválido: confira os números.");
  }
  if (tipo !== "loja") {
    if (!c.nascimento) problemas.push("Informe a data de nascimento.");
    else if (idadeEm(c.nascimento) < 18) problemas.push("É preciso ter pelo menos 18 anos.");
  }
  const placa = limparPlaca(c.placa);
  const cnh = limparDocumento(c.cnh);
  if (tipo === "entregador" && c.veiculo !== "BICICLETA") {
    if (!placaValida(placa)) problemas.push("Placa inválida: use ABC1234 ou ABC1D23.");
    if (!cnhValida(cnh)) problemas.push("CNH inválida: são 11 números.");
  }
  const cep = c.cep.replace(/\D/g, "");
  if (tipo === "loja") {
    if (c.razaoSocial.trim().length < 2) problemas.push("Informe a razão social.");
    if (cep.length !== 8) problemas.push("CEP precisa ter 8 números.");
    if (!/^[A-Za-z]{2}$/.test(c.uf.trim())) problemas.push("UF: use a sigla do estado, como PE.");
  }
  if (problemas.length) return problemas;

  const comum = { nome: c.nome.trim(), email: c.email.trim(), senha: c.senha, telefone };
  if (tipo === "cliente") return { tipo, ...comum, cpf: doc, data_nascimento: c.nascimento };
  if (tipo === "entregador") {
    const bicicleta = c.veiculo === "BICICLETA";
    return {
      tipo,
      ...comum,
      cpf_cnpj: doc,
      data_nascimento: c.nascimento,
      tipo_veiculo: c.veiculo,
      placa: bicicleta ? null : placa,
      cnh: bicicleta ? null : cnh,
    };
  }
  return {
    tipo,
    ...comum,
    cpf_cnpj: doc,
    razao_social: c.razaoSocial.trim(),
    endereco: {
      cep,
      logradouro: c.logradouro.trim(),
      numero: c.numero.trim(),
      complemento: c.complemento.trim() || null,
      bairro: c.bairro.trim(),
      cidade: c.cidade.trim(),
      uf: c.uf.trim().toUpperCase(),
    },
  };
}

export function Cadastro() {
  const { usuario } = useSessao();
  const [params] = useSearchParams();
  const inicial = TIPOS.find((t) => t.valor === params.get("tipo"))?.valor ?? "cliente";
  const [tipo, setTipo] = useState<TipoConta>(inicial);
  const [c, setC] = useState<Campos>(vazio);
  const [problemas, setProblemas] = useState<string[]>([]);
  const [erro, setErro] = useState<ErroCadastro | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [criada, setCriada] = useState<TipoConta | null>(null);
  const [buscandoCep, setBuscandoCep] = useState(false);
  const campo = <K extends keyof Campos>(k: K, v: Campos[K]) => setC((x) => ({ ...x, [k]: v }));

  if (!loginPelaIdentidade()) {
    return (
      <section className="cartao cartao--estreito">
        <h1>Criar conta</h1>
        <p className="mudo">O cadastro é feito na Identidade (Eq. 1). Neste modo de demonstração, entre com qualquer e-mail.</p>
        <Link to="/entrar" className="botao">Entrar</Link>
      </section>
    );
  }

  if (usuario) {
    return (
      <section className="cartao cartao--estreito">
        <h1>Criar conta</h1>
        <p className="mudo">Você já entrou como {usuario.nome}. Para criar outra conta, saia desta primeiro.</p>
      </section>
    );
  }

  if (criada) {
    const t = TIPOS.find((x) => x.valor === criada)!;
    return (
      <section className="cartao cartao--estreito">
        <h1>Conta criada</h1>
        <p>Sua conta de {t.rotulo.toLowerCase()} já está ativa. Entre com o e-mail e a senha que você acabou de cadastrar.</p>
        <button type="button" className="botao" onClick={() => void iniciarLogin(t.destino)}>
          Entrar
        </button>
      </section>
    );
  }

  async function completarPeloCep() {
    if (c.cep.replace(/\D/g, "").length !== 8) return;
    setBuscandoCep(true);
    const achado = await buscarCep(c.cep);
    setBuscandoCep(false);
    if (!achado) return;
    // Só preenche o que veio; o que a pessoa já digitou em rua e bairro fica, se o CEP não trouxer.
    setC((x) => ({
      ...x,
      logradouro: achado.logradouro || x.logradouro,
      bairro: achado.bairro || x.bairro,
      cidade: achado.cidade,
      uf: achado.uf,
    }));
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const dados = montar(tipo, c);
    if (Array.isArray(dados)) {
      setProblemas(dados);
      return;
    }
    setProblemas([]);
    setEnviando(true);
    try {
      await cadastrarConta(dados);
      // A senha e os documentos saem da memória da página assim que o cadastro termina.
      setC(vazio);
      setCriada(tipo);
    } catch (err) {
      setErro(err instanceof ErroCadastro ? err : new ErroCadastro("Não foi possível criar a conta.", 0, true));
    } finally {
      setEnviando(false);
    }
  }

  const doc = tipo === "loja" ? "CNPJ" : "CPF";

  return (
    <form className="cartao cartao--estreito form" onSubmit={enviar} noValidate>
      <h1>Criar conta</h1>
      <div className="acoes" role="group" aria-label="Tipo de conta">
        {TIPOS.map((t) => (
          <button
            key={t.valor}
            type="button"
            aria-pressed={tipo === t.valor}
            className={tipo === t.valor ? "botao botao--pequeno" : "botao botao--pequeno botao--contorno"}
            onClick={() => {
              setTipo(t.valor);
              setProblemas([]);
              setErro(null);
            }}
          >
            {t.rotulo}
          </button>
        ))}
      </div>
      <p className="mudo">{TIPOS.find((t) => t.valor === tipo)!.texto}</p>

      <label htmlFor="nome">{tipo === "loja" ? "Nome da loja" : "Nome completo"}</label>
      <input id="nome" required autoComplete={tipo === "loja" ? "organization" : "name"} value={c.nome} onChange={(e) => campo("nome", e.target.value)} />

      <label htmlFor="documento">{doc}</label>
      <input
        id="documento"
        required
        autoComplete="off"
        placeholder={tipo === "loja" ? "00.000.000/0000-00" : "000.000.000-00"}
        value={c.documento}
        onChange={(e) => campo("documento", e.target.value)}
      />

      {tipo === "loja" ? (
        <>
          <label htmlFor="razao">Razão social</label>
          <input id="razao" required value={c.razaoSocial} onChange={(e) => campo("razaoSocial", e.target.value)} />
        </>
      ) : (
        <>
          <label htmlFor="nascimento">Data de nascimento</label>
          <input id="nascimento" type="date" required autoComplete="bday" value={c.nascimento} onChange={(e) => campo("nascimento", e.target.value)} />
        </>
      )}

      <label htmlFor="email">E-mail</label>
      <input id="email" type="email" required autoComplete="email" value={c.email} onChange={(e) => campo("email", e.target.value)} />
      <label htmlFor="telefone">Telefone (com DDD)</label>
      <input id="telefone" type="tel" required autoComplete="tel" placeholder="87999990000" value={c.telefone} onChange={(e) => campo("telefone", e.target.value)} />

      {tipo === "loja" ? (
        <>
          <label htmlFor="cep">CEP</label>
          <input
            id="cep"
            required
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="55290-000"
            value={c.cep}
            onChange={(e) => campo("cep", e.target.value)}
            onBlur={() => void completarPeloCep()}
          />
          {buscandoCep ? <p className="mudo">Buscando o endereço pelo CEP…</p> : null}
          <div className="par">
            <div>
              <label htmlFor="logradouro">Rua</label>
              <input id="logradouro" required autoComplete="address-line1" value={c.logradouro} onChange={(e) => campo("logradouro", e.target.value)} />
            </div>
            <div>
              <label htmlFor="numero">Número</label>
              <input id="numero" required value={c.numero} onChange={(e) => campo("numero", e.target.value)} />
            </div>
          </div>
          <div className="par">
            <div>
              <label htmlFor="bairro">Bairro</label>
              <input id="bairro" required value={c.bairro} onChange={(e) => campo("bairro", e.target.value)} />
            </div>
            <div>
              <label htmlFor="complemento">Complemento (opcional)</label>
              <input id="complemento" autoComplete="address-line2" value={c.complemento} onChange={(e) => campo("complemento", e.target.value)} />
            </div>
          </div>
          <div className="par">
            <div>
              <label htmlFor="cidade">Cidade</label>
              <input id="cidade" required autoComplete="address-level2" value={c.cidade} onChange={(e) => campo("cidade", e.target.value)} />
            </div>
            <div>
              <label htmlFor="uf">UF</label>
              <input id="uf" required maxLength={2} autoComplete="address-level1" value={c.uf} onChange={(e) => campo("uf", e.target.value)} />
            </div>
          </div>
        </>
      ) : null}

      {tipo === "entregador" ? (
        <>
          <label htmlFor="veiculo">Veículo</label>
          <select id="veiculo" value={c.veiculo} onChange={(e) => campo("veiculo", e.target.value as TipoVeiculo)}>
            {VEICULOS.map((v) => (
              <option key={v.valor} value={v.valor}>{v.rotulo}</option>
            ))}
          </select>
          {c.veiculo === "BICICLETA" ? (
            <p className="mudo">De bicicleta não precisa de placa nem de CNH.</p>
          ) : (
            <div className="par">
              <div>
                <label htmlFor="placa">Placa</label>
                <input id="placa" required placeholder="ABC1D23" value={c.placa} onChange={(e) => campo("placa", e.target.value)} />
              </div>
              <div>
                <label htmlFor="cnh">CNH</label>
                <input id="cnh" required inputMode="numeric" autoComplete="off" value={c.cnh} onChange={(e) => campo("cnh", e.target.value)} />
              </div>
            </div>
          )}
        </>
      ) : null}

      <div className="par">
        <div>
          <label htmlFor="senha">Senha</label>
          <input id="senha" type="password" required autoComplete="new-password" value={c.senha} onChange={(e) => campo("senha", e.target.value)} />
        </div>
        <div>
          <label htmlFor="confirmacao">Repita a senha</label>
          <input id="confirmacao" type="password" required autoComplete="new-password" value={c.confirmacao} onChange={(e) => campo("confirmacao", e.target.value)} />
        </div>
      </div>

      {problemas.length ? (
        <ul className="erro" role="alert">
          {problemas.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      {erro ? <p className="erro" role="alert">{erro.message}</p> : null}

      <button type="submit" className="botao" disabled={enviando}>
        {enviando ? "Criando a conta…" : erro?.podeRepetir ? "Tentar de novo" : "Criar conta"}
      </button>
      <p className="mudo">
        Os dados vão direto para a Identidade da plataforma (Eq. 1). O Zeppel não guarda documentos nem senha.
      </p>
      <p className="mudo">
        Já tem conta? <Link to="/entrar">Entrar</Link>
      </p>
    </form>
  );
}
