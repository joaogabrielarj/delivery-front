# Imagem de produção do Zeppel: build estático do Vite servido por um Caddy mínimo (deploy/Caddyfile).
# As VITE_* entram no build, não na hora de rodar. Os padrões são os do Zeppel publicado junto do
# Financeiro (OcimarSchroederJR/delivery-financeiro, infra/Caddyfile): mesmo domínio, com as APIs em
# /pagamentos e /avaliacoes e o mock de pedidos em /api/pedidos.
#
#   docker build -t zeppel .
#   docker run --rm -p 8080:80 zeppel     # http://localhost:8080

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .

ARG VITE_MODE_IDENTIDADE=real
ARG VITE_MODE_FINANCEIRO=real
ARG VITE_MODE_CATALOGO=real
ARG VITE_MODE_LOGISTICA=real
ARG VITE_PAGAMENTOS_URL=/pagamentos
ARG VITE_AVALIACOES_URL=/avaliacoes
ARG VITE_PEDIDOS_URL=/api/pedidos
ENV VITE_MODE_IDENTIDADE=$VITE_MODE_IDENTIDADE \
    VITE_MODE_FINANCEIRO=$VITE_MODE_FINANCEIRO \
    VITE_MODE_CATALOGO=$VITE_MODE_CATALOGO \
    VITE_MODE_LOGISTICA=$VITE_MODE_LOGISTICA \
    VITE_PAGAMENTOS_URL=$VITE_PAGAMENTOS_URL \
    VITE_AVALIACOES_URL=$VITE_AVALIACOES_URL \
    VITE_PEDIDOS_URL=$VITE_PEDIDOS_URL
RUN npm run build

# Commit do build, servido em /versao.json: o deploy confere que a versão nova entrou no ar, e a
# página /status mostra qual versão está publicada.
ARG VERSAO=local
RUN printf '{"versao":"%s"}\n' "$VERSAO" > dist/versao.json

FROM caddy:2.10.2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
