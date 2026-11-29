#!/usr/bin/env bash
# Instala ou ATUALIZA o Nxt numa máquina Linux: estrutura, segredos, permissões,
# banco, serviços e backup. Equivalente ao deploy/windows/install-nxt.ps1.
#
# IDEMPOTENTE (rodar de novo ATUALIZA sem recriar segredo nem reprovisionar admin) e
# fail-fast (falha cedo, com mensagem que diz o que fazer).
#
# Numa ATUALIZAÇÃO (B-08, D-09), nesta ordem: recusa versão MENOR que a instalada →
# para os serviços → BACKUP do banco (se falhar, religa a versão antiga e para) →
# guarda a aplicação em $ROOT/anterior (volta.json) → copia, migra, sobe e ESPERA o
# /api/health e o web → se algo falhar, OFERECE a volta (voltar-versao.sh).
#
# O que NÃO faz, de propósito: instalar Node/SQL Server/Nginx, emitir certificado TLS
# ou mexer em firewall — política de infraestrutura é do cliente.
#
# Uso (primeira instalação; os dois logins vêm de deploy/sql/criar-usuarios-do-banco.sql):
#   sudo ./install-nxt.sh --origem /entrega/nxt-3.0.0 \
#        --database-url 'sqlserver://SRVSQL:1433;database=nxt;user=nxt_app;password=***;encrypt=true' \
#        --database-url-migracao 'sqlserver://SRVSQL:1433;database=nxt;user=nxt_migrate;password=***;encrypt=true' \
#        --admin-email ti@empresa.com.br --org-name 'Empresa LTDA' \
#        --backup-copia-para /mnt/nas/nxt --certificado-backup NxtBackup
#   (sem --admin-password o sistema gera a senha inicial e ela é mostrada uma vez, no fim)
#
# Uso (atualização):
#   sudo ./install-nxt.sh --origem /entrega/nxt-3.0.1
#
# Outras opções: --root, --usuario, --web-url, --sem-copia-externa (só homologação),
#   --pular-servicos, --pular-backup (só agendamento/prova da 1ª instalação),
#   --voltar-automaticamente, --espera <segundos>

set -euo pipefail

ROOT=/opt/nxt
CONFIG_DIR=/etc/nxt
ORIGEM=""
DATABASE_URL_ARG=""
DATABASE_URL_MIGRACAO_ARG=""
ADMIN_EMAIL_ARG=""
ADMIN_PASSWORD_ARG=""
ORG_NAME_ARG="Nxt"
WEB_URL_ARG="http://localhost:3000"
USUARIO=nxt
PULAR_SERVICOS=0
PULAR_BACKUP=0
BACKUP_COPIA_PARA=""
SEM_COPIA_EXTERNA=0
CERTIFICADO_BACKUP_ARG=""
VOLTAR_AUTOMATICAMENTE=0
ESPERA=180

passo() { printf '\n=== %s\n' "$1"; }
ok()    { printf '  OK  %s\n' "$1"; }
aviso() { printf '  !   %s\n' "$1" >&2; }
erro()  { printf '\nFALHOU: %s\n' "$1" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --origem)         ORIGEM="$2"; shift 2 ;;
    --root)           ROOT="$2"; shift 2 ;;
    --database-url)   DATABASE_URL_ARG="$2"; shift 2 ;;
    --database-url-migracao) DATABASE_URL_MIGRACAO_ARG="$2"; shift 2 ;;
    --admin-email)    ADMIN_EMAIL_ARG="$2"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD_ARG="$2"; shift 2 ;;
    --org-name)       ORG_NAME_ARG="$2"; shift 2 ;;
    --web-url)        WEB_URL_ARG="$2"; shift 2 ;;
    --usuario)        USUARIO="$2"; shift 2 ;;
    --pular-servicos) PULAR_SERVICOS=1; shift ;;
    --pular-backup)   PULAR_BACKUP=1; shift ;;
    --backup-copia-para) BACKUP_COPIA_PARA="$2"; shift 2 ;;
    --sem-copia-externa) SEM_COPIA_EXTERNA=1; shift ;;
    --certificado-backup) CERTIFICADO_BACKUP_ARG="$2"; shift 2 ;;
    --voltar-automaticamente) VOLTAR_AUTOMATICAMENTE=1; shift ;;
    --espera)         ESPERA="$2"; shift 2 ;;
    -h|--help)        sed -n '2,29p' "$0"; exit 0 ;;
    *) erro "Opção desconhecida: $1" ;;
  esac
done

[[ $EUID -eq 0 ]] || erro 'Rode como root (systemd e /etc/nxt exigem privilégio).'

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=nxt-comum.sh
. "$AQUI/nxt-comum.sh"
[[ -n "$ORIGEM" ]] || ORIGEM="$(cd "$AQUI/../.." && pwd)"
[[ -d "$ORIGEM" ]] || erro "Pasta de origem não encontrada: $ORIGEM"
ORIGEM="$(cd "$ORIGEM" && pwd)"

PARTES="apps/api apps/web packages deploy tools node_modules package.json package-lock.json"
VOLTA_DISPONIVEL=0
SENHA_DO_SEED=""

# Falha DEPOIS do backup e da cópia da versão anterior: oferece a volta.
oferecer_volta() {
  local motivo="$1" fazer="$VOLTAR_AUTOMATICAMENTE" r
  printf '\n' >&2; aviso "$motivo"
  [[ $VOLTA_DISPONIVEL -eq 1 ]] || erro "$motivo"
  local comando="sudo bash $AQUI/voltar-versao.sh --root $ROOT"
  if [[ "$fazer" -eq 0 && -t 0 ]]; then
    read -r -p 'Voltar agora à versão anterior (aplicação + banco do backup de antes da atualização)? [S/n] ' r || r=n
    [[ -z "$r" || "$r" =~ ^[sS] ]] && fazer=1
  fi
  if [[ "$fazer" -eq 1 ]]; then
    if bash "$AQUI/voltar-versao.sh" --root "$ROOT" --usuario "$USUARIO" --sem-perguntar; then
      erro "$motivo — a versão anterior foi restaurada e está no ar."
    fi
    erro "$motivo — E A VOLTA TAMBÉM FALHOU. Veja a saída acima. Para tentar de novo: $comando"
  fi
  erro "$motivo — nada foi desfeito. Para voltar: $comando"
}

# ── Pré-requisitos e versões ───────────────────────────────────────────────────
passo 'Pré-requisitos'
PROBLEMAS="$(validar_origem "$ORIGEM")"
[[ -z "$PROBLEMAS" ]] || erro "A origem não serve para instalar:
$(printf '%s\n' "$PROBLEMAS" | sed 's/^/  · /')"
VERSAO_NOVA="$(versao_da_pasta "$ORIGEM")"
ok "origem: $ORIGEM (versão $VERSAO_NOVA)"

command -v node >/dev/null || erro 'Node.js não encontrado no PATH. Instale a versão 20 ou superior.'
[[ "$(comparar_versao "$(node -v)" 20.0.0)" != "-1" ]] || erro "Node.js $(node -v) é antigo demais; o Nxt exige 20 ou superior."
ok "Node.js $(node -v)"
command -v rsync >/dev/null || erro 'rsync não encontrado — necessário para copiar a aplicação sem deixar restos da versão anterior.'

PRIMEIRA_VEZ=0
[[ -f "$CONFIG_DIR/api.env" ]] || PRIMEIRA_VEZ=1
VERSAO_INSTALADA=""
[[ $PRIMEIRA_VEZ -eq 1 ]] || VERSAO_INSTALADA="$(versao_da_pasta "$ROOT")"
if [[ -n "$VERSAO_INSTALADA" ]]; then
  [[ "$(comparar_versao "$VERSAO_NOVA" "$VERSAO_INSTALADA")" != "-1" ]] \
    || erro "Recusado: a versão instalada é $VERSAO_INSTALADA e a origem é $VERSAO_NOVA (MENOR). Instalar por cima de uma versão mais nova deixaria o banco migrado com código antigo. Para voltar de uma atualização, use deploy/linux/voltar-versao.sh."
  ok "atualização: $VERSAO_INSTALADA -> $VERSAO_NOVA"
elif [[ $PRIMEIRA_VEZ -eq 0 ]]; then
  aviso "Não consegui ler a versão instalada em $ROOT/package.json — seguindo como atualização."
else
  ok 'primeira instalação'
fi

if ! command -v sqlcmd >/dev/null && [[ ! -x /opt/mssql-tools18/bin/sqlcmd ]]; then
  [[ $PRIMEIRA_VEZ -eq 1 ]] || erro 'sqlcmd não encontrado: sem ele não há backup antes de atualizar, e a atualização não segue sem backup.'
  [[ $PULAR_BACKUP -eq 1 ]] || erro 'sqlcmd não encontrado (necessário para o backup). Instale o mssql-tools18.'
fi
export PATH="$PATH:/opt/mssql-tools18/bin"

# Usuário de serviço sem shell: se a aplicação for comprometida, o atacante não
# ganha um login utilizável junto.
if ! id -u "$USUARIO" >/dev/null 2>&1; then
  useradd --system --shell /usr/sbin/nologin --home-dir "$ROOT" "$USUARIO"
  ok "usuário de serviço criado: $USUARIO"
else
  ok "usuário de serviço já existe: $USUARIO"
fi

# ── Estrutura e configuração ───────────────────────────────────────────────────
passo 'Estrutura'
mkdir -p "$ROOT" "$CONFIG_DIR" "$ROOT/logs" "$ROOT/storage" "$ROOT/backup"
ok "estrutura em $ROOT (config em $CONFIG_DIR)"

passo 'Configuração e segredos'
umask 077
API_ENV="$CONFIG_DIR/api.env"
WEB_ENV="$CONFIG_DIR/web.env"
BACKUP_ENV="$CONFIG_DIR/backup.env"
touch "$API_ENV" "$WEB_ENV" "$BACKUP_ENV"

DATABASE_URL_ATUAL="$(ler_env "$API_ENV" DATABASE_URL)"
[[ -z "$DATABASE_URL_ARG" ]] || DATABASE_URL_ATUAL="$DATABASE_URL_ARG"
[[ -n "$DATABASE_URL_ATUAL" ]] || erro 'DATABASE_URL não informada e não existe configuração anterior. Use --database-url (login nxt_app).'
definir_env "$API_ENV" DATABASE_URL "$DATABASE_URL_ATUAL"

# Segredos são gerados UMA vez e preservados: regerar AUTH_JWT_SECRET desloga todo
# mundo, e regerar MAIL_ENCRYPTION_KEY torna a senha de e-mail guardada indecifrável.
# definir_env preserva o resto do arquivo (MAIL_HOST, THROTTLE_*, o que o cliente pôs).
if [[ -z "$(ler_env "$API_ENV" AUTH_JWT_SECRET)" ]]; then definir_env "$API_ENV" AUTH_JWT_SECRET "$(novo_segredo)"; ok 'AUTH_JWT_SECRET gerado'; else ok 'AUTH_JWT_SECRET preservado'; fi
if [[ -z "$(ler_env "$API_ENV" MAIL_ENCRYPTION_KEY)" ]]; then definir_env "$API_ENV" MAIL_ENCRYPTION_KEY "$(novo_segredo)"; ok 'MAIL_ENCRYPTION_KEY gerado'; else ok 'MAIL_ENCRYPTION_KEY preservado'; fi
definir_env "$API_ENV" NODE_ENV production
[[ -n "$(ler_env "$API_ENV" PORT)" ]] || definir_env "$API_ENV" PORT 3001
definir_env "$API_ENV" WEB_URL "$WEB_URL_ARG"
[[ -n "$(ler_env "$API_ENV" STORAGE_DRIVER)" ]] || definir_env "$API_ENV" STORAGE_DRIVER local
[[ -n "$(ler_env "$API_ENV" STORAGE_DIR)" ]] || definir_env "$API_ENV" STORAGE_DIR "$ROOT/storage"
PORTA_API="$(ler_env "$API_ENV" PORT)"
ok 'api.env escrito'

while IFS= read -r removida; do
  [[ -z "$removida" ]] || aviso "web.env: $removida removida (vale só no build; o web fala com a API por NXT_API_URL)"
done < <(ajustar_web_env "$WEB_ENV" "$PORTA_API")
PORTA_WEB="$(ler_env "$WEB_ENV" PORT)"
ok 'web.env escrito'

# backup.env: credencial de MANUTENÇÃO (nxt_migrate: migrações, seed, backup, teste de
# restauração, volta) e a configuração do backup. 600 root: o serviço nunca a vê (B-18).
[[ -z "$DATABASE_URL_MIGRACAO_ARG" ]] || definir_env "$BACKUP_ENV" DATABASE_URL_MIGRACAO "$DATABASE_URL_MIGRACAO_ARG"
DATABASE_URL_MIGRACAO="$(ler_env "$BACKUP_ENV" DATABASE_URL_MIGRACAO)"
[[ -n "$DATABASE_URL_MIGRACAO" ]] || erro 'Falta a conexão de manutenção (login nxt_migrate). Crie os logins com deploy/sql/criar-usuarios-do-banco.sql e passe --database-url-migracao.'
decidir_copia_externa "$BACKUP_COPIA_PARA" "$(ler_env "$BACKUP_ENV" BACKUP_COPIA_PARA)" "$SEM_COPIA_EXTERNA" \
  "$(ler_env "$BACKUP_ENV" BACKUP_SEM_COPIA_EXTERNA)" || erro 'Cópia externa do backup não definida (ver acima).'
definir_env "$BACKUP_ENV" BACKUP_COPIA_PARA "$COPIA_DECIDIDA"
definir_env "$BACKUP_ENV" BACKUP_SEM_COPIA_EXTERNA "$SEM_COPIA_DECIDIDA"
if [[ "$SEM_COPIA_DECIDIDA" == sim ]]; then
  aviso 'Cópia externa DISPENSADA (--sem-copia-externa): aceitável só em homologação/teste.'
else
  ok "cópia externa do backup: $COPIA_DECIDIDA"
fi
[[ -z "$CERTIFICADO_BACKUP_ARG" ]] || definir_env "$BACKUP_ENV" BACKUP_CERTIFICADO "$CERTIFICADO_BACKUP_ARG"
[[ -n "$(ler_env "$BACKUP_ENV" BACKUP_CERTIFICADO)" ]] || aviso 'Backup SEM cifra: crie o certificado (deploy/sql/criar-certificado-backup.sql) e passe --certificado-backup.'
[[ -n "$(ler_env "$BACKUP_ENV" BACKUP_DIAS)" ]] || definir_env "$BACKUP_ENV" BACKUP_DIAS 14
chown root:"$USUARIO" "$API_ENV" "$WEB_ENV"; chmod 640 "$API_ENV" "$WEB_ENV"
chown root:root "$BACKUP_ENV"; chmod 600 "$BACKUP_ENV"
ok 'backup.env escrito (só root lê)'
umask 022

# ── Antes de atualizar: parar, backup, guardar a versão anterior ───────────────
if [[ $PRIMEIRA_VEZ -eq 0 ]]; then
  passo 'Parar os serviços'
  systemctl stop nxt-web nxt-api 2>/dev/null || true
  ok 'nxt-web e nxt-api parados'

  passo 'Backup antes de atualizar'
  if ! CONFIG="$BACKUP_ENV" DESTINO="$ROOT/backup" STORAGE="$ROOT/storage" LOGS="$ROOT/logs" MOTIVO="antes-de-$VERSAO_NOVA" \
       bash "$AQUI/../backup/backup-nxt.sh"; then
    aviso 'O backup falhou: a atualização foi CANCELADA e nada foi alterado. Religando a versão instalada.'
    systemctl start nxt-api nxt-web 2>/dev/null || true
    erro "Atualização cancelada: o backup antes de migrar falhou. Corrija (veja acima e $ROOT/logs/backup-estado.json) e rode de novo."
  fi
  BACKUP_ANTES="$(sed -n 's/^[[:space:]]*"arquivo": "\(.*\)",\{0,1\}$/\1/p' "$ROOT/logs/backup-estado.json" | head -1)"
  ok "backup: $BACKUP_ANTES"

  passo 'Guardar a versão anterior'
  mkdir -p "$ROOT/anterior"
  for parte in $PARTES; do
    [[ -e "$ROOT/$parte" ]] || continue
    mkdir -p "$(dirname "$ROOT/anterior/$parte")"
    rsync -a --delete "$ROOT/$parte" "$(dirname "$ROOT/anterior/$parte")/" \
      || { systemctl start nxt-api nxt-web 2>/dev/null || true; erro "Falha ao guardar a versão anterior ($parte). Nada foi alterado."; }
  done
  printf '{\n  "versao": "%s",\n  "backup": "%s",\n  "quando": "%s",\n  "paraVersao": "%s"\n}\n' \
    "$VERSAO_INSTALADA" "$BACKUP_ANTES" "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$VERSAO_NOVA" > "$ROOT/anterior/volta.json"
  VOLTA_DISPONIVEL=1
  ok "versão $VERSAO_INSTALADA guardada em $ROOT/anterior"
fi

# ── Aplicação ──────────────────────────────────────────────────────────────────
passo 'Aplicação'
# `deploy` vai junto: o cron de backup e a volta apontam para $ROOT/deploy. `tools`
# idem: `npm run db:deploy` chama tools/prisma-env.mjs.
for parte in $PARTES; do
  [[ -e "$ORIGEM/$parte" ]] || continue
  mkdir -p "$(dirname "$ROOT/$parte")"
  # --delete espelha: arquivo que sumiu na origem some no destino.
  rsync -a --delete "$ORIGEM/$parte" "$(dirname "$ROOT/$parte")/" || oferecer_volta "Falha ao copiar $parte."
  # D-08: a aplicação é de root e ninguém mais grava nela. O rsync -a preserva o dono
  # da ORIGEM (quem extraiu o pacote); sem isto, esse usuário poderia trocar o
  # JavaScript da API e ganhar o que o serviço pode.
  chown -R root:root "$ROOT/$parte"
  chmod -R u+rwX,go-w,go+rX "$ROOT/$parte"
  ok "copiado: $parte"
done

passo 'Permissões'
# Mesma tabela que o verificar-instalacao.sh confere (permissoes_esperadas, em
# nxt-comum.sh). Com SQL Server local, o grupo mssql grava o .bak na pasta de backup.
GRUPO_SQL=""
getent group mssql >/dev/null 2>&1 && GRUPO_SQL=mssql
mkdir -p "$ROOT/apps/web/.next/cache"
while read -r caminho dono modo; do
  [[ -e "$caminho" ]] || continue
  chown "$dono" "$caminho"
  chmod "$modo" "$caminho"
done < <(permissoes_esperadas "$ROOT" "$CONFIG_DIR" "$USUARIO" "$GRUPO_SQL")
chown -R "$USUARIO":"$USUARIO" "$ROOT/storage" "$ROOT/apps/web/.next/cache"
ok "aplicação só root grava; $USUARIO grava em storage e no cache do web${GRUPO_SQL:+; backup gravável pelo grupo $GRUPO_SQL}"

# ── Banco ──────────────────────────────────────────────────────────────────────
passo 'Banco de dados'
cd "$ROOT"
# Migração e seed com o login de manutenção (o da aplicação não tem DDL) e com o
# Prisma CLI LOCAL: `npx prisma` sem ele no pacote iria buscar na internet.
DATABASE_URL="$DATABASE_URL_MIGRACAO" node node_modules/prisma/build/index.js migrate deploy --schema packages/database/prisma/schema.prisma \
  || oferecer_volta 'Falha ao aplicar as migrações.'
ok 'migrações aplicadas'

if [[ $PRIMEIRA_VEZ -eq 1 ]]; then
  [[ -n "$ADMIN_EMAIL_ARG" ]] || erro 'Primeira instalação exige --admin-email (endereço real, que recebe mensagens).'
  # A saída do seed fica só numa variável: sem --admin-password ela traz a senha gerada,
  # que é repetida no fim e não vai para log nem arquivo.
  SAIDA_SEED="$(
    if [[ -n "$ADMIN_PASSWORD_ARG" ]]; then export ADMIN_PASSWORD="$ADMIN_PASSWORD_ARG"; else unset ADMIN_PASSWORD; fi
    DATABASE_URL="$DATABASE_URL_MIGRACAO" NODE_ENV=production ADMIN_EMAIL="$ADMIN_EMAIL_ARG" ORG_NAME="$ORG_NAME_ARG" \
      node packages/database/prisma/seed.mjs 2>&1
  )" || { printf '%s\n' "$SAIDA_SEED" | separar_senha_do_seed resto >&2; erro 'Falha ao provisionar o administrador inicial (veja a mensagem acima).'; }
  printf '%s\n' "$SAIDA_SEED" | separar_senha_do_seed resto | sed '/^$/d; s/^/  /'
  SENHA_DO_SEED="$(printf '%s\n' "$SAIDA_SEED" | separar_senha_do_seed bloco)"
  unset SAIDA_SEED
  ok "administrador provisionado: $ADMIN_EMAIL_ARG"
else
  ok 'administrador já existia — preservado'
fi

# ── Serviços e log ─────────────────────────────────────────────────────────────
if [[ $PULAR_SERVICOS -eq 0 ]]; then
  passo 'Serviços (systemd)'
  # As units trazem /opt/nxt e o usuário nxt; com --root/--usuario diferentes, o
  # caminho certo vai para a unit instalada (antes ela apontava para /opt/nxt sempre).
  for unit in nxt-api.service nxt-web.service; do
    sed -e "s#/opt/nxt#$ROOT#g" -e "s#^User=nxt\$#User=$USUARIO#" -e "s#^Group=nxt\$#Group=$USUARIO#" \
      "$AQUI/$unit" > "/etc/systemd/system/$unit"
  done
  # L-02: retenção do log num namespace próprio do journald (não mexe na política de
  # log do resto da máquina). Precisa de systemd 245+; antes disso a diretiva
  # LogNamespace é ignorada e vale a política geral do journald.
  install -m 644 "$AQUI/journald-nxt.conf" /etc/systemd/journald@nxt.conf
  VERSAO_SYSTEMD="$(systemctl --version 2>/dev/null | awk 'NR==1 {print $2}' | tr -cd '0-9')"
  if [[ -n "$VERSAO_SYSTEMD" && "$VERSAO_SYSTEMD" -lt 245 ]]; then
    aviso "systemd $VERSAO_SYSTEMD não tem namespace de log: o Nxt segue a retenção geral do journald (defina-a em /etc/systemd/journald.conf)."
  else
    ok 'log em namespace próprio (journalctl --namespace=nxt), 90 dias'
  fi
  systemctl daemon-reload
  systemctl enable nxt-api nxt-web >/dev/null
  ok 'unidades instaladas e habilitadas'
fi

# ── Backup agendado (e provado na 1ª instalação) ───────────────────────────────
if [[ $PULAR_BACKUP -eq 0 ]]; then
  passo 'Backup agendado'
  # Sem agendamento, o backup existe e nunca roda. Idempotente: reescreve o cron.
  chmod +x "$ROOT"/deploy/backup/*.sh "$ROOT"/deploy/linux/*.sh "$ROOT"/deploy/verificar-instalacao.sh
  RAIZ="$ROOT" CONFIG="$BACKUP_ENV" LOGS="$ROOT/logs" "$ROOT/deploy/backup/agendar-backup.sh"
  if [[ $PRIMEIRA_VEZ -eq 1 ]]; then
    passo 'Primeiro backup e teste de restauração (B-15)'
    if ! CONFIG="$BACKUP_ENV" DESTINO="$ROOT/backup" STORAGE="$ROOT/storage" LOGS="$ROOT/logs" MOTIVO=instalacao "$ROOT/deploy/backup/backup-nxt.sh"; then
      aviso "O primeiro backup FALHOU — o sistema está instalado, mas sem backup. Veja $ROOT/logs/backup-estado.json e rode o verificar-instalacao."
    elif ! CONFIG="$BACKUP_ENV" DESTINO="$ROOT/backup" LOGS="$ROOT/logs" "$ROOT/deploy/backup/test-restore.sh"; then
      aviso "O teste de restauração FALHOU — o backup existe mas não foi provado. Veja $ROOT/logs/restore-estado.json."
    else
      ok "backup feito e restauração provada (registro em $ROOT/logs/restore-teste-registro.csv)"
    fi
  fi
fi

# ── Subir e esperar ────────────────────────────────────────────────────────────
NO_AR=0
if [[ -f /etc/systemd/system/nxt-api.service ]]; then
  passo 'Subir e conferir'
  URL_API="http://127.0.0.1:$PORTA_API/api/health"
  URL_WEB="http://127.0.0.1:$PORTA_WEB/"
  systemctl restart nxt-api
  aguardar_resposta "$URL_API" "$ESPERA" || oferecer_volta "A API não respondeu em $URL_API em $ESPERA s (journalctl --namespace=nxt -u nxt-api)."
  ok "API respondendo ($URL_API)"
  systemctl restart nxt-web
  aguardar_resposta "$URL_WEB" "$ESPERA" || oferecer_volta "O web não respondeu em $URL_WEB em $ESPERA s (journalctl --namespace=nxt -u nxt-web)."
  ok "web respondendo ($URL_WEB)"
  [[ "$(versao_da_pasta "$ROOT")" == "$VERSAO_NOVA" ]] || oferecer_volta "A versão instalada ficou $(versao_da_pasta "$ROOT"), esperado $VERSAO_NOVA."
  ok "versão $VERSAO_NOVA no ar"
  NO_AR=1
fi

passo 'Instalação concluída'
cat <<EOF
  Aplicação:  $ROOT   (versão $VERSAO_NOVA)
  Config:     $CONFIG_DIR  (contém segredos — não anexe em chamado de suporte)
  Logs:       journalctl --namespace=nxt -u nxt-api -f
  Backup:     $ROOT/backup — cron diário + restore de teste mensal (/etc/cron.d/nxt-backup)
  Voltar:     deploy/linux/voltar-versao.sh (quando houver $ROOT/anterior)

  Conferir:   sudo $ROOT/deploy/verificar-instalacao.sh

  AINDA FALTA, e não é opcional:
   1. TLS na frente (deploy/nginx/nxt.conf) — sem isso, senha trafega em claro.
   2. Guardar o certificado do backup FORA do servidor (deploy/README.md, "Backup cifrado").
   3. Servidor de e-mail em Configurações -> E-mail, se os avisos forem sair por e-mail.
EOF
[[ $NO_AR -eq 1 ]] || aviso 'Serviços não instalados: o sistema NÃO está no ar.'

if [[ -n "$SENHA_DO_SEED" ]]; then
  echo ''
  echo '  SENHA INICIAL DO ADMINISTRADOR — mostrada só agora, não fica em log nem em arquivo:'
  printf '%s\n' "$SENHA_DO_SEED" | sed 's/^/  /'
  echo '  No primeiro acesso o sistema exige a troca. Anote e entregue ao administrador por canal seguro.'
elif [[ $PRIMEIRA_VEZ -eq 1 && -n "$ADMIN_PASSWORD_ARG" ]]; then
  echo ''
  echo '  O administrador entra com a senha passada em --admin-password e troca no primeiro acesso.'
fi
