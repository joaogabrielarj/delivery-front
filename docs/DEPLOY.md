# Deploy do Zeppel

Cada push na `main` publica o Zeppel sozinho, pelo workflow [Deploy](../.github/workflows/deploy.yml):

```
push na main
  → lint, tipos e build (falhou, para aqui)
  → imagem no GHCR: ghcr.io/joaogabrielarj/zeppel:<commit> (e :latest)
  → SSH na VPS, com uma chave que só roda deploy/vps/implantar-zeppel.sh
      → baixa a imagem, troca o contêiner zeppel e espera o healthcheck
      → se a versão nova não ficar saudável, volta para a anterior
  → smoke test pelo domínio: /versao.json precisa mostrar o commit novo
```

PRs e a `dev` passam pelo [CI](../.github/workflows/ci.yml): lint e build, sem publicar nada.

## O que o deploy toca na VPS

O deploy troca só o contêiner `zeppel` da stack `/opt/financeiro-eq5`, com `up -d --no-deps zeppel`. Ficam de fora:
- o Caddy de entrada, cujo `Caddyfile` vem do `delivery-financeiro`;
- o `.env`;
- os serviços do Financeiro;
- o Dominó, que divide a VPS e nunca é tocado.

O `compose.vps.yaml` da VPS continua usando a imagem `zeppel-local:catalogo`. O script coloca esse nome na versão baixada do GHCR e guarda a versão anterior como `zeppel-local:anterior`.

## Por que assim

- **A chave SSH do GitHub só faz uma coisa.** No `authorized_keys`, a chave fica presa ao script com `restrict,command=...`. Se ela vazar, quem a tiver só consegue implantar uma imagem já publicada: não abre shell, não abre túnel e não lê o `.env`. O script também recusa qualquer argumento que não seja um commit de 40 caracteres.
- **A chave da VPS é conferida.** O workflow só aceita a VPS cuja chave está fixada em `VPS_KNOWN_HOSTS`, então ninguém se passa pelo servidor.
- **A imagem fica privada.** O token de leitura do GHCR é o `GITHUB_TOKEN` do próprio job. Ele vale só durante o job e chega à VPS pela entrada padrão, sem aparecer em log. O login usa uma configuração temporária, então os logins que o root já tem continuam intactos.
- **Cada versão é imutável.** A tag é o commit, então o que está no ar é sempre rastreável, tanto em `/versao.json` quanto na página `/status`, e voltar para uma versão é só implantar outro commit.

## Configuração (uma vez)

### 1. Na VPS, como root

```bash
cd /opt/financeiro-eq5
curl -fsSL https://raw.githubusercontent.com/joaogabrielarj/delivery-front/main/deploy/vps/implantar-zeppel.sh -o implantar-zeppel.sh
chmod 750 implantar-zeppel.sh

# Chave só para o deploy, presa ao script.
ssh-keygen -t ed25519 -N "" -C zeppel-deploy -f /root/zeppel-deploy
printf 'restrict,command="/opt/financeiro-eq5/implantar-zeppel.sh" %s\n' "$(cat /root/zeppel-deploy.pub)" >> /root/.ssh/authorized_keys

# Precisa ser yes, prohibit-password ou forced-commands-only (com "no", o root não entra por chave).
sshd -T | grep -i permitrootlogin

# Valor da variável VPS_KNOWN_HOSTS (chave pública do servidor, não é segredo).
ssh-keyscan -t ed25519 179.236.226.77 2>/dev/null
```

### 2. No GitHub (Settings → Secrets and variables → Actions)

| Tipo | Nome | Valor |
|---|---|---|
| Secret | `VPS_CHAVE_SSH` | conteúdo de `/root/zeppel-deploy` (a chave privada, com as linhas BEGIN e END) |
| Variable | `VPS_HOST` | `179.236.226.77` |
| Variable | `VPS_USUARIO` | `root` |
| Variable | `VPS_KNOWN_HOSTS` | a linha que o `ssh-keyscan` mostrou |
| Variable | `ZEPPEL_URL` | `https://financeiro-eq5.179.236.226.77.sslip.io` |

Depois de colar a chave privada no GitHub, apague a cópia da VPS com `shred -u /root/zeppel-deploy`. Não mande a chave por chat ou e-mail.

`VPS_HOST`, `VPS_USUARIO`, `VPS_KNOWN_HOSTS` e `ZEPPEL_URL` também funcionam se forem cadastradas como secret. Enquanto faltar `VPS_HOST` ou `VPS_CHAVE_SSH`, o workflow publica a imagem e pula o deploy, sem falhar.

## Rollback

- **Pelo GitHub:** Actions → Deploy → Run workflow, com o commit da versão boa em `versao`. O build é pulado e a imagem desse commit, que já está no GHCR, entra no ar.
- **Na VPS, se o GitHub estiver fora:**

  ```bash
  cd /opt/financeiro-eq5 && docker tag zeppel-local:anterior zeppel-local:catalogo && docker compose -f compose.prod.yaml -f compose.vps.yaml up -d --no-deps zeppel
  ```

## Fora do deploy automático

O `Caddyfile` de entrada e os serviços do Financeiro (Eq. 5) continuam com deploy manual, a partir do `delivery-financeiro`. O workflow de deploy de lá foi feito para uma VM só da Eq. 5: ele publica as portas 80/443 e reescreve o `.env`. Por isso ele não deve ganhar o secret `SSH_HOST` enquanto a VPS for dividida com o Dominó.
