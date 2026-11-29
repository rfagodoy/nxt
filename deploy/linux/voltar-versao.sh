#!/usr/bin/env bash
# VOLTA à versão anterior do Nxt: aplicação guardada em $ROOT/anterior + restauração
# do backup feito antes da atualização (D-09). Equivalente ao voltar-versao.ps1.
#
# O install-nxt.sh, ao atualizar, faz backup do banco e guarda a aplicação que estava
# instalada em $ROOT/anterior, com volta.json (versão e backup). Este script:
#   1. para os serviços;
#   2. devolve a aplicação de $ROOT/anterior;
#   3. restaura o banco do backup por cima da produção (login de manutenção do
#      backup.env, dono do banco) — TUDO o que foi gravado depois do backup se perde;
#   4. reaplica as permissões, sobe os serviços e espera o /api/health e o web.
# Anexos (storage) não são tocados.
#
# Uso:
#   sudo ./voltar-versao.sh [--root /opt/nxt] [--backup <arquivo.bak>] [--sem-banco] [--sem-perguntar]

set -euo pipefail

ROOT=/opt/nxt
CONFIG_DIR=/etc/nxt
USUARIO=nxt
BACKUP=""
SEM_BANCO=0
SEM_PERGUNTAR=0
ESPERA=180

ok()   { printf '  OK  %s\n' "$1"; }
erro() { printf '\nFALHOU: %s\n' "$1" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --root) ROOT="$2"; shift 2 ;;
    --usuario) USUARIO="$2"; shift 2 ;;
    --backup) BACKUP="$2"; shift 2 ;;
    --sem-banco) SEM_BANCO=1; shift ;;
    --sem-perguntar) SEM_PERGUNTAR=1; shift ;;
    --espera) ESPERA="$2"; shift 2 ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) erro "Opção desconhecida: $1" ;;
  esac
done

[[ $EUID -eq 0 ]] || erro 'Rode como root.'
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=nxt-comum.sh
. "$AQUI/nxt-comum.sh"
export PATH="$PATH:/opt/mssql-tools18/bin"

ANTERIOR="$ROOT/anterior"
VOLTA="$ANTERIOR/volta.json"
[[ -f "$VOLTA" ]] || erro "Não há versão anterior guardada ($VOLTA não existe)."
campo_volta() { sed -n "s/^[[:space:]]*\"$1\": \"\\(.*\\)\",\\{0,1\\}\$/\\1/p" "$VOLTA" | head -1; }
VERSAO_ANTERIOR="$(campo_volta versao)"
[[ -n "$BACKUP" ]] || BACKUP="$(campo_volta backup)"
VERSAO_ATUAL="$(versao_da_pasta "$ROOT")"

echo "Versão no lugar: $VERSAO_ATUAL  ->  volta para: $VERSAO_ANTERIOR (guardada em $(campo_volta quando))"
if [[ $SEM_BANCO -eq 0 ]]; then
  [[ -n "$BACKUP" ]] || erro 'volta.json não registra o backup; passe --backup <arquivo.bak> ou --sem-banco.'
  echo "Banco: será RESTAURADO de $BACKUP — o que foi gravado depois dele se perde."
fi
if [[ $SEM_PERGUNTAR -eq 0 ]]; then
  read -r -p 'Digite VOLTAR para confirmar: ' r
  [[ "$r" == "VOLTAR" ]] || erro 'Cancelado: nada foi alterado.'
fi

# O .sql da restauração é copiado ANTES de devolver a aplicação: depois, a pasta deploy
# volta a ser a da versão anterior, que pode não ter os parâmetros de hoje.
SQL_RESTORE="$(mktemp)"
trap 'rm -f "$SQL_RESTORE"' EXIT
cp "$AQUI/../backup/restore-sqlserver.sql" "$SQL_RESTORE"

printf '\n=== Parar os serviços\n'
systemctl stop nxt-web nxt-api 2>/dev/null || true
ok 'parados'

printf '\n=== Devolver a aplicação anterior\n'
for parte in apps/api apps/web packages deploy tools node_modules package.json package-lock.json; do
  [[ -e "$ANTERIOR/$parte" ]] || continue
  rsync -a --delete "$ANTERIOR/$parte" "$(dirname "$ROOT/$parte")/" || erro "Falha ao devolver $parte."
  ok "devolvido: $parte"
done

if [[ $SEM_BANCO -eq 0 ]]; then
  printf '\n=== Restaurar o banco\n'
  URL="$(ler_env "$CONFIG_DIR/backup.env" DATABASE_URL_MIGRACAO)"
  [[ -n "$URL" ]] || erro "$CONFIG_DIR/backup.env sem DATABASE_URL_MIGRACAO: sem a credencial de manutenção não há como restaurar."
  ler_conexao_sql "$URL"
  # Conectado ao master: ninguém pode estar no banco que vai ser substituído.
  SQLCMDPASSWORD="$SQL_SENHA" sqlcmd -S "$SQL_SERVIDOR" -U "$SQL_USUARIO" -C -b -f i:65001 -d master -i "$SQL_RESTORE" \
    -v ARQUIVO="$BACKUP" ALVO="$SQL_BANCO" PRODUCAO="$SQL_BANCO" PASTA=- MOVER=nao PERMITIR_PRODUCAO=sim \
    || erro 'A restauração do banco falhou. A aplicação já é a anterior; o banco está como estava antes desta tentativa.'
  ok "banco restaurado de $BACKUP"
fi

printf '\n=== Permissões\n'
GRUPO_SQL=""
getent group mssql >/dev/null 2>&1 && GRUPO_SQL=mssql
mkdir -p "$ROOT/apps/web/.next/cache"
while read -r caminho dono modo; do
  [[ -e "$caminho" ]] || continue
  chown "$dono" "$caminho"; chmod "$modo" "$caminho"
done < <(permissoes_esperadas "$ROOT" "$CONFIG_DIR" "$USUARIO" "$GRUPO_SQL")
chown -R "$USUARIO":"$USUARIO" "$ROOT/storage" "$ROOT/apps/web/.next/cache"
ok 'permissões reaplicadas'

printf '\n=== Subir e conferir\n'
PORTA_API="$(ler_env "$CONFIG_DIR/api.env" PORT)"; PORTA_API="${PORTA_API:-3001}"
PORTA_WEB="$(ler_env "$CONFIG_DIR/web.env" PORT)"; PORTA_WEB="${PORTA_WEB:-3000}"
systemctl start nxt-api
aguardar_resposta "http://127.0.0.1:$PORTA_API/api/health" "$ESPERA" || erro 'A API da versão anterior não respondeu (journalctl --namespace=nxt -u nxt-api).'
systemctl start nxt-web
aguardar_resposta "http://127.0.0.1:$PORTA_WEB/" "$ESPERA" || erro 'O web da versão anterior não respondeu (journalctl --namespace=nxt -u nxt-web).'
ok "versão $(versao_da_pasta "$ROOT") no ar"

echo ''
echo "Volta concluída. Registre o incidente: versão que falhou ($VERSAO_ATUAL), o motivo e o backup usado."
