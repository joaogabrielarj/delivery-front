// Cadastro de conta na Identidade (Eq. 1): POST /clientes, /lojas e /entregadores do Perfis.
// As rotas são públicas e o Perfis libera o CORS para o domínio do Zeppel, então o navegador chama
// direto, sem passar pelo gateway. O Zeppel só repassa os dados: não grava documento nem senha em
// lugar nenhum (nem no localStorage), e o login continua sendo na página do Auth.
//
// Idempotência: o Perfis grava o perfil antes de criar a credencial no Auth e o papel no RBAC. Se uma
// dessas etapas falhar (503) ou a resposta se perder (timeout, queda de rede), repetir com a MESMA
// Idempotency-Key retoma o cadastro em vez de criar outro. Com dados diferentes, a chave tem que ser
// outra (o Perfis responde 409). Por isso a chave sai de um resumo SHA-256 dos dados sem a senha,
// a mesma regra do Perfis (core/provisionamento.py): mesmos dados, mesma chave.
import { PERFIS } from "./identidade";

export type TipoConta = "cliente" | "loja" | "entregador";
export type TipoVeiculo = "BICICLETA" | "MOTO" | "CARRO";

export interface EnderecoCadastro {
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  cidade: string;
  uf: string;
}

interface Comum {
  nome: string;
  email: string;
  senha: string;
  telefone: string;
}

export type DadosCadastro =
  | ({ tipo: "cliente"; cpf: string; data_nascimento: string } & Comum)
  | ({ tipo: "loja"; cpf_cnpj: string; razao_social: string; endereco: EnderecoCadastro } & Comum)
  | ({
      tipo: "entregador";
      cpf_cnpj: string;
      data_nascimento: string;
      tipo_veiculo: TipoVeiculo;
      placa: string | null;
      cnh: string | null;
    } & Comum);

const ROTA: Record<TipoConta, string> = { cliente: "/clientes", loja: "/lojas", entregador: "/entregadores" };

// O Render dorme sem uso e pode levar mais de um minuto para acordar.
const TEMPO_LIMITE_MS = 90_000;

export class ErroCadastro extends Error {
  status: number;
  /** true quando vale tentar de novo com os mesmos dados (o cadastro é retomado, não duplicado). */
  podeRepetir: boolean;
  constructor(mensagem: string, status: number, podeRepetir = false) {
    super(mensagem);
    this.status = status;
    this.podeRepetir = podeRepetir;
  }
}

// Nomes dos campos do Perfis como aparecem no formulário, para as mensagens de validação (422).
const CAMPOS: Record<string, string> = {
  nome: "Nome",
  cpf: "CPF",
  cpf_cnpj: "Documento",
  data_nascimento: "Data de nascimento",
  email: "E-mail",
  senha: "Senha",
  telefone: "Telefone",
  razao_social: "Razão social",
  placa: "Placa",
  cnh: "CNH",
  tipo_veiculo: "Veículo",
  "endereco.cep": "CEP",
  "endereco.logradouro": "Rua",
  "endereco.numero": "Número",
  "endereco.bairro": "Bairro",
  "endereco.cidade": "Cidade",
  "endereco.uf": "UF",
};

/** "cpf: CPF inválido; endereco.uf: UF inválida" -> "CPF: CPF inválido. UF: UF inválida." */
function traduzirValidacao(mensagem: string): string {
  return mensagem
    .split("; ")
    .map((parte) => {
      const i = parte.indexOf(": ");
      if (i < 0) return parte;
      const campo = parte.slice(0, i);
      return `${CAMPOS[campo] ?? campo}: ${parte.slice(i + 2)}`;
    })
    .join(". ");
}

async function resumo(texto: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Resumo dos dados -> chave. Só em memória: some ao recarregar a página, e nada de documento fica salvo.
const chaves = new Map<string, string>();

async function chaveDe(dados: DadosCadastro): Promise<string> {
  const semSenha: Record<string, unknown> = { ...dados };
  delete semSenha.senha;
  const id = await resumo(JSON.stringify(semSenha));
  let chave = chaves.get(id);
  if (!chave) {
    chave = crypto.randomUUID();
    chaves.set(id, chave);
  }
  return chave;
}

/** Cria a conta no Perfis. Repetir com os mesmos dados é seguro: o Perfis retoma o mesmo cadastro. */
export async function cadastrarConta(dados: DadosCadastro): Promise<void> {
  const { tipo, ...corpo } = dados;
  const chave = await chaveDe(dados);
  const controle = new AbortController();
  const limite = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
  let resp: Response;
  try {
    resp = await fetch(`${PERFIS}${ROTA[tipo]}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": chave },
      body: JSON.stringify(corpo),
      signal: controle.signal,
    });
  } catch {
    // Sem resposta não dá para saber se o Perfis gravou: repetir com a mesma chave resolve os dois casos.
    throw new ErroCadastro(
      controle.signal.aborted
        ? "A Identidade demorou demais para responder (o serviço pode estar acordando). Tente de novo: o cadastro continua de onde parou."
        : "Não foi possível falar com a Identidade. Confira a conexão e tente de novo.",
      0,
      true,
    );
  } finally {
    clearTimeout(limite);
  }
  if (resp.ok) return;

  const resposta = (await resp.json().catch(() => ({}))) as { mensagem?: string };
  const mensagem = resposta.mensagem ?? "";
  if (resp.status === 422) {
    throw new ErroCadastro(traduzirValidacao(mensagem) || "Confira os dados do formulário.", 422);
  }
  if (resp.status === 409) {
    // Dado único repetido (documento, e-mail, placa) ou a mesma chave com outros dados.
    throw new ErroCadastro(mensagem || "Já existe uma conta com esses dados.", 409);
  }
  if (resp.status >= 500) {
    throw new ErroCadastro("A Identidade está instável agora. Tente de novo em instantes: o cadastro continua de onde parou.", resp.status, true);
  }
  throw new ErroCadastro(mensagem || "A Identidade recusou o cadastro.", resp.status);
}

export interface EnderecoDoCep {
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
}

/** Endereço pelo CEP (consulta pública do Perfis). null se não achar; o formulário segue manual. */
export async function buscarCep(cep: string): Promise<EnderecoDoCep | null> {
  const so = cep.replace(/\D/g, "");
  if (so.length !== 8) return null;
  try {
    const resp = await fetch(`${PERFIS}/enderecos/cep/${so}`, { signal: AbortSignal.timeout(15_000) });
    if (!resp.ok) return null;
    const r = (await resp.json()) as { logradouro: string | null; bairro: string | null; cidade: string; uf: string };
    // Em cidades com CEP único, rua e bairro vêm vazios e a pessoa digita.
    return { logradouro: r.logradouro ?? "", bairro: r.bairro ?? "", cidade: r.cidade, uf: r.uf };
  } catch {
    return null;
  }
}
