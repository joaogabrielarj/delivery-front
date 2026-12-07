// Login real pela Identidade (Eq. 1): Authorization Code + PKCE na página de login hospedada pelo Auth.
// O Zeppel não recebe a senha: manda o navegador para o Auth, que volta para /oauth/callback com um
// código de uso único. Trocamos o código pelo access token (JWT RS256, 25 min) e buscamos o nome e o
// e-mail no Perfis. Com a sessão SSO do Auth ativa, a volta é imediata, sem digitar a senha de novo.
import type { Papel, Usuario } from "./types";

const env = import.meta.env as Record<string, string | undefined>;
export const AUTH = env.VITE_IDENTIDADE_AUTH_URL ?? "https://identidade-auth-staging.onrender.com";
// As rotas de cliente do Perfis não têm o prefixo /v1 (só /v1/perfis, que é do worker do Financeiro).
export const PERFIS = env.VITE_IDENTIDADE_PERFIS_URL ?? "https://identidade-perfis-staging.onrender.com";
const CLIENT_ID = env.VITE_OAUTH_CLIENT_ID ?? "delivery-app";
// Precisa estar cadastrado no Auth: o staging aceita http://localhost:5173/oauth/callback.
const redirectUri = () => env.VITE_OAUTH_REDIRECT_URI ?? `${window.location.origin}/oauth/callback`;

const CHAVE_PENDENTE = "zeppel.oauth";

export class ErroIdentidade extends Error {
  status: number;
  constructor(mensagem: string, status = 400) {
    super(mensagem);
    this.status = status;
  }
}

interface LoginPendente {
  verificador: string;
  state: string;
  voltar: string;
}

interface RespostaToken {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

function base64url(bytes: Uint8Array): string {
  let binario = "";
  for (const b of bytes) binario += String.fromCharCode(b);
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function aleatorio(tamanho: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(tamanho)));
}

async function desafioS256(verificador: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verificador));
  return base64url(new Uint8Array(hash));
}

function claimsDo(token: string): Record<string, unknown> {
  const parte = token.split(".")[1] ?? "";
  const json = atob(parte.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(parte.length / 4) * 4, "="));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (c) => c.charCodeAt(0)))) as Record<string, unknown>;
}

async function postForm<T>(caminho: string, campos: Record<string, string>): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(`${AUTH}${caminho}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(campos),
    });
  } catch {
    throw new ErroIdentidade("A Identidade não respondeu. Tente de novo em instantes.", 503);
  }
  const dados = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    const detalhe = String(dados.error_description ?? dados.mensagem ?? dados.detail ?? "");
    throw new ErroIdentidade(detalhe || "A Identidade recusou o login. Tente entrar de novo.", resp.status);
  }
  return dados as T;
}

/** Leva o navegador para a página de login da Identidade. */
export async function iniciarLogin(voltar = "/"): Promise<void> {
  const verificador = aleatorio(48);
  const state = aleatorio(16);
  const pendente: LoginPendente = { verificador, state, voltar: voltar.startsWith("/") ? voltar : "/" };
  sessionStorage.setItem(CHAVE_PENDENTE, JSON.stringify(pendente));
  const params = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    code_challenge: await desafioS256(verificador),
    code_challenge_method: "S256",
    state,
  });
  window.location.assign(`${AUTH}/v1/oauth/autorizar?${params}`);
}

const PAPEIS: Record<string, Exclude<Papel, "admin">> = { CLIENTE: "cliente", LOJA: "loja", ENTREGADOR: "entregador" };
const ROTULO_PAPEL: Record<Papel, string> = { cliente: "Cliente", loja: "Loja", entregador: "Entregador", admin: "Admin" };

// Loja e entregador não têm o perfil de cliente no Perfis: o nome sai do próprio token, se vier.
function nomeDoToken(claims: Record<string, unknown>, papel: Papel): { nome: string; email: string } {
  const email = typeof claims.email === "string" ? claims.email : "";
  const nome = typeof claims.name === "string" ? claims.name : email.split("@")[0] || ROTULO_PAPEL[papel];
  return { nome, email };
}

async function nomeEEmail(id: string, token: string): Promise<{ nome: string; email: string }> {
  try {
    const resp = await fetch(`${PERFIS}/clientes/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const perfil = (await resp.json()) as { nome?: string; email?: string };
      return { nome: perfil.nome ?? "Cliente", email: perfil.email ?? "" };
    }
  } catch {
    /* o nome é só para exibir: segue sem ele */
  }
  return { nome: "Cliente", email: "" };
}

async function trocarCodigo(busca: string): Promise<{ usuario: Usuario; voltar: string }> {
  const params = new URLSearchParams(busca);
  let pendente: LoginPendente | null = null;
  try {
    pendente = JSON.parse(sessionStorage.getItem(CHAVE_PENDENTE) ?? "null") as LoginPendente | null;
  } catch {
    pendente = null;
  }
  sessionStorage.removeItem(CHAVE_PENDENTE);
  if (params.get("error")) {
    throw new ErroIdentidade(params.get("error_description") ?? "O login foi cancelado.");
  }
  const codigo = params.get("code");
  if (!pendente || !codigo || params.get("state") !== pendente.state) {
    throw new ErroIdentidade("Não foi possível confirmar o login. Tente entrar de novo.");
  }
  const tokens = await postForm<RespostaToken>("/v1/oauth/tokens", {
    grant_type: "authorization_code",
    code: codigo,
    code_verifier: pendente.verificador,
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
  });
  const claims = claimsDo(tokens.access_token);
  // Cada conta da Eq. 1 tem um papel: o cliente compra, a loja cuida do restaurante (Catálogo)
  // e o entregador faz as entregas (Logística). O admin não tem área no Zeppel.
  const papel = PAPEIS[String(claims.role ?? "").toUpperCase()];
  if (!papel) {
    await revogar(tokens.refresh_token);
    throw new ErroIdentidade("O Zeppel atende contas de cliente, loja e entregador.", 403);
  }
  const id = String(claims.sub);
  const { nome, email } =
    papel === "cliente" ? await nomeEEmail(id, tokens.access_token) : nomeDoToken(claims, papel);
  return {
    usuario: {
      id,
      nome,
      email,
      papel,
      token: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiraEm: Date.now() + tokens.expires_in * 1000,
    },
    voltar: pendente.voltar,
  };
}

// O código vale uma vez só; o StrictMode roda o efeito da página de retorno duas vezes em desenvolvimento.
let emAndamento: { busca: string; resultado: Promise<{ usuario: Usuario; voltar: string }> } | null = null;

/** Conclui o login na volta do Auth (/oauth/callback). */
export function concluirLogin(busca: string): Promise<{ usuario: Usuario; voltar: string }> {
  if (emAndamento?.busca !== busca) emAndamento = { busca, resultado: trocarCodigo(busca) };
  return emAndamento.resultado;
}

async function revogar(refreshToken: string): Promise<void> {
  try {
    await postForm("/v1/oauth/revogar", { token: refreshToken, token_type_hint: "refresh_token" });
  } catch {
    /* sair continua valendo no Zeppel mesmo se a revogação falhar */
  }
}

/** Encerra a sessão na Identidade (revoga o refresh token e o access token da mesma sessão). */
export async function encerrarSessao(usuario: Usuario): Promise<void> {
  if (usuario.refreshToken) await revogar(usuario.refreshToken);
}

/** Token da Identidade vencido (ou a menos de 30 s de vencer). */
export function sessaoExpirada(usuario: Usuario): boolean {
  return usuario.expiraEm !== undefined && usuario.expiraEm - Date.now() < 30_000;
}
