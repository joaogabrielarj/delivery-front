// Monitor externo: consulta a saúde dos 12 serviços que o Zeppel usa, pelo mesmo caminho das telas
// (gateway, mesmo domínio ou direto), e falha se algum estiver fora. Roda agendado no GitHub Actions
// (.github/workflows/integracao.yml): cada execução fica no histórico do Actions, e uma falha manda
// e-mail. A lista espelha servicosMonitorados() em src/api/index.ts.
//
// Uso: node scripts/saude.mjs [URL do Zeppel]

import { appendFileSync } from "node:fs";

const ZEPPEL = (process.argv[2] ?? "https://financeiro-eq5.179.236.226.77.sslip.io").replace(/\/$/, "");
const AUTH = "https://identidade-auth-staging.onrender.com";
const PERFIS = "https://identidade-perfis-staging.onrender.com";

// O Render gratuito leva até ~80 s para acordar um serviço.
const LIMITE_MS = 120_000;

const SERVICOS = [
  { equipe: "1 Identidade", servico: "Auth", caminho: "direto", url: `${AUTH}/health` },
  { equipe: "1 Identidade", servico: "Perfis", caminho: "direto", url: `${PERFIS}/health/db` },
  { equipe: "2 Catálogo", servico: "Busca", caminho: "gateway", url: `${ZEPPEL}/api/catalogo/busca/actuator/health` },
  { equipe: "2 Catálogo", servico: "Restaurantes", caminho: "gateway", url: `${ZEPPEL}/api/catalogo/restaurantes/actuator/health` },
  { equipe: "2 Catálogo", servico: "Cardápio", caminho: "gateway", url: `${ZEPPEL}/api/catalogo/cardapio/actuator/health` },
  { equipe: "3 Checkout", servico: "Pedidos (mock)", caminho: "mesmo domínio", url: `${ZEPPEL}/api/pedidos/pedidos/verificacao-status`, aceita404: true },
  { equipe: "4 Logística", servico: "Despacho", caminho: "gateway", url: `${ZEPPEL}/api/logistica/despacho/saude` },
  { equipe: "4 Logística", servico: "Frota", caminho: "gateway", url: `${ZEPPEL}/api/logistica/frota/saude` },
  { equipe: "4 Logística", servico: "Tracking", caminho: "gateway", url: `${ZEPPEL}/api/logistica/tracking/saude` },
  { equipe: "5 Financeiro", servico: "Pagamentos", caminho: "mesmo domínio", url: `${ZEPPEL}/pagamentos/saude/pronto` },
  { equipe: "5 Financeiro", servico: "Avaliações", caminho: "mesmo domínio", url: `${ZEPPEL}/avaliacoes/saude/pronto` },
  { equipe: "5 Financeiro", servico: "Notificações", caminho: "mesmo domínio", url: `${ZEPPEL}/notificacoes/saude/pronto` },
];

/** Mesma regra da página /status: precisa ser JSON, e o corpo não pode dizer que o serviço ou o banco caiu. */
async function verificar(s) {
  const inicio = performance.now();
  const ms = () => Math.round(performance.now() - inicio);
  try {
    const resp = await fetch(s.url, { cache: "no-store", signal: AbortSignal.timeout(LIMITE_MS) });
    const tipo = resp.headers.get("content-type") ?? "";
    if (!tipo.includes("json")) return { ok: false, ms: ms(), detalhe: `HTTP ${resp.status}, a rota não chegou ao serviço` };
    const corpo = await resp.json().catch(() => ({}));
    const fora = ["DOWN", "erro", "error"].includes(String(corpo.status ?? "")) || corpo.banco === "DOWN";
    const ok = !fora && (resp.ok || (s.aceita404 === true && resp.status === 404));
    return { ok, ms: ms(), detalhe: ok ? `HTTP ${resp.status}` : `HTTP ${resp.status}${fora ? ", serviço ou banco fora" : ""}` };
  } catch (erro) {
    const tempo = erro instanceof Error && erro.name === "TimeoutError";
    return { ok: false, ms: ms(), detalhe: tempo ? `sem resposta em ${LIMITE_MS / 1000} s` : `sem conexão (${erro?.cause?.code ?? erro})` };
  }
}

const segundos = (ms) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

// Todos ao mesmo tempo. Quem falha tenta de novo uma vez: a primeira chamada pode só ter acordado o serviço.
const resultados = await Promise.all(
  SERVICOS.map(async (s) => {
    const primeira = await verificar(s);
    if (primeira.ok) return { ...s, ...primeira, tentativas: 1 };
    return { ...s, ...(await verificar(s)), tentativas: 2 };
  }),
);

const fora = resultados.filter((r) => !r.ok);
const linhas = resultados.map(
  (r) => `| ${r.ok ? "🟢" : "🔴"} | ${r.equipe} | ${r.servico} | ${r.caminho} | ${segundos(r.ms)} | ${r.detalhe}${r.tentativas > 1 ? " (2ª tentativa)" : ""} |`,
);
const resumo = [
  `### Saúde da integração: ${resultados.length - fora.length} de ${resultados.length} no ar`,
  "",
  "| | Equipe | Serviço | Caminho | Tempo | Resultado |",
  "|---|---|---|---|---|---|",
  ...linhas,
  "",
].join("\n");

console.log(resumo);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, resumo + "\n");
if (fora.length > 0) {
  console.error(`Fora do ar: ${fora.map((r) => `${r.servico} (Eq. ${r.equipe.split(" ")[0]})`).join(", ")}`);
  process.exit(1);
}
