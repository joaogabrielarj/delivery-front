# Decisões de integração do Zeppel

O Zeppel é o front único da plataforma de delivery. Ele integra os serviços das cinco equipes, e cada equipe publica o seu de forma independente:

| Equipe | Serviços | Onde está |
|---|---|---|
| 1 Identidade | Auth, Perfis, RBAC | Render |
| 2 Catálogo | Busca, Restaurantes, Cardápio | Render |
| 3 Checkout | Carrinho, Pedidos | Render; o Zeppel usa o mock |
| 4 Logística | Despacho, Frota, Tracking | Render |
| 5 Financeiro | Pagamentos, Avaliações | VPS, junto do Zeppel |

Este documento registra as decisões de integração e o motivo de cada uma, com o custo que ela traz.

```
navegador ──► Caddy (domínio do Zeppel)
               ├─ /                       → arquivos do Zeppel
               ├─ /pagamentos, /avaliacoes → Financeiro (Eq. 5), na mesma VPS
               ├─ /api/catalogo/...        → Render (Eq. 2)
               └─ /api/logistica/...       → Render (Eq. 4)
navegador ──► Auth e Perfis (Eq. 1), direto: eles liberam CORS para o domínio do Zeppel
```

## 1. Uma camada de API isola as telas dos contratos das equipes

**Decisão:** toda chamada passa por `src/api/index.ts`, com uma função por operação, e devolve os tipos do próprio Zeppel (`src/api/types.ts`). A tradução dos formatos de cada equipe acontece ali dentro:
- `snake_case` e `camelCase`;
- enums de categoria e de status;
- endereço em campos separados ou em texto.

**Por quê:** é uma camada anticorrupção. Quando uma equipe muda o contrato, a mudança fica em uma função, e nenhuma tela é alterada. É isso que permitiu trocar cada mock pela API real sem refazer as telas.

**Custo:** é uma camada a mais para manter, e uma regra nova de uma equipe só chega à tela quando alguém a traduz.

## 2. Mock ou real, equipe por equipe

**Decisão:** `VITE_MODE_<EQUIPE>=real` liga a API real de cada equipe separadamente. Sem a variável, a equipe roda em mock com o mesmo contrato.

**Por quê:** as equipes entregam em ritmos diferentes. O front não fica parado esperando a equipe mais lenta, e a demonstração não cai se um serviço sair do ar. O Checkout (Eq. 3) só publicou em 07/12, e o Zeppel continua no mock de Pedidos.

**Custo:** o mock pode divergir do serviço real. Por isso cada mock segue o contrato publicado pela equipe, e as diferenças viram issues para ela.

## 3. Gateway no mesmo domínio em vez de pedir CORS a cada equipe

**Decisão:** o Catálogo e a Logística só liberam CORS para `localhost` e para o próprio front. Por isso o Zeppel chama o próprio domínio em `/api/<equipe>/<serviço>/...`, e o Caddy repassa a chamada para o Render, com `handle_path` e o `Host` do destino. Em desenvolvimento, o proxy do Vite faz o mesmo papel.

**Por quê:**
- Para o navegador, a chamada é para o mesmo domínio, então o CORS deixa de ser um problema, sem depender da configuração de outra equipe.
- O endereço real de cada serviço fica em um lugar só, então a troca de URL não exige um novo build do front.
- É o padrão de API gateway ou BFF.

**Custo:** é um salto de rede a mais e um ponto a manter. A Eq. 1 já libera CORS para o domínio do Zeppel, então a Identidade é chamada direto.

## 4. Login com OAuth 2.0 Authorization Code + PKCE

**Decisão:** o login acontece na página do Auth (Eq. 1). O Zeppel gera o verificador PKCE e o `state`, recebe um código de uso único na volta e troca esse código pelo token.

**Por quê:**
- Um front no navegador não tem como guardar um segredo de cliente, e o PKCE resolve isso sem segredo.
- A senha nunca passa pelo Zeppel.
- O `state` impede que alguém injete um login forjado (CSRF).
- O token é um JWT RS256 de 25 minutos. O Financeiro valida a assinatura pela chave pública (JWKS) da Eq. 1, sem precisar consultar a Identidade a cada chamada.
- O papel no token (`CLIENTE`, `LOJA` ou `ENTREGADOR`) decide qual área do Zeppel a pessoa vê.

**Custo:** a sessão do Zeppel fica no `localStorage`. Se houvesse uma falha de XSS, um script poderia ler o token de lá. O risco é reduzido por três pontos: o token dura pouco, sair revoga a sessão no Auth, e o React escapa todo o conteúdo exibido. O passo seguinte seria guardar o refresh token num cookie `HttpOnly` através de um BFF.

## 5. Cadastro no Zeppel, login no Auth

**Decisão:** a tela `/cadastro` cria contas de cliente, loja e entregador direto no Perfis (`POST /clientes`, `/lojas` e `/entregadores`). Depois do cadastro, a pessoa entra pela página do Auth, como em qualquer login.

**Por quê:** criar uma conta é uma operação pública do Perfis. Já a verificação de senha continua toda com a Identidade. Assim o fluxo inteiro fica dentro do Zeppel sem enfraquecer o OAuth.

**Custo:** o formulário recebe a senha e os documentos no momento do cadastro. Para limitar isso:
- os dados vão por HTTPS direto para o Perfis;
- nada é gravado no navegador;
- o formulário é limpo assim que o cadastro termina.

## 6. Idempotência em toda escrita que pode ser repetida

**Decisão:**

| Operação | Como evita a duplicação |
|---|---|
| Pagamento | `Idempotency-Key: pedido-<id>-<meio>`, com o final e a validade do cartão; repetir sem mudar a sacola reaproveita o mesmo pedido, e `PEDIDO_JA_PAGO` devolve o pagamento já aprovado |
| Despacho | a Logística aceita um despacho por `pedidoId` |
| Cadastro | `Idempotency-Key` gerada a partir de um resumo SHA-256 dos dados sem a senha: os mesmos dados geram a mesma chave, e dados diferentes geram outra |

**Por quê:** numa rede, um timeout não quer dizer que a operação falhou. Pode ser que só a resposta tenha se perdido. Repetir sem uma chave cobraria duas vezes ou criaria duas contas. Com a chave, tentar de novo é sempre seguro: o servidor devolve o resultado anterior ou retoma de onde parou. O Perfis, por exemplo, grava o perfil antes de criar a credencial e o papel, e retoma o cadastro quando recebe a mesma chave.

**Custo:** cada servidor precisa guardar as chaves. No cadastro, mudar os dados depois de uma falha gera uma chave nova.

## 7. Limite de tempo e degradação controlada

**Decisão:**
- Toda chamada tem um limite de 90 segundos. O valor cobre o tempo que o Render gratuito leva para acordar: medimos cerca de 80 s na Logística.
- Quando um serviço secundário falha, o fluxo principal continua:

| Falha | O que acontece |
|---|---|
| A Logística não calcula o frete | vale a taxa da loja |
| A Logística não aceita o despacho | a tela mostra o motivo, como "nenhum entregador disponível", e tenta de novo a cada 15 s; a entrega nunca é simulada |
| O pedido de despacho falha | uma nova tentativa só acontece depois de 15 s |

**Por quê:** sem um limite de tempo, um serviço travado prende a tela para sempre. E um serviço que não é essencial para a compra não deve impedir a pessoa de comprar.

**Custo:** o resultado degradado precisa aparecer na tela, para não esconder o problema. O checkout diz quando o frete foi calculado pela Logística, e o rastreio mostra um aviso quando perde o contato com ela.

## 8. Formato de erro combinado pela turma

**Decisão:** as equipes respondem erros como `{"erro": true, "mensagem": "..."}`, e o Zeppel traduz cada status para uma ação:

| Status | O que o Zeppel faz |
|---|---|
| 401 | pede para entrar de novo |
| 403 | diz que a conta não pode fazer aquilo |
| 409 | diz que o dado já existe |
| 422 | mostra os campos errados com os nomes usados no formulário |
| 5xx e timeout | oferece "Tentar de novo" |

**Por quê:** com um formato único, o mesmo tratamento serve para todas as equipes, e a mensagem chega a quem usa sem tela de erro genérica.

## 9. Validação nos dois lados, com a do servidor como palavra final

**Decisão:** o cadastro confere no navegador as mesmas regras do Perfis: dígitos de CPF, CNPJ (inclusive com letras) e CNH, placa, idade mínima e tamanho da senha. A implementação foi comparada com as regras da Eq. 1 em 2,9 milhões de documentos gerados ao acaso, sem nenhuma diferença.

**Por quê:** o erro aparece no campo antes do envio, sem gastar uma chamada. Mesmo assim, o Perfis valida de novo, porque o que vem do navegador não é confiável.

## 10. Valores em centavos inteiros

**Decisão:** preços, frete e pagamento trafegam e são somados em centavos, como números inteiros.

**Por quê:** números de ponto flutuante não representam 0,10 exatamente, e as somas acabam errando centavos. Centavos inteiros são exatos e são o que o Catálogo, a Logística e o Pagamentos já usam.

## 11. Polling para acompanhar o pedido e a entrega

**Decisão:** a tela do pedido consulta o rastreio a cada 2 segundos, e a do entregador consulta a entrega a cada 4 segundos.

**Por quê:** é simples, funciona com qualquer serviço que já tenha um `GET`, e não exige que o navegador receba conexões.

**Custo:** gera requisições mesmo quando nada muda, e o atraso pode chegar ao intervalo do polling. A evolução seria SSE ou WebSocket, ou um serviço de notificações por eventos, como o que a Logística está montando.

## 12. Só o necessário sobre a pessoa

**Decisão:**
- A sessão guarda o id, o nome, o e-mail, o papel e os tokens.
- Documentos e senha não ficam no Zeppel.
- O endereço de entrega fica só no navegador da própria pessoa.

**Por quê:** é a minimização de dados da LGPD. O que o sistema não guarda não tem como vazar.

## 13. Página de status com a saúde de cada serviço

**Decisão:** a página `/status` consulta, ao mesmo tempo, o endpoint de saúde dos 12 serviços que o Zeppel usa:

| Equipe | Endpoint de saúde |
|---|---|
| 1 Identidade | `/health` |
| 2 Catálogo | `/actuator/health` |
| 4 Logística | `/saude` |
| 5 Financeiro | `/saude/pronto` |

Cada serviço é consultado pelo mesmo caminho que as telas usam (gateway, mesmo domínio ou direto). A página mostra se o serviço está no ar, o tempo de resposta e o motivo da falha, e também o commit do Zeppel que está publicado.

**Por quê:** é observabilidade do ponto de vista de quem consome os serviços. Se um serviço cair na hora da demo, a página aponta qual foi, em vez de mostrar só uma tela de erro. Abrir a página antes também acorda o Render. Como cada serviço é consultado pelo próprio caminho, um erro no gateway aparece aqui, e não só a queda do serviço.

**Custo:** a página mostra só o estado no momento da consulta. O histórico e o alerta ficam com o monitor agendado da decisão 15.

## 14. Deploy contínuo com uma chave que só implanta

**Decisão:** cada push na `main`:
1. passa por lint e build;
2. vira uma imagem no GHCR com o commit como tag;
3. entra no ar na VPS por SSH;
4. passa por um smoke test que confere `/versao.json` pelo domínio.

A chave SSH do GitHub fica presa a um script com `command=` no `authorized_keys`. Esse script troca só o contêiner do Zeppel, espera o healthcheck e volta para a versão anterior se a nova não ficar saudável. Os detalhes estão em [DEPLOY.md](DEPLOY.md).

**Por quê:**
- Deploy manual depende de quem lembra os comandos e é fácil de esquecer um passo.
- Cada versão no ar é um commit identificável, e voltar atrás é implantar outro commit.
- A chave restrita segue o menor privilégio: se ela vazar, quem a tiver só consegue implantar uma imagem já publicada.
- A VPS é dividida com outro projeto, por isso o deploy não toca em nada além do contêiner do Zeppel.

**Custo:** o Caddy de entrada e os serviços do Financeiro continuam com deploy manual, porque o pipeline de lá foi feito para uma VM exclusiva.

## 15. Monitor agendado e teste de contrato contra o OpenAPI das equipes

**Decisão:** o workflow `Integração` (`.github/workflows/integracao.yml`) roda a cada 30 minutos, fora do Zeppel:
- **saúde** (`scripts/saude.mjs`): a mesma consulta da página `/status`, nos 12 serviços e pelos mesmos caminhos. Quem falha tenta de novo uma vez, porque a primeira chamada pode só ter acordado o Render;
- **contratos** (`scripts/contratos.mjs`): baixa o OpenAPI que cada equipe publica e confere as 31 operações que o Zeppel usa. A rota precisa existir com o método; todo campo que o Zeppel manda precisa ser aceito, e todo campo obrigatório precisa ser mandado; todo campo que a camada `src/api` lê precisa estar na resposta.

Cada execução deixa uma tabela no resumo do Actions, e uma falha manda e-mail do GitHub.

**Por quê:**
- A página `/status` só mostra o agora, e só quando alguém a abre. O monitor guarda o histórico e avisa sozinho quando uma equipe cai.
- Os contratos eram conferidos à mão, lendo o Swagger de cada equipe. Se uma equipe renomear um campo ou passar a exigir um campo novo, o teste falha antes de a tela quebrar na demo.
- Os dois rodam sem dependência nenhuma (Node 22 puro) e sem mexer no app.

**Custo:** o teste confere o que a equipe declara no OpenAPI, não o que o serviço responde de fato; um OpenAPI desatualizado passa. O agendamento do GitHub pode atrasar alguns minutos, então o alerta não é imediato.

## Limitações conhecidas

- **Checkout (Eq. 3):** publicou em 07/12, perto da apresentação. O Zeppel continua registrando o pedido no mock e pedindo o despacho à Logística, papel que seria do Checkout. O Pagamentos procura o pedido no mock e no Checkout real, então o checkout da Eq. 3 também paga. Como no mock quem registra o valor é o próprio Zeppel, ele confere no Catálogo, antes de cobrar, se a loja está aberta, se os preços são os atuais e se o pedido mínimo foi atingido; com o Checkout real, essa conta seria do servidor.
- **Render gratuito:** os serviços dormem, e a primeira chamada pode levar cerca de 80 s. Abra a página `/status` antes de usar.
- **Sessão no `localStorage`:** ver a decisão 4.
