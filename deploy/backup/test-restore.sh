#!/usr/bin/env bash
# PROVA que o backup presta: restaura o arquivo mais recente num banco paralelo,
# confere que os dados chegaram lá e registra o resultado.
#
# Este é o script mais importante da pasta. Backup nunca restaurado é esperança, não
# proteção — e a hora de descobrir que o arquivo está corrompido, truncado ou vazio
# não pode ser a hora do desastre.
#
# NÃO toca o banco de produção: restaura em <banco>_restore_teste e o remove ao final.
# Usa o login de MANUTENÇÃO do backup.env (DATABASE_URL_MIGRACAO), que pode criar o
# banco paralelo; o da aplicação não pode, de propósito.
#
# Registro (B-15): cada execução acrescenta uma linha em $LOGS/restore-teste-registro.csv,
# grava $LOGS/restore-estado.json e manda o resultado ao journal (logger -t nxt-backup).
#
# O agendamento mensal é feito por agendar-backup.sh. Rodar agora:
#   sudo /opt/nxt/deploy/backup/test-restore.sh

set -euo pipefail

CONFIG=${CONFIG:-/etc/nxt/backup.env}
DESTINO=${DESTINO:-/opt/nxt/backup}
LOGS=${LOGS:-/opt/nxt/logs}
PASTA_DADOS=${PASTA_DADOS:--}        # "-" = pasta de dados padrão da instância
SQLCMD=${SQLCMD:-sqlcmd}
MANTER=${MANTER:-0}                  # 1 = não remove o banco restaurado (para inspeção)
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../linux/nxt-comum.sh
. "$AQUI/../linux/nxt-comum.sh"

ESTADO="$LOGS/restore-estado.json"
REGISTRO="$LOGS/restore-teste-registro.csv"
ARQUIVO="" VIVO="" COPIA=""

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$1"; }
avisar() { command -v logger >/dev/null && logger -t nxt-backup -p "user.$1" "$2" || true; }
registrar() {
  mkdir -p "$LOGS"
  [[ -f "$REGISTRO" ]] || echo 'quando;arquivo;usuarios_producao;usuarios_restaurado;resultado;mensagem' > "$REGISTRO"
  printf '%s;%s;%s;%s;%s;%s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$ARQUIVO" "$VIVO" "$COPIA" "$1" "$(printf '%s' "$2" | tr ';\n' '  ')" >> "$REGISTRO"
}
erro() {
  printf '\n[%s] FALHOU: %s\n' "$(date '+%F %T')" "$1" >&2
  gravar_estado "$ESTADO" falha "$1" "arquivo=$ARQUIVO" || true
  registrar falha "$1" || true
  avisar err "Teste de restauração do Nxt FALHOU: $1"
  exit 1
}
trap 'erro "comando inesperado falhou na linha $LINENO"' ERR

[[ -f "$CONFIG" ]] || erro "Configuração não encontrada: $CONFIG"
URL="$(ler_env "$CONFIG" DATABASE_URL_MIGRACAO)"
[[ -n "$URL" ]] || { URL="$(ler_env "$CONFIG" DATABASE_URL)"; [[ -z "$URL" ]] || log 'AVISO: sem DATABASE_URL_MIGRACAO; usando DATABASE_URL.'; }
[[ -n "$URL" ]] || erro "Nem DATABASE_URL_MIGRACAO nem DATABASE_URL em $CONFIG"
ler_conexao_sql "$URL" || erro 'Não consegui ler a conexão do banco.'
ALVO="${SQL_BANCO}_restore_teste"

ARQUIVO=$(find "$DESTINO" -maxdepth 1 -name "$SQL_BANCO-*.bak" -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -1 | cut -d' ' -f2- || true)
[[ -n "$ARQUIVO" ]] || erro "Nenhum backup encontrado em $DESTINO"
log "Backup mais recente: $ARQUIVO ($(du -h "$ARQUIVO" | cut -f1))"

sq() { SQLCMDPASSWORD="$SQL_SENHA" "$SQLCMD" -S "$SQL_SERVIDOR" -U "$SQL_USUARIO" -C -b -f i:65001 "$@"; }

log "Restaurando em $ALVO (o banco de produção NÃO é tocado)"
sq -i "$AQUI/restore-sqlserver.sql" -v ARQUIVO="$ARQUIVO" ALVO="$ALVO" PRODUCAO="$SQL_BANCO" PASTA="$PASTA_DADOS" MOVER=sim PERMITIR_PRODUCAO=nao \
  || erro 'O restore falhou — o backup NÃO serve. Trate como incidente: hoje você não tem cópia utilizável.'

# Contagem comparada: restore que "funciona" mas devolve banco vazio é o modo de falha
# mais traiçoeiro, porque o comando termina com sucesso.
consulta="SET NOCOUNT ON; SELECT CAST(COUNT(*) AS VARCHAR) FROM users"
VIVO=$(sq -d "$SQL_BANCO" -h -1 -W -Q "$consulta" | tr -d '[:space:]') || erro 'Não consegui contar os usuários da produção.'
COPIA=$(sq -d "$ALVO" -h -1 -W -Q "$consulta" | tr -d '[:space:]') || erro 'Não consegui contar os usuários do banco restaurado.'
log "Usuários — produção: $VIVO | restaurado: $COPIA"
[[ "$COPIA" =~ ^[0-9]+$ && "$COPIA" -gt 0 ]] || erro 'O banco restaurado não tem usuários. O arquivo existe mas não serve.'

MIGR=$(sq -d "$ALVO" -h -1 -W -Q "SET NOCOUNT ON; SELECT CAST(COUNT(*) AS VARCHAR) FROM _prisma_migrations" | tr -d '[:space:]') || MIGR='?'
log "Migrações registradas no restaurado: $MIGR"

if [[ "$MANTER" -eq 0 ]]; then
  if sq -Q "IF DB_ID('$ALVO') IS NOT NULL BEGIN ALTER DATABASE [$ALVO] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$ALVO]; END" >/dev/null; then
    log 'Banco de teste removido'
  else
    log "AVISO: não consegui remover $ALVO — remova à mão."
  fi
else
  log "Banco de teste MANTIDO para inspeção: $ALVO"
fi

trap - ERR
gravar_estado "$ESTADO" ok 'Restauração validada: o backup é utilizável.' "arquivo=$ARQUIVO" "usuariosProducao=$VIVO" "usuariosRestaurado=$COPIA"
registrar ok 'restauração validada'
avisar info "Teste de restauração do Nxt OK: $ARQUIVO ($COPIA usuário(s))"
log 'RESTORE VALIDADO — o backup é utilizável.'
