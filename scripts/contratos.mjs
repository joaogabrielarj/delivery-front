// Teste de contrato: confere, no OpenAPI que cada equipe publica, as rotas que o Zeppel chama e os
// campos que a camada src/api envia e lê. Se uma equipe renomear um campo, tirar uma rota ou passar
// a exigir um campo que o Zeppel não manda, este teste falha antes de a tela quebrar.
//
// Para cada operação:
// - a rota existe com o método (o nome do parâmetro do caminho não importa);
// - envia: todo campo que o Zeppel manda existe no corpo, e todo campo obrigatório é mandado;
// - le: todo campo que o Zeppel lê existe na resposta de sucesso ("itens[].campo" entra em listas).
//
// Uso: node scripts/contratos.mjs

import { appendFileSync } from "node:fs";

const LIMITE_MS = 120_000;

// Campos que o Zeppel manda e lê, tirados dos tipos de src/api (index.ts e types.ts).
const DADOS_RESTAURANTE = [
  "restauranteNome", "restauranteDesc", "categoriaRestaurante", "logradouro", "numero", "complemento", "bairro",
  "cidade", "estado", "cep", "restauranteTelefone", "taxaEntrega", "pedidoMinimo", "tempoEstimadoMin",
  "tempoEstimadoMax", "urlImagem",
];
const DADOS_PRODUTO = ["nome", "descricao", "preco", "disponivel", "urlImagem", "categoria"];
const ENTREGA = [
  "id", "pedidoId", "status", "distanciaMetros", "freteCentavos", "latitudeOrigem", "longitudeOrigem",
  "latitudeDestino", "longitudeDestino",
];

const CONTRATOS = [
  {
    equipe: "1 Identidade", servico: "Auth", doc: "https://identidade-auth-staging.onrender.com/openapi.json",
    operacoes: [
      { metodo: "GET", caminho: "/v1/oauth/autorizar" },
      { metodo: "POST", caminho: "/v1/oauth/tokens" },
      { metodo: "POST", caminho: "/v1/oauth/revogar" },
    ],
  },
  {
    equipe: "1 Identidade", servico: "Perfis", doc: "https://identidade-perfis-staging.onrender.com/openapi.json",
    operacoes: [
      { metodo: "POST", caminho: "/clientes" },
      { metodo: "POST", caminho: "/lojas" },
      { metodo: "POST", caminho: "/entregadores" },
      { metodo: "GET", caminho: "/clientes/{id}" },
      { metodo: "GET", caminho: "/lojas/{id}/perfil" },
      { metodo: "GET", caminho: "/entregadores/{id}" },
      { metodo: "GET", caminho: "/enderecos/cep/{cep}" },
    ],
  },
  {
    equipe: "2 Catálogo", servico: "Busca", doc: "https://catalogo-busca.onrender.com/v3/api-docs",
    operacoes: [
      {
        metodo: "GET", caminho: "/api/busca/restaurantes",
        le: ["conteudo[].restauranteId", "conteudo[].restauranteNome", "conteudo[].categoriaRestaurante",
          "conteudo[].statusRestaurante", "conteudo[].taxaEntrega", "conteudo[].pedidoMinimo",
          "conteudo[].tempoEstimadoMin", "conteudo[].tempoEstimadoMax", "conteudo[].abertoAgora"],
      },
    ],
  },
  {
    equipe: "2 Catálogo", servico: "Restaurantes", doc: "https://catalogo-restaurantes.onrender.com/v3/api-docs",
    operacoes: [
      {
        metodo: "GET", caminho: "/api/restaurantes/{id}",
        le: ["restauranteId", "restauranteNome", "ownerUserId", "statusRestaurante", "abertoAgora", "taxaEntrega",
          "logradouro", "numero", "bairro", "cidade", "estado"],
      },
      { metodo: "GET", caminho: "/api/restaurantes", le: ["[].restauranteId", "[].ownerUserId"] },
      { metodo: "POST", caminho: "/api/restaurantes", envia: DADOS_RESTAURANTE },
      { metodo: "PUT", caminho: "/api/restaurantes/{id}", envia: DADOS_RESTAURANTE },
      { metodo: "PATCH", caminho: "/api/restaurantes/{id}/status", envia: ["statusRestaurante"] },
      { metodo: "PUT", caminho: "/api/restaurantes/{id}/horarios", envia: ["horarios"] },
    ],
  },
  {
    equipe: "2 Catálogo", servico: "Cardápio", doc: "https://catalogo-cardapio.onrender.com/v3/api-docs",
    operacoes: [
      {
        metodo: "GET", caminho: "/api/restaurantes/{id}/cardapio",
        le: ["[].id", "[].nome", "[].descricao", "[].preco", "[].disponivel", "[].categoria", "[].restauranteId"],
      },
      { metodo: "POST", caminho: "/api/restaurantes/{id}/cardapio", envia: DADOS_PRODUTO },
      { metodo: "PUT", caminho: "/api/produtos/{id}", envia: DADOS_PRODUTO },
      { metodo: "PATCH", caminho: "/api/produtos/{id}/disponibilidade", envia: ["disponivel"] },
      { metodo: "DELETE", caminho: "/api/produtos/{id}" },
    ],
  },
  {
    equipe: "4 Logística", servico: "Despacho", doc: "https://logistica-despacho.onrender.com/v3/api-docs",
    operacoes: [
      {
        metodo: "POST", caminho: "/api/v1/fretes/calcular",
        envia: ["restauranteId", "enderecoOrigem", "enderecoDestino"], le: ["distanciaMetros", "freteCentavos"],
      },
      {
        metodo: "POST", caminho: "/api/v1/despachos",
        envia: ["pedidoId", "clienteId", "restauranteId", "enderecoOrigem", "enderecoDestino"],
      },
      {
        metodo: "GET", caminho: "/api/v1/despachos/rastreio",
        le: ["status", "statusPedido", "entregadorNome", "distanciaRestanteMetros", "progresso", "etaMin"],
      },
      { metodo: "GET", caminho: "/api/v1/despachos/atual", le: ENTREGA },
      { metodo: "PATCH", caminho: "/api/v1/despachos/{id}/status", envia: ["status"], le: ENTREGA },
    ],
  },
  {
    equipe: "4 Logística", servico: "Frota", doc: "https://logistica-frota.onrender.com/v3/api-docs",
    operacoes: [
      { metodo: "GET", caminho: "/api/v1/entregadores/{id}", le: ["id", "nome", "veiculo", "placa", "status"] },
      { metodo: "PATCH", caminho: "/api/v1/entregadores/{id}/status", envia: ["status"] },
    ],
  },
  {
    equipe: "4 Logística", servico: "Tracking", doc: "https://logistica-tracking.onrender.com/v3/api-docs",
    operacoes: [{ metodo: "POST", caminho: "/api/v1/entregas/{id}/localizacoes", envia: ["latitude", "longitude"] }],
  },
  {
    // O Zeppel não chama o Pedidos real; quem chama é o nosso Pagamentos, que procura o pedido também lá.
    equipe: "3 Checkout", servico: "Pedidos", doc: "https://pedidos-s7yv.onrender.com/v3/api-docs",
    operacoes: [{ metodo: "GET", caminho: "/pedidos/{id}" }],
  },
];

// ---------- leitura do OpenAPI ----------

const semNomeDeParametro = (caminho) => caminho.replace(/\{[^}]+\}/g, "{}");

function resolver(doc, schema, visto = new Set()) {
  if (!schema || typeof schema !== "object") return {};
  if (schema.$ref) {
    if (visto.has(schema.$ref)) return {};
    const alvo = schema.$ref.replace(/^#\//, "").split("/").reduce((o, k) => o?.[k], doc);
    return resolver(doc, alvo, new Set([...visto, schema.$ref]));
  }
  const partes = [...(schema.allOf ?? []), ...(schema.oneOf ?? []), ...(schema.anyOf ?? [])];
  if (partes.length === 0) return schema;
  // Junta as partes: anyOf [X, null] vira X; allOf soma as propriedades.
  const junto = { ...schema, properties: { ...(schema.properties ?? {}) }, required: [...(schema.required ?? [])] };
  for (const parte of partes.map((p) => resolver(doc, p, visto))) {
    if (parte.type === "null") continue;
    if (parte.type === "array" || parte.items) Object.assign(junto, { type: "array", items: parte.items });
    Object.assign(junto.properties, parte.properties ?? {});
    if (schema.allOf?.length) junto.required.push(...(parte.required ?? []));
    if (parte.additionalProperties !== undefined) junto.additionalProperties = parte.additionalProperties;
  }
  return junto;
}

const conteudoJson = (bloco) => {
  const tipos = Object.entries(bloco?.content ?? {});
  return (tipos.find(([t]) => t.includes("json")) ?? tipos[0])?.[1]?.schema;
};

/** Segue "conteudo[].campo" no schema; devolve null quando não existe. */
function campoExiste(doc, schema, campo) {
  let atual = resolver(doc, schema);
  for (const pedaco of campo.split(".")) {
    const lista = pedaco.endsWith("[]");
    const nome = lista ? pedaco.slice(0, -2) : pedaco;
    if (nome) {
      const prop = atual.properties?.[nome];
      if (!prop) return false;
      atual = resolver(doc, prop);
    }
    if (lista) {
      if (!atual.items) return false;
      atual = resolver(doc, atual.items);
    }
  }
  return true;
}

function conferir(doc, op) {
  const problemas = [];
  const chave = semNomeDeParametro(op.caminho);
  const rota = Object.entries(doc.paths ?? {}).find(([p]) => semNomeDeParametro(p) === chave)?.[1];
  const operacao = rota?.[op.metodo.toLowerCase()];
  if (!operacao) return [`rota ${op.metodo} ${op.caminho} não existe`];

  if (op.envia) {
    const corpo = resolver(doc, conteudoJson(operacao.requestBody));
    const props = corpo.properties ?? {};
    if (Object.keys(props).length === 0 && corpo.additionalProperties === undefined) {
      problemas.push("o corpo não está descrito no OpenAPI");
    } else {
      for (const c of op.envia) if (!(c in props) && corpo.additionalProperties !== true) problemas.push(`não aceita o campo enviado "${c}"`);
      for (const c of corpo.required ?? []) if (!op.envia.includes(c)) problemas.push(`exige "${c}", que o Zeppel não manda`);
    }
  }
  if (op.le) {
    const sucesso = Object.entries(operacao.responses ?? {}).find(([s, r]) => /^2/.test(s) && conteudoJson(r));
    if (!sucesso) problemas.push("a resposta de sucesso não está descrita no OpenAPI");
    else for (const c of op.le) if (!campoExiste(doc, conteudoJson(sucesso[1]), c)) problemas.push(`a resposta não traz "${c}"`);
  }
  return problemas;
}

async function baixar(url) {
  // Uma nova tentativa: a primeira pode só ter acordado o serviço no Render.
  for (let tentativa = 1; ; tentativa++) {
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(LIMITE_MS) });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } catch (erro) {
      if (tentativa >= 2) throw erro;
    }
  }
}

// ---------- execução ----------

const resultados = await Promise.all(
  CONTRATOS.map(async (c) => {
    try {
      const doc = await baixar(c.doc);
      return { ...c, falhas: c.operacoes.flatMap((op) => conferir(doc, op).map((p) => `${op.metodo} ${op.caminho}: ${p}`)) };
    } catch (erro) {
      return { ...c, falhas: [`OpenAPI indisponível (${erro instanceof Error ? erro.message : erro})`] };
    }
  }),
);

const total = resultados.reduce((n, r) => n + r.operacoes.length, 0);
const comFalha = resultados.filter((r) => r.falhas.length > 0);
const resumo = [
  `### Contratos: ${resultados.length - comFalha.length} de ${resultados.length} serviços batem (${total} operações)`,
  "",
  "| | Equipe | Serviço | Operações | Divergências |",
  "|---|---|---|---|---|",
  ...resultados.map(
    (r) => `| ${r.falhas.length ? "🔴" : "🟢"} | ${r.equipe} | ${r.servico} | ${r.operacoes.length} | ${r.falhas.join("<br>") || "nenhuma"} |`,
  ),
  "",
].join("\n");

console.log(resumo);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, resumo + "\n");
if (comFalha.length > 0) process.exit(1);
