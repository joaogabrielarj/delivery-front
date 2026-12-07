#!/usr/bin/env bash
# Deploy do Zeppel na VPS, chamado pelo GitHub Actions (.github/workflows/deploy.yml).
#
# A chave SSH do Actions fica presa a este script no authorized_keys:
#   restrict,command="/opt/financeiro-eq5/implantar-zeppel.sh" ssh-ed25519 AAAA... zeppel-deploy
# Com isso a chave não abre shell nem túnel: só consegue rodar "implantar <commit> <usuário>".
# O token de leitura do GHCR chega pela entrada padrão (não aparece em "ps" nem em log).
#
# O script só troca o contêiner do Zeppel. Não toca no Caddy, no .env nem nos outros serviços,
# e a VPS é dividida com o Dominó, que nunca é afetado.
set -euo pipefail

DIR="${ZEPPEL_DIR:-/opt/financeiro-eq5}"
IMAGEM=ghcr.io/joaogabrielarj/zeppel
# Nome da imagem que o compose.vps.yaml usa no serviço zeppel.
LOCAL=zeppel-local:catalogo
ANTERIOR=zeppel-local:anterior
compose=(docker compose -f compose.prod.yaml -f compose.vps.yaml)

read -r acao versao usuario resto <<<"${SSH_ORIGINAL_COMMAND:-}" || true
if [[ "${acao:-}" != "implantar" || ! "${versao:-}" =~ ^[0-9a-f]{40}$ || ! "${usuario:-}" =~ ^[A-Za-z0-9-]{1,39}$ || -n "${resto:-}" ]]; then
  echo "uso: implantar <commit de 40 caracteres> <usuário do GitHub>" >&2
  exit 2
fi

cd "$DIR"

# Login no GHCR numa configuração temporária: não mexe nos logins que o root já tiver.
config="$(mktemp -d)"
trap 'rm -rf "$config"' EXIT
token=""
[[ -t 0 ]] || token="$(cat)"
if [[ -n "$token" ]]; then
  printf '%s' "$token" | docker --config "$config" login ghcr.io -u "$usuario" --password-stdin >/dev/null
fi

echo ">> baixando $IMAGEM:$versao"
docker --config "$config" pull -q "$IMAGEM:$versao"

# Guarda a imagem no ar para voltar se a nova não ficar saudável.
tem_anterior=false
if docker image inspect "$LOCAL" >/dev/null 2>&1; then
  docker tag "$LOCAL" "$ANTERIOR"
  tem_anterior=true
fi

subir() {
  docker tag "$1" "$LOCAL"
  "${compose[@]}" up -d --no-deps zeppel
}

saudavel() {
  local id estado
  id="$("${compose[@]}" ps -q zeppel)"
  for _ in $(seq 1 30); do
    estado="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo ausente)"
    [[ "$estado" == "healthy" ]] && return 0
    [[ "$estado" == "unhealthy" || "$estado" == "exited" ]] && return 1
    sleep 2
  done
  return 1
}

echo ">> subindo o Zeppel $versao"
subir "$IMAGEM:$versao"
if ! saudavel; then
  echo "!! a versão nova não ficou saudável" >&2
  if $tem_anterior; then
    echo ">> voltando para a versão anterior" >&2
    subir "$ANTERIOR"
  fi
  exit 1
fi
echo ">> Zeppel $versao no ar"

# Mantém as 3 versões mais recentes do GHCR na VPS, para voltar rápido; apaga as mais velhas.
docker images "$IMAGEM" --format '{{.Tag}}' | grep -v "^$versao$" | tail -n +3 |
  xargs -r -I{} docker rmi "$IMAGEM:{}" >/dev/null 2>&1 || true
