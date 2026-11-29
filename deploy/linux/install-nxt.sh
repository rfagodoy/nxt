#!/usr/bin/env bash
# Instala o Nxt numa máquina Linux: estrutura, segredos, banco, serviços.
#
# Equivalente ao deploy/windows/install-nxt.ps1 e com as mesmas garantias:
# IDEMPOTENTE (rodar de novo ATUALIZA sem recriar segredo nem reprovisionar admin) e
# fail-fast (falha cedo, com mensagem que diz o que fazer).
#
# O que NÃO faz, de propósito: instalar Node/SQL Server/Nginx, emitir certificado TLS
# ou mexer em firewall — política de infraestrutura é do cliente.
#
# Uso (primeira instalação):
#   sudo ./install-nxt.sh --origem /entrega/nxt \
#        --database-url 'sqlserver://SRVSQL:1433;database=nxt;user=nxt_app;password=***;encrypt=true' \
#        --admin-email ti@empresa.com.br --admin-password '<senha forte>' --org-name 'Empresa LTDA'
#
# Uso (atualização):
#   sudo ./install-nxt.sh --origem /entrega/nxt

set -euo pipefail

ROOT=/opt/nxt
CONFIG_DIR=/etc/nxt
ORIGEM=""
DATABASE_URL_ARG=""
ADMIN_EMAIL_ARG=""
ADMIN_PASSWORD_ARG=""
ORG_NAME_ARG="Nxt"
WEB_URL_ARG="http://localhost:3000"
USUARIO=nxt
PULAR_SERVICOS=0
PULAR_BACKUP=0
BACKUP_COPIA_PARA=""
DATABASE_URL_MIGRACAO_ARG=""
SEM_COPIA_EXTERNA=0
CERTIFICADO_BACKUP_ARG=""

passo() { printf '\n=== %s\n' "$1"; }
ok()    { printf '  OK  %s\n' "$1"; }
aviso() { printf '  !   %s\n' "$1" >&2; }
erro()  { printf '\nFALHOU: %s\n' "$1" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --origem)         ORIGEM="$2"; shift 2 ;;
    --root)           ROOT="$2"; shift 2 ;;
    --database-url)   DATABASE_URL_ARG="$2"; shift 2 ;;
    --admin-email)    ADMIN_EMAIL_ARG="$2"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD_ARG="$2"; shift 2 ;;
    --org-name)       ORG_NAME_ARG="$2"; shift 2 ;;
    --web-url)        WEB_URL_ARG="$2"; shift 2 ;;
    --usuario)        USUARIO="$2"; shift 2 ;;
    --pular-servicos) PULAR_SERVICOS=1; shift ;;
    --pular-backup)   PULAR_BACKUP=1; shift ;;
    --backup-copia-para) BACKUP_COPIA_PARA="$2"; shift 2 ;;
    --database-url-migracao) DATABASE_URL_MIGRACAO_ARG="$2"; shift 2 ;;
    --sem-copia-externa) SEM_COPIA_EXTERNA=1; shift ;;
    --certificado-backup) CERTIFICADO_BACKUP_ARG="$2"; shift 2 ;;
    -h|--help)        sed -n '2,20p' "$0"; exit 0 ;;
    *) erro "Opção desconhecida: $1" ;;
  esac
done

[[ $EUID -eq 0 ]] || erro 'Rode como root (systemd e /etc/nxt exigem privilégio).'

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=nxt-comum.sh
. "$AQUI/nxt-comum.sh"
[[ -n "$ORIGEM" ]] || ORIGEM="$(cd "$AQUI/../.." && pwd)"
[[ -d "$ORIGEM" ]] || erro "Pasta de origem não encontrada: $ORIGEM"

passo 'Pré-requisitos'
command -v node >/dev/null || erro 'Node.js não encontrado no PATH. Instale a versão 20 ou superior.'
NODE_MAJOR=$(node -v | sed 's/^v//' | cut -d. -f1)
[[ "$NODE_MAJOR" -ge 20 ]] || erro "Node.js $(node -v) é antigo demais; o Nxt exige 20 ou superior."
ok "Node.js $(node -v)"

[[ -d "$ORIGEM/apps/api/dist" ]] || erro "A origem não tem build da API. Rode 'npm run build' antes de instalar."
[[ -d "$ORIGEM/apps/web/.next" ]] || erro "A origem não tem build da web. Rode 'npm run build' antes de instalar."
ok 'Aplicação construída encontrada na origem'

# Usuário de serviço sem shell: se a aplicação for comprometida, o atacante não
# ganha um login utilizável junto.
if ! id -u "$USUARIO" >/dev/null 2>&1; then
  useradd --system --shell /usr/sbin/nologin --home-dir "$ROOT" "$USUARIO"
  ok "usuário de serviço criado: $USUARIO"
else
  ok "usuário de serviço já existe: $USUARIO"
fi

passo 'Estrutura'
mkdir -p "$ROOT" "$CONFIG_DIR" "$ROOT/logs" "$ROOT/storage" "$ROOT/backup"
ok "estrutura em $ROOT (config em $CONFIG_DIR)"

PRIMEIRA_VEZ=0
[[ -f "$CONFIG_DIR/api.env" ]] || PRIMEIRA_VEZ=1

passo 'Aplicação'
command -v rsync >/dev/null || erro 'rsync não encontrado — necessário para copiar a aplicação sem deixar restos da versão anterior.'
# `deploy` vai junto de propósito: o cron de backup aponta para $ROOT/deploy/backup.
# Apontar para a pasta de entrega deixaria o backup preso a um diretório temporário
# que alguém apaga depois de instalar — e ninguém descobre até precisar restaurar.
# `tools` idem: `npm run db:deploy` (que o README manda rodar a cada atualização, e que
# a própria API pede quando se recusa a subir por migração pendente) chama
# tools/prisma-env.mjs. Sem esta pasta o comando morre com MODULE_NOT_FOUND justamente
# na hora em que o sistema está parado esperando por ele.
for parte in apps/api apps/web packages deploy tools node_modules package.json package-lock.json; do
  [[ -e "$ORIGEM/$parte" ]] || continue
  mkdir -p "$(dirname "$ROOT/$parte")"
  # --delete espelha: arquivo que sumiu na origem some no destino, senão a
  # atualização deixa restos da versão anterior convivendo com a nova.
  rsync -a --delete "$ORIGEM/$parte" "$(dirname "$ROOT/$parte")/"
  # D-08: a aplicação é de root e ninguém mais grava nela. O rsync -a preserva o dono
  # da ORIGEM (quem extraiu o pacote); sem isto, esse usuário poderia trocar o
  # JavaScript da API e ganhar o que o serviço pode.
  chown -R root:root "$ROOT/$parte"
  chmod -R u+rwX,go-w,go+rX "$ROOT/$parte"
  ok "copiado: $parte"
done

passo 'Configuração e segredos'

API_ENV="$CONFIG_DIR/api.env"
DATABASE_URL_ATUAL="$(ler_env "$API_ENV" DATABASE_URL)"
[[ -n "$DATABASE_URL_ARG" ]] && DATABASE_URL_ATUAL="$DATABASE_URL_ARG"
[[ -n "$DATABASE_URL_ATUAL" ]] || erro 'DATABASE_URL não informada e não existe configuração anterior. Use --database-url.'

# Segredos são gerados UMA vez e preservados: regerar AUTH_JWT_SECRET desloga todo
# mundo, e regerar MAIL_ENCRYPTION_KEY torna a senha de e-mail guardada indecifrável.
JWT="$(ler_env "$API_ENV" AUTH_JWT_SECRET)";     [[ -n "$JWT" ]] || { JWT="$(novo_segredo)"; ok 'AUTH_JWT_SECRET gerado'; }
MAILKEY="$(ler_env "$API_ENV" MAIL_ENCRYPTION_KEY)"; [[ -n "$MAILKEY" ]] || { MAILKEY="$(novo_segredo)"; ok 'MAIL_ENCRYPTION_KEY gerado'; }

# Preserva o que este instalador NÃO gerencia (MAIL_HOST, R2_*, THROTTLE_*, o que o
# cliente tiver acrescentado). Antes o heredoc reescrevia o arquivo inteiro e apagava
# em silêncio a configuração feita à mão — a versão Windows sempre preservou, e as
# duas precisam dar o mesmo resultado.
GERENCIADAS='^(NODE_ENV|PORT|DATABASE_URL|AUTH_JWT_SECRET|MAIL_ENCRYPTION_KEY|WEB_URL|STORAGE_DRIVER|STORAGE_DIR)='
EXTRAS=""
if [[ -f "$API_ENV" ]]; then
  EXTRAS="$(grep -Ev "$GERENCIADAS" "$API_ENV" | grep -Ev '^[[:space:]]*$' || true)"
fi

umask 077
cat > "$API_ENV" <<EOF
NODE_ENV=production
PORT=3001
DATABASE_URL=$DATABASE_URL_ATUAL
AUTH_JWT_SECRET=$JWT
MAIL_ENCRYPTION_KEY=$MAILKEY
WEB_URL=$WEB_URL_ARG
STORAGE_DRIVER=local
STORAGE_DIR=$ROOT/storage
EOF
if [[ -n "$EXTRAS" ]]; then
  printf '%s\n' "$EXTRAS" >> "$API_ENV"
  ok "$(printf '%s\n' "$EXTRAS" | wc -l) variável(is) fora do padrão preservada(s) no api.env"
fi
chown root:"$USUARIO" "$API_ENV"; chmod 640 "$API_ENV"
ok 'api.env escrito (leitura só para root e o usuário de serviço)'

# Preserva o que o cliente acrescentou ao web.env (antes o arquivo era reescrito inteiro).
while IFS= read -r removida; do
  [[ -n "$removida" ]] && aviso "web.env: $removida removida (vale só no build; o web fala com a API por NXT_API_URL)"
done < <(ajustar_web_env "$CONFIG_DIR/web.env" 3001)
chown root:"$USUARIO" "$CONFIG_DIR/web.env"; chmod 640 "$CONFIG_DIR/web.env"
ok 'web.env escrito'

# backup.env: credencial de MANUTENÇÃO (nxt_migrate: migrações, seed, backup, teste de
# restauração, volta) e a configuração do backup. 600 root: o serviço nunca a vê (B-18).
BACKUP_ENV="$CONFIG_DIR/backup.env"
touch "$BACKUP_ENV"; chown root:root "$BACKUP_ENV"; chmod 600 "$BACKUP_ENV"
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
[[ -n "$(ler_env "$BACKUP_ENV" BACKUP_DIAS)" ]] || definir_env "$BACKUP_ENV" BACKUP_DIAS 14
ok 'backup.env escrito (só root lê)'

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

passo 'Banco de dados'
cd "$ROOT"
# Migração e seed com o login de manutenção: o da aplicação não tem DDL.
DATABASE_URL="$DATABASE_URL_MIGRACAO" npx prisma migrate deploy --schema packages/database/prisma/schema.prisma \
  || erro 'Falha ao aplicar as migrações. A API não sobe com migração pendente — resolva antes de seguir.'
ok 'migrações aplicadas'

if [[ $PRIMEIRA_VEZ -eq 1 ]]; then
  [[ -n "$ADMIN_EMAIL_ARG" && -n "$ADMIN_PASSWORD_ARG" ]] \
    || erro 'Primeira instalação exige --admin-email e --admin-password (o seed recusa os valores de exemplo em produção).'
  DATABASE_URL="$DATABASE_URL_MIGRACAO" NODE_ENV=production \
  ADMIN_EMAIL="$ADMIN_EMAIL_ARG" ADMIN_PASSWORD="$ADMIN_PASSWORD_ARG" ORG_NAME="$ORG_NAME_ARG" \
    node packages/database/prisma/seed.mjs || erro 'Falha ao provisionar o administrador inicial.'
  ok "administrador provisionado: $ADMIN_EMAIL_ARG"
else
  ok 'administrador já existia — preservado'
fi

if [[ $PULAR_SERVICOS -eq 0 ]]; then
  passo 'Serviços (systemd)'
  # As units trazem /opt/nxt e o usuário nxt; com --root/--usuario diferentes, o
  # caminho certo vai para a unit instalada (antes ela apontava para /opt/nxt sempre).
  for unit in nxt-api.service nxt-web.service; do
    sed -e "s#/opt/nxt#$ROOT#g" -e "s#^User=nxt\$#User=$USUARIO#" -e "s#^Group=nxt\$#Group=$USUARIO#"       "$AQUI/$unit" > "/etc/systemd/system/$unit"
  done
  systemctl daemon-reload
  systemctl enable nxt-api nxt-web >/dev/null
  ok 'unidades instaladas e habilitadas (ainda não iniciadas)'
fi

if [[ $PULAR_BACKUP -eq 0 ]]; then
  passo 'Backup agendado'
  # Sem agendamento, o backup existe e nunca roda — foi assim até aqui. O script é
  # idempotente: reinstalar apenas reescreve o /etc/cron.d/nxt-backup.
  chmod +x "$ROOT"/deploy/backup/*.sh
  RAIZ="$ROOT" CONFIG="$BACKUP_ENV" LOGS="$ROOT/logs" \
    "$ROOT/deploy/backup/agendar-backup.sh"
fi

passo 'Instalação concluída'
cat <<EOF
  Aplicação:  $ROOT
  Config:     $CONFIG_DIR  (contém segredos — não anexe em chamado de suporte)
  Logs:       journalctl -u nxt-api -f
  Backup:     $ROOT/backup — cron diário + restore de teste mensal (/etc/cron.d/nxt-backup)

  Iniciar:    systemctl start nxt-api nxt-web
  Conferir:   systemctl status nxt-api

  AINDA FALTA, e não é opcional:
   1. TLS na frente (deploy/nginx/nxt.conf) — sem isso, senha trafega em claro.
   2. Cópia do backup para FORA da máquina: reinstale com --backup-copia-para /mnt/nas/nxt
      (ou rode deploy/backup/agendar-backup.sh com COPIA_PARA=...). Backup que mora no
      servidor não sobrevive à perda do servidor.
   3. Servidor de e-mail em Configurações -> E-mail, se os avisos forem sair por e-mail.
EOF
