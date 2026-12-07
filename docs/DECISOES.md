# Decisões de integração do Zeppel

O Zeppel é o front único da plataforma de delivery. Ele integra os serviços das cinco equipes, e cada equipe publica o seu de forma independente:

| Equipe | Serviços | Onde está |
|---|---|---|
| 1 Identidade | Auth, Perfis, RBAC | Render |
| 2 Catálogo | Busca, Restaurantes, Cardápio | Render |
| 3 Checkout | Pedidos | sem deploy, em mock |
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

**Por quê:** as equipes entregam em ritmos diferentes. O front não fica parado esperando a equipe mais lenta, e a demonstração não cai se um serviço sair do ar. O Checkout (Eq. 3) continua em mock porque não tem deploy publicado.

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
| Pagamento | `Idempotency-Key: pedido-<id>` |
| Despacho | a Logística aceita um despacho por `pedidoId` |
| Cadastro | `Idempotency-Key` gerada a partir de um resumo SHA-256 dos dados sem a senha: os mesmos dados geram a mesma chave, e dados diferentes geram outra |

**Por quê:** numa rede, um timeout não quer dizer que a operação falhou. Pode ser que só a resposta tenha se perdido. Repetir sem uma chave cobraria duas vezes ou criaria duas contas. Com a chave, tentar de novo é sempre seguro: o servidor devolve o resultado anterior ou retoma de onde parou. O Perfis, por exemplo, grava o perfil antes de criar a credencial e o papel, e retoma o cadastro quando recebe a mesma chave.

**Custo:** cada servidor precisa guardar as chaves. No cadastro, mudar os dados depois de uma falha gera uma chave nova.

## 7. Limite de tempo e degradação controlada

**Decisão:**
- Toda chamada tem um limite de 60 segundos. O valor cobre o tempo que o Render gratuito leva para acordar.
- Quando um serviço secundário falha, o fluxo principal continua:

| Falha | O que acontece |
|---|---|
| A Logística não calcula o frete | vale a taxa da loja |
| A Logística não aceita o despacho | o rastreio passa a ser simulado |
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

## Limitações conhecidas

- **Checkout (Eq. 3):** sem deploy. Por isso o Zeppel registra o pedido no mock e pede o despacho à Logística, papel que seria do Checkout.
- **Render gratuito:** os serviços dormem, e a primeira chamada pode levar até um minuto.
- **Sessão no `localStorage`:** ver a decisão 4.
