# Zeppel

Front-end da Plataforma de Delivery (Integração de Sistemas, UPE Garanhuns). Um app web responsivo, pensado primeiro para o celular, que cobre o fluxo completo: entrar, escolher restaurante, montar a sacola, pagar, acompanhar a entrega e avaliar.

## Rodar

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # confere tipos e gera dist/
```

## Telas

| Rota | O que faz | Equipe dona do back-end |
|---|---|---|
| `/` | Busca, categorias e lista de restaurantes | 2 (Catálogo) |
| `/restaurante/:id` | Cardápio e adicionar à sacola | 2 (Catálogo) |
| `/carrinho` | Sacola e pagamento (Pix ou cartão); cupom só no modo simulado | 3 (Checkout) e 5 (Pagamentos) |
| `/pedido/:id` | Etapas do pedido, rastreio e avaliação | 3, 4 (Logística) e 5 (Avaliações) |
| `/pedidos` | Histórico | 3 (Pedidos) |
| `/entrar` | Login | 1 (Identidade) |
| `/cadastro` | Criar conta de cliente, loja ou entregador | 1 (Identidade) |
| `/loja`, `/loja/:id/cardapio` | Restaurantes e cardápio da conta de loja | 2 (Catálogo) |
| `/entregador` | Fila, entrega atual e trajeto do entregador | 4 (Logística) |
| `/status` | Saúde de cada serviço integrado e versão no ar | todas |

As decisões de integração (gateway, OAuth, idempotência, limites de tempo, degradação) e o motivo de cada uma estão em [docs/DECISOES.md](docs/DECISOES.md).

## Mock e API real

Toda chamada passa por `src/api/index.ts`. Cada equipe pode estar em modo mock (dados de mentira, o padrão) ou real. Para ligar uma equipe, crie um arquivo `.env.local`:

```
VITE_MODE_FINANCEIRO=real
VITE_PAGAMENTOS_URL=http://localhost:8013
VITE_AVALIACOES_URL=http://localhost:8015
```

| Equipe | Variável de modo | URL |
|---|---|---|
| 1 Identidade | `VITE_MODE_IDENTIDADE` (`real` ou `local`) | `VITE_IDENTIDADE_AUTH_URL` e `VITE_IDENTIDADE_PERFIS_URL` (`real`, padrão: staging da Eq. 1); `VITE_IDENTIDADE_URL` (`local`) |
| 2 Catálogo | `VITE_MODE_CATALOGO` | `VITE_CATALOGO_URL` (padrão `/api/catalogo`, repassado ao Render pelo proxy) |
| 3 Checkout | `VITE_MODE_PEDIDOS` | `VITE_PEDIDOS_URL` |
| 4 Logística | `VITE_MODE_LOGISTICA` | `VITE_LOGISTICA_URL` (padrão `/api/logistica`, repassado ao Render pelo proxy) |
| 5 Financeiro | `VITE_MODE_FINANCEIRO` | `VITE_PAGAMENTOS_URL`, `VITE_AVALIACOES_URL` |

Estado atual: a Identidade (login), o Catálogo (restaurantes, busca e cardápio), a Logística (frete, despacho e rastreio) e o Financeiro (pagamento e avaliação) têm integração real escrita; o Checkout (Eq. 3) está no ar desde 07/12, mas o Zeppel ainda registra o pedido no mock; o Pagamentos procura o pedido nas duas fontes, então o checkout da Eq. 3 também paga.

Ao integrar uma equipe, troque o corpo da função correspondente em `src/api/index.ts` mantendo a assinatura e os tipos de `src/api/types.ts`; as telas não mudam.

### Catálogo (Eq. 2)

O Catálogo ([CatalogosDelivery](https://github.com/MarcusV4/CatalogosDelivery)) só libera CORS para `localhost`. Por isso o front chama o próprio domínio em `/api/catalogo/{busca,restaurantes,cardapio}/...` e um proxy repassa para `catalogo-<serviço>.onrender.com`: o Vite no desenvolvimento (`vite.config.ts`) e o Caddy da imagem em produção (`deploy/Caddyfile`). O Render dorme sem uso, então a primeira chamada pode levar perto de um minuto.

### Logística (Eq. 4)

Com `VITE_MODE_LOGISTICA=real`, o front usa o serviço de Despacho ([IS_delivery_logistica](https://github.com/Glauco-Siq/IS_delivery_logistica)) em `/api/logistica/despacho/...`, que o proxy repassa para `logistica-despacho.onrender.com` (a Logística também só libera CORS para `localhost`).

- O checkout pede o endereço de entrega em texto e o frete vem de `POST /api/v1/fretes/calcular`, pela distância até a loja. Se a Logística não responder, vale a taxa da loja.
- Com o pagamento aprovado, o Zeppel cria o despacho (`POST /api/v1/despachos`), papel que seria do Checkout (Eq. 3), que não está no ar.
- O status do pedido (preparando, saiu para entrega, entregue), o entregador e a moto no trajeto vêm de `GET /api/v1/despachos/rastreio?pedido_id=...`. Se a Logística não aceitar o pedido (por exemplo, sem entregador disponível), a tela mostra o motivo e tenta de novo a cada 15 s; a entrega nunca é simulada no modo real.
- Quem avança a entrega (coleta, saída, entrega) é o entregador, na área `/entregador` do Zeppel ou no front da Logística ([logistica-front](https://github.com/gabigabi210/logistica-front)).

### Áreas por papel

O login da Identidade (Eq. 1) traz um papel por conta, e o Zeppel mostra a área de cada um:

| Papel | Área | APIs |
|---|---|---|
| `cliente` | Compra: restaurantes, sacola, frete, pagamento, rastreio e avaliação | Catálogo, Logística (Despacho), Financeiro |
| `loja` | `/loja`: cadastra e edita os próprios restaurantes, abre e fecha, e cuida do cardápio (`/loja/:id/cardapio`) | Catálogo (Restaurantes e Cardápio), com o token da loja |
| `entregador` | `/entregador`: entra na fila, recebe a entrega, confirma coleta, saída e entrega, e simula o trajeto | Logística (Frota e Tracking com o token; Despacho sem token) |

O Catálogo só deixa a conta dona alterar um restaurante. Um restaurante cadastrado pelo Zeppel já entra aberto todos os dias, e o endereço precisa ser real, porque a Logística calcula o frete a partir dele. O entregador precisa estar cadastrado na Frota (o admin da Eq. 4 importa a conta do Perfis). A Frota e o Tracking também passam pelo proxy em `/api/logistica/{frota,tracking}/...`.

No mock do pagamento, cartão final `0002` simula recusa por saldo e final `0119` simula falha da operadora. Cupons de teste, só com o Financeiro simulado: `PRIMEIRA` (15%) e `ZEPPEL10` (10%). Cupom é regra do Checkout (Eq. 3); com o Financeiro real, o campo some, para o desconto não mudar o valor cobrado sem nenhuma equipe validar.

## Login pela Identidade (Eq. 1)

Com `VITE_MODE_IDENTIDADE=real` (veja o `.env.example`), o Zeppel usa o login real da Eq. 1. Ele segue o Authorization Code com PKCE, pela página de login hospedada no Auth:

1. "Entrar com a Identidade" gera o verificador PKCE e o `state` e leva o navegador para `GET /v1/oauth/autorizar` (`client_id=delivery-app`). O Zeppel nunca vê a senha.
2. Depois do login, o Auth volta para `/oauth/callback` com um código de uso único. O Zeppel confere o `state` e troca o código e o verificador em `POST /v1/oauth/tokens`.
3. O access token é um JWT RS256 de 25 min. O `sub` (UUID da conta) vira o `cliente_id` dos pedidos, e o papel precisa ser `CLIENTE`. O nome e o e-mail vêm de `GET /clientes/{id}` no Perfis (sem `/v1`).
4. Pagamento e avaliação levam o token no `Authorization: Bearer`, e o Financeiro valida a assinatura pelo JWKS da Eq. 1. Com o token vencido, a tela pede para entrar de novo; com a sessão SSO do Auth (7 dias), a volta é imediata.
5. Sair revoga a sessão no Auth (`POST /v1/oauth/revogar`).

O Auth só aceita a volta em endereços cadastrados. No staging, `http://localhost:5173/oauth/callback` está cadastrado, então abra o Zeppel por `http://localhost:5173`.

Para a demonstração completa:

1. No `delivery-financeiro`, crie o `.env` com a Eq. 1 real (`JWKS_URL`, `JWT_*` e `IDENTIDADE_*`, como no `.env.example` de lá) e rode `docker compose --profile mocks up -d --build`.
2. Aqui, copie `.env.example` para `.env.local` e rode `npm run dev`.

Os serviços da Eq. 1 ficam no plano gratuito do Render e podem levar de 30 a 60 s para acordar no primeiro acesso.

### Cadastro

`/cadastro` cria a conta direto no Perfis (`POST /clientes`, `/lojas` ou `/entregadores`), que libera CORS para o domínio do Zeppel. Depois, a pessoa entra pelo Auth como em qualquer login. Cada tipo de conta pede:

- **Cliente:** CPF e data de nascimento.
- **Loja:** CNPJ, razão social e endereço. O CEP preenche o resto pela consulta do Perfis.
- **Entregador:** CPF, data de nascimento e veículo. Placa e CNH só para moto e carro.

O formulário confere os dígitos dos documentos com as mesmas regras do Perfis, e o Perfis valida de novo. A `Idempotency-Key` sai de um resumo dos dados sem a senha, então "Tentar de novo" depois de um timeout retoma o mesmo cadastro em vez de criar outro. Documentos e senha não ficam gravados no navegador.

## Publicar

O `Dockerfile` gera uma imagem com o build estático, servida por um Caddy mínimo (`deploy/Caddyfile`). Qualquer rota sem arquivo devolve o `index.html`. As `VITE_*` são argumentos de build, e os padrões são os da publicação junto do Financeiro:

- mesmo domínio;
- APIs em `/pagamentos` e `/avaliacoes`;
- mock de pedidos em `/api/pedidos`;
- login real da Eq. 1.

O Zeppel está no ar em https://financeiro-eq5.179.236.226.77.sslip.io, numa VPS dividida com outro projeto, atrás do Caddy de entrada do `delivery-financeiro`. Esse Caddy cuida do HTTPS, das APIs do Financeiro e do gateway para o Render.

**Deploy automático:** cada push na `main` passa por lint e build e vira a imagem `ghcr.io/joaogabrielarj/zeppel:<commit>`. Em seguida, ela entra no ar na VPS, com healthcheck, volta automática para a versão anterior se falhar e smoke test pelo domínio. A configuração, a segurança da chave SSH e o rollback estão em [docs/DEPLOY.md](docs/DEPLOY.md). PRs e a `dev` passam pelo CI (lint e build).

A página `/status` mostra a saúde de cada serviço das cinco equipes e o commit que está no ar (`/versao.json`).

O endereço de volta do login no domínio publicado (`https://<domínio>/oauth/callback`) precisa estar cadastrado no Auth da Eq. 1, e a origem precisa estar no CORS do Auth e do Perfis.

## Contribuição

Uma branch por tarefa a partir de `main` (`feat/...`, `fix/...`), commits em português no formato `tipo(escopo): descrição` e PR para `main`.
